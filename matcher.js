/* Resident teacher bank; one GPU invocation per (analytic ROI cell, teacher). */
(function(g){
'use strict';
const shader=`
struct Cell { u:f32,v:f32,scale:f32,mapId:u32,pitch:f32,pad:u32 };
struct Teacher { start:u32,count:u32,referenceScale:f32,mapId:u32,pitch:f32,pad:u32 };
struct Sample { x:f32,y:f32,color:u32,pad:u32 };
struct Params { width:u32,height:u32,cellCount:u32,teacherCount:u32,capacity:u32,offset:u32,count:u32,threshold:f32 };
struct Hit { cell:u32,teacher:u32,score:f32,coverage:f32 };
struct Output { count:atomic<u32>,pad0:u32,pad1:u32,pad2:u32,hits:array<Hit> };
@group(0) @binding(0) var<storage,read> frame:array<u32>;
@group(0) @binding(1) var<storage,read> cells:array<Cell>;
@group(0) @binding(2) var<storage,read> teachers:array<Teacher>;
@group(0) @binding(3) var<storage,read> points:array<Sample>;
@group(0) @binding(4) var<uniform> params:Params;
@group(0) @binding(5) var<storage,read_write> output:Output;
fn rgb(x:u32)->vec3<f32>{return vec3<f32>(f32(x&255u),f32((x>>8u)&255u),f32((x>>16u)&255u))/255.0;}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3<u32>){
 if(gid.x>=params.count){return;}
 let pair=gid.x+params.offset;
 let ci=pair/params.teacherCount;let ti=pair%params.teacherCount;
 if(ci>=params.cellCount){return;}
 let a=cells[ci];let t=teachers[ti];
 if(t.mapId!=0u&&(a.mapId!=t.mapId||abs(a.pitch-t.pitch)>0.000002)){return;}
 let ratio=a.scale/t.referenceScale;
 var visible=0u;var similar=0u;var error=0.0;
 for(var i=0u;i<t.count;i++){
  let p=points[t.start+i];let x=i32(floor(a.u+p.x*ratio+0.5));let y=i32(floor(a.v+p.y*ratio+0.5));
  if(x<0||y<0||x>=i32(params.width)||y>=i32(params.height)){continue;}
  let d=rgb(frame[u32(y)*params.width+u32(x)])-rgb(p.color);
  let e=dot(d,d)/3.0;error+=min(e,0.25);visible++;
  if(e<=0.035){similar++;}
  // Even if all unvisited samples match perfectly, this score cannot pass.
  // This is a true upper bound (also when samples are clipped).
  let remaining=t.count-i-1u;
  let possible=visible+remaining;
  if(possible>0u){let upper=0.6*f32(similar+remaining)/f32(possible)+0.4*(1.0-error/(0.25*f32(possible)));if(upper<params.threshold){return;}}
 }
 let coverage=f32(visible)/f32(t.count);
 if(visible<8u||coverage<0.5){return;}
 let score=0.6*f32(similar)/f32(visible)+0.4*(1.0-error/(0.25*f32(visible)));
 if(score>=params.threshold){
  let idx=atomicAdd(&output.count,1u);
  if(idx<params.capacity){output.hits[idx]=Hit(ci,ti,score,coverage);}
 }
}
`;
function pack(r,g,b){return (r|(g<<8)|(b<<16))>>>0;}
function teacherSamples(t,max=64){
 if(!(t.width>0&&t.height>0&&t.rgba.length===t.width*t.height*4&&Number.isFinite(t.anchorX)&&Number.isFinite(t.anchorY)&&Number.isFinite(t.referenceScale)&&t.referenceScale>0))throw Error('Teacher requires RGBA, foot anchor and calibrated referenceScale');
 const all=[];
 for(let y=0;y<t.height;y++)for(let x=0;x<t.width;x++){const i=4*(y*t.width+x);if(t.rgba[i+3]>=240)all.push({x:x-t.anchorX,y:y-t.anchorY,color:pack(...t.rgba.slice(i,i+3))});}
 if(all.length<8)throw Error('Teacher must have >=8 opaque pixels');
 const n=Math.min(max,all.length),samples=Array.from({length:n},(_,i)=>all[Math.floor((i+0.5)*all.length/n)]);
 // Deterministic interleaving gives early-out samples across the entire body.
 const out=[];const order=Array.from({length:n},(_,i)=>i).sort((a,b)=>(((a*2654435761)>>>0)-((b*2654435761)>>>0)));for(const i of order)out.push(samples[i]);return out;
}
class Matcher{
 static async create(){if(!navigator.gpu)throw Error('WebGPU unavailable');const a=await navigator.gpu.requestAdapter();if(!a)throw Error('No WebGPU adapter');const d=await a.requestDevice();const m=new Matcher(d);const module=d.createShaderModule({code:shader});const info=await module.getCompilationInfo();const errors=info.messages.filter(x=>x.type==='error');if(errors.length)throw Error(errors.map(x=>x.message).join('; '));m.pipeline=await d.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});return m;}
 constructor(device){this.device=device;this.bank=[];}
 buffer(data,usage){const d=this.device,b=d.createBuffer({size:Math.max(4,data.byteLength),usage:usage|GPUBufferUsage.COPY_DST});d.queue.writeBuffer(b,0,data);return b;}
 prepare(teachers){
  if(!teachers.length)throw Error('No teacher images');
  const samples=teachers.map(t=>{const a=t.samples??teacherSamples(t);if(!Number.isFinite(t.referenceScale)||t.referenceScale<=0||!Array.isArray(a)||a.length<8||a.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isInteger(p.color)))throw Error('Invalid prebuilt teacher');return a;}),n=samples.reduce((a,b)=>a+b.length,0);
  const headers=new ArrayBuffer(24*teachers.length),points=new ArrayBuffer(16*n),h=new DataView(headers),p=new DataView(points);let off=0;
  for(let i=0;i<teachers.length;i++){const t=teachers[i],s=samples[i];h.setUint32(24*i,off,true);h.setUint32(24*i+4,s.length,true);h.setFloat32(24*i+8,t.referenceScale,true);h.setUint32(24*i+12,t.mapId??0,true);h.setFloat32(24*i+16,t.pitch??0,true);
   for(const v of s){p.setFloat32(off*16,v.x,true);p.setFloat32(off*16+4,v.y,true);p.setUint32(off*16+8,v.color,true);off++;}
  }
  this.header?.destroy();this.points?.destroy();this.header=this.buffer(headers,GPUBufferUsage.STORAGE);this.points=this.buffer(points,GPUBufferUsage.STORAGE);
  this.bank=teachers.map(({samples,rgba,width,height,anchorX,anchorY,...meta})=>meta);return {teachers:teachers.length,samples:n};
 }
 async match(frame,anchors,{threshold=0.88,capacity=100000}={}){
  const start=performance.now(),d=this.device;
  if(!this.bank.length)throw Error('Teacher bank not initialized');
  if(!Number.isSafeInteger(frame.width)||!Number.isSafeInteger(frame.height)||frame.rgba.length!==4*frame.width*frame.height)throw Error('Invalid frame');
  if(!anchors.length)return {hits:[],elapsedMs:0,pairs:0};
  const pairs=anchors.length*this.bank.length;
  if(!Number.isSafeInteger(pairs)||pairs>0xffffffff||capacity<1||16+16*capacity>d.limits.maxStorageBufferBindingSize)throw Error('GPU work budget exceeded');
  const f=new Uint32Array(frame.width*frame.height);for(let i=0;i<f.length;i++)f[i]=pack(frame.rgba[i*4],frame.rgba[i*4+1],frame.rgba[i*4+2]);
  const c=new ArrayBuffer(anchors.length*24),cf=new DataView(c);for(let i=0;i<anchors.length;i++){const a=anchors[i];if(![a.u,a.v,a.scale].every(Number.isFinite)||a.scale<=0)throw Error('Invalid analytic cell');cf.setFloat32(i*24,a.u,true);cf.setFloat32(i*24+4,a.v,true);cf.setFloat32(i*24+8,a.scale,true);cf.setUint32(i*24+12,a.mapId??0,true);cf.setFloat32(i*24+16,a.pitch??0,true);}
  capacity=Math.min(capacity,pairs);const usage=GPUBufferUsage,fb=this.buffer(f,usage.STORAGE),cb=this.buffer(c,usage.STORAGE),out=d.createBuffer({size:16+16*capacity,usage:usage.STORAGE|usage.COPY_SRC|usage.COPY_DST}),params=d.createBuffer({size:32,usage:usage.UNIFORM|usage.COPY_DST});
  const read=d.createBuffer({size:16+16*capacity,usage:usage.COPY_DST|usage.MAP_READ}),buffers=[fb,cb,out,params,read];let hits=[];
  try{
   const group=d.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[fb,cb,this.header,this.points,params,out].map((buffer,binding)=>({binding,resource:{buffer}}))});
   d.queue.writeBuffer(out,0,new Uint32Array(4));const limit=64*d.limits.maxComputeWorkgroupsPerDimension;
   for(let offset=0;offset<pairs;offset+=limit){const n=Math.min(limit,pairs-offset),p=new ArrayBuffer(32),v=new DataView(p);[frame.width,frame.height,anchors.length,this.bank.length,capacity,offset,n].forEach((x,i)=>v.setUint32(i*4,x,true));v.setFloat32(28,threshold,true);d.queue.writeBuffer(params,0,p);
    const e=d.createCommandEncoder(),pass=e.beginComputePass();pass.setPipeline(this.pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(Math.ceil(n/64));pass.end();d.queue.submit([e.finish()]);
   }
   const e=d.createCommandEncoder();e.copyBufferToBuffer(out,0,read,0,16+16*capacity);d.queue.submit([e.finish()]);await read.mapAsync(GPUMapMode.READ);
   const v=new DataView(read.getMappedRange()),total=v.getUint32(0,true);
   if(total>capacity){read.unmap();return {hits:[],overflow:true,total,pairs,elapsedMs:performance.now()-start};}
   for(let i=0;i<total;i++){const p=16+i*16,cell=v.getUint32(p,true),teacher=v.getUint32(p+4,true);hits.push({...anchors[cell],...this.bank[teacher],cell,teacher,score:v.getFloat32(p+8,true),coverage:v.getFloat32(p+12,true)});}read.unmap();
   hits.sort((a,b)=>b.score-a.score);return {hits,pairs,total,elapsedMs:performance.now()-start};
  }finally{for(const b of buffers)b.destroy();}
 }
}
g.DQMatcher={Matcher,teacherSamples};
})(globalThis);
