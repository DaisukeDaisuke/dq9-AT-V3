// Directed motion evidence, not an internal-state oracle.
// func_02078e60 writes the selected neighbor index before movement;
// func_020771fc steers from current XYZ to the selected node (XZ).
// func_02076df4/02079040 also allow global reacquisition after other modes.
const radians=Math.PI/180,deg=180/Math.PI;
const angle=(ax,az,bx,bz)=>Math.abs(Math.atan2(ax*bz-az*bx,ax*bx+az*bz))*deg;
const uniq=a=>[...new Set(a)].sort((a,b)=>a-b);
const clamp=x=>Math.max(-1,Math.min(1,x));
const radius=x=>Number.isFinite(x)&&x>=0?x:null;
export function rankDirectedMotion(nodes,edges,priorIds,from,to){
 const ids=uniq(priorIds),byId=new Map(nodes.map(n=>[n.id,n]));
 const targets=new Map();
 for(const id of ids){
  if(!byId.has(id))continue;
  for(const target of uniq([id,...edges.flatMap(([a,b])=>a===id?[b]:b===id?[a]:[])])){
   if(!byId.has(target))continue;
   if(!targets.has(target))targets.set(target,[]);
   targets.get(target).push(id);
  }
 }
 const dx=to.xyz[0]-from.xyz[0],dz=to.xyz[2]-from.xyz[2],distanceXZ=Math.hypot(dx,dz);
 const r0=radius(from.radiusXZ),r1=radius(to.radiusXZ),errorXZ=r0===null||r1===null?null:r0+r1;
 const directionErrorDeg=errorXZ!==null&&distanceXZ>errorXZ&&distanceXZ>0?Math.asin(clamp(errorXZ/distanceXZ))*deg:null;
 const base={priorIds:ids,displacementXZ:[dx,dz],distanceXZ,errorXZ,directionErrorDeg,possibleAdjacentIds:[...targets.keys()].sort((a,b)=>a-b),freeMotionOrReacquire:true,scope:'conditional straight-walk ranking only; sampled position uncertainty; turning, chase, collision, hidden state and multiple transitions not excluded'};
 if(directionErrorDeg===null)return {...base,status:'direction-unresolved',ranks:[],conditionalBestIds:[],carryIds:ids};
 const ranks=[];
 for(const [id,fromIds] of targets){
  const n=byId.get(id),tx=n.xyz[0]-from.xyz[0],tz=n.xyz[2]-from.xyz[2],length=Math.hypot(tx,tz);
  // func_020771fc finishes directed walking within one world unit.
  // Do not use a zero-length vector as angular evidence.
  if(length+r0<1){ranks.push({id,fromIds,kind:'within-stop-radius',distanceToTarget:length,angleDeg:null,angleRange:null});continue;}
  if(length<=r0||length-r0<1){ranks.push({id,fromIds,kind:'target-direction-uncertain',distanceToTarget:length,angleDeg:null,angleRange:[0,180]});continue;}
  const a=angle(dx,dz,tx,tz),uncertainty=directionErrorDeg+Math.asin(clamp(r0/length))*deg;
  ranks.push({id,fromIds,kind:'directed-walk',distanceToTarget:length,angleDeg:a,angleRange:[Math.max(0,a-uncertainty),Math.min(180,a+uncertainty)],progressXZ:length-Math.hypot(n.xyz[0]-to.xyz[0],n.xyz[2]-to.xyz[2])});
 }
 ranks.sort((a,b)=>(a.angleDeg??Infinity)-(b.angleDeg??Infinity)||a.id-b.id);
 const directional=ranks.filter(r=>r.angleRange);
 const best=directional.filter(r=>r.kind==='directed-walk')[0];
 const possible=best?directional.filter(r=>r.angleRange[0]<=best.angleRange[1]+1e-8).map(r=>r.id):[];
 // Non-overlapping direction intervals can rank a conditional target, but
 // cannot prove that the actor is in this mode. An observed origin stays
 // separate from the latest directional hypothesis.
 const separated=best&&best.angleRange[1]<90&&possible.length===1;
 return {...base,status:separated?'direction-separated':best?'direction-ambiguous':'no-directed-target',ranks,conditionalBestIds:best?uniq(possible):[],carryIds:separated?[best.id]:ids};
}
export function latestTrackObservation(visit,time,tag,mapId){
 if(!tag)return null;
 for(const f of [...visit.frames].reverse()){
  if(f.time>=time)continue;
  for(const o of [...(f.manualObservations??[])].reverse()){
   if(o.trackTag!==tag)continue;
   const results=o.results.filter(r=>r.mapId===mapId&&r.hits.length);
   if(results.length)return {time:f.time,results};
  }
 }
 return null;
}
export function compareTrackMotion({nodes,edges,previous,current,originIds,time}){
 if(!previous)return {status:'first-observation',carryIds:originIds,comparisons:[],scope:'no movement evidence'};
 const prior=uniq(previous.results.flatMap(r=>r.motion?.carryIds??r.firstTrack?.originNodeIds??r.hits.map(h=>h.originHistory?.ranks[0]?.id).filter(x=>x!=null)));
 const seeds=prior.length?prior:originIds,comparisons=[];
 for(const old of previous.results)for(const a of old.hits)for(const b of current.hits){
  const m=rankDirectedMotion(nodes,edges,seeds,a,b);
  comparisons.push({...m,fromXYZ:a.xyz,toXYZ:b.xyz});
 }
 const best=uniq(comparisons.flatMap(m=>m.conditionalBestIds)),separated=comparisons.length>0&&comparisons.every(m=>m.status==='direction-separated')&&best.length===1;
 return {status:separated?'conditional-target-separated':comparisons.some(m=>m.status==='direction-unresolved')?'movement-unresolved':'target-ambiguous',previousTime:previous.time,intervalSeconds:time-previous.time,priorIds:seeds,conditionalBestIds:best,carryIds:separated?best:seeds,comparisons,scope:'same manually associated actor; one interval direct-walk assumption, not verified occupancy or exact change frame'};
}

