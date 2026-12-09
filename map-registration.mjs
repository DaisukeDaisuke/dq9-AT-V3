// Independent minimap registration. The map image is in ROM texel space;
// screen -> image translation changes as the camera scrolls. Alpha holes
// represent parchment, not missing evidence of a large rectangle.
const W=256,H=192,Y0=18,Y1=174;
const lum=(a,i)=>.299*a[i]+.587*a[i+1]+.114*a[i+2];
function field(image){
 const {width:w,height:h,rgba:a}=image,n=w*h,g=new Float32Array(n),smooth=new Float32Array(n),edge=new Float32Array(n);
 for(let i=0;i<n;i++)g[i]=a[i*4+3]>127?lum(a,i*4):174;
 // Suppress pixel noise/compression, retain corridor outlines.
 const at=(x,y)=>g[Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x))];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)smooth[y*w+x]=(4*at(x,y)+2*(at(x-1,y)+at(x+1,y)+at(x,y-1)+at(x,y+1))+at(x-1,y-1)+at(x-1,y+1)+at(x+1,y-1)+at(x+1,y+1))/16;
 const val=(x,y)=>smooth[Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x))];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)edge[y*w+x]=val(x,y)-(val(x-4,y)+val(x+4,y)+val(x,y-4)+val(x,y+4))/4;
 return {w,h,edge,smooth};
}
export function prepareReference(image){
 const f=field(image),features=[];
 for(let y=2;y<f.h-2;y+=3)for(let x=2;x<f.w-2;x+=3){
  const e=f.edge[y*f.w+x];if(Math.abs(e)>5)features.push([x,y,e]);
 }
 // Spatially balanced feature samples, rather than all points in one room.
 const choose=(list,limit)=>{const bins=new Map();for(const p of list){const key=(p[0]>>4)+':'+(p[1]>>4);if(!bins.has(key))bins.set(key,[]);bins.get(key).push(p);}for(const a of bins.values())a.sort((x,y)=>Math.abs(y[2])-Math.abs(x[2]));const out=[];for(let k=0;out.length<limit;k++){let count=0;for(const a of bins.values())if(a[k]){out.push(a[k]);count++;if(out.length===limit)break;}if(!count)break;}return out;};
 return {...f,coarse:choose(features,96),fine:choose(features,512)};
}
export function prepareFrame(frame){
 const f=field(frame),xs=[],ys=[],as=[];let aa=0;
 for(let y=Y0;y<Y1;y+=4)for(let x=2;x<254;x+=4){const a=f.edge[y*W+x];xs.push(x);ys.push(y);as.push(a);aa+=a*a;}
 f.xs=Int16Array.from(xs);f.ys=Int16Array.from(ys);f.as=Float32Array.from(as);f.aa=aa;return f;
}
function screenScore(f,r,ox,oy){
 let bb=0,ab=0;const {xs,ys,as,aa}=f,{w,h,edge}=r;
 for(let i=0;i<as.length;i++){const u=xs[i]+ox,v=ys[i]+oy;if(u<0||v<0||u>=w||v>=h)continue;const b=edge[v*w+u];bb+=b*b;ab+=as[i]*b;}
 return bb>1&&aa>1?ab/Math.sqrt(aa*bb):-Infinity;
}
export function fieldScene(upper,lower){
 let paper=0,n=0;const a=upper.rgba;
 for(let y=20;y<172;y+=4)for(let x=2;x<254;x+=4){const i=4*(y*W+x),r=a[i],g=a[i+1],b=a[i+2];paper+=r>100&&r>g+15&&g>b+20;n++;}
 // Map must be observed; battle has 3D upper screen or dark transition.
 if(paper/n<.72)return {field:false,reason:'upper-not-minimap',paper:paper/n};
 if(!lower)return {field:true,paper:paper/n};
 // Reject large, bright, straight UI outlines on lower screen. Field's
 // small command icon at top right is not a monster or a menu.
 const b=lower.rgba;let lines=0,wide=0;
 for(let y=4;y<188;y++){let run=0,best=0;for(let x=1;x<255;x++){const i=4*(y*W+x),lo=Math.min(b[i],b[i+1],b[i+2]),hi=Math.max(b[i],b[i+1],b[i+2]);run=lo>170&&hi-lo<45?run+1:0;best=Math.max(best,run);}if(best>=45)lines++;if(best>=90)wide++;}
 if(wide>=2||lines>=6)return {field:false,reason:'lower-ui-outline',paper:paper/n,lines,wide};
 // Keep HUD pixels out of matcher regardless of scene classifier.
 return {field:true,paper:paper/n,lines,wide};
}
function score(f,r,ox,oy,points){
 let aa=0,bb=0,ab=0,n=0,color=0;
 for(const [u,v,e] of points){const x=u-ox,y=v-oy;if(x<2||x>=254||y<Y0||y>=Y1)continue;
  const k=y*W+x, a=f.edge[k];aa+=a*a;bb+=e*e;ab+=a*e;n++;
  color+=Math.min(40,Math.abs(f.smooth[k]-r.smooth[v*r.w+u]));
 }
 if(n<Math.min(10,points.length*.4)||aa<1||bb<1)return -Infinity;
 return ab/Math.sqrt(aa*bb)-color/n/160;
}
function verify(f,r,ox,oy){
 // Bidirectional comparison: missed walls in screen space and spurious
 // walls in ROM space both lower correlation. Transparent holes are flat.
 let aa=0,bb=0,ab=0,n=0,covered=0,err=0;
 for(let y=Y0;y<Y1;y+=2)for(let x=2;x<254;x+=2){
  const u=x+ox,v=y+oy,k=y*W+x,valid=u>=0&&v>=0&&u<r.w&&v<r.h,j=v*r.w+u,a=f.edge[k],b=valid?r.edge[j]:0;
  aa+=a*a;bb+=b*b;ab+=a*b;n++;
  if(valid){covered++;err+=Math.min(45,Math.abs(f.smooth[k]-r.smooth[j]));}
 }
 const structure=aa>1&&bb>1?ab/Math.sqrt(aa*bb):0;
 return {structure,error:covered?err/covered/255:1,coverage:covered/n};
}
export function register(frame,ref,{previous=null,centerOnly=false}={}){
 const r=ref.registrationData??=prepareReference(ref.image),f=frame.edge?frame:prepareFrame(frame);
 if(r.coarse.length<8)return [];
 const ranked=[],add=(ox,oy,s)=>{if(!Number.isFinite(s))return;ranked.push({ox,oy,s});};
 // Fast path: register current map locally, not a fixed screen fingerprint.
 if(previous){
  for(let dy=-8;dy<=8;dy+=2)for(let dx=-8;dx<=8;dx+=2){
   const ox=Math.round(previous.ox)+dx,oy=Math.round(previous.oy)+dy;add(ox,oy,screenScore(f,r,ox,oy));
  }
 }else if(centerOnly){
  const x=Math.round((r.w-W)/2),y=Math.round((r.h-H)/2);for(let dy=-12;dy<=12;dy+=4)for(let dx=-4;dx<=4;dx+=4)add(x+dx,y+dy,screenScore(f,r,x+dx,y+dy));
 }else{
  // Every potentially visible translated crop, including maps smaller than
  // the display. Coarse lattice is only for translation, never camera yaw.
  for(let oy=-H+12;oy<=r.h-24;oy+=4)for(let ox=-W+12;ox<=r.w-24;ox+=4)add(ox,oy,screenScore(f,r,ox,oy));
  const ox=Math.round((r.w-W)/2),oy=Math.round((r.h-H)/2);add(ox,oy,screenScore(f,r,ox,oy));
 }
 ranked.sort((a,b)=>b.s-a.s);
 const seeds=[];for(const p of ranked){if(seeds.some(q=>Math.abs(p.ox-q.ox)<=4&&Math.abs(p.oy-q.oy)<=4))continue;seeds.push(p);if(seeds.length>=(previous||centerOnly?3:8))break;}
 const seen=new Set(),fine=[];
 for(const p of seeds)for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
  const ox=p.ox+dx,oy=p.oy+dy,k=ox+':'+oy;if(seen.has(k))continue;seen.add(k);const s=screenScore(f,r,ox,oy);if(Number.isFinite(s))fine.push({ox,oy,s});
 }
 fine.sort((a,b)=>b.s-a.s);
 const results=[];for(const p of fine.slice(0,previous||centerOnly?6:24)){const v=verify(f,r,p.ox,p.oy);if(v.structure>=.30&&v.error<.12)results.push({ref,transform:{sx:1,sy:1,ox:p.ox,oy:p.oy},...v,registration:previous?'tracked-rom-translation':'independent-rom-translation'});}
 results.sort((a,b)=>b.structure-a.structure||a.error-b.error);
 return results.slice(0,1);
}

// The X-command HUD is fixed in field view. Mark it as inaccessible to
// both the coarse and fine matcher, including outline samples.
export function maskFieldHud(frame){
 const rgba=frame.rgba.slice();for(let y=0;y<36;y++)for(let x=202;x<256;x++)rgba[4*(y*256+x)+3]=0;
 return {...frame,rgba,hasMask:true};
}
