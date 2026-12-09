// Experimental layered association graph. Keep observations and their
// alternate associations, not a Cartesian product of independently spawned
// tracks. World boxes are derived from the same continuous yaw hypotheses.
function range(a,b,lo,hi){
 const at=t=>a*Math.cos(t)+b*Math.sin(t),q=[at(lo),at(hi)],base=Math.atan2(b,a);
 for(let k=Math.ceil((lo-base)/Math.PI);k<=(hi-base)/Math.PI;k++)q.push(at(base+k*Math.PI));
 return {min:Math.min(...q),max:Math.max(...q)};
}
export function worldBox(h,c){
 const k=c.camera,p=c.playerBounds;
 if(!p||!k||!(h.scale>0)||!Number.isFinite(h.lo)||!Number.isFinite(h.hi))return null;
 const d=k.fy/h.scale,sp=Math.sin(k.pitch),cp=Math.cos(k.pitch),qx=(h.u-k.cx)*d/k.fx,up=(k.cy-h.v)*d/k.fy,qz=cp*(k.distance-d)-sp*up;
 // Include pixel rounding and local depth variation at the inferred height.
 const hrel=sp*(k.distance-d)+cp*up,num=k.fy*(k.distance*Math.tan(k.pitch)-hrel/cp),den=h.v-k.cy+k.fy*Math.tan(k.pitch);
 const dd=Math.max(Math.abs(num/(den-.5)-d),Math.abs(num/(den+.5)-d));
 if(!Number.isFinite(dd))return null;
 const pad=Math.hypot((Math.abs(h.u-k.cx)+.5)*dd/k.fx+.5*d/k.fx,dd/Math.abs(cp))+1e-6;
 const x=range(qx,qz,h.lo,h.hi),z=range(qz,-qx,h.lo,h.hi);
 return {x:{min:x.min+p.x.min+(k.targetX??0)-pad,max:x.max+p.x.max+(k.targetX??0)+pad},z:{min:z.min+p.z.min+(k.targetZ??0)-pad,max:z.max+p.z.max+(k.targetZ??0)+pad}};
}
const distance=(a,b)=>Math.hypot(...['x','z'].map(k=>Math.max(0,a[k].min-b[k].max,b[k].min-a[k].max)));
const union=(a,b)=>!a?b:!b?a:Object.fromEntries(['x','z'].map(k=>[k,{min:Math.min(a[k].min,b[k].min),max:Math.max(a[k].max,b[k].max)}]));
const score=h=>h.method==='silhouette'?Math.min(1,(h.contrastEvidence??0)/32):Math.max(0,h.score-.82);
export function extractObservations(frame){
 const out=[];
 for(const c of frame.contexts??[])for(const [gi,g] of (c.groups??[]).entries()){
  const hs=new Map();
  for(const h of g.hypotheses??[]){const b=worldBox(h,c),a=hs.get(h.species);
   if(!a)hs.set(h.species,{species:h.species,best:h,world:b,score:score(h),nodes:new Set(h.node!=null?[h.node]:h.edge??[]),sceneIds:new Set(h.sceneIds??g.sceneIds??[])});
   else{for(const i of h.sceneIds??g.sceneIds??[])a.sceneIds.add(i);a.world=union(a.world,b);for(const n of h.node!=null?[h.node]:h.edge??[])a.nodes.add(n);if(score(h)>a.score){a.score=score(h);a.best=h;}}
  }
  for(const a of hs.values())out.push({...a,nodes:[...a.nodes],sceneIds:[...a.sceneIds],mapId:c.mapId,groupId:c.id+':'+g.groupId,u:a.best.u,v:a.best.v,scale:a.best.scale});
 }
 // Keep alternative image interpretations, not one track for every hypothesis.
 out.sort((a,b)=>b.score-a.score);return out;
}
export class AssociationGraph{
 constructor({window=12,maxGap=1.0,speedHint=0x1c2/4096*60}={}){this.frames=[];this.window=window;this.maxGap=maxGap;this.speedHint=speedHint;this.next=1;this.epoch=null;}
 update(frame){
  if(this.epoch!==frame.mapEpoch){this.frames=[];this.epoch=frame.mapEpoch;}
  const t=frame.time??frame.timestamp,prev=this.frames.filter(f=>t>f.time&&t-f.time<=this.maxGap),rows=extractObservations(frame);
  for(const r of rows){
   r.id=this.next++;r.predecessors=[];let best=null;
   for(const f of prev)for(const p of f.rows){
    if(p.mapId!==r.mapId||p.species!==r.species)continue;
    const dt=t-f.time,d=r.world&&p.world?distance(r.world,p.world):null;
    // Speed is a soft prior: native mode, collision, scripts and missed
    // frames can violate the ordinary speed assumption.
    const excess=d==null?0:Math.max(0,d-this.speedHint*dt);
    const shared=r.nodes.some(n=>p.nodes.includes(n));
    const screen=Math.hypot(r.u-p.u,r.v-p.v);
    const cost=(d==null?.25:Math.min(3,excess)*.3)+Math.min(2,screen/(25+100*dt))*.10+(shared?0:.15)+(dt>.26?.12:0);
    if(cost>.75)continue;
    const weight=Math.max(0,p.pathScore*.72+r.score-cost);
    r.predecessors.push({id:p.id,dt,distanceLowerBound:d,cost,weight});
    if(!best||weight>best.weight)best={id:p.id,weight,length:p.length+1};
   }
   r.predecessors.sort((a,b)=>b.weight-a.weight);
   r.pathScore=best?.weight??r.score;r.length=best?.length??1;r.preferredPredecessor=best?.id??null;r.preferredTrackId=best?prev.flatMap(f=>f.rows).find(p=>p.id===best.id)?.preferredTrackId??r.id:r.id;
   // No one-to-one certainty: the same previous observation may have
   // competing successors, and a new spawn remains an alternative.
   r.newIndividualPossible=true;
  }
  const value={time:t,rows};this.frames.push(value);if(this.frames.length>this.window)this.frames.shift();
  return {time:t,rows,retainedObservations:this.frames.reduce((a,f)=>a+f.rows.length,0),links:rows.reduce((a,r)=>a+r.predecessors.length,0),occupiedCertain:[],identityConfirmed:false};
 }
}

/** State is an observation graph, not a population count. Raw frame
 * hypotheses and all candidate predecessor IDs remain available for export. */
export class ObservationState{
 constructor(){this.reset();}
 reset(){this.graph=new AssociationGraph();this.epoch=-1;this.lastTime=null;this.universe=new Map();this.maps=[];this.gaps=[];}
 gap(timestamp,reason){this.gaps.push({timestamp,reason});if(this.gaps.length>256)this.gaps.shift();}
 update(obs){
  if(this.epoch!==obs.mapEpoch){this.graph=new AssociationGraph();this.epoch=obs.mapEpoch;this.lastTime=null;this.universe.clear();this.maps=[];}
  if(this.lastTime!==null&&obs.timestamp<this.lastTime)throw Error('Out-of-order frame observation');
  this.lastTime=obs.timestamp;
  const contexts=obs.contexts??[],ids=[...new Set(contexts.map(c=>c.mapId))];
  if(ids.length)this.maps=ids;
  for(const c of contexts)this.universe.set(c.mapId,[...new Set([...(this.universe.get(c.mapId)??[]),...(c.nodeIds??[])])].sort((a,b)=>a-b));
  const assoc=this.graph.update(obs),groups=new Map();
  for(const r of assoc.rows){const k=r.mapId+':'+r.groupId;let g=groups.get(k);if(!g){g={mapId:r.mapId,groupId:r.groupId,visible:true,status:'observed-hypothesis',speciesCandidates:[],geometricNodeCandidates:[],alternatives:[],spawnNodeKnown:false,internalNodeKnown:false};groups.set(k,g);}
   g.speciesCandidates.push(r.species);g.geometricNodeCandidates.push(...r.nodes);
   g.alternatives.push({id:r.id,species:r.species,sceneIds:r.sceneIds,world:r.world,preferredTrackId:r.preferredTrackId,preferredPredecessor:r.preferredPredecessor,length:r.length,pathScore:r.pathScore,newIndividualPossible:true,predecessorIds:r.predecessors.map(p=>p.id),best:r.best});
   if(!g.best||r.score>g.rank){g.best=r.best;g.rank=r.score;g.u=r.u;g.v=r.v;}
  }
  const monsters=[...groups.values()].map(g=>({...g,speciesCandidates:[...new Set(g.speciesCandidates)],geometricNodeCandidates:[...new Set(g.geometricNodeCandidates)]}));
  // No claim of despawn on a missing detection. The bounded graph keeps
  // recent non-observed hypotheses and exported frames retain older ones.
  const predecessorSet=new Set(assoc.rows.flatMap(r=>r.predecessors.map(p=>p.id)));
  const retained=this.graph.frames.slice(0,-1).flatMap(f=>f.rows.filter(r=>!predecessorSet.has(r.id)).map(r=>({id:r.id,mapId:r.mapId,species:r.species,lastSeenAt:f.time,world:r.world,status:'unobserved-identity-unknown'})));
  const occupancyByMap=[...this.universe].map(([mapId,nodes])=>({mapId,occupiedCertain:[],occupiedPossible:nodes,freeCertain:[]}));
  return {...obs,mapId:ids.length===1?ids[0]:null,mapIdCandidates:ids.length?ids:this.maps,monsters,monstersAreHypotheses:true,association:{retainedObservations:assoc.retainedObservations,links:assoc.links,identityConfirmed:false,windowFrames:this.graph.window},retainedOffscreenObservations:retained,occupiedCertain:[],occupiedPossible:this.maps.length===1?this.universe.get(this.maps[0])??[]:[],freeCertain:[],occupancyByMap,occupancyBasis:'internal-state-not-observed',spawnEvents:[],observationComplete:false,gaps:this.gaps.slice()};
 }
}
