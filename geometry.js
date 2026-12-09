/* Continuous camera-yaw geometry. All angles are radians; coordinates are world XYZ. */
(function(g){
'use strict';
const TAU=2*Math.PI, EPS=1e-9;
const eval3=(a,t)=>a[0]+a[1]*Math.cos(t)+a[2]*Math.sin(t);
const mul=(a,s)=>a.map(x=>x*s),add=(a,b,s=1)=>a.map((x,i)=>x+s*b[i]);
function roots(a,b,c,lo,hi){
 const r=Math.hypot(a,b);if(r<EPS||Math.abs(c)>r+EPS)return [];
 const p=Math.atan2(b,a),q=Math.acos(Math.max(-1,Math.min(1,c/r))),out=[];
 for(const x of [p-q,p+q])for(let k=Math.ceil((lo-x)/TAU-EPS);k<=Math.floor((hi-x)/TAU+EPS);k++){
  const t=x+k*TAU;if(t>=lo-EPS&&t<=hi+EPS)out.push(Math.max(lo,Math.min(hi,t)));
 }
 return out;
}
function sorted(a){return a.sort((x,y)=>x-y).filter((x,i,b)=>i===0||x-b[i-1]>EPS);}
function cross(n,d,k,lo,hi){return roots(n[1]-k*d[1],n[2]-k*d[2],k*d[0]-n[0],lo,hi);}
function range(n,d,lo,hi){
 const [a,b,c]=n,[e,f,h]=d;
 // derivative numerator = (c*e-a*h)cos + (a*f-b*e)sin + c*f-b*h
 // roots() takes the right-hand side, not the constant term.
 const correct=[lo,hi,...roots(c*e-a*h,a*f-b*e,b*h-c*f,lo,hi)];
 const values=correct.map(t=>eval3(n,t)/eval3(d,t));
 return [Math.min(...values),Math.max(...values)];
}
function validate(c){
 for(const k of ['width','height','fx','fy','cx','cy','distance','pitch','targetHeight','near','far','yawMin','yawMax'])if(!Number.isFinite(c[k]))throw Error('Missing camera calibration: '+k);
 if(!(c.width>0&&c.height>0&&c.fx>0&&c.fy>0&&c.distance>0&&c.near>0&&c.far>c.near&&c.yawMax>=c.yawMin&&c.yawMax-c.yawMin<=TAU+EPS))throw Error('Invalid camera calibration');
}
function coefficients(node,player,c){
 validate(c);if(![...node,...player].every(Number.isFinite)||node.length!==3||player.length!==3)throw Error('XYZ required');
 const [qx,y,qz]=node.map((v,i)=>v-player[i]),x=qx-(c.targetX??0),z=qz-(c.targetZ??0),h=y-c.targetHeight,sp=Math.sin(c.pitch),cp=Math.cos(c.pitch);
 const depth=[c.distance-sp*h,-cp*z,-cp*x];
 const right=[0,x,-z],up=[cp*h,-sp*z,-sp*x];
 return {d:depth,u:add(mul(depth,c.cx),right,c.fx),v:add(mul(depth,c.cy),up,-c.fy),s:[c.fy,0,0]};
}
function project(k,t){const c=Math.cos(t),s=Math.sin(t),ev=a=>a[0]+a[1]*c+a[2]*s,depth=ev(k.d);return {u:ev(k.u)/depth,v:ev(k.v)/depth,scale:ev(k.s)/depth,depth};}
function build(node,player,c,{pixelStep=1,scalePixelStep=1,extent,maxCells=200000}={}){
 if(!(Number.isFinite(extent)&&extent>0&&pixelStep>0&&scalePixelStep>0&&Number.isSafeInteger(maxCells)&&maxCells>0))throw Error('Positive model extent and cell sizes required');
 const k=coefficients(node,player,c),lo=c.yawMin,hi=c.yawMax;
 // Conservatively include anchors outside the screen when their model sphere can intersect it.
 const mx=extent*Math.hypot(c.fx,Math.max(c.cx,c.width-c.cx));
 const my=extent*Math.hypot(c.fy,Math.max(c.cy,c.height-c.cy));
 const planes=[[k.d,c.near],[mul(k.d,-1),-c.far],[k.u,-mx],[add(mul(k.u,-1),k.d,c.width),-mx],[k.v,-my],[add(mul(k.v,-1),k.d,c.height),-my]];
 const visible=t=>planes.every(([a,b])=>eval3(a,t)>=b-EPS);
 const cuts=sorted([lo,hi,...planes.flatMap(([a,b])=>roots(a[1],a[2],b-a[0],lo,hi))]);
 const result=[];
 // Include all rational-trigonometric extrema as partition events once.
 // Every resulting subinterval is monotone in u,v,s and depth, so its
 // endpoints give exact ranges without solving four equations per cell.
 const extrema=(n,d)=>{const [a,b,c]=n,[e,f,h]=d;return roots(c*e-a*h,a*f-b*e,b*h-c*f,lo,hi);};
 const critical=sorted([...extrema(k.u,k.d),...extrema(k.v,k.d),...extrema(k.s,k.d),...extrema(k.d,[1,0,0])]);
 const bounds=(a,b)=>[Math.min(a,b),Math.max(a,b)];
 const append=(a,b,p0=project(k,a),p1=project(k,b))=>{
  const p=project(k,(a+b)/2),ur=bounds(p0.u,p1.u),vr=bounds(p0.v,p1.v),sr=bounds(p0.scale,p1.scale),dr=bounds(p0.depth,p1.depth);
  const depth=dr[0]-extent;
  const dx=depth<=c.near?Infinity:extent*(c.fx+Math.max(Math.abs(ur[0]-c.cx),Math.abs(ur[1]-c.cx)))/depth;
  const dy=depth<=c.near?Infinity:extent*(c.fy+Math.max(Math.abs(vr[0]-c.cy),Math.abs(vr[1]-c.cy)))/depth;
  const x=Math.max(0,Math.floor(ur[0]-dx)),y=Math.max(0,Math.floor(vr[0]-dy)),r=Math.min(c.width,Math.ceil(ur[1]+dx)),bott=Math.min(c.height,Math.ceil(vr[1]+dy));
  if(r>x&&bott>y){if(result.length>=maxCells)throw Error('ROI cell budget exceeded; frame not complete');result.push({...p,lo:a,hi:b,uRange:ur,vRange:vr,scaleRange:sr,roi:{x,y,w:r-x,h:bott-y}});}
 };
 for(let i=0;i+1<cuts.length;i++){
  const a=cuts[i],b=cuts[i+1];if(!visible((a+b)/2))continue;
  const events=[a,b,...critical.filter(t=>t>a+EPS&&t<b-EPS)];
  for(const [n,step] of [[k.u,pixelStep],[k.v,pixelStep],[mul(k.s,extent),scalePixelStep]]){
   const [mn,mx]=range(n,k.d,a,b);
   if((mx-mn)/step>maxCells)throw Error('ROI partition exceeds budget');
   for(let j=Math.ceil(mn/step);j*step<=mx+EPS;j++)events.push(...cross(n,k.d,j*step,a,b));
  }
  const ts=sorted(events);let p0=project(k,ts[0]);for(let j=1;j<ts.length;j++){const p1=project(k,ts[j]);append(ts[j-1],ts[j],p0,p1);p0=p1;}
 }
 // Isolated tangent and fixed-angle domains.
 for(const t of cuts)if(visible(t)&&!result.some(a=>a.lo-EPS<=t&&t<=a.hi+EPS))append(t,t);
 return result;
}

// Invert perspective at a known actor height. The scale is determined by
// the screen row, not searched. Unknown marker X/Z is a world-space rectangle.
// A pixel cell is admitted only if some continuous camera yaw intersects
// that rectangle (with a conservative half-pixel inverse-projection margin).
function inverseAnchors(node,player,c,bounds,{extent,pixelStep=1,maxCells=200000}={}){
 validate(c);
 const x0=bounds.x.min,x1=bounds.x.max,z0=bounds.z.min,z1=bounds.z.max;
 if(![x0,x1,z0,z1,extent].every(Number.isFinite)||x0>x1||z0>z1||extent<=0)throw Error('Invalid marker coordinate interval');
 const h=node[1]-player[1]-c.targetHeight,sp=Math.sin(c.pitch),cp=Math.cos(c.pitch),tp=sp/cp;
 const numerator=c.fy*(c.distance*tp-h/cp),lo=c.yawMin,hi=c.yawMax;
 if(Math.abs(numerator)<EPS||Math.abs(cp)<EPS)return build(node,player,c,{extent,pixelStep});
 let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity,d0=Infinity,d1=-Infinity,nearCross=false;
 for(const x of [x0,x1])for(const z of [z0,z1]){
  const k=coefficients(node,[x,player[1],z],c),dr=range(k.d,[1,0,0],lo,hi);
  d0=Math.min(d0,dr[0]);d1=Math.max(d1,dr[1]);
  if(dr[0]<c.near){nearCross=true;continue;}
  const ur=range(k.u,k.d,lo,hi),vr=range(k.v,k.d,lo,hi);u0=Math.min(u0,ur[0]);u1=Math.max(u1,ur[1]);v0=Math.min(v0,vr[0]);v1=Math.max(v1,vr[1]);
 }
 if(d1<c.near||d0>c.far)return[];
 // The uncertain inverse pass covers on-screen foot anchors. Off-screen
 // partial bodies remain covered by the original continuous node curves.
 if(nearCross){u0=0;u1=c.width-1;v0=0;v1=c.height-1;}
 u0=Math.max(0,Math.floor(u0));u1=Math.min(c.width-1,Math.ceil(u1));v0=Math.max(0,Math.floor(v0));v1=Math.min(c.height-1,Math.ceil(v1));
 const rx0=node[0]-(c.targetX??0)-x1,rx1=node[0]-(c.targetX??0)-x0,rz0=node[2]-(c.targetZ??0)-z1,rz1=node[2]-(c.targetZ??0)-z0;
 const dist=(a,b)=>a>0?a:b<0?-b:0,rmin=Math.hypot(dist(rx0,rx1),dist(rz0,rz1)),rmax=Math.hypot(Math.max(Math.abs(rx0),Math.abs(rx1)),Math.max(Math.abs(rz0),Math.abs(rz1)));
 const out=[],half=pixelStep/2,depthAt=v=>numerator/(v-c.cy+c.fy*tp);
 for(let v=v0;v<=v1;v+=pixelStep){
  const d=depthAt(v);if(!Number.isFinite(d)||d<c.near||d>c.far)continue;
  const dd=Math.max(Math.abs(depthAt(v-half)-d),Math.abs(depthAt(v+half)-d)),qz=(c.distance-sp*h-d)/cp;
  if(!Number.isFinite(dd))continue;
  for(let u=u0;u<=u1;u+=pixelStep){
   const qx=(u-c.cx)*d/c.fx,margin=Math.hypot((Math.abs(u-c.cx)+half)*dd/c.fx+half*d/c.fx,dd/Math.abs(cp))+1e-7,r=Math.hypot(qx,qz);
   if(r<rmin-margin||r>rmax+margin)continue;
   const tests=[[qx,qz,rx0-margin,rx1+margin],[qz,-qx,rz0-margin,rz1+margin]];
   const ok=t=>tests.every(([a,b,l,r])=>{const q=a*Math.cos(t)+b*Math.sin(t);return q>=l-EPS&&q<=r+EPS;});
   const cuts=sorted([lo,hi,...tests.flatMap(([a,b,l,r])=>[...roots(a,b,l,lo,hi),...roots(a,b,r,lo,hi)])]);
   const intervals=[];
   for(let j=1;j<cuts.length;j++)if(ok((cuts[j-1]+cuts[j])/2))intervals.push([cuts[j-1],cuts[j]]);
   for(const t of cuts)if(ok(t)&&!intervals.some(([a,b])=>a-EPS<=t&&t<=b+EPS))intervals.push([t,t]);
   for(const [a,b] of intervals){
    if(out.length>=maxCells)throw Error('Inverse ROI cell budget exceeded; frame incomplete');
    const scale=c.fy/d,radius=extent*scale;
    out.push({u,v,scale,depth:d,lo:a,hi:b,uRange:[u-half,u+half],vRange:[v-half,v+half],scaleRange:[c.fy/(d+dd),c.fy/Math.max(c.near,d-dd)],roi:{x:Math.max(0,Math.floor(u-radius)),y:Math.max(0,Math.floor(v-radius)),w:Math.min(c.width,Math.ceil(u+radius))-Math.max(0,Math.floor(u-radius)),h:Math.min(c.height,Math.ceil(v+radius))-Math.max(0,Math.floor(v-radius))},markerInterval:true});
   }
  }
 }
 return out;
}


// Row-wise circle/annulus intersection. Expensive yaw-rectangle intersection
// is deferred until a pixel actually survives image matching.
function scanlinePlan(node,player,c,bounds,{extent}={}){
 const x0=bounds.x.min,x1=bounds.x.max,z0=bounds.z.min,z1=bounds.z.max;
 const h=node[1]-player[1]-c.targetHeight,sp=Math.sin(c.pitch),cp=Math.cos(c.pitch),tp=sp/cp,
 numerator=c.fy*(c.distance*tp-h/cp);
 const rx0=node[0]-(c.targetX??0)-x1,rx1=node[0]-(c.targetX??0)-x0,
 rz0=node[2]-(c.targetZ??0)-z1,rz1=node[2]-(c.targetZ??0)-z0;
 const dist=(a,b)=>a>0?a:b<0?-b:0,rmin=Math.hypot(dist(rx0,rx1),dist(rz0,rz1)),
 rmax=Math.hypot(Math.max(Math.abs(rx0),Math.abs(rx1)),Math.max(Math.abs(rz0),Math.abs(rz1)));
 if(Math.abs(numerator)<EPS||Math.abs(cp)<EPS)return null;
 // Analytic screen bounds from the rectangle corners. Perspective is
 // monotone along each edge while the depth is positive.
 let u0=Infinity,u1=-Infinity,v0=Infinity,v1=-Infinity,d0=Infinity,d1=-Infinity;
 for(const x of [x0,x1])for(const z of [z0,z1]){
  const k=coefficients(node,[x,player[1],z],c),dr=range(k.d,[1,0,0],c.yawMin,c.yawMax);
  d0=Math.min(d0,dr[0]);d1=Math.max(d1,dr[1]);
  if(dr[0]<c.near)continue;
  const ur=range(k.u,k.d,c.yawMin,c.yawMax),vr=range(k.v,k.d,c.yawMin,c.yawMax);
  u0=Math.min(u0,ur[0]);u1=Math.max(u1,ur[1]);v0=Math.min(v0,vr[0]);v1=Math.max(v1,vr[1]);
 }
 if(d1<c.near||d0>c.far)return null;
 if(d0<c.near){u0=0;u1=c.width-1;v0=0;v1=c.height-1;}
 if(u0>c.width||u1<0||v0>c.height||v1<0)return null;
 // The angle of (qx,qz) lies in the rotated rectangle's angular envelope.
 // If rectangle contains the origin, its angular envelope is the full circle.
 const midX=(rx0+rx1)/2,midZ=(rz0+rz1)/2,theta=Math.atan2(midX,midZ);
 let a0=-Math.PI,a1=Math.PI;
 if(rmin>EPS){
  const angles=[rx0,rx1].flatMap(x=>[rz0,rz1].map(z=>theta+Math.atan2(Math.sin(Math.atan2(x,z)-theta),Math.cos(Math.atan2(x,z)-theta))));
  a0=Math.min(...angles)-c.yawMax;a1=Math.max(...angles)-c.yawMin;
 }
 return {node,player,c,bounds,extent,h,cp,sp,numerator,tp,rx0,rx1,rz0,rz1,rmin,rmax,u0,u1,v0,v1,a0,a1};
}

// An edge at a fixed actor height is a continuous segment, not a list of
// sampled positions. Subtracting the marker rectangle produces a convex
// polygon in horizontal world space. Its radial support and angular
// constraints can be solved exactly, with only pixel-rounding tolerance.
function hull(points){
 const a=points.slice().sort((p,q)=>p[0]-q[0]||p[1]-q[1]),cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]),lo=[],hi=[];
 for(const p of a){while(lo.length>=2&&cross(lo.at(-2),lo.at(-1),p)<=EPS)lo.pop();lo.push(p);}
 for(const p of a.slice().reverse()){while(hi.length>=2&&cross(hi.at(-2),hi.at(-1),p)<=EPS)hi.pop();hi.push(p);}
 return [...lo.slice(0,-1),...hi.slice(0,-1)];
}
function edgePlan(a,b,height,player,c,bounds,opts){
 const mid=[(a[0]+b[0])/2,height,(a[2]+b[2])/2],dx=Math.abs(a[0]-b[0])/2,dz=Math.abs(a[2]-b[2])/2;
 const expanded={x:{min:bounds.x.min-dx,max:bounds.x.max+dx},z:{min:bounds.z.min-dz,max:bounds.z.max+dz}};
 const p=scanlinePlan(mid,player,c,expanded,opts);if(!p)return null;
 const vertices=hull([a,b].flatMap(n=>[bounds.x.min,bounds.x.max].flatMap(x=>[bounds.z.min,bounds.z.max].map(z=>[n[0]-x-(c.targetX??0),n[2]-z-(c.targetZ??0)]))));
 if(vertices.length<3){p.segment=[a,b];return p;}
 const planes=[];let rmin=Infinity,inside=true;
 for(let i=0;i<vertices.length;i++){
  const u=vertices[i],v=vertices[(i+1)%vertices.length],ex=v[0]-u[0],ez=v[1]-u[1],len=Math.hypot(ex,ez);
  const nx=ez/len,nz=-ex/len,k=nx*u[0]+nz*u[1];planes.push([nx,nz,k]);inside&&=k>=-EPS;
  const t=Math.max(0,Math.min(1,-(u[0]*ex+u[1]*ez)/(len*len)));rmin=Math.min(rmin,Math.hypot(u[0]+t*ex,u[1]+t*ez));
 }
 p.segment=[a,b];p.polygon=planes;p.rmin=inside?0:rmin;p.rmax=Math.max(...vertices.map(v=>Math.hypot(...v)));
 // Source node height variants are separate hypotheses; edge endpoints
 // never become asserted birth nodes merely because an actor is moving.
 return p;
}

function scanRow(p,v,step=1){
 const c=p.c,half=step/2,d=p.numerator/(v-c.cy+c.fy*p.tp);
 if(!Number.isFinite(d)||d<c.near||d>c.far||v<p.v0-Math.max(1,half)||v>p.v1+Math.max(1,half))return null;
 const dd=Math.max(Math.abs(p.numerator/(v-half-c.cy+c.fy*p.tp)-d),Math.abs(p.numerator/(v+half-c.cy+c.fy*p.tp)-d));
 if(!Number.isFinite(dd))return null;
 const z=(c.distance-p.sp*p.h-d)/p.cp,worldPerPx=d/c.fx;
 // A single conservative per-row margin bounds all inverse-projected cells.
 const maxX=Math.max(Math.abs(Math.max(0,p.u0-half)-c.cx),Math.abs(Math.min(c.width-1,p.u1+half)-c.cx));
 const margin=Math.hypot((maxX+half)*dd/c.fx+half*worldPerPx,dd/Math.abs(p.cp))+1e-7;
 const outer=(p.rmax+margin)**2-z*z;if(outer<0)return null;
 const inner=Math.max(0,p.rmin-margin)**2-z*z;
 const b=Math.sqrt(outer),a=Math.sqrt(Math.max(0,inner));
 // Intersect the circle/annulus with this row; no scan of a bounding rectangle.
 const spans=[[-b,-a],[a,b]].map(([l,r])=>[Math.max(0,p.u0-Math.max(1,half),c.cx+l/worldPerPx),Math.min(c.width-1,p.u1+Math.max(1,half),c.cx+r/worldPerPx)]).filter(([l,r])=>l<=r);
 if(spans.length===2&&spans[1][0]<=spans[0][1]+EPS)spans.splice(0,2,[spans[0][0],spans[1][1]]);
 return {v,d,dd,z,worldPerPx,margin,spans,scale:c.fy/d};
}
function sectorContains(p,row,u){
 const x=(u-p.c.cx)*row.worldPerPx,r=Math.hypot(x,row.z);
 if(r<Math.SQRT2*row.margin||p.a1-p.a0>=TAU)return true;
 const a=Math.atan2(x,row.z),mid=(p.a0+p.a1)/2,t=mid+Math.atan2(Math.sin(a-mid),Math.cos(a-mid)),pad=Math.asin(Math.min(1,Math.SQRT2*row.margin/r));
 return t>=p.a0-pad-EPS&&t<=p.a1+pad+EPS;
}
function scanlineCells(p,step=3,region=null){
 if(!p)return[];
 const result=[],half=step/2,y0=Math.max(0,Math.ceil((Math.max(p.v0-Math.max(1,half),region?.y0??0))/step)*step),y1=Math.min(p.c.height-1,p.v1+Math.max(1,half),region?.y1??Infinity);
 for(let v=y0;v<=y1;v+=step){
  const row=scanRow(p,v,step);if(!row)continue;
  for(const [a,b] of row.spans){
   const u0=Math.ceil(Math.max(a,region?.x0??0)/step)*step,u1=Math.min(b,region?.x1??Infinity);
   for(let u=u0;u<=u1;u+=step)if(sectorContains(p,row,u))result.push({u,v,scale:row.scale});
  }
 }
 return result;
}
function cellSupport(p,u,v){
 const row=scanRow(p,v,1);if(!row)return null;
 const {c}=p,qx=(u-c.cx)*row.worldPerPx,qz=row.z,margin=Math.hypot((Math.abs(u-c.cx)+.5)*row.dd/c.fx+.5*row.worldPerPx,row.dd/Math.abs(p.cp))+1e-7;
 return {qx,qz,margin,points:p.segment??[p.node],targetX:c.targetX??0,targetZ:c.targetZ??0};
}
function resolveCell(p,u,v){
 const row=scanRow(p,v,1);if(!row)return[];
 const {c,rx0,rx1,rz0,rz1}=p,qx=(u-c.cx)*row.worldPerPx,qz=row.z,margin=Math.hypot((Math.abs(u-c.cx)+.5)*row.dd/c.fx+.5*row.worldPerPx,row.dd/Math.abs(p.cp))+1e-7;
 const tests=p.polygon?p.polygon.map(([nx,nz,k])=>[nx*qx+nz*qz,nx*qz-nz*qx,-Infinity,k+margin]):[[qx,qz,rx0-margin,rx1+margin],[qz,-qx,rz0-margin,rz1+margin]],lo=c.yawMin,hi=c.yawMax;
 const ok=t=>tests.every(([a,b,l,r])=>{const q=a*Math.cos(t)+b*Math.sin(t);return q>=l-EPS&&q<=r+EPS;});
 const cuts=sorted([lo,hi,...tests.flatMap(([a,b,l,r])=>[...(Number.isFinite(l)?roots(a,b,l,lo,hi):[]),...roots(a,b,r,lo,hi)])]),out=[];
 for(let j=1;j<cuts.length;j++)if(ok((cuts[j-1]+cuts[j])/2))out.push([cuts[j-1],cuts[j]]);
 for(const t of cuts)if(ok(t)&&!out.some(([a,b])=>a-EPS<=t&&t<=b+EPS))out.push([t,t]);
 return out;
}

function anchors(graph,player,c,opts){
 const out=[];
 for(const n of graph.nodes)for(const a of (opts.playerBounds?inverseAnchors(n.xyz,player,c,opts.playerBounds,opts):build(n.xyz,player,c,opts)))out.push({...a,node:n.id,xyz:n.xyz,heightSource:n.heightSource??'path-node'});
 if(opts.edgeSpacing){
  if(!(opts.edgeSpacing>0))throw Error('Invalid edge spacing');
  const byId=new Map(graph.nodes.map(n=>[n.id,n.xyz]));
  for(const [i,j] of graph.edges){const p=byId.get(i),q=byId.get(j);if(!p||!q)continue;
   const count=Math.ceil(Math.hypot(...p.map((v,k)=>v-q[k]))/opts.edgeSpacing);
   for(let k=1;k<count;k++){const xyz=p.map((v,l)=>v+(q[l]-v)*k/count);for(const a of build(xyz,player,c,opts))out.push({...a,node:null,edge:[i,j],xyz,approximate:true});}
  }
 }
 return out;
}
// Sweep intervals of independent image observations. Multiple hypotheses for one observation count once.
// Never treat a missing or occluded node as negative evidence. A conflict is explicit.
function consensus(groups){
 const events=new Map();
 groups.forEach((hs,i)=>hs.forEach(h=>{for(const [t,key] of [[h.lo,'starts'],[h.hi,'ends']]){if(!events.has(t))events.set(t,{starts:[],ends:[]});events.get(t)[key].push(i);}}));
 const active=new Map(),intervals=[];let best=0,prev=null;
 function consider(a,b){const n=active.size;if(!n)return;if(n>best){best=n;intervals.length=0;}if(n===best)intervals.push([a,b]);}
 for(const t of [...events.keys()].sort((a,b)=>a-b)){
  if(prev!==null&&t>prev)consider(prev,t);
  const e=events.get(t);for(const i of e.starts)active.set(i,(active.get(i)||0)+1);
  consider(t,t);
  for(const i of e.ends){const n=active.get(i)-1;if(n)active.set(i,n);else active.delete(i);}
  prev=t;
 }
 const merged=[];for(const r of intervals){const last=merged.at(-1);if(last&&r[0]<=last[1]+EPS)last[1]=Math.max(last[1],r[1]);else merged.push(r.slice());}
 const compatible=best===groups.length;
 return {support:best,compatible,intervals:merged,groups:compatible?groups.map(hs=>hs.filter(h=>merged.some(([a,b])=>h.lo<=b+EPS&&h.hi>=a-EPS))):groups};
}
g.DQGeometry={roots,coefficients,project,build,inverseAnchors,anchors,consensus,range,scanlinePlan,edgePlan,scanlineCells,resolveCell,cellSupport};
})(globalThis);
