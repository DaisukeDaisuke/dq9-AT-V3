/* Independent OBG map decoding and masked image registration.
 * OBG layout validated on ROM F01M0001, F02M0001, C01M0001.
 * No DQ9-AT map matcher code. The image registration result is a hypothesis,
 * not an asserted world transform or height. */
(function(g){
'use strict';
function decodeObg(b){
 const d=new DataView(b.buffer,b.byteOffset,b.byteLength),w=b[0],h=b[1],n=d.getUint16(4,true),off=40+n*32;
 if(!w||!h||!n||off+w*h*2!==b.length)throw Error('Unsupported OBG layout');
 const width=w*8,height=h*8,rgba=new Uint8ClampedArray(width*height*4);
 const palette=Array.from({length:16},(_,i)=>{const x=d.getUint16(8+i*2,true);return [(x&31)*255/31,((x>>5)&31)*255/31,((x>>10)&31)*255/31,255];});
 for(let ty=0;ty<h;ty++)for(let tx=0;tx<w;tx++){
  const e=d.getUint16(off+2*(ty*w+tx),true),idx=e&1023;if(idx>=n||(e>>12)!==0)throw Error('Unsupported OBG tile/palette');
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){const sx=e&1024?7-x:x,sy=e&2048?7-y:y,v=b[40+idx*32+sy*4+(sx>>1)],p=(v>>(4*(sx&1)))&15;rgba.set(palette[p],4*((ty*8+y)*width+tx*8+x));}
 }
 return {width,height,rgba};
}
function references(romBuffer){
 const fs=DQRom.nitro(romBuffer),pack=DQRom.gp2(fs.read('data/pack_lv5/minimap.gp2')),refs=[],errors=[];
 for(const [key,get] of pack){
  if(!key.endsWith('.bmmp'))continue;
  try{
   const ops=DQRom.script(get()),ids=ops.filter(([o])=>o===107).map(([,v])=>v[0]),images=ops.filter(([o])=>o===102).map(([,v])=>v[1]),origin=ops.find(([o])=>o===100)?.[1],scale=ops.find(([o])=>o===105)?.[1]?.[0];
   for(const name of images){const getImage=pack.get(name+'.obg');if(!getImage||!ids.length)continue;
    refs.push({key,name,mapIds:ids,origin,scale,image:decodeObg(getImage())});
   }
  }catch(e){errors.push({key,error:e.message});}
 }
 return {refs,errors};
}
// User supplies a verified registration from DS upper screen pixel to ROM
// map image pixel: x = sx*u + ox, y = sy*v + oy. A small set of explicit
// registration hypotheses may be supplied; never guess a map transform.
// Trim high errors to ignore a bounded number of dynamic marker/HUD pixels.
function identify(frame,refs,transforms,{maxError=0.035,margin=0.008,trim=0.12,step=4,mask=null}={}){
 if(!transforms.length)throw Error('No calibrated map registration');
 const scores=[];
 for(const r of refs)for(const t of transforms){
  if(![t.sx,t.sy,t.ox,t.oy].every(Number.isFinite)||!(t.sx>0&&t.sy>0))throw Error('Invalid registration');
  const a=r.image,b=frame,errors=[];let eligible=0;
  for(let y=2;y<b.height;y+=step)for(let x=2;x<b.width;x+=step){
   if(mask?.some(m=>x>=m.x&&x<m.x+m.w&&y>=m.y&&y<m.y+m.h))continue;eligible++;
   const u=Math.round(x*t.sx+t.ox),v=Math.round(y*t.sy+t.oy);if(u<0||v<0||u>=a.width||v>=a.height)continue;
   const i=4*(y*b.width+x),j=4*(v*a.width+u);let d=0;
   for(let k=0;k<3;k++)d+=((b.rgba[i+k]-a.rgba[j+k])/255)**2;
   errors.push(d/3);
  }
  if(errors.length<Math.max(100,eligible*0.7))continue;
  errors.sort((a,b)=>a-b);const n=Math.floor(errors.length*(1-trim)),error=errors.slice(0,n).reduce((a,b)=>a+b,0)/n;
  scores.push({key:r.key,name:r.name,mapIds:r.mapIds,transform:t,error,coverage:errors.length/eligible});
 }
 scores.sort((a,b)=>a.error-b.error);
 const best=scores[0];return {best:best??null,candidates:best&&best.error<=maxError?scores.filter(s=>s.error<=Math.min(maxError,best.error+margin)):[],top:scores.slice(0,8)};
}
// Find blue/teal marker-like residual components against a registered ROM map.
 // A map may contain more than one marker: return all plausible components.
function markerCandidates(frame,ref,transform,{excludeTop=18,excludeBottom=20}={}){
 const {width:w,height:h,rgba}=frame,a=ref.image,mask=new Uint8Array(w*h);
 for(let y=excludeTop;y<h-excludeBottom;y++)for(let x=0;x<w;x++){
  const u=Math.round(x*transform.sx+transform.ox),v=Math.round(y*transform.sy+transform.oy);if(u<0||u>=a.width||v<0||v>=a.height)continue;
  const i=(y*w+x)*4,j=(v*a.width+u)*4,r=rgba[i],g=rgba[i+1],b=rgba[i+2];
  // Color and difference both required; low saturation JPEG/composite input is supported provisionally.
  if(g>=r-6&&b>=r-15&&Math.max(r,g,b)<155&&Math.abs(r-a.rgba[j])+Math.abs(g-a.rgba[j+1])+Math.abs(b-a.rgba[j+2])>85)mask[y*w+x]=1;
 }
 const found=[];
 for(let i=0;i<mask.length;i++)if(mask[i]){
  const todo=[i];mask[i]=0;let n=0,sx=0,sy=0,x0=w,y0=h,x1=0,y1=0;
  while(todo.length){const k=todo.pop(),x=k%w,y=Math.floor(k/w);n++;sx+=x;sy+=y;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const X=x+dx,Y=y+dy,j=Y*w+X;if(X>=0&&X<w&&Y>=0&&Y<h&&mask[j]){mask[j]=0;todo.push(j);}}
  }
  const bw=x1-x0+1,bh=y1-y0+1;if(n>=4&&n<=100&&bw<=13&&bh<=13&&bw>=2&&bh>=2){
   const u=sx/n,v=sy/n;found.push({u,v,mapX:u*transform.sx+transform.ox,mapY:v*transform.sy+transform.oy,pixels:n,bounds:[x0,y0,x1,y1]});
  }
 }
 return found.sort((a,b)=>b.pixels-a.pixels);
}
g.DQMap={decodeObg,references,identify,markerCandidates};
})(globalThis);
