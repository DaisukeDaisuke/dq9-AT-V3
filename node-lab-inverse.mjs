// Ground-anchor inversion. Source: GetGroundHeight_02018fbc adds 0x199 fx12.
// A nearest-node estimate is not an internal occupancy proof.
export const GROUND_LIFT=0x199/4096;
const sub=(a,b)=>a.map((x,i)=>x-b[i]),dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const at=(a,b,t)=>a.map((x,i)=>x+b[i]*t);
export function cameraRay(u,v,p,c){
 if(c.yawMin!==c.yawMax)return null;
 const s=Math.sin(c.pitch),k=Math.cos(c.pitch),co=Math.cos(c.yawMin),si=Math.sin(c.yawMin),a=(u-c.cx)/c.fx,b=(c.cy-v)/c.fy;
 const world=(x,y,z)=>[x*co+z*si,y,z*co-x*si];
 const origin=world(0,c.distance*s,c.distance*k).map((x,i)=>x+p[i]+[c.targetX??0,c.targetHeight,c.targetZ??0][i]);
 return {origin,direction:world(a,-s+k*b,-k-s*b),near:c.near,far:c.far};
}
export function hitTriangle(ray,vertices){
 const [a,b,c]=vertices,e=sub(b,a),f=sub(c,a),h=cross(ray.direction,f),det=dot(e,h);
 if(Math.abs(det)<1e-10)return null;
 const q=sub(ray.origin,a),u=dot(q,h)/det;
 if(u< -1e-8||u>1+1e-8)return null;
 const r=cross(q,e),v=dot(ray.direction,r)/det;
 if(v< -1e-8||u+v>1+1e-8)return null;
 const t=dot(f,r)/det;
 return t>=ray.near&&t<=ray.far?{depth:t,xyz:at(ray.origin,ray.direction,t)}:null;
}
// Use the actual supported ROM COL2 triangles, not an assumed flat plane.
// The data source already excludes unsupported placement transforms.
export function floorTriangles(floors){
 const out=[];
 for(const ins of floors.instances){
  const scale=2**ins.col.shift/4096,origin=ins.positionFx.map(x=>x/4096);
  for(const rec of ins.col.records){
   if((rec.rawFlags&1)||rec.normalFx[1]<=0x800)continue;
   const vertices=rec.verticesQuantized.map(v=>v.map((x,i)=>x*scale+origin[i]+(i===1?GROUND_LIFT:0)));
   const lo=[0,1,2].map(i=>Math.min(...vertices.map(v=>v[i]))),hi=[0,1,2].map(i=>Math.max(...vertices.map(v=>v[i])));
   out.push({vertices,lo,hi});
  }
 }
 return out;
}
function intersectsBox(ray,t){
 let lo=ray.near,hi=ray.far;
 for(let i=0;i<3;i++){
  const x=ray.origin[i],d=ray.direction[i];
  if(Math.abs(d)<1e-12){if(x<t.lo[i]-1e-8||x>t.hi[i]+1e-8)return false;continue;}
  const a=(t.lo[i]-x)/d,b=(t.hi[i]-x)/d;
  lo=Math.max(lo,Math.min(a,b));hi=Math.min(hi,Math.max(a,b));if(lo>hi+1e-8)return false;
 }
 return true;
}
export function rayGroundHits(ray,triangles){
 const hits=[];
 for(const t of triangles){
  if(!intersectsBox(ray,t))continue;
  const hit=hitTriangle(ray,t.vertices);if(hit&&!hits.some(h=>Math.abs(h.depth-hit.depth)<1/4096))hits.push(hit);
 }
 return hits.sort((a,b)=>a.depth-b.depth);
}
export function rankNodes(nodes,xyz){
 return nodes.map((n,index)=>({id:n.id,index:n.index??index,xyz:n.xyz,distanceXZ:Math.hypot(xyz[0]-n.xyz[0],xyz[2]-n.xyz[2])})).sort((a,b)=>a.distanceXZ-b.distanceXZ||a.index-b.index);
}
// Exact distance to the closest pairwise XZ Voronoi boundary at this point.
// This measures sensitivity of nearest-node ranking, not the game's state.
export function boundaryMargin(nodes,xyz,best){
 let margin=Infinity;
 const a=best.xyz;
 for(const b of nodes){
  if(b.id===best.id)continue;
  const dx=b.xyz[0]-a[0],dz=b.xyz[2]-a[2],d=Math.hypot(dx,dz);
  if(d<1e-10){margin=0;continue;}
  margin=Math.min(margin,((b.xyz[0]-xyz[0])**2+(b.xyz[2]-xyz[2])**2-(a[0]-xyz[0])**2-(a[2]-xyz[2])**2)/(2*d));
 }
 return Math.max(0,margin);
}
export function inferGroundNode({u,v,player,camera,nodes,triangles,bounds,unsupported=0}){
 const ray=cameraRay(u,v,player,camera);
 if(!ray)return {status:'yaw-unresolved',pixel:[u,v],hits:[]};
 const hits=rayGroundHits(ray,triangles).map(h=>{
  const ranks=rankNodes(nodes,h.xyz),best=ranks[0],margin=best?boundaryMargin(nodes,h.xyz,best):null;
  return {...h,nearest:best??null,alternatives:ranks.slice(0,4),boundaryMarginXZ:margin};
 });
 // Probe the marker box and pixel extent; not a proof over the full interval.
 const offsets=bounds?[[bounds.x.min-bounds.center[0],bounds.z.min-bounds.center[2]],[bounds.x.min-bounds.center[0],bounds.z.max-bounds.center[2]],[bounds.x.max-bounds.center[0],bounds.z.min-bounds.center[2]],[bounds.x.max-bounds.center[0],bounds.z.max-bounds.center[2]]]:[];
 const sensitivity=new Set(hits.map(h=>h.nearest?.id).filter(x=>x!=null));let noHit=0,probes=0;const probeXYZ=[];
 for(const [dx,dz] of offsets)for(const [du,dv] of [[-.5,-.5],[-.5,.5],[.5,-.5],[.5,.5]]){
  probes++;const r=cameraRay(u+du,v+dv,[player[0]+dx,player[1],player[2]+dz],camera),hs=rayGroundHits(r,triangles);
  if(!hs.length)noHit++;
  for(const h of hs){probeXYZ.push(h.xyz);const n=rankNodes(nodes,h.xyz)[0];if(n)sensitivity.add(n.id);}
 }
 for(const h of hits)h.radiusXZ=probeXYZ.length&&noHit===0&&unsupported===0?Math.max(...probeXYZ.map(q=>Math.hypot(q[0]-h.xyz[0],q[2]-h.xyz[2]))):null;
 return {status:hits.length?'nearest-node-estimate':'ground-unresolved',pixel:[u,v],hits,probeNodeIds:[...sensitivity].sort((a,b)=>a-b),probes,noHit,unsupported,scope:'grounded foot anchor; conditional camera, marker and ROM collision; nearest XZ is an estimate, not internal actor index or occupancy'};
}

