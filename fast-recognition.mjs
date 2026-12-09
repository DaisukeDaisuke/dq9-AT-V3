// Fast mathematical candidate generation + hierarchical ROM-template matching.
// No angle or scale grid. Coarse pixel lattice is a recall/latency trade-off;
// all full teachers of the selected species are checked at refinement.
const groupKey=t=>t.mapId+':'+t.species;
const pixKey=(a)=>[a.mapId,a.pitch,a.u,a.v,Math.fround(a.scale)].join(':');
export function coarseTeachers(teachers){
 const selected=new Map();
 for(const t of teachers){
  const yawBin=Math.floor(t.yaw/(Math.PI/4)+1e-6),poseBin=Math.min(2,Math.floor(t.frame*3/Math.max(1,t.frames??1)));
  const key=[t.mapId,t.species,t.worldScale,t.pitch,t.clip,yawBin,poseBin].join(':');
  if(selected.has(key))continue;
  const border=t.samples.filter(s=>s.kind===1),inside=t.samples.filter(s=>s.kind!==1);
  const sub=(a,n)=>Array.from({length:Math.min(n,a.length)},(_,i)=>a[Math.floor((i+.5)*a.length/Math.min(n,a.length))]);
  const samples=[...sub(border,8),...sub(inside,16)];
  if(samples.length>=8)selected.set(key,{...t,samples});
 }
 return [...selected.values()];
}
export class FastRecognizer {
 constructor(matcher){this.full=matcher;this.coarse=new DQMatcher.Matcher(matcher.device);this.coarse.pipeline=matcher.pipeline;this.geometryCache=new Map();}
 prepare(bank){
  this.geometryCache.clear();this.bank=bank;
  this.full.prepare(bank.teachers);
  const subset=coarseTeachers(bank.teachers);
  this.coarse.prepare(subset);
  return {teachers:bank.teachers.length,coarseTeachers:subset.length};
 }
 geometry(contexts){
  const key=JSON.stringify(contexts.map(({p,camera,pitch})=>[p.record.key,p.player,p.coordinate.bounds,camera,pitch]));
  if(this.geometryCache.has(key))return {...this.geometryCache.get(key),cached:true};
  const coarse=[],index=new Map(),plans=[],byPixel=new Map(),summaries=[];
  const grid=3;
  for(const c of contexts){
   const {p,camera,id,pitch}=c,extent=this.bank.extentByMap.get(p.record.mapId);
   if(!(extent>0))continue;
   let count=0;const nodeProjection=[];
   const add=(plan,meta)=>{
    if(!plan)return;
    const pi=plans.length,entry={plan,...meta,contextId:id,mapId:p.record.mapId,pitch};
    plans.push(entry);
    for(const a of DQGeometry.scanlineCells(plan,grid)){
     const cell={...a,mapId:entry.mapId,pitch},k=pixKey(cell);let ci=index.get(k);
     if(ci===undefined){ci=coarse.length;index.set(k,ci);coarse.push({...cell,planIds:[]});
      const pk=[cell.mapId,cell.pitch,cell.u,cell.v].join(':');
      if(!byPixel.has(pk))byPixel.set(pk,[]);byPixel.get(pk).push(ci);
     }
     coarse[ci].planIds.push(pi);count++;
    }
   };
   const byId=new Map();
   for(const n of p.graph.nodes){
    if(!byId.has(n.id))byId.set(n.id,[]);byId.get(n.id).push(n);
    const plan=DQGeometry.scanlinePlan(n.xyz,p.player,camera,p.coordinate.bounds,{extent});
    const coefficients=DQGeometry.coefficients(n.xyz,p.player,camera);
    nodeProjection.push({node:n.id,xyz:n.xyz,heightSource:n.heightSource??'path-node',coefficients,deltaDomain:[camera.yawMin,camera.yawMax],anchorRange:plan?{u:[plan.u0,plan.u1],v:[plan.v0,plan.v1]}:null,anchorMayBeVisible:!!plan});
    add(plan,{node:n.id,xyz:n.xyz,heightSource:n.heightSource??'path-node'});
   }
   // A moving actor can be anywhere on a graph edge. Keep its current
   // edge separately from the birth-node hypothesis, not a fake node ID.
   for(const [i,j] of p.graph.edges){
    const a=byId.get(i),b=byId.get(j);if(!a?.length||!b?.length)continue;
    const pa=a[0].xyz,pb=b[0].xyz;
    const heights=new Map();
    for(const n of [...a,...b])heights.set(Math.round(n.xyz[1]*4096),n.xyz[1]);
    for(const h of heights.values())add(DQGeometry.edgePlan(pa,pb,h,p.player,camera,p.coordinate.bounds,{extent}),{node:null,edge:[i,j],xyz:null,height:h,heightSource:'edge-height-hypothesis'});
   }
   summaries.push({id,mapId:p.record.mapId,mapName:p.record.name,encounterLocations:p.record.encounterLocations,reference:p.reference,player:p.player,playerBounds:p.coordinate.bounds,marker:p.marker,camera,nodeIds:[...new Set(p.graph.nodes.map(n=>n.id))],nodes:new Set(p.graph.nodes.map(n=>n.id)).size,nodeProjection,edges:p.graph.edges.length,cells:count,modelRadius:extent,floorUnsupported:p.floorUnsupported});
  }
  const res={coarse,plans,byPixel,summaries,grid,cached:false,regions:new Map()};
  if(this.geometryCache.size>=4)this.geometryCache.delete(this.geometryCache.keys().next().value);
  this.geometryCache.set(key,res);return res;
 }
 async match(frame,contexts,prepared=null){
  const t0=performance.now(),g=prepared??this.geometry(contexts),projectMs=performance.now()-t0;
  const first=await this.coarse.match(frame,g.coarse,{threshold:.64,capacity:100000,coarse:true});
  if(first.overflow)return{overflow:true,stage:'coarse',summaries:g.summaries};
  const peaks=new Map(),selected=[];
  // Keep separated peaks per species; do not equate a missing coarse match
  // with absence. Twelve natural slots, plus room for forced observations.
  for(const hit of first.hits){
   const k=groupKey(hit),list=peaks.get(k)??[];
   if(!peaks.has(k))peaks.set(k,list);
   if(list.length>=16||list.some(p=>Math.abs(p.u-hit.u)<=7&&Math.abs(p.v-hit.v)<=7))continue;
   if(list.length&&hit.score<list[0].score-.20)continue;
   list.push(hit);selected.push(hit);
  }
  const t1=performance.now(),fine=[],index=new Map();
  const regionCells=h=>{
   const key=[h.mapId,h.pitch,h.u,h.v].join(':');if(g.regions.has(key))return g.regions.get(key);
   const candidates=new Set(),cells=new Map(),region={x0:h.u-3,x1:h.u+3,y0:h.v-3,y1:h.v+3};
   for(let y=h.v-3;y<=h.v+3;y+=3)for(let x=h.u-3;x<=h.u+3;x+=3)
    for(const ci of g.byPixel.get([h.mapId,h.pitch,x,y].join(':'))??[])for(const pi of g.coarse[ci].planIds)candidates.add(pi);
   for(const pi of candidates){
    const entry=g.plans[pi];
    for(const a of DQGeometry.scanlineCells(entry.plan,1,region)){
     if(!DQGeometry.resolveCell(entry.plan,a.u,a.v).length)continue;
     const cell={...a,mapId:entry.mapId,pitch:entry.pitch},k=pixKey(cell);let item=cells.get(k);
     if(!item){item={...cell,planIds:[]};cells.set(k,item);}item.planIds.push(pi);
    }
   }
   const result=[...cells.values()];g.regions.set(key,result);return result;
  };
  for(const h of selected){
   const group=groupKey(h);
   for(const cell of regionCells(h)){
    const k=group+':'+pixKey(cell);let item=index.get(k);
    if(!item){item={...cell,groupKey:group,planIds:new Set(cell.planIds)};index.set(k,item);fine.push(item);}
    else for(const pi of cell.planIds)item.planIds.add(pi);
   }
  }
  fine.sort((a,b)=>a.groupKey.localeCompare(b.groupKey));
  const refineMs=performance.now()-t1;
  const second=await this.full.match(frame,fine,{threshold:.82,capacity:100000});
  if(second.overflow)return{overflow:true,stage:'fine',summaries:g.summaries};
  const t2=performance.now(),hits=[];
  for(const h of second.hits)for(const pi of fine[h.cell].planIds){
   const p=g.plans[pi];
   for(const [lo,hi] of DQGeometry.resolveCell(p.plan,h.u,h.v)){
    const {plan, ...meta}=p,{planIds,...match}=h;
    hits.push({...match,...meta,lo,hi,support:DQGeometry.cellSupport(p.plan,h.u,h.v),markerInterval:true});
   }
  }
  const resolveMs=performance.now()-t2;
  return {hits,summaries:structuredClone(g.summaries),coarseCells:g.coarse.length,fineCells:fine.length,coarseTeachers:this.coarse.bank.length,coarseHits:first.hits.length,peaks:selected.length,pairs:first.pairs+second.pairs,coarsePairs:first.pairs,finePairs:second.pairs,projectMs,refineMs,resolveMs,coarseMs:first.elapsedMs,fineMs:second.elapsedMs,geometryCached:g.cached,approximateCoarse:true};
 }
}
