// Ordinary straight motion hypothesis, not a full native state simulator.
// Graph edges use horizontal distance; collision, turning, chase, flee and
// unknown tick phase remain separate unresolved modes.
export const SPEED_FX=[0,0x09a,0x0e6,0x1c2];
export function edgeObservation(h,box){
 if(!box||!h.edge||h.support?.points?.length!==2)return null;
 const [a,b]=h.support.points,[from,to]=h.edge;
 const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz);
 if(!(length>1e-8))return null;
 let lo=0,hi=1;
 for(const [axis,x,d] of [['x',a[0],dx],['z',a[2],dz]]){
  const p=box[axis];
  if(Math.abs(d)<1e-8){if(x<p.min-1e-6||x>p.max+1e-6)return null;continue;}
  const u=(p.min-x)/d,v=(p.max-x)/d;
  lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));
 }
 if(lo>hi+1e-8)return null;
 // Canonicalize the undirected geometric edge before choosing direction.
 return from<=to?{edge:[from,to],length,lo:lo*length,hi:hi*length}:{edge:[to,from],length,lo:(1-hi)*length,hi:(1-lo)*length};
}
export function seedMotion(edges){
 const out=[];
 for(const e of edges)for(const direction of [-1,1])for(const speedFx of SPEED_FX){
  if(speedFx===0&&direction===-1)continue;
  out.push({...e,direction,speedFx,observations:1,targetNode:speedFx?e.edge[direction===1?1:0]:null});
 }
 return out;
}
const sameEdge=(a,b)=>a.edge[0]===b.edge[0]&&a.edge[1]===b.edge[1]&&Math.abs(a.length-b.length)<1e-5;
export function continueMotion(previous,edges,dt){
 if(!(dt>0&&dt<=1))return [];
 const out=[];
 for(const p of previous??[])for(const e of edges){
  if(!sameEdge(p,e))continue;
  const v=p.direction*p.speedFx/4096;
  const a=v*Math.max(0,60*dt-1),b=v*(60*dt+1);
  const lo=Math.max(e.lo,p.lo+Math.min(a,b)-.02),hi=Math.min(e.hi,p.hi+Math.max(a,b)+.02);
  if(lo>hi+1e-8)continue;
  out.push({...p,lo,hi,observations:p.observations+1});
 }
 // Merge only overlapping intervals of identical direction/speed/length;
 // do not take an envelope over disconnected possible progress.
 out.sort((a,b)=>a.edge[0]-b.edge[0]||a.edge[1]-b.edge[1]||a.direction-b.direction||a.speedFx-b.speedFx||a.length-b.length||b.observations-a.observations||a.lo-b.lo);
 const merged=[];
 for(const p of out){const q=merged.at(-1);if(q&&sameEdge(p,q)&&p.direction===q.direction&&p.speedFx===q.speedFx&&p.observations===q.observations&&p.lo<=q.hi+1e-8){q.hi=Math.max(q.hi,p.hi);q.observations=Math.min(q.observations,p.observations);}else merged.push({...p});}
 return merged;
}
// Maximum weight one-to-one assignment for a preferred scene. Alternatives
// remain in the observation graph. No unmatched row is evidence of absence.
export function preferredAssignment(rows){
 const tracks=[...new Set(rows.flatMap(r=>r.predecessors.filter(p=>p.preferred).map(p=>p.trackId)))];
 if(tracks.length>12){ // explicit bounded fallback, still injective
  const assigned=new Map(),used=new Set(),links=rows.flatMap(r=>r.predecessors.filter(p=>p.preferred).map(p=>({r,p}))).sort((a,b)=>b.p.weight-a.p.weight);
  for(const {r,p} of links)if(p.weight>0&&!assigned.has(r.id)&&!used.has(p.trackId)){assigned.set(r.id,p);used.add(p.trackId);}
  return {assigned,truncated:true};
 }
 let dp=new Map([[0,{weight:0,links:[]}]]);
 for(const r of rows){const next=new Map(dp);
  for(const [mask,s] of dp)for(const p of r.predecessors){if(!p.preferred||p.weight<=0)continue;const bit=1<<tracks.indexOf(p.trackId);if(mask&bit)continue;const k=mask|bit,weight=s.weight+p.weight;if(weight>(next.get(k)?.weight??-Infinity))next.set(k,{weight,links:[...s.links,[r.id,p]]});}
  dp=next;
 }
 const best=[...dp.values()].reduce((a,b)=>b.weight>a.weight?b:a);
 return {assigned:new Map(best.links),truncated:false};
}
