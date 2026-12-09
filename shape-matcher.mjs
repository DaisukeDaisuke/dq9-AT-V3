// Bidirectional silhouette overlap at the analytically predicted scale.
const WGSL=`
struct Cell { u:f32,v:f32,s:f32,pitch:f32,mapId:u32,region:u32 };
struct Teacher { ax:f32,ay:f32,referenceScale:f32,pitch:f32,mapId:u32,groupId:u32,area:u32,x0:i32,y0:i32,x1:i32,y1:i32,pad:u32 };
struct Region { x0:i32,y0:i32,x1:i32,y1:i32,area:u32,p0:u32,p1:u32,p2:u32 };
struct Params { cells:u32,teachers:u32,groups:u32,offset:u32,count:u32,p0:u32,p1:u32,p2:u32 };
@group(0) @binding(0) var<storage,read> cells:array<Cell>;
@group(0) @binding(1) var<storage,read> teachers:array<Teacher>;
@group(0) @binding(2) var<storage,read> masks:array<u32>;
@group(0) @binding(3) var<storage,read> regions:array<Region>;
@group(0) @binding(4) var<storage,read> observed:array<u32>;
@group(0) @binding(5) var<storage,read_write> best:array<atomic<u32>>;
@group(0) @binding(6) var<uniform> p:Params;
fn lowMask(n:u32)->u32 {if(n>=32u){return 0xffffffffu;}return (1u<<n)-1u;}
fn countSpan(region:u32,y:i32,l:i32,r:i32)->u32{
 if(l>r){return 0u;}
 let first=u32(l)/32u;let last=u32(r)/32u;let base=region*1536u+u32(y)*8u;var sum=0u;
 for(var w=first;w<=last;w++){let start=select(0u,u32(l)%32u,w==first);let end=select(32u,u32(r)%32u+1u,w==last);sum+=countOneBits(observed[base+w]&(lowMask(end)&~lowMask(start)));}
 return sum;
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3<u32>){
 if(id.x>=p.count){return;}
 let pair=id.x+p.offset;let ci=pair/p.teachers;let ti=pair%p.teachers;
 let a=cells[ci];let t=teachers[ti];if(a.mapId!=t.mapId||abs(a.pitch-t.pitch)>0.000002){return;}
 let r=regions[a.region];let s=a.s/t.referenceScale;if(s<=0.0){return;}
 let x0=max(0,i32(ceil(a.u+(f32(t.x0)-0.5-t.ax)*s)));let y0=max(0,i32(ceil(a.v+(f32(t.y0)-0.5-t.ay)*s)));
 let x1=min(255,i32(floor(a.u+(f32(t.x1)+0.5-t.ax)*s)));let y1=min(191,i32(floor(a.v+(f32(t.y1)+0.5-t.ay)*s)));
 if(x0>x1||y0>y1){return;}
 let overlap=max(0,min(x1,r.x1)-max(x0,r.x0)+1)*max(0,min(y1,r.y1)-max(y0,r.y0)+1);
 if(f32(overlap)<f32(r.area)*0.48){return;}
 let clipped=x0==0||y0==0||x1==255||y1==191;
 let approx=f32(t.area)*s*s;
 if(!clipped&&(approx<f32(r.area)*0.40||approx>f32(r.area)*2.4)){return;}
 var area=0u;var inter=0u;var unknown=0u;
 for(var y=y0;y<=y1;y++){
  let ty=i32(round((f32(y)-a.v)/s+t.ay));if(ty<0||ty>=64){continue;}
  // Enumerate set-bit runs in each 32-bit source word. Splitting a run
  // at the word boundary does not change its projected coverage.
  for(var wi=0u;wi<2u;wi++){
   var bits=masks[ti*128u+u32(ty)*2u+wi];
   while(bits!=0u){
    let begin=countTrailingZeros(bits);let len=countTrailingZeros(~(bits>>begin));
    let width=min(len,32u-begin);let end=begin+width-1u;
    bits &= ~(lowMask(width)<<begin);
    let tx0=i32(wi*32u+begin);let tx1=i32(wi*32u+end);
    var l=max(x0,i32(ceil(a.u+(f32(tx0)-0.5-t.ax)*s)));
    var r=min(x1,i32(floor(a.u+(f32(tx1)+0.5-t.ax)*s)));
    // Match the original nearest-neighbour round on half-pixel ties.
    if(l<=r&&i32(round((f32(l)-a.u)/s+t.ax))<tx0){l++;}
    if(l<=r&&i32(round((f32(r)-a.u)/s+t.ax))>tx1){r--;}
    if(l>r){continue;}
    if(y<36&&r>=202){unknown+=u32(r-max(202,l)+1);r=min(r,201);}
    if(l>r){continue;}
    area+=u32(r-l+1);inter+=countSpan(a.region,y,l,r);
   }
  }
 }
 if(area<8u||unknown>area/4u){return;}
 let i=min(f32(r.area),f32(inter));let ar=f32(area);
 let score=i/max(1.0,ar+f32(r.area)-i);
 if(score>=0.57){atomicMax(&best[ci*p.groups+t.groupId],(u32(round(clamp(score,0.0,1.0)*4095.0))<<20u)|(ti+1u));}
}
`;
const PIXEL_LOOP=` let stride=1;
 var area=0u;var inter=0u;var unknown=0u;
 for(var y=y0;y<=y1;y+=stride){
  let ty=i32(round((f32(y)-a.v)/s+t.ay));if(ty<0||ty>=64){continue;}
  for(var x=x0;x<=x1;x+=stride){
   let tx=i32(round((f32(x)-a.u)/s+t.ax));if(tx<0||tx>=64){continue;}
   if((masks[ti*128u+u32(ty)*2u+u32(tx)/32u]&(1u<<(u32(tx)%32u)))==0u){continue;}
   if(x>=202&&y<36){unknown++;continue;}
   area++;let k=u32(y*256+x);if((observed[a.region*1536u+k/32u]&(1u<<(k%32u)))!=0u){inter++;}
  }
 }
`;
const REFERENCE_WGSL=WGSL.slice(0,WGSL.indexOf(' var area=0u;'))+PIXEL_LOOP+WGSL.slice(WGSL.indexOf(' if(area<8u'));
export class ShapeMatcher{
 constructor(device,{reference=false}={}){this.d=device;this.reference=reference;}
 async init(){const d=this.d,m=d.createShaderModule({code:this.reference?REFERENCE_WGSL:WGSL}),i=await m.getCompilationInfo();const errors=i.messages.filter(x=>x.type==='error');if(errors.length)throw Error(errors.map(x=>x.message).join('; '));const l=d.createBindGroupLayout({entries:Array.from({length:7},(_,binding)=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:binding===6?{type:'uniform',hasDynamicOffset:true,minBindingSize:32}:{type:binding===5?'storage':'read-only-storage'}}))});this.pipeline=await d.createComputePipelineAsync({layout:d.createPipelineLayout({bindGroupLayouts:[l]}),compute:{module:m,entryPoint:'main'}});}
 buffer(a,usage=GPUBufferUsage.STORAGE){const b=this.d.createBuffer({size:Math.max(4,a.byteLength),usage:usage|GPUBufferUsage.COPY_DST});this.d.queue.writeBuffer(b,0,a);return b;}
 prepare(bank){
  this.header?.destroy();this.bits?.destroy();this.teachers=bank.teachers.filter(t=>t.shape?.area>0);
  const gs=new Map(),b=new ArrayBuffer(this.teachers.length*48),f=new Float32Array(b),u=new Uint32Array(b),m=new Uint32Array(this.teachers.length*128);
  this.teachers.forEach((t,i)=>{const g=t.mapId+':'+t.species,k=i*12,s=t.shape;if(!gs.has(g))gs.set(g,gs.size);f.set([s.ax,s.ay,t.referenceScale,t.pitch],k);u.set([t.mapId,gs.get(g),s.area,s.x0,s.y0,s.x1,s.y1,0],k+4);m.set(s.bits,i*128);});
  this.groups=gs.size;this.header=this.buffer(b);this.bits=this.buffer(m);
 }
 async match(cells,regions){
  const start=performance.now(),n=this.teachers.length,pairs=cells.length*n;if(!pairs)return {hits:[],pairs,ms:0};
  const chunk=Math.max(1,Math.min(Math.floor(32000000/n),Math.floor(this.d.limits.maxStorageBufferBindingSize/(4*Math.max(1,this.groups))))),hits=[];let overflow=false;
  for(let i=0;i<cells.length;i+=chunk){const r=await this.matchChunk(cells.slice(i,i+chunk),regions);overflow||=!!r.overflow;for(const h of r.hits)hits.push({...h,cell:h.cell+i});}
  hits.sort((a,b)=>b.score-a.score);return {hits,pairs,ms:performance.now()-start,overflow,chunks:Math.ceil(cells.length/chunk)};
 }
 async matchChunk(cells,regions){
  const start=performance.now(),d=this.d,n=this.teachers.length,pairs=cells.length*n;
  if(!pairs)return {hits:[],pairs,ms:0};if(pairs>100000000||cells.length*this.groups*4>d.limits.maxStorageBufferBindingSize)return {hits:[],pairs,ms:0,overflow:true};
  const c=new ArrayBuffer(cells.length*24),cf=new Float32Array(c),cu=new Uint32Array(c);
  cells.forEach((a,i)=>{cf.set([a.u,a.v,a.scale,a.pitch],i*6);cu.set([a.mapId,a.region],i*6+4);});
  const r=new Uint32Array(regions.length*8),m=new Uint32Array(regions.length*1536);
  regions.forEach((x,i)=>{r.set([x.x0,x.y0,x.x1,x.y1,x.area,0,0,0],i*8);m.set(x.bits,i*1536);});
  const size=cells.length*this.groups*4,limit=64*d.limits.maxComputeWorkgroupsPerDimension,stride=Math.ceil(32/d.limits.minUniformBufferOffsetAlignment)*d.limits.minUniformBufferOffsetAlignment,parts=Math.ceil(pairs/limit),params=new ArrayBuffer(parts*stride),pv=new Uint32Array(params);
  for(let i=0;i<parts;i++)pv.set([cells.length,n,this.groups,i*limit,Math.min(limit,pairs-i*limit),0,0,0],i*stride/4);
  const cb=this.buffer(c),rb=this.buffer(r),mb=this.buffer(m),pb=this.buffer(params,GPUBufferUsage.UNIFORM),out=d.createBuffer({size,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC}),read=d.createBuffer({size,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
  try{
   const group=d.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[cb,this.header,this.bits,rb,mb,out,pb].map((buffer,binding)=>({binding,resource:binding===6?{buffer,size:32}:{buffer}}))});
   const e=d.createCommandEncoder(),pass=e.beginComputePass();pass.setPipeline(this.pipeline);
   for(let i=0;i<parts;i++){pass.setBindGroup(0,group,[i*stride]);pass.dispatchWorkgroups(Math.ceil(Math.min(limit,pairs-i*limit)/64));}
   pass.end();e.copyBufferToBuffer(out,0,read,0,size);d.queue.submit([e.finish()]);await read.mapAsync(GPUMapMode.READ);const a=new Uint32Array(read.getMappedRange()),hits=[];
   for(let k=0;k<a.length;k++){const v=a[k];if(!v)continue;const cell=Math.floor(k/this.groups),teacher=(v&1048575)-1,{samples,shape,...t}=this.teachers[teacher];hits.push({...cells[cell],...t,cell,teacherIndex:teacher,score:(v>>>20)/4095,method:'silhouette',coverage:1});}
   read.unmap();hits.sort((a,b)=>b.score-a.score);return {hits,pairs,ms:performance.now()-start};
  }finally{for(const b of [cb,rb,mb,pb,out,read])b.destroy();}
 }
}
