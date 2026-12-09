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
function anchors(graph,player,c,opts){
 const out=[];
 for(const n of graph.nodes)for(const a of build(n.xyz,player,c,opts))out.push({...a,node:n.id,xyz:n.xyz});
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
g.DQGeometry={roots,coefficients,project,build,anchors,consensus,range};
})(globalThis);
