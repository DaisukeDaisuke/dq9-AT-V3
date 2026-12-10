// JPN source: func_020339c8 -> func_02028524 (hero flags 0x1200).
// Internal index is not the ROM ID. Graph array order is the tie-break.
import {forward,planNode,cellIntervals} from './node-lab-geometry.mjs';
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
export function heroNode(nodes,p){
 const q=p.map(Math.floor);let index=-1,best=Infinity;
 for(let i=0;i<nodes.length;i++){const d=nodes[i].xyz.reduce((s,x,j)=>s+Math.abs(x-q[j]),0);if(d<best){best=d;index=i;}}
 return index<0?null:{index,id:nodes[index].id,distance:best};
}
export function heroCandidates(nodes,p,bounds){
 const m=new Map(),clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
 for(let x=Math.floor(bounds.x.min);x<=Math.floor(bounds.x.max);x++)for(let z=Math.floor(bounds.z.min);z<=Math.floor(bounds.z.max);z++){
  const q=[clamp(p[0],Math.max(x,bounds.x.min),Math.min(x+1-1/4096,bounds.x.max)),p[1],clamp(p[2],Math.max(z,bounds.z.min),Math.min(z+1-1/4096,bounds.z.max))];
  const n=heroNode(nodes,[x,p[1],z]);if(!n)continue;
  const old=m.get(n.index);if(!old||dist(q,p)<dist(old.representative,p))m.set(n.index,{...n,representative:q});
 }
 return [...m.values()].sort((a,b)=>a.index-b.index);
}
// Source spawn geometry only, before occupancy, heading, flags, proximity,
// ground and visibility predicates. Floating point approximation to fx12.
export function spawnPoint(p,a,n){
 if(a===n||dist(p,n)<=10)return n.slice();
 const e=a.map((x,i)=>x-n[i]),ll=e.reduce((s,x)=>s+x*x,0);
 if(!ll)return n.slice();
 const t=Math.max(0,Math.min(1,e.reduce((s,x,i)=>s+(p[i]-n[i])*x,0)/ll));
 const q=n.map((x,i)=>x+t*e[i]),d=dist(p,q);
 if(d>=10)return null;
 const r=Math.sqrt(Math.max(0,100-d*d)),l=dist(n,q);
 return d>0&&r>5&&l>0?q.map((x,i)=>x+(n[i]-x)*Math.min(1,r/l)):n.slice();
}
export function birthCandidates(graph,p,anchors,floor){
 const nodes=graph.nodes,byId=new Map(nodes.map((n,index)=>[n.id,{...n,index}])),out=[];
 for(const a of anchors){
  const origin=nodes[a.index];if(!origin)continue;
  const ns=new Set(graph.edges.flatMap(([i,j])=>i===a.id?[j]:j===a.id?[i]:[]));
  if(ns.size&&dist(a.representative,origin.xyz)>5)ns.add(a.id);
  for(const id of ns){
   const n=byId.get(id);if(!n)continue;
   const raw=spawnPoint(a.representative,origin.xyz,n.xyz);if(!raw)continue;
   const heights=floor(raw[0],raw[2]);
   for(const y of heights)out.push({id,index:n.index,anchorId:a.id,anchorIndex:a.index,romXYZ:n.xyz,xyz:[raw[0],y,raw[2]],rawXYZ:raw,kind:'birth-position-hypothesis'});
   if(!heights.length)out.push({id,index:n.index,anchorId:a.id,anchorIndex:a.index,romXYZ:n.xyz,xyz:null,rawXYZ:raw,kind:'ground-unresolved'});
  }
 }
 return out;
}
// No blanket yaw restriction across maps. This one observed ROM map's
// ordinary camera is conditional on the source input gate and settled state.
export function cameraHypothesis(c,mapId){
 if(c.yawMin===c.yawMax)return {...c,yawStatus:'source-fixed'};
 if(mapId===20001&&c.mapAllowsShoulderInput===false&&c.source==='source ordinary follow camera, continuous yaw')
  return {...c,yawMin:0,yawMax:0,yawStatus:'Wolllo ordinary settled hypothesis; v7 observed yaw=0; entry transition not certified'};
 return {...c,yawStatus:'unknown; no invented screen point'};
}
export function followTarget(p,time,history,mapId){
 const delay=3/60,target=time-delay;
 const candidates=history.filter(x=>x.mapId===mapId&&Math.abs(x.player[1]-p[1])<.5&&x.time<time&&time-x.time<=.4);
 const prev=candidates.at(-1);
 if(!prev)return {player:p.slice(),status:'no-history; current marker estimate',delay};
 const t=Math.max(0,Math.min(1,(target-prev.time)/(time-prev.time)));
 return {player:prev.player.map((x,i)=>i===1?p[i]:x+(p[i]-x)*t),status:'interpolated 3-native-frame XZ delay hypothesis (not exact video frame)',delay};
}
export function pointProjection(xyz,player,c){
 if(!xyz)return {status:'ground-unresolved',screen:null};
 if(c.yawMin!==c.yawMax)return {status:'yaw-unresolved',screen:null};
 const q=forward(xyz,player,c,c.yawMin);
 return {status:q.depth<c.near||q.depth>c.far?'outside-depth':q.u<0||q.u>=c.width||q.v<0||q.v>=c.height?'outside-screen':'point-in-frame',screen:q};
}
export function nodeLookup(points,u,v,player,c){
 return points.flatMap(n=>{if(!n.xyz)return [];const b={x:{min:player[0],max:player[0]},z:{min:player[2],max:player[2]}},p=planNode(n,player,b,c),iv=cellIntervals(p,u,v);return iv.length?[{id:n.id,index:n.index,kind:n.kind,anchorId:n.anchorId,yawIntervals:iv}]:[];});
}

