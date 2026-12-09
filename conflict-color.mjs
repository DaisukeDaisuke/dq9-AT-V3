// ROM-bound, map-local color evidence. No additional full-screen RGB search.
const clamp=(x,l,h)=>Math.max(l,Math.min(h,x));
const pairKey=(a,b)=>a<b?a+':'+b:b+':'+a;
export function conflictIndex(policy,romKey){
 if(policy?.schemaVersion!==1||policy.romKey!==romKey) return {valid:false,maps:new Map()};
 const maps=new Map(policy.mapIds.map(id=>[id,{required:new Map(),conditional:new Set(),incomplete:new Set()}]));
 for(const [id,row] of Object.entries(policy.maps)){
  const m=maps.get(Number(id));if(!m)throw Error('Unknown conflict map '+id);
  for(const [a,b] of row.required){m.required.set(a,b);m.required.set(b,a);}
  for(const [a,b] of [...row.conditional,...row.registered])m.conditional.add(pairKey(a,b));
  for(const [a,b] of row.incomplete)m.incomplete.add(pairKey(a,b));
 }
 return {valid:true,maps};
}
// Absolute chroma survives neutral additive fog and positive illumination gain.
// Do not subtract RGB channel means or fit independent RGB offsets here.
export function chromaEvidence(frame,hit,teacher,region){
 const s=hit.scale/teacher.referenceScale,seen=new Set();let dot=0,tt=0,ii=0,n=0,possible=0,brightness=0;
 for(const p of teacher.samples??[]){if(p.kind)continue;
  const x=Math.round(hit.u+p.x*s),y=Math.round(hit.v+p.y*s);
  if(x<0||x>=256||y<0||y>=192||x>=202&&y<36)continue;
  const k=y*256+x;if(seen.has(k))continue;seen.add(k);possible++;
  if(!(region.bits[k>>5]&(1<<(k&31))))continue;
  const r=p.color&255,g=(p.color>>8)&255,b=(p.color>>16)&255,i=k*4,a=frame.rgba;
  const tx=(r-g)/255,tz=(b-g)/255,ix=(a[i]-a[i+1])/255,iz=(a[i+2]-a[i+1])/255;
  dot+=tx*ix+tz*iz;tt+=tx*tx+tz*tz;ii+=ix*ix+iz*iz;brightness+=(a[i]+a[i+1]+a[i+2])/3;n++;
 }
 if(n<8||n<possible*.6)return {support:n,usable:false};
 // A single gain for both opponent channels, bounded rather than allowing
 // an arbitrary recoloring. Residual remains an advisory score.
 const gain=tt>1e-8?clamp(dot/tt,.25,1.5):1;
 const residual=Math.sqrt(Math.max(0,ii-2*gain*dot+gain*gain*tt)/(2*n));
 const signal=Math.sqrt(ii/(2*n));
 return {support:n,usable:brightness/n>=22,residual,gain,signal,coverage:n/possible,moments:{dot,tt,ii,n}};
}
export function applyConflictColor(ranked,frame,teachers,regions,index){
 const groups=new Map();let evaluated=0,comparisons=0;
 for(const h of ranked){const k=[h.mapId,h.region,h.cell].join(':');let a=groups.get(k);if(!a)groups.set(k,a=[]);a.push(h);}
 for(const list of groups.values()){
  const m=index.maps.get(list[0].mapId);if(!m)continue;
  const eligible=list.filter(h=>h.iou>=.60);
  const evalHit=h=>{if(!h.colorEvidence){h.colorEvidence=chromaEvidence(frame,h,teachers[h.teacherIndex],regions[h.region]);evaluated++;}return h.colorEvidence;};
  for(let i=0;i<eligible.length;i++)for(let j=i+1;j<eligible.length;j++){
   const a=eligible[i],b=eligible[j];if(a.species===b.species)continue;
   const k=pairKey(a.species,b.species),exact=m.required.get(a.species)===b.species;
   if(!exact&&(!m.conditional.has(k)||Math.abs(a.iou-b.iou)>.08))continue;
   if(exact&&Math.abs(a.iou-b.iou)>.15)continue;
   a.colorConflict=b.colorConflict=true;
   const x=evalHit(a),y=evalHit(b);comparisons++;
   if(!x.usable||!y.usable)continue;
   // Shared illumination gain, not an arbitrary per-species recoloring.
   const aM=x.moments,bM=y.moments,A=bM.tt/(2*bM.n)-aM.tt/(2*aM.n),B=-bM.dot/bM.n+aM.dot/aM.n,C=bM.ii/(2*bM.n)-aM.ii/(2*aM.n);
   const gains=[.25,1.5];if(Math.abs(A)>1e-12){const v=-B/(2*A);if(v>.25&&v<1.5)gains.push(v);}
   const diff=gains.map(g=>A*g*g+B*g+C),lo=Math.min(...diff),hi=Math.max(...diff);
   if(lo<=.001&&hi>=-.001)continue;
   const margin=lo>.001?Math.sqrt(lo):-Math.sqrt(-hi);
   const bonus=clamp(margin*24,-3,3);
   a.colorVotes??=[];b.colorVotes??=[];a.colorVotes.push(bonus);b.colorVotes.push(-bonus);
  }
  for(const a of eligible){
   if(m.required.has(a.species)&&!a.colorConflict)a.colorUnresolved=true;
   if(a.colorConflict){a.colorUnresolved=!a.colorVotes?.length;a.colorBonus=a.colorVotes?.length?a.colorVotes.reduce((s,v)=>s+v,0)/a.colorVotes.length:0;delete a.colorVotes;}
  }
 }
 return {evaluated,comparisons,policyValid:index.valid};
}
