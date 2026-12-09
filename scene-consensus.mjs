// One scene = one map/camera context, one continuous yaw delta, one player XZ.
// Linear inequalities in player XZ have affine sin/cos right-hand sides.
// Fourier-Motzkin eliminates XZ; roots partition delta analytically.
// No camera angle grid, no independent per-monster camera.
const EPS=1e-8;
const merge=rs=>{const out=[];for(const r of rs.sort((a,b)=>a[0]-b[0])){if(out.length&&r[0]<=out.at(-1)[1]+EPS)out.at(-1)[1]=Math.max(out.at(-1)[1],r[1]);else out.push(r.slice());}return out;};
export function intersectIntervals(a,b){const out=[];for(const [l,r]of a)for(const [s,t]of b)if(Math.max(l,s)<=Math.min(r,t)+EPS)out.push([Math.max(l,s),Math.max(Math.max(l,s),Math.min(r,t))]);return merge(out);}
export function constraintsForHit(h){
 const s=h.support;if(!s?.points?.length)return null;
 const {qx,qz,margin,points,targetX,targetZ}=s,normals=[[1,0],[-1,0],[0,1],[0,-1]];
 if(points.length===2){const dx=points[1][0]-points[0][0],dz=points[1][2]-points[0][2],l=Math.hypot(dx,dz);if(l>EPS)normals.push([dz/l,-dx/l],[-dz/l,dx/l]);}
 // P belongs to (node or segment) minus R(delta)*q, expanded by
 // a square bounding the original pixel-rounding uncertainty disk.
 return normals.map(([x,z])=>[x,z,Math.max(...points.map(p=>x*(p[0]-targetX)+z*(p[2]-targetZ)))+margin*(Math.abs(x)+Math.abs(z)),-x*qx-z*qz,-x*qz+z*qx]);
}
const marker=b=>[[1,0,b.x.max,0,0],[-1,0,-b.x.min,0,0],[0,1,b.z.max,0,0],[0,-1,-b.z.min,0,0]];
function eliminate(rows,axis){
 const pos=[],neg=[],zero=[];
 for(const r of rows){const a=r[axis];if(a>EPS)pos.push(r.map(v=>v/a));else if(a<-EPS)neg.push(r.map(v=>v/-a));else zero.push(r);}
 const out=zero.slice(),seen=new Set();
 for(const p of pos)for(const n of neg){const r=p.map((v,i)=>v+n[i]);r[axis]=0;const k=r.map(v=>Math.round(v*1e9)).join(':');if(!seen.has(k)){seen.add(k);out.push(r);}}
 return out;
}
function positiveIntervals(k,a,b,lo,hi){
 const f=t=>k+a*Math.cos(t)+b*Math.sin(t);
 const cuts=[lo,hi,...DQGeometry.roots(a,b,-k,lo,hi)].sort((a,b)=>a-b),out=[];
 for(let i=1;i<cuts.length;i++)if(f((cuts[i-1]+cuts[i])/2)>=-EPS)out.push([cuts[i-1],cuts[i]]);
 for(const t of cuts)if(f(t)>=-EPS)out.push([t,t]);return merge(out);
}
export function feasible(bounds,domain,hits){
 let iv=domain.map(r=>r.slice()),rows=marker(bounds);
 for(const h of hits){const c=constraintsForHit(h);if(!c)return [];rows.push(...c);iv=intersectIntervals(iv,[[h.lo,h.hi]]);if(!iv.length)return [];}
 // Eliminating the two coordinates yields 0 <= k+a*cos(delta)+b*sin(delta).
 // Bounds supply both signs, hence elimination is necessary and sufficient
 // for this conservative pixel-cell support model.
 const reduced=eliminate(eliminate(rows,0),1);
 for(const r of reduced){if(Math.abs(r[0])+Math.abs(r[1])>1e-6)throw Error('Elimination residual');const next=[];for(const [lo,hi]of iv)next.push(...positiveIntervals(r[2],r[3],r[4],lo,hi));iv=merge(next);if(!iv.length)break;}
 return iv;
}
// An RGB-only fit is insufficient independent evidence to instantiate
// an actor. Preserve it in rawGroups; it may corroborate a later observation.
const rank=h=>h.method==='silhouette'?(h.contrastEvidence??0)+(h.colorBonus??0):0;
const overlap=(a,b)=>{if(!a||!b)return 0;const w=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0])+1),h=Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1])+1);return w*h/Math.max(1,Math.min((a[2]-a[0]+1)*(a[3]-a[1]+1),(b[2]-b[0]+1)*(b[3]-b[1]+1)));};
export function groupEvidence(hits){
 const out=[];
 for(const h of hits.slice().sort((a,b)=>rank(b)-rank(a))){
  let g=out.find(g=>(h.regionBox&&g.box&&overlap(h.regionBox,g.box)>.65)||Math.hypot(h.u-g.u,h.v-g.v)<=7);
  if(!g){g={id:out.length,u:h.u,v:h.v,box:h.regionBox??null,hits:[]};out.push(g);}g.hits.push(h);
 }
 return out;
}
function samePosition(a,b){return a.node!=null&&b.node!=null&&a.node===b.node;}
// A bounded search over mutually exclusive scene hypotheses. The null
// (background / not observed) branch is always legal. This is a ranking,
// not proof that all selected objects exist. Raw hypotheses are retained.
export function sceneHypotheses(groups,context,{beamWidth=16,alternatives=6,maxSlots=12}={}){
 const domain=[[context.camera.yawMin,context.camera.yawMax]],bounds=context.playerBounds;
 if(!bounds)return {scenes:[],truncated:false};
 const options=groups.map(g=>{
  const best=new Map();for(const h of g.hits){if(!h.support)continue;const key=[h.species,h.node,h.edge?.join(':'),h.u,h.v,Math.fround(h.scale),h.lo,h.hi].join(':');if(!best.has(key)||rank(h)>rank(best.get(key)))best.set(key,h);}
  const all=[...best.values()].sort((a,b)=>rank(b)-rank(a));
  // Diverse spatial hypotheses first, then other poses/cells. No angular bins.
  const chosen=[],seen=new Set();for(const h of all){const k=[h.species,h.node,h.edge?.join(':')].join(':');if(!seen.has(k)){seen.add(k);chosen.push(h);}}
  for(const h of all)if(!chosen.includes(h))chosen.push(h);
  return {g,all,chosen:chosen.slice(0,alternatives)};
 }).sort((a,b)=>rank(b.all[0]??{score:0})-rank(a.all[0]??{score:0}));
 let beam=[{items:[],intervals:domain,score:0}],truncated=options.some(x=>x.chosen.length<x.all.length),tested=0,rejected=0;
 for(const {g,chosen}of options){
  const next=beam.slice(); // background branch
  for(const s of beam){if(s.items.length>=maxSlots)continue;for(const h of chosen){
   const base=h.method==='silhouette'?(h.contrastEvidence??0)-8:0;if(base<=0)continue;const evidence=Math.max(.01,base+(h.colorBonus??0));
   if(s.items.some(x=>samePosition(x.hit,h)||overlap(x.hit.regionBox,h.regionBox)>.65))continue;
   // A scene may not borrow a different player position from another hit.
   if(!intersectIntervals(s.intervals,[[h.lo,h.hi]]).length){rejected++;continue;}
   tested++;const iv=feasible(bounds,s.intervals,[...s.items.map(x=>x.hit),h]);
   if(!iv.length){rejected++;continue;}
   // Only a weak score preference. Explicit null alternative is retained;
   // low-rank matches cannot accumulate as infinitely many individuals.
   next.push({items:[...s.items,{groupId:g.id,hit:h}],intervals:iv,score:s.score+evidence});
  }}
  next.sort((a,b)=>b.score-a.score||b.items.length-a.items.length);
  if(next.length>beamWidth)truncated=true;
  beam=next.slice(0,beamWidth);
 }
 if(!beam.some(s=>!s.items.length))beam.push({items:[],intervals:domain,score:0});
 return {scenes:beam,emptyScenePossible:true,truncated,tested,rejected,hardConstraint:false,assumption:'ordinary field slots; shared player XZ and yaw; conservative pixel bounds; beam ranking not exhaustive'};
}
