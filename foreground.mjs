// Automatic local background subtraction. No hand-labelled ROI or map renderer.
const W=256,H=192;
const valid=(x,y)=>x>=0&&x<W&&y>=0&&y<H&&!(x>=202&&y<36);
const median=a=>{a.sort((x,y)=>x-y);return a[a.length>>1];};
export function features(frame,kernel){
 if(kernel){const {memory,input,output,features}=kernel.exports;new Uint8Array(memory.buffer,input(),W*H*4).set(frame.rgba);features();return new Int16Array(memory.buffer,output(),W*H*2);}
 const a=frame.rgba,f=new Int16Array(W*H*2);for(let i=0;i<W*H;i++){f[2*i]=a[4*i]-a[4*i+1];f[2*i+1]=a[4*i+1]-a[4*i+2];}return f;
}
export function foreground(frame,kernel){
 const f=features(frame,kernel),regions=[],seen=new Map(),D=(i,m0,m1,s0,s1)=>((f[i*2]-m0)/s0)**2+((f[i*2+1]-m1)/s1)**2;
 // Overlapping windows at several object sizes. The sampled ring estimates
 // its own background; multiple proposals preserve differing local colors.
 for(const size of [24,48,80,120]){
  const step=Math.floor(size/2),pad=Math.max(5,Math.round(size/8));
  for(let cy=0;cy<H+step/2;cy+=step)for(let cx=0;cx<W+step/2;cx+=step){
   const x0=Math.max(0,Math.floor(cx-size/2)),x1=Math.min(W,Math.ceil(cx+size/2)),y0=Math.max(0,Math.floor(cy-size/2)),y1=Math.min(H,Math.ceil(cy+size/2));
   const rx0=Math.max(0,x0-pad),rx1=Math.min(W,x1+pad),ry0=Math.max(0,y0-pad),ry1=Math.min(H,y1+pad),a=[],b=[],ring=[];
   for(let y=ry0;y<ry1;y+=2)for(let x=rx0;x<rx1;x+=2)if(valid(x,y)&&(x<x0||x>=x1||y<y0||y>=y1)){const i=y*W+x;ring.push(i);a.push(f[2*i]);b.push(f[2*i+1]);}
   if(ring.length<16)continue;
   const m0=median(a),m1=median(b),s0=Math.max(4,1.4826*median(a.map(v=>Math.abs(v-m0)))),s1=Math.max(4,1.4826*median(b.map(v=>Math.abs(v-m1)))),d=ring.map(i=>D(i,m0,m1,s0,s1)).sort((a,b)=>a-b),thr=Math.max(9,d[Math.floor(d.length*.95)]);
   const rw=rx1-rx0,rh=ry1-ry0,mask=new Uint8Array(rw*rh);
   for(let y=ry0;y<ry1;y++)for(let x=rx0;x<rx1;x++)if(valid(x,y)&&D(y*W+x,m0,m1,s0,s1)>thr)mask[(y-ry0)*rw+x-rx0]=1;
   for(let j=0;j<mask.length;j++)if(mask[j]){
    const q=[j];mask[j]=0;let lx=W,ly=H,hx=-1,hy=-1,core=0,touch=false;
    for(let i=0;i<q.length;i++){const k=q[i],u=k%rw,v=Math.floor(k/rw),x=u+rx0,y=v+ry0;lx=Math.min(lx,x);hx=Math.max(hx,x);ly=Math.min(ly,y);hy=Math.max(hy,y);
     core+=x>=x0&&x<x1&&y>=y0&&y<y1;
     touch||=(u===0&&rx0>0)||(u===rw-1&&rx1<W)||(v===0&&ry0>0)||(v===rh-1&&ry1<H);
     for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=u+dx,ny=v+dy,l=ny*rw+nx;if(nx>=0&&nx<rw&&ny>=0&&ny<rh&&mask[l]){mask[l]=0;q.push(l);}}
    }
    const w=hx-lx+1,h=hy-ly+1,area=q.length;
    if(area<14||area>8000||w<3||h<4||core<area*.70||touch||area/(w*h)<.12)continue;
    const key=[Math.round(lx/3),Math.round(ly/3),Math.round(hx/3),Math.round(hy/3),Math.round(area/20)].join(':');
    if(seen.has(key))continue;
    const bits=new Uint32Array(W*H/32);
    for(const j of q){const i=(Math.floor(j/rw)+ry0)*W+j%rw+rx0;bits[i>>5]|=1<<(i&31);}
    seen.set(key,true);regions.push({x0:lx,y0:ly,x1:hx,y1:hy,area,bits,quality:core/area});
   }
  }
 }
 // Prefer complete, larger components over small fragments of the same object.
 regions.sort((a,b)=>b.area-a.area);const out=[];
 for(const r of regions){
  if(out.some(p=>{const w=Math.max(0,Math.min(p.x1,r.x1)-Math.max(p.x0,r.x0)+1),h=Math.max(0,Math.min(p.y1,r.y1)-Math.max(p.y0,r.y0)+1),i=w*h;return i/((p.x1-p.x0+1)*(p.y1-p.y0+1)+(r.x1-r.x0+1)*(r.y1-r.y0+1)-i)>.8&&Math.min(p.area,r.area)/Math.max(p.area,r.area)>.75;}))continue;
  if(out.length>=64)break;out.push(r);
 }
 return {regions:out,truncated:regions.length>64,rawCount:regions.length};
}
export function shapeCells(g,regions){
 const cells=[],groups=new Map(),resolved=new Map();
 for(let ri=0;ri<regions.length;ri++){
  const r=regions[ri],w=r.x1-r.x0+1,h=r.y1-r.y0+1,cx=(r.x0+r.x1)/2;
  // Foot anchor is not necessarily the bottom pixel (floating monsters and
  // weapon extensions). These are only proposal bounds; all scales are exact.
  const region={x0:Math.max(0,cx-Math.max(7,w*.4)),x1:Math.min(255,cx+Math.max(7,w*.4)),y0:Math.max(0,r.y1-Math.max(8,h*.35)),y1:Math.min(191,r.y1+Math.max(10,h*.35))};
  for(let pi=0;pi<g.plans.length;pi++){
   const p=g.plans[pi],plan=p.plan;if(plan.u0>region.x1+2||plan.u1<region.x0-2||plan.v0>region.y1+2||plan.v1<region.y0-2)continue;
   for(const a of DQGeometry.scanlineCells(plan,2,region)){
    const k=[ri,p.mapId,p.pitch,a.u,a.v,Math.fround(a.scale)].join(':');let c=groups.get(k);
    const ck=pi*49152+a.v*256+a.u;let iv=resolved.get(ck);if(!iv){iv=DQGeometry.resolveCell(plan,a.u,a.v);resolved.set(ck,iv);}
    if(!iv.length)continue;
    if(!c){c={...a,mapId:p.mapId,pitch:p.pitch,region:ri,planIds:[],intervals:[]};groups.set(k,c);cells.push(c);}c.planIds.push(pi);c.intervals.push(iv);
   }
  }
 }
 return cells;
}
