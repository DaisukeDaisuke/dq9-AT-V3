/* Resident teacher bank; one GPU invocation per (analytic ROI cell, teacher). */
(function(g){
'use strict';
const shader=`
struct Cell { u:f32,v:f32,scale:f32,mapId:u32,pitch:f32,pad:u32 };
struct Teacher { start:u32,count:u32,referenceScale:f32,mapId:u32,pitch:f32,groupId:u32 };
struct Sample { x:f32,y:f32,color:u32,kind:u32,ox:f32,oy:f32,pad0:u32,pad1:u32 };
struct Params { width:u32,height:u32,cellCount:u32,teacherCount:u32,groupCount:u32,offset:u32,count:u32,threshold:f32,cellStart:u32,teacherStart:u32,pad0:u32,pad1:u32 };

@group(0) @binding(0) var<storage,read> frame:array<u32>;
@group(0) @binding(1) var<storage,read> cells:array<Cell>;
@group(0) @binding(2) var<storage,read> teachers:array<Teacher>;
@group(0) @binding(3) var<storage,read> points:array<Sample>;
@group(0) @binding(4) var<uniform> params:Params;
@group(0) @binding(5) var<storage,read_write> winners:array<atomic<u32>>;
fn rgb(x:u32)->vec3<f32>{return vec3<f32>(f32(x&255u),f32((x>>8u)&255u),f32((x>>16u)&255u))/255.0;}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3<u32>){
 if(gid.x>=params.count){return;}
 let pair=gid.x+params.offset;
 let ci=params.cellStart+pair/params.teacherCount;let ti=params.teacherStart+pair%params.teacherCount;
 if(ci>=params.cellCount){return;}
 let a=cells[ci];let t=teachers[ti];
 if(t.mapId!=0u&&(a.mapId!=t.mapId||abs(a.pitch-t.pitch)>0.000002)){return;}
 let ratio=a.scale/t.referenceScale;
 let coarse=params.threshold<0.0;let threshold=abs(params.threshold);
 var visible=0u;var similar=0u;var error=0.0;var border=0u;var borderGood=0u;var borderTotal=0u;var outlineChecked=false;
 for(var i=0u;i<t.count;i++){
  let p=points[t.start+i];if(p.kind==0u&&!outlineChecked){outlineChecked=true;if(!coarse&&borderTotal>=6u&&(border<6u||borderGood*2u<border)){return;}}if(p.kind==1u){borderTotal++;}let x=i32(floor(a.u+p.x*ratio+0.5));let y=i32(floor(a.v+p.y*ratio+0.5));
  if(x<0||y<0||x>=i32(params.width)||y>=i32(params.height)){continue;}
  let actual=frame[u32(y)*params.width+u32(x)];if(params.pad0!=0u&&(actual>>24u)==0u){return;}
  let d=rgb(actual)-rgb(p.color);
  let e=dot(d,d)/3.0;error+=min(e,0.25);visible++;
  if(e<=0.035){similar++;}
  if(p.kind==1u){let ox=i32(floor(a.u+p.ox*ratio+0.5));let oy=i32(floor(a.v+p.oy*ratio+0.5));if((ox!=x||oy!=y)&&ox>=0&&oy>=0&&ox<i32(params.width)&&oy<i32(params.height)){let other=frame[u32(oy)*params.width+u32(ox)];if(params.pad0!=0u&&(other>>24u)==0u){return;}let outside=rgb(other);let contrast=rgb(frame[u32(y)*params.width+u32(x)])-outside;border++;if(dot(contrast,contrast)/3.0>=0.012&&e<=0.08){borderGood++;}}}
  // Even if all unvisited samples match perfectly, this score cannot pass.
  // This is a true upper bound (also when samples are clipped).
  let remaining=t.count-i-1u;
  let possible=visible+remaining;
  if(possible>0u){let upper=0.6*f32(similar+remaining)/f32(possible)+0.4*(1.0-error/(0.25*f32(possible)));let edgeUpper=select(1.0,f32(borderGood)/f32(max(border,1u)),outlineChecked&&borderTotal>=6u);if(0.8*upper+0.2*edgeUpper<threshold){return;}}
 }
 let coverage=f32(visible)/f32(t.count);
 if(visible<8u||coverage<0.70){return;}
 let colorScore=0.6*f32(similar)/f32(visible)+0.4*(1.0-error/(0.25*f32(visible)));
 if(!coarse&&borderTotal>=6u&&(border<6u||borderGood*2u<border)){return;}
 if(coarse&&borderTotal>=6u&&border>=5u&&borderGood<2u){return;}
 let outline=select(colorScore,f32(borderGood)/f32(max(border,1u)),borderTotal>=6u);
 let score=0.8*colorScore+0.2*outline;
 // Clipping removes negative evidence; require stronger support in that case.
 let required=select(max(threshold,select(0.96,0.86,coarse)),threshold,coverage>=0.95);
 if(score>=required){
  let code=(u32(round(clamp(score,0.0,1.0)*4095.0))<<20u)|(ti+1u);
  atomicMax(&winners[ci*params.groupCount+t.groupId],code);
 }
}
`;
function pack(r,g,b){return (r|(g<<8)|(b<<16))>>>0;}
function teacherSamples(t,max=64){
 if(!(t.width>0&&t.height>0&&t.rgba.length===t.width*t.height*4&&Number.isFinite(t.anchorX)&&Number.isFinite(t.anchorY)&&Number.isFinite(t.referenceScale)&&t.referenceScale>0))throw Error('Teacher requires RGBA, foot anchor and calibrated referenceScale');
 const all=[],edges=[],alpha=(x,y)=>x>=0&&y>=0&&x<t.width&&y<t.height?t.rgba[4*(y*t.width+x)+3]:0;
 for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){
  const i=4*(y*t.width+x);if(t.rgba[i+3]<240)continue;
  const sample={x:x-t.anchorX,y:y-t.anchorY,color:pack(t.rgba[i],t.rgba[i+1],t.rgba[i+2]),kind:0,ox:0,oy:0};all.push(sample);
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
   // Only actual transparent background inside the reference tile establishes
   // an outline; a cropped opaque image does not have this evidence.
   if(x+dx*2<0||x+dx*2>=t.width||y+dy*2<0||y+dy*2>=t.height||alpha(x+dx,y+dy)>32||alpha(x+dx*2,y+dy*2)>32)continue;
   const ix=alpha(x-dx,y-dy)>=240?x-dx:x,iy=alpha(x-dx,y-dy)>=240?y-dy:y,j=4*(iy*t.width+ix);
   edges.push({x:ix-t.anchorX,y:iy-t.anchorY,color:pack(t.rgba[j],t.rgba[j+1],t.rgba[j+2]),kind:1,ox:x+dx*2-t.anchorX,oy:y+dy*2-t.anchorY});break;
  }
 }
 if(all.length<8)throw Error('Teacher must have >=8 opaque pixels');
 const sample=(list,n)=>{n=Math.min(n,list.length);return Array.from({length:n},(_,i)=>list[Math.floor((i+.5)*list.length/n)]);};
 const e=edges.length>=6?sample(edges,16):[],p=sample(all,Math.max(8,max-e.length));
 const shuffle=xs=>xs.map((v,i)=>[v,(i*2654435761)>>>0]).sort((a,b)=>a[1]-b[1]).map(a=>a[0]);
 return [...shuffle(e),...shuffle(p)];
}
class Matcher{
 static async create(){if(!navigator.gpu)throw Error('WebGPU unavailable');const a=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});if(!a)throw Error('No WebGPU adapter');const d=await a.requestDevice();const m=new Matcher(d);const module=d.createShaderModule({code:shader});const info=await module.getCompilationInfo();const errors=info.messages.filter(x=>x.type==='error');if(errors.length)throw Error(errors.map(x=>x.message).join('; '));const layout=d.createBindGroupLayout({entries:[0,1,2,3,4,5].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:binding===4?{type:'uniform',hasDynamicOffset:true,minBindingSize:48}:{type:binding===5?'storage':'read-only-storage'}}))});m.pipeline=await d.createComputePipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[layout]}),compute:{module,entryPoint:'main'}});return m;}
 constructor(device){this.device=device;this.bank=[];this.scratch=new Map();}
 scratchBuffer(key,bytes,usage){const current=this.scratch.get(key);if(current&&current.size>=bytes)return current;current?.destroy();let size=Math.max(4,Math.ceil(bytes/4)*4);const b=this.device.createBuffer({size,usage});this.scratch.set(key,b);return b;}
 buffer(data,usage){const d=this.device,b=d.createBuffer({size:Math.max(4,data.byteLength),usage:usage|GPUBufferUsage.COPY_DST});d.queue.writeBuffer(b,0,data);return b;}
 prepare(teachers){
  if(!teachers.length)throw Error('No teacher images');if(teachers.length>=1048575)throw Error('Teacher ID exceeds packed GPU output');
  const groupKey=t=>(t.mapId??0)+':'+(t.species??t.id);
  teachers=teachers.slice().sort((a,b)=>groupKey(a).localeCompare(groupKey(b)));
  const groups=new Map(),ranges=new Map();
  for(let i=0;i<teachers.length;i++){const key=groupKey(teachers[i]);if(!groups.has(key)){groups.set(key,groups.size);ranges.set(key,{start:i,count:0});}ranges.get(key).count++;}
  this.groupCount=groups.size;this.groupRanges=ranges;
  const samples=teachers.map(t=>{const a=t.samples??teacherSamples(t);if(!Number.isFinite(t.referenceScale)||t.referenceScale<=0||!Array.isArray(a)||a.length<8||a.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isInteger(p.color)))throw Error('Invalid prebuilt teacher');return a;}),n=samples.reduce((a,b)=>a+b.length,0);
  const headers=new ArrayBuffer(24*teachers.length),points=new ArrayBuffer(32*n),h=new DataView(headers),p=new DataView(points);let off=0;
  for(let i=0;i<teachers.length;i++){const t=teachers[i],s=samples[i];h.setUint32(24*i,off,true);h.setUint32(24*i+4,s.length,true);h.setFloat32(24*i+8,t.referenceScale,true);h.setUint32(24*i+12,t.mapId??0,true);h.setFloat32(24*i+16,t.pitch??0,true);h.setUint32(24*i+20,groups.get((t.mapId??0)+':'+(t.species??t.id)),true);
   for(const v of s){p.setFloat32(off*32,v.x,true);p.setFloat32(off*32+4,v.y,true);p.setUint32(off*32+8,v.color,true);p.setUint32(off*32+12,v.kind??0,true);p.setFloat32(off*32+16,v.ox??0,true);p.setFloat32(off*32+20,v.oy??0,true);off++;}
  }
  this.header?.destroy();this.points?.destroy();this.header=this.buffer(headers,GPUBufferUsage.STORAGE);this.points=this.buffer(points,GPUBufferUsage.STORAGE);
  this.samples=samples;this.bank=teachers.map(({samples,shape,rgba,width,height,anchorX,anchorY,...meta})=>meta);return {teachers:teachers.length,samples:n};
 }
 async match(frame,anchors,{threshold=0.88,capacity=100000,coarse=false}={}){
  const start=performance.now(),d=this.device;
  if(!this.bank.length)throw Error('Teacher bank not initialized');
  if(!Number.isSafeInteger(frame.width)||!Number.isSafeInteger(frame.height)||frame.rgba.length!==4*frame.width*frame.height)throw Error('Invalid frame');
  if(!anchors.length)return {hits:[],elapsedMs:0,pairs:0};
  const jobs=[];
  for(let start=0;start<anchors.length;){const key=anchors[start].groupKey;let end=start+1;while(end<anchors.length&&anchors[end].groupKey===key)end++;
   const range=key===undefined?{start:0,count:this.bank.length}:this.groupRanges.get(key);
   if(range)jobs.push({start,count:end-start,teacherStart:range.start,teacherCount:range.count,pairs:(end-start)*range.count});start=end;
  }
  const pairs=jobs.reduce((n,j)=>n+j.pairs,0);
  if(!pairs)return {hits:[],elapsedMs:0,pairs:0};
  if(!Number.isSafeInteger(pairs)||pairs>0xffffffff||capacity<1||16+16*capacity>d.limits.maxStorageBufferBindingSize)throw Error('GPU work budget exceeded');
  // ImageData already uses packed little-endian RGBA. The shader ignores A.
  const f=frame.rgba.byteOffset%4===0?new Uint32Array(frame.rgba.buffer,frame.rgba.byteOffset,frame.width*frame.height):new Uint32Array(frame.width*frame.height);
  if(frame.rgba.byteOffset%4!==0)for(let i=0;i<f.length;i++)f[i]=(pack(frame.rgba[i*4],frame.rgba[i*4+1],frame.rgba[i*4+2])|(frame.rgba[i*4+3]<<24))>>>0;
  const c=new ArrayBuffer(anchors.length*24),cf=new Float32Array(c),cu=new Uint32Array(c);
  for(let i=0;i<anchors.length;i++){const a=anchors[i],k=i*6;if(!Number.isFinite(a.u)||!Number.isFinite(a.v)||!Number.isFinite(a.scale)||a.scale<=0)throw Error('Invalid analytic cell');cf[k]=a.u;cf[k+1]=a.v;cf[k+2]=a.scale;cu[k+3]=a.mapId??0;cf[k+4]=a.pitch??0;}
  const slots=anchors.length*this.groupCount,outputBytes=4*slots;
  if(!Number.isSafeInteger(slots)||outputBytes>d.limits.maxStorageBufferBindingSize)throw Error('GPU winner buffer exceeds limit');
  const usage=GPUBufferUsage,fb=this.scratchBuffer('frame',f.byteLength,usage.STORAGE|usage.COPY_DST),cb=this.scratchBuffer('cells',c.byteLength,usage.STORAGE|usage.COPY_DST),out=this.scratchBuffer('out',outputBytes,usage.STORAGE|usage.COPY_SRC|usage.COPY_DST),read=this.scratchBuffer('read',outputBytes,usage.COPY_DST|usage.MAP_READ);
  d.queue.writeBuffer(fb,0,f);d.queue.writeBuffer(cb,0,c);
  const limit=64*d.limits.maxComputeWorkgroupsPerDimension,dispatches=[];
  for(const job of jobs)for(let offset=0;offset<job.pairs;offset+=limit)dispatches.push({job,offset,n:Math.min(limit,job.pairs-offset)});
  const stride=Math.ceil(48/d.limits.minUniformBufferOffsetAlignment)*d.limits.minUniformBufferOffsetAlignment,uniform=new ArrayBuffer(stride*dispatches.length),view=new DataView(uniform),params=this.scratchBuffer('params',uniform.byteLength,usage.UNIFORM|usage.COPY_DST);
  for(let i=0;i<dispatches.length;i++){const {job,offset,n}=dispatches[i],p=i*stride;[frame.width,frame.height,anchors.length,job.teacherCount,this.groupCount,offset,n].forEach((x,j)=>view.setUint32(p+j*4,x,true));view.setFloat32(p+28,coarse?-Math.abs(threshold):Math.abs(threshold),true);view.setUint32(p+32,job.start,true);view.setUint32(p+36,job.teacherStart,true);view.setUint32(p+40,frame.hasMask?1:0,true);}
  d.queue.writeBuffer(params,0,uniform);
  let hits=[],mapped=false;
  try{
   const group=d.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[fb,cb,this.header,this.points,params,out].map((buffer,binding)=>({binding,resource:binding===4?{buffer,size:48}:{buffer}}))});
   const e=d.createCommandEncoder();e.clearBuffer(out,0,outputBytes);const pass=e.beginComputePass();pass.setPipeline(this.pipeline);
   for(let i=0;i<dispatches.length;i++){pass.setBindGroup(0,group,[i*stride]);pass.dispatchWorkgroups(Math.ceil(dispatches[i].n/64));}
   pass.end();e.copyBufferToBuffer(out,0,read,0,outputBytes);d.queue.submit([e.finish()]);await read.mapAsync(GPUMapMode.READ,0,outputBytes);mapped=true;
   const codes=new Uint32Array(read.getMappedRange(0,outputBytes));let total=0;
   for(let k=0;k<codes.length;k++){const code=codes[k];if(!code)continue;total++;if(total>capacity)continue;const cell=Math.floor(k/this.groupCount),teacher=(code&1048575)-1,a=anchors[cell],t=this.bank[teacher],samples=this.samples[teacher],ratio=a.scale/t.referenceScale;let visible=0;
    if(coarse){hits.push({cell,teacher,score:(code>>>20)/4095,species:t.species,mapId:t.mapId,u:a.u,v:a.v,scale:a.scale,pitch:a.pitch});continue;}
    for(const p of samples){const x=Math.round(a.u+p.x*ratio),y=Math.round(a.v+p.y*ratio);if(x>=0&&y>=0&&x<frame.width&&y<frame.height)visible++;}
    hits.push({...a,...t,cell,teacher,score:(code>>>20)/4095,coverage:visible/samples.length});
   }read.unmap();mapped=false;
   if(total>capacity)return{hits:[],overflow:true,total,pairs,elapsedMs:performance.now()-start};
   hits.sort((a,b)=>b.score-a.score);return {hits,pairs,total,elapsedMs:performance.now()-start};
  }finally{if(mapped)read.unmap();}
 }
}
g.DQMatcher={Matcher,teacherSamples};
})(globalThis);
