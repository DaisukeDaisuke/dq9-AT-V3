// Candidate provenance, not a spawn/occupancy assertion.
// Restrict to the observed map visit. Unknown frames are retained as gaps.
export function visitFrames(frames,mapId,time){
 const byTime=new Map();
 for(const f of frames)if(Number.isFinite(f.time)&&f.time<=time)byTime.set(f.time,f);
 const sorted=[...byTime.values()].sort((a,b)=>a.time-b.time);
 let start=0;
 for(let i=0;i<sorted.length;i++){
  const ids=new Set(sorted[i].contexts?.map(c=>c.mapId)??[]);
  if(ids.size&&!ids.has(mapId))start=i+1;
 }
 const visit=sorted.slice(start),known=visit.filter(f=>f.contexts?.some(c=>c.mapId===mapId));
 return {frames:visit,known,startTime:known[0]?.time??null,endTime:known.at(-1)?.time??null,gaps:visit.length-known.length,largestGap:known.length>1?Math.max(...known.slice(1).map((f,i)=>f.time-known[i].time)):null,scope:'observed visit only; preceding births and gaps not ruled out'};
}
export function rankBirthHistory(frames,mapId,time,xyz){
 const visit=visitFrames(frames,mapId,time),best=new Map();
 let samples=0;
 for(const f of visit.known)for(const c of f.contexts){
  if(c.mapId!==mapId)continue;
  for(const b of c.projection?.births??[]){
   if(!b.xyz||b.kind!=='birth-position-hypothesis')continue;
   samples++;
   const distanceXZ=Math.hypot(xyz[0]-b.xyz[0],xyz[2]-b.xyz[2]),old=best.get(b.id);
   if(!old||distanceXZ<old.distanceXZ)best.set(b.id,{id:b.id,index:b.index,anchorId:b.anchorId,birthTime:f.time,birthXYZ:b.xyz,distanceXZ,deltaY:Math.abs(xyz[1]-b.xyz[1])});
  }
 }
 const ranks=[...best.values()].sort((a,b)=>a.distanceXZ-b.distanceXZ||a.index-b.index);
 return {ranks,samples,frames:visit.known.length,startTime:visit.startTime,endTime:visit.endTime,gaps:visit.gaps,largestGap:visit.largestGap,scope:visit.scope+'; candidate origins, no actual birth time proof'};
}
export function firstTrackObservation(frames,mapId,time,tag){
 if(!tag)return null;
 const visit=visitFrames(frames,mapId,time);
 for(const f of visit.frames){
  if(f.time>=time)break;
  for(const o of f.manualObservations??[]){
   if(o.trackTag!==tag)continue;
   const rs=o.results.filter(r=>r.mapId===mapId),ids=new Set(rs.flatMap(r=>r.hits.map(h=>h.originHistory?.ranks[0]?.id).filter(x=>x!=null)));
   if(ids.size)return {time:f.time,tag,originNodeIds:[...ids].sort((a,b)=>a-b),scope:'same manually associated actor; birth-node hypothesis only; internal node transition not yet inferred'};
  }
 }
 return null;
}

