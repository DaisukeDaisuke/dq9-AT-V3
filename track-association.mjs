import {edgeObservation,seedMotion,continueMotion,preferredAssignment} from './edge-motion.mjs';
import {feasible,intersectIntervals} from './scene-consensus.mjs';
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
 if(h.support&&Number.isFinite(h.support.qx)&&Number.isFinite(h.support.qz)&&Number.isFinite(h.support.margin)){
  const {qx,qz,margin,targetX,targetZ}=h.support,x=range(qx,qz,h.lo,h.hi),z=range(qz,-qx,h.lo,h.hi);
  return {x:{min:x.min+p.x.min+(targetX??0)-margin,max:x.max+p.x.max+(targetX??0)+margin},z:{min:z.min+p.z.min+(targetZ??0)-margin,max:z.max+p.z.max+(targetZ??0)+margin}};
 }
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
const score=h=>h.method==='silhouette'?Math.max(0,Math.min(1,((h.contrastEvidence??0)+(h.colorBonus??0))/32)):Math.max(0,h.score-.82);

// Temporal evidence changes a preference, never the set of geometrically
// feasible scenes. Every item must already have image evidence in the frame.
const vmax=0x1c2/4096*60;
function preferredRows(frames,t,side){
 const selected=new Map(),ordered=frames.filter(f=>side*(f.time-t)>1e-6&&Math.abs(f.time-t)<=1).sort((a,b)=>Math.abs(a.time-t)-Math.abs(b.time-t));
 for(const f of ordered)for(const r of f.rows)if(r.preferred&&!selected.has(r.preferredTrackId))selected.set(r.preferredTrackId,{row:r,time:f.time});
 return selected;
}
function sceneGeometry(h,c,s){
 const iv=intersectIntervals(s.intervals??[[h.lo,h.hi]],[[h.lo,h.hi]]);
 const boxes=iv.map(([lo,hi])=>worldBox({...h,lo,hi},c)).filter(Boolean);
 const world=boxes.reduce((a,b)=>union(a,b),null);
 return {world,edges:boxes.map(b=>edgeObservation(h,b)).filter(Boolean),nodes:h.node!=null?[h.node]:h.edge??[]};
}
function linkEvidence(h,g,c,p,dt,backward=false){
 if(p.mapId!==c.mapId||p.species!==h.species||!g.world||!(p.preferredWorld??p.world))return 0;
 const d=distance(g.world,p.preferredWorld??p.world);
 if(d>vmax*dt+.2)return 0;
 const pe=p.preferredEdges??p.edges??[],pn=p.preferredNodes??p.nodes;
 if(h.node!=null&&pn.includes(h.node)&&(p.preferredBest??p.best)?.node===h.node)return 1.6;
 const motion=backward?continueMotion(seedMotion(g.edges),pe,dt):continueMotion(p.motionStates,g.edges,dt);
 if(motion.length)return Math.min(2.2,1.1+.25*Math.max(...motion.map(m=>m.observations)));
 return g.nodes.some(n=>pn.includes(n))?.45:0;
}
export function rankTemporalScenes(frame,frames,{lookahead=false}={}){
 const time=frame.time??frame.timestamp,before=preferredRows(frames,time,-1),after=lookahead?preferredRows(frames,time,1):new Map(),out=[];
 for(const c of frame.contexts??[]){
  // The saturated player motion model is conditional: observed bounds win
  // when the prediction disagrees. A compatible prediction is a weak prior.
  const m=frame.motionEstimate,prior=m?.mapId===c.mapId&&m.comparison?.intersects?m.comparison.overlap:null;
  for(const scene of c.sceneHypotheses??[]){
   const items=scene.items??[],rows=[];
   for(const [i,h]of items.entries()){
    const g=sceneGeometry(h,c,scene),predecessors=[];
    for(const [trackId,b]of before){
     const f=linkEvidence(h,g,c,b.row,time-b.time);
     if(!f)continue;
     if(lookahead){
      const a=after.get(trackId);if(!a)continue;
      const back=linkEvidence(h,g,c,a.row,a.time-time,true);
      if(!back)continue;
      predecessors.push({id:b.row.id,trackId,preferred:true,weight:Math.min(3,f+back),futureId:a.row.id});
     }else predecessors.push({id:b.row.id,trackId,preferred:true,weight:f});
    }
    rows.push({id:i,predecessors});
   }
   const a=preferredAssignment(rows),links=[...a.assigned].map(([item,p])=>({groupId:items[item].groupId,species:items[item].species,...p}));
   const bonus=links.reduce((n,p)=>n+p.weight,0);
   let playerPriorIntervals=null;
   if(prior&&items.length&&c.playerBounds&&scene.intervals?.length&&items.every(h=>h.support)){
    const b=Object.fromEntries(['x','z'].map(k=>[k,{min:Math.max(c.playerBounds[k].min,prior[k].min),max:Math.min(c.playerBounds[k].max,prior[k].max)}]));
    if(b.x.min<=b.x.max&&b.z.min<=b.z.max)playerPriorIntervals=feasible(b,scene.intervals,items);
   }
   out.push({contextId:c.id,mapId:c.mapId,sceneId:scene.id,baseScore:scene.score,temporalScore:scene.score+bonus+(playerPriorIntervals?.length ? .5 : 0),links,playerPriorIntervals,assignmentTruncated:a.truncated,hardConstraint:false});
  }
 }
 return out.sort((a,b)=>b.temporalScore-a.temporalScore||b.baseScore-a.baseScore);
}
function chooseTemporal(frame,frames){
 const ranked=rankTemporalScenes(frame,frames);
 for(const c of frame.contexts??[]){
  const r=ranked.find(x=>x.contextId===c.id);if(!r)continue;
  c.baselinePreferredSceneId=c.preferredScene?.id??null;
  const scene=c.sceneHypotheses.find(s=>s.id===r.sceneId);
  c.preferredScene={...scene,temporalScore:r.temporalScore,temporalEvidence:r};
  c.commonDelta={...c.commonDelta,support:scene.items.length,intervals:scene.intervals,sceneId:scene.id};
 }
 return ranked[0]??null;
}
export function finalizeTemporal(frames,now,finalized,lag=.45,wallNow=performance.now()){
 const out=[];
 for(const f of frames){
  const frame=f.frame;if(!frame||frame.frameId==null||finalized.has(frame.frameId))continue;
  // Two 4fps samples tolerate timestamp jitter. Under backpressure prefer
  // available evidence over deliberately accumulating further delay.
  const deadline=Number.isFinite(frame.captureClock)&&wallNow-frame.captureClock>=900&&now-f.time>=.20;
  if(now-f.time<lag-1e-6&&!deadline)continue;
  finalized.add(frame.frameId);
  const ranked=rankTemporalScenes(frame,frames,{lookahead:true}),best=ranked[0],base=frame.contexts?.filter(c=>c.preferredScene).slice().sort((a,b)=>(b.preferredScene.temporalScore??b.preferredScene.score)-(a.preferredScene.temporalScore??a.preferredScene.score))[0];
  // A backward preference requires a real observation before and after the
  // target on a compatible track. No new item is inferred on a missed frame.
  const selected=best?.links.length?best:null;
  out.push({frameId:frame.frameId,time:f.time,lagSeconds:now-f.time,contextId:selected?.contextId??base?.id??null,sceneId:selected?.sceneId??base?.preferredScene?.id??null,baselineContextId:base?.id??null,baselineSceneId:base?.preferredScene?.id??null,revised:!!selected&&(selected.contextId!==base?.id||selected.sceneId!==base?.preferredScene?.id),bidirectionalLinks:selected?.links??[],kind:selected?'bidirectional-observed-scene-ranking':'insufficient-bidirectional-evidence',hardConstraint:false});
 }
 return out;
}

export function extractObservations(frame){
 const out=[],preferredContext=(frame.contexts??[]).filter(c=>c.preferredScene).slice().sort((a,b)=>(b.preferredScene.temporalScore??b.preferredScene.score)-(a.preferredScene.temporalScore??a.preferredScene.score))[0];
 for(const c of frame.contexts??[])for(const [gi,g] of (c.groups??[]).entries()){
  const hs=new Map();
  for(const h of g.hypotheses??[]){const b=worldBox(h,c),e=edgeObservation(h,b),a=hs.get(h.species),preferred=c===preferredContext&&(c.preferredScene?.items??[]).some(x=>x.groupId===g.groupId&&x.species===h.species)&&(!h.sceneIds||c.preferredScene.id==null||h.sceneIds.includes(c.preferredScene.id));
   if(!a)hs.set(h.species,{species:h.species,best:h,world:b,edges:e?[e]:[],preferred,preferredWorld:preferred?b:null,preferredBest:preferred?h:null,preferredEdges:preferred&&e?[e]:[],preferredNodes:preferred?(h.node!=null?[h.node]:h.edge??[]):[],score:score(h),nodes:new Set(h.node!=null?[h.node]:h.edge??[]),sceneIds:new Set(h.sceneIds??g.sceneIds??[])});
   else{if(e)a.edges.push(e);if(preferred){a.preferredWorld=union(a.preferredWorld,b);if(!a.preferredBest||score(h)>score(a.preferredBest))a.preferredBest=h;if(e)a.preferredEdges.push(e);a.preferredNodes.push(...(h.node!=null?[h.node]:h.edge??[]));}a.preferred||=preferred;for(const i of h.sceneIds??g.sceneIds??[])a.sceneIds.add(i);a.world=union(a.world,b);for(const n of h.node!=null?[h.node]:h.edge??[])a.nodes.add(n);if(score(h)>a.score){a.score=score(h);a.best=h;}}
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
   r.activeEdges=r.preferred?r.preferredEdges:r.edges;
   r.id=this.next++;r.predecessors=[];r.motionStates=seedMotion(r.activeEdges);let best=null;
   for(const f of prev)for(const p of f.rows){
    if(p.mapId!==r.mapId||p.species!==r.species)continue;
    const dt=t-f.time,rw=r.preferred?r.preferredWorld:r.world,pw=p.preferred?p.preferredWorld:p.world,d=rw&&pw?distance(rw,pw):null;
    // Speed is a soft prior: native mode, collision, scripts and missed
    // frames can violate the ordinary speed assumption.
    const excess=d==null?0:Math.max(0,d-this.speedHint*dt);
    const shared=(r.preferred?r.preferredNodes:r.nodes).some(n=>(p.preferred?p.preferredNodes:p.nodes).includes(n));
    const screen=Math.hypot(r.u-p.u,r.v-p.v);
    const cost=(d==null?.25:Math.min(3,excess)*.3)+Math.min(2,screen/(25+100*dt))*.10+(shared?0:.15)+(dt>.26?.12:0);
    if(cost>.75)continue;
    const motion=continueMotion(p.motionStates,r.activeEdges,dt),motionSupport=motion.reduce((n,m)=>Math.max(n,m.observations),0);
    const weight=Math.max(0,p.pathScore*.72+r.score-cost+Math.min(.22,Math.max(0,motionSupport-1)*.07));
    r.predecessors.push({id:p.id,trackId:p.preferredTrackId,preferred:!!p.preferred,dt,distanceLowerBound:d,cost,weight,motionSupport});
    if(!best||weight>best.weight)best={id:p.id,weight,length:p.length+1};
   }
   r.predecessors.sort((a,b)=>b.weight-a.weight);
   r.pathScore=best?.weight??r.score;r.length=best?.length??1;r.preferredPredecessor=best?.id??null;r.preferredTrackId=best?prev.flatMap(f=>f.rows).find(p=>p.id===best.id)?.preferredTrackId??r.id:r.id;
   r.newIndividualPossible=true;
  }
  // One-to-one preferred assignment across a jointly feasible scene; alternative
  // associations and unmatched/new individual hypotheses remain available.
  const previousById=new Map(prev.flatMap(f=>f.rows).map(r=>[r.id,r]));
  const assignment=preferredAssignment(rows.filter(r=>r.preferred));
  for(const r of rows){
   const link=r.preferred?assignment.assigned.get(r.id):r.predecessors[0];
   const p=link?previousById.get(link.id):null;
   r.preferredPredecessor=p?.id??null;r.preferredTrackId=p?.preferredTrackId??r.id;
   r.length=p?p.length+1:1;r.pathScore=link?.weight??r.score;
   const continued=p?continueMotion(p.motionStates,r.activeEdges,link.dt):[];
   const seeds=seedMotion(r.activeEdges),all=[...continued,...seeds].sort((a,b)=>b.observations-a.observations);
   const distinct=[...new Map(all.map(m=>[[m.edge,m.length,m.direction,m.speedFx,m.lo,m.hi,m.observations].join(':'),m])).values()];
   r.motionTruncated=distinct.length>96;r.motionStates=distinct.slice(0,96);
   const longest=Math.max(0,...continued.map(s=>s.observations));
   r.continuousMotion=continued.filter(s=>s.observations===longest&&longest>=3).map(s=>({...s,progress:[s.lo/s.length,s.hi/s.length],hardConstraint:false}));
   r.internalNodeCandidates=[...new Set([...r.nodes,...r.continuousMotion.map(s=>s.targetNode).filter(n=>n!=null)])];
   const targets=[...new Set(r.continuousMotion.map(s=>s.targetNode))];
   r.conditionalTargetNode=targets.length===1&&targets[0]!=null?targets[0]:null;
  }
  const value={time:t,rows,frame};this.frames.push(value);if(this.frames.length>this.window)this.frames.shift();
  return {time:t,rows,retainedObservations:this.frames.reduce((a,f)=>a+f.rows.length,0),links:rows.reduce((a,r)=>a+r.predecessors.length,0),assignmentTruncated:assignment.truncated,preferredAssignments:assignment.assigned.size,occupiedCertain:[],identityConfirmed:false};
 }
}

/** State is an observation graph, not a population count. Raw frame
 * hypotheses and all candidate predecessor IDs remain available for export. */
export class ObservationState{
 constructor(){this.reset();}
 reset(){this.graph=new AssociationGraph();this.epoch=-1;this.lastTime=null;this.universe=new Map();this.maps=[];this.gaps=[];this.finalized=new Set();}
 gap(timestamp,reason){this.gaps.push({timestamp,reason});if(this.gaps.length>256)this.gaps.shift();}
 update(obs){
  if(this.epoch!==obs.mapEpoch){this.graph=new AssociationGraph();this.epoch=obs.mapEpoch;this.lastTime=null;this.universe.clear();this.maps=[];this.finalized.clear();}
  if(this.lastTime!==null&&obs.timestamp<this.lastTime)throw Error('Out-of-order frame observation');
  this.lastTime=obs.timestamp;
  const contexts=obs.contexts??[],ids=[...new Set(contexts.map(c=>c.mapId))];
  if(ids.length)this.maps=ids;
  for(const c of contexts)this.universe.set(c.mapId,[...new Set([...(this.universe.get(c.mapId)??[]),...(c.nodeIds??[])])].sort((a,b)=>a-b));
  const temporalPreference=chooseTemporal(obs,this.graph.frames),assoc=this.graph.update(obs),groups=new Map();
  const finalizedObservations=finalizeTemporal(this.graph.frames,obs.time??obs.timestamp,this.finalized);
  for(const r of assoc.rows){const k=r.mapId+':'+r.groupId;let g=groups.get(k);if(!g){g={mapId:r.mapId,groupId:r.groupId,visible:true,status:'observed-hypothesis',speciesCandidates:[],geometricNodeCandidates:[],alternatives:[],spawnNodeKnown:false,internalNodeKnown:false};groups.set(k,g);}
   g.speciesCandidates.push(r.species);g.geometricNodeCandidates.push(...r.nodes);
   g.alternatives.push({id:r.id,species:r.species,sceneIds:r.sceneIds,world:r.world,edgeIntervals:r.edges,continuousMotion:r.continuousMotion,conditionalTargetNode:r.conditionalTargetNode,internalNodeCandidates:r.internalNodeCandidates,motionTruncated:r.motionTruncated,preferred:r.preferred,preferredTrackId:r.preferredTrackId,preferredPredecessor:r.preferredPredecessor,length:r.length,pathScore:r.pathScore,newIndividualPossible:true,predecessorIds:r.predecessors.map(p=>p.id),best:r.best});
   if(!g.best||(r.preferred&&!g.preferred)||r.preferred===!!g.preferred&&r.score>g.rank){g.best=r.preferredBest??r.best;g.rank=r.score;g.u=g.best.u;g.v=g.best.v;g.preferred=r.preferred;}
  }
  const monsters=[...groups.values()].map(g=>({...g,observedInternalNodeCandidates:[...new Set(g.alternatives.flatMap(a=>a.internalNodeCandidates??[]))],conditionalTargetNodes:[...new Set(g.alternatives.filter(a=>a.preferred&&a.conditionalTargetNode!=null).map(a=>a.conditionalTargetNode))],speciesCandidates:[...new Set(g.speciesCandidates)],geometricNodeCandidates:[...new Set(g.geometricNodeCandidates)]}));
  // No claim of despawn on a missing detection. The bounded graph keeps
  // recent non-observed hypotheses and exported frames retain older ones.
  const predecessorSet=new Set(assoc.rows.flatMap(r=>r.predecessors.map(p=>p.id)));
  const retained=this.graph.frames.slice(0,-1).flatMap(f=>f.rows.filter(r=>!predecessorSet.has(r.id)).map(r=>({id:r.id,mapId:r.mapId,species:r.species,lastSeenAt:f.time,world:r.world,status:'unobserved-identity-unknown'})));
  const occupancyByMap=[...this.universe].map(([mapId,nodes])=>({mapId,occupiedCertain:[],occupiedPossible:nodes,freeCertain:[]}));
  return {...obs,temporalPreference,finalizedObservations,mapId:ids.length===1?ids[0]:null,mapIdCandidates:ids.length?ids:this.maps,monsters,monstersAreHypotheses:true,association:{retainedObservations:assoc.retainedObservations,links:assoc.links,preferredAssignments:assoc.preferredAssignments,assignmentTruncated:assoc.assignmentTruncated,identityConfirmed:false,windowFrames:this.graph.window},retainedOffscreenObservations:retained,occupiedCertain:[],occupiedPossible:this.maps.length===1?this.universe.get(this.maps[0])??[]:[],freeCertain:[],occupancyByMap,observedInternalNodeCandidates:monsters.map(g=>({mapId:g.mapId,groupId:g.groupId,nodes:g.observedInternalNodeCandidates,conditionalTargetNodes:g.conditionalTargetNodes})),occupancyBasis:'internal-state-not-observed; edge targets conditional on ordinary straight motion',spawnEvents:[],observationComplete:false,gaps:this.gaps.slice()};
 }
}
