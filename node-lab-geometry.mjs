// Standalone static ROM-node projection. No image, monster, teacher or AT input.
// All yaw intervals are solved analytically; angles are never enumerated.
const EPS=1e-9,TAU=2*Math.PI;
const merge=rs=>{const out=[];for(const [l,r] of rs.sort((a,b)=>a[0]-b[0])){const p=out.at(-1);if(p&&l<=p[1]+EPS)p[1]=Math.max(p[1],r);else out.push([l,r]);}return out;};
const intersect=(a,b)=>merge(a.flatMap(([l,r])=>b.flatMap(([s,t])=>Math.max(l,s)<=Math.min(r,t)+EPS?[[Math.max(l,s),Math.max(Math.max(l,s),Math.min(r,t))]]:[])));
// Solve a*cos(delta)+b*sin(delta)>=k on continuous closed intervals.
function positive(a,b,k,domain){
 const R=Math.hypot(a,b);
 if(R<EPS)return k<=EPS?domain:[];
 if(k>R+EPS)return [];
 if(k<=-R)return domain;
 const p=Math.atan2(b,a),q=Math.acos(Math.min(1,Math.max(-1,k/R))),out=[];
 for(const [lo,hi] of domain)for(let i=Math.ceil((lo-p-q)/TAU-EPS);i<=Math.floor((hi-p+q)/TAU+EPS);i++){
  const l=Math.max(lo,p-q+i*TAU),r=Math.min(hi,p+q+i*TAU);if(l<=r+EPS)out.push([l,Math.max(l,r)]);
 }
 return merge(out);
}
function anyVertex(coeff,k,domain){return merge(coeff.flatMap(([a,b])=>positive(a,b,k,domain)));}
function both(coeff,min,max,domain){
 const a=anyVertex(coeff,min,domain);
 return a.length?intersect(a,anyVertex(coeff.map(([x,z])=>[-x,-z]),-max,a)):[];
}
const corners=(x0,x1,z0,z1)=>[[x0,z0],[x1,z0],[x1,z1],[x0,z1]];
const dist0=(a,b)=>a>0?a:b<0?-b:0;
const val=(a,t)=>a[0]+a[1]*Math.cos(t)+a[2]*Math.sin(t);
function extrema(a,b,c,lo,hi){
 const R=Math.hypot(a,b);if(R<EPS||Math.abs(c)>R+EPS)return [];
 const p=Math.atan2(b,a),q=Math.acos(Math.max(-1,Math.min(1,c/R))),out=[];
 for(const x of [p-q,p+q])for(let k=Math.ceil((lo-x)/TAU);k<=Math.floor((hi-x)/TAU);k++)out.push(x+k*TAU);
 return out;
}
function ratioRange(n,d,lo,hi){
 const [a,b,c]=n,[e,f,g]=d;
 const ts=[lo,hi,...extrema(c*e-a*g,a*f-b*e,b*g-c*f,lo,hi)],xs=ts.map(t=>val(n,t)/val(d,t));
 return [Math.min(...xs),Math.max(...xs)];
}
export function forward(node,player,c,delta){
 const x=node[0]-player[0]-(c.targetX??0),z=node[2]-player[2]-(c.targetZ??0),h=node[1]-player[1]-c.targetHeight;
 const qx=x*Math.cos(delta)-z*Math.sin(delta),qz=z*Math.cos(delta)+x*Math.sin(delta),d=c.distance-Math.sin(c.pitch)*h-Math.cos(c.pitch)*qz;
 return {u:c.cx+c.fx*qx/d,v:c.cy-c.fy*(Math.cos(c.pitch)*h-Math.sin(c.pitch)*qz)/d,scale:c.fy/d,depth:d};
}
export function planNode(node,player,bounds,c){
 const xyz=node.xyz??node;
 if(![...xyz,...player,bounds.x.min,bounds.x.max,bounds.z.min,bounds.z.max,c.width,c.height,c.cx,c.cy,c.fx,c.fy,c.pitch,c.distance,c.targetHeight,c.near,c.far,c.yawMin,c.yawMax].every(Number.isFinite)||bounds.x.min>bounds.x.max||bounds.z.min>bounds.z.max||c.near<=0||c.far<c.near||c.yawMax<c.yawMin||c.yawMax-c.yawMin>TAU+EPS||c.fx<=0||c.fy<=0)throw Error('Invalid node projection inputs');
 const h=xyz[1]-player[1]-c.targetHeight,sp=Math.sin(c.pitch),cp=Math.cos(c.pitch);
 const x0=xyz[0]-bounds.x.max-(c.targetX??0),x1=xyz[0]-bounds.x.min-(c.targetX??0),z0=xyz[2]-bounds.z.max-(c.targetZ??0),z1=xyz[2]-bounds.z.min-(c.targetZ??0);
 const B=corners(x0,x1,z0,z1),rmin=Math.hypot(dist0(x0,x1),dist0(z0,z1)),rmax=Math.max(...B.map(p=>Math.hypot(...p))),domain=[[c.yawMin,c.yawMax]];
 const mid=Math.atan2((x0+x1)/2,(z0+z1)/2),angles=B.map(([x,z])=>mid+Math.atan2(Math.sin(Math.atan2(x,z)-mid),Math.cos(Math.atan2(x,z)-mid)));
 const angular=rmin>EPS?[Math.min(...angles)-c.yawMax,Math.max(...angles)-c.yawMin]:null;
 const base={id:node.id??null,xyz,player,bounds,c,B,x0,x1,z0,z1,rmin,rmax,h,sp,cp,domain,angular,mid};
 // If the known-height plane contains the camera, inverse plane intersection
 // is singular. Report unresolved, not falsely outside or an invented depth.
 if(Math.abs(cp)<EPS)return {...base,status:'singular-pitch'};
 const num=c.fy*(c.distance*sp/cp-h/cp),offset=c.cy-c.fy*sp/cp;
 if(Math.abs(num)<EPS)return {...base,status:'singular-height'};
 let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity,depthMin=Infinity,depthMax=-Infinity;
 for(const [x,z] of B){
  const d=[c.distance-sp*h,-cp*z,-cp*x],qx=[0,x,-z],up=[cp*h,-sp*z,-sp*x];
  const dr=ratioRange(d,[1,0,0],...domain[0]);depthMin=Math.min(depthMin,dr[0]);depthMax=Math.max(depthMax,dr[1]);
  if(dr[0]<=0)continue;
  const u=d.map((v,i)=>c.cx*v+c.fx*qx[i]),v=d.map((v,i)=>c.cy*v-c.fy*up[i]);
  const ur=ratioRange(u,d,...domain[0]),vr=ratioRange(v,d,...domain[0]);
  u0=Math.min(u0,ur[0]);u1=Math.max(u1,ur[1]);v0=Math.min(v0,vr[0]);v1=Math.max(v1,vr[1]);
 }
 if(depthMax<c.near-EPS||depthMin>c.far+EPS)return {...base,status:'outside-depth'};
 if(depthMin<=0){u0=-.5;u1=c.width-.5;v0=-.5;v1=c.height-.5;}
 const depthRows=[offset+num/c.near,offset+num/c.far];
 v0=Math.max(v0,Math.min(...depthRows));v1=Math.min(v1,Math.max(...depthRows));
 const box={x0:Math.max(0,Math.ceil(u0-.5-EPS)),x1:Math.min(c.width-1,Math.floor(u1+.5+EPS)),y0:Math.max(0,Math.ceil(v0-.5-EPS)),y1:Math.min(c.height-1,Math.floor(v1+.5+EPS))};
 return {...base,num,offset,depthMin,depthMax,depthRows,box,status:box.x0>box.x1||box.y0>box.y1?'outside-screen':'candidate'};
}
function row(p,v){
 const {c,num,offset,depthRows}=p;
 const l=Math.max(v-.5,Math.min(...depthRows)),r=Math.min(v+.5,Math.max(...depthRows));if(l>r+EPS)return null;
 const d0=num/(l-offset),d1=num/(r-offset);
 if(!Number.isFinite(d0)||!Number.isFinite(d1)||d0<=0||d1<=0)return null;
 const z0=(c.distance-p.sp*p.h-d0)/p.cp,z1=(c.distance-p.sp*p.h-d1)/p.cp;
 const dmin=Math.min(d0,d1),dmax=Math.max(d0,d1),zmin=Math.min(z0,z1),zmax=Math.max(z0,z1),zabs=dist0(zmin,zmax);
 if(zabs>p.rmax+EPS)return null;
 const maxU=Math.sqrt(Math.max(0,p.rmax*p.rmax-zabs*zabs))*c.fx/dmin;
 return {d0,d1,z0,z1,dmin,dmax,zmin,zmax,x0:Math.max(p.box.x0,Math.ceil(c.cx-maxU-.5-EPS)),x1:Math.min(p.box.x1,Math.floor(c.cx+maxU+.5+EPS)),scaleRange:[c.fy/dmax,c.fy/dmin]};
}
// A direct witness is sufficient for raster existence, but never substitutes
// for the full interval when the caller asks which yaw values are feasible.
function centerWitness(p,u,v){
 const d=p.num/(v-p.offset);
 if(d<p.c.near||d>p.c.far||!Number.isFinite(d))return false;
 const x=(u-p.c.cx)*d/p.c.fx,z=(p.c.distance-p.sp*p.h-d)/p.cp;
 const r=Math.hypot(x,z);if(r<p.rmin-EPS||r>p.rmax+EPS)return false;
 const a=p.mid-Math.atan2(x,z),mid=(p.c.yawMin+p.c.yawMax)/2;
 const t=Math.max(p.c.yawMin,Math.min(p.c.yawMax,mid+Math.atan2(Math.sin(a-mid),Math.cos(a-mid))));
 const co=Math.cos(t),si=Math.sin(t),bx=x*co+z*si,bz=z*co-x*si;
 return bx>=p.x0-EPS&&bx<=p.x1+EPS&&bz>=p.z0-EPS&&bz<=p.z1+EPS;
}
// Inverse projection of a pixel square onto the known-height plane is a
// convex quadrilateral Q. A pixel is feasible iff R(delta)Q intersects B.
// Separating-axis theorem: use world rectangle normals and Q's edge normals.
// Each overlap inequality is a union of analytic trigonometric intervals.
export function cellIntervals(p,u,v,r=p.status==='candidate'?row(p,v):null){
 if(p.status!=='candidate'||!r||u<r.x0||u>r.x1||v<p.box.y0||v>p.box.y1)return [];
 const {c,B}=p,ql=(u-.5-c.cx)/c.fx,qr=(u+.5-c.cx)/c.fx;
 const Q=[[ql*r.d0,r.z0],[qr*r.d0,r.z0],[qr*r.d1,r.z1],[ql*r.d1,r.z1]];
 const x0=Math.min(...Q.map(q=>q[0])),x1=Math.max(...Q.map(q=>q[0]));
 if(Math.hypot(dist0(x0,x1),dist0(r.zmin,r.zmax))>p.rmax+EPS||Math.max(...Q.map(q=>Math.hypot(...q)))<p.rmin-EPS)return [];
 if(p.angular&&p.angular[1]-p.angular[0]<TAU&&Math.hypot(dist0(x0,x1),dist0(r.zmin,r.zmax))>EPS){
  const a=Math.atan2((x0+x1)/2,(r.zmin+r.zmax)/2),aa=corners(x0,x1,r.zmin,r.zmax).map(([x,z])=>a+Math.atan2(Math.sin(Math.atan2(x,z)-a),Math.cos(Math.atan2(x,z)-a)));
  const l=Math.min(...aa),h=Math.max(...aa),[s,t]=p.angular;
  if(Math.ceil((s-h-EPS)/TAU)>Math.floor((t-l+EPS)/TAU))return [];
 }
 let iv=both(Q,p.x0,p.x1,p.domain);if(!iv.length)return [];
 iv=both(Q.map(([x,z])=>[z,-x]),p.z0,p.z1,iv);if(!iv.length)return [];
 const normals=[];
 for(let i=0;i<4;i++){
  const a=Q[i],b=Q[(i+1)%4],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<EPS)continue;
  const n=[-dz/len,dx/len];if(normals.some(q=>Math.abs(q[0]*n[1]-q[1]*n[0])<EPS))continue;normals.push(n);
 }
 for(const [nx,nz] of normals){
  const values=Q.map(([x,z])=>nx*x+nz*z),coeff=B.map(([x,z])=>[nx*x+nz*z,-nx*z+nz*x]);
  iv=both(coeff,Math.min(...values),Math.max(...values),iv);if(!iv.length)break;
 }
 return iv;
}
export function projectNodesReference(nodes,player,bounds,c){
 const results=[],start=performance.now();let total=0;
 for(const n of nodes){
  const p=planNode(n,player,bounds,c),rows=[];let cells=0;
  if(p.status==='candidate')for(let v=p.box.y0;v<=p.box.y1;v++){
   const r=row(p,v);if(!r)continue;const spans=[];let l=null;
   for(let u=r.x0;u<=r.x1;u++){
    const ok=centerWitness(p,u,v)||cellIntervals(p,u,v,r).length>0;
    if(ok){cells++;if(l===null)l=u;}else if(l!==null){spans.push([l,u-1]);l=null;}
   }
   if(l!==null)spans.push([l,r.x1]);
   if(spans.length)rows.push({v,spans,scaleRange:r.scaleRange});
  }
  total+=cells;results.push({id:n.id,xyz:p.xyz,radiusRange:[p.rmin,p.rmax],height:p.h+c.targetHeight,status:cells?'possible-in-frame':p.status==='candidate'?'outside-screen':p.status,rows,cells});
 }
 return {nodes:results,possible:results.filter(n=>n.cells).length,totalCells:total,elapsedMs:performance.now()-start,scope:'static ROM node anchors only; continuous yaw and marker XZ box; conditional camera and height; no occupancy or occlusion claim'};
}
export function candidatesAt(nodes,player,bounds,c,u,v){
 return nodes.flatMap(n=>{const p=planNode(n,player,bounds,c);if(p.status!=='candidate')return [];const r=row(p,v),iv=cellIntervals(p,u,v,r);return iv.length?[{id:n.id,xyz:p.xyz,yawIntervals:iv,scaleRange:r.scaleRange}]:[];});
}
// Boundary of a rectangle continuously rotated around the origin:
// end-angle edges, vertex arcs, and arcs of perpendicular feet on edges.
// At an interior angle, an interior edge point can be on the sweep
// boundary only if the instantaneous rotation is tangent to that edge.
// All these curves are themselves in the swept set. Extra interior
// curves are harmless; they only partition the scanline more finely.
function sweepBoundary(p){
 const arcs=p.B.slice(),segments=[];
 for(let i=0;i<4;i++){
  const a=p.B[i],b=p.B[(i+1)%4],dx=b[0]-a[0],dz=b[1]-a[1],len=dx*dx+dz*dz;
  if(len>EPS){const t=-(a[0]*dx+a[1]*dz)/len;if(t>0&&t<1)arcs.push([a[0]+t*dx,a[1]+t*dz]);}
  for(const t of p.domain[0]){
   const rot=([x,z])=>[x*Math.cos(t)-z*Math.sin(t),z*Math.cos(t)+x*Math.sin(t)];
   segments.push([rot(a),rot(b)]);
  }
 }
 return {arcs,segments};
}
function stripSpans(p,r,boundary){
 const c=p.c,D=c.distance-p.sp*p.h,project=(x,z)=>c.cx+c.fx*x/(D-p.cp*z),out=[];
 for(const [x,z] of boundary.arcs){
  let iv=positive(z,x,r.zmin,p.domain);if(!iv.length)continue;
  iv=positive(-z,-x,-r.zmax,iv);if(!iv.length)continue;
  const d=[D,-p.cp*z,-p.cp*x],u=[c.cx*D,c.cx*d[1]+c.fx*x,c.cx*d[2]-c.fx*z];
  for(const [lo,hi] of iv)out.push(ratioRange(u,d,lo,hi));
 }
 for(const [a,b] of boundary.segments){
  const dz=b[1]-a[1];let lo=0,hi=1;
  if(Math.abs(dz)<EPS){if(a[1]<r.zmin-EPS||a[1]>r.zmax+EPS)continue;}
  else {const t=(r.zmin-a[1])/dz,s=(r.zmax-a[1])/dz;lo=Math.max(0,Math.min(t,s));hi=Math.min(1,Math.max(t,s));if(lo>hi+EPS)continue;}
  const at=t=>project(a[0]+t*(b[0]-a[0]),a[1]+t*dz),u=at(lo),v=at(hi);
  out.push([Math.min(u,v),Math.max(u,v)]);
 }
 const min=-.5,max=c.width-.5,covered=merge(out.filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&b>=min&&a<=max).map(([a,b])=>[Math.max(min,a),Math.min(max,b)])),all=covered.slice();
 // No boundary projects into a gap. The inverse strip over that gap is
 // connected, so one interior point decides whether the whole gap is inside.
 const z=(r.zmin+r.zmax)/2,d=D-p.cp*z;
 function gap(a,b){
  if(b<=a+EPS)return;
  const x=((a+b)/2-c.cx)*d/c.fx;
  let iv=positive(x,z,p.x0,p.domain);iv=positive(-x,-z,-p.x1,iv);
  iv=positive(z,-x,p.z0,iv);iv=positive(-z,x,-p.z1,iv);
  if(iv.length)all.push([a,b]);
 }
 let left=min;for(const [a,b] of covered){gap(left,a);left=b;}gap(left,max);
 return merge(all).map(([a,b])=>[Math.max(0,Math.ceil(a-.5-EPS)),Math.min(c.width-1,Math.floor(b+.5+EPS))]).filter(([a,b])=>a<=b).reduce((rs,[a,b])=>{const prev=rs.at(-1);if(prev&&a<=prev[1]+1)prev[1]=Math.max(prev[1],b);else rs.push([a,b]);return rs;},[]);
}
export function projectNodes(nodes,player,bounds,c){
 const start=performance.now(),results=[];let total=0;
 for(const n of nodes){
  const p=planNode(n,player,bounds,c),rows=[];let cells=0;
  if(p.status==='candidate'){
   const boundary=sweepBoundary(p);
   for(let v=p.box.y0;v<=p.box.y1;v++){
    const r=row(p,v);if(!r)continue;const spans=stripSpans(p,r,boundary);
    if(spans.length){cells+=spans.reduce((s,[a,b])=>s+b-a+1,0);rows.push({v,spans,scaleRange:r.scaleRange});}
   }
  }
  total+=cells;results.push({id:n.id,xyz:p.xyz,radiusRange:[p.rmin,p.rmax],height:p.h+c.targetHeight,status:cells?'possible-in-frame':p.status==='candidate'?'outside-screen':p.status,rows,cells});
 }
 return {nodes:results,possible:results.filter(n=>n.cells).length,totalCells:total,elapsedMs:performance.now()-start,scope:'static ROM node anchors only; continuous yaw and marker XZ box; conditional camera and height; no occupancy or occlusion claim'};
}

