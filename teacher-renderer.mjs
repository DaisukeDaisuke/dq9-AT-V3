// ROM geometry is decoded by the retained DQ9-AT source reader. This module
// builds the reference images only; it does not run the old classifier.
import {templateMatrix} from './legacy/web/monster-webgpu.mjs';
import {orientMonsterVertices,orderedMonsterDrawCalls,templateBoundsForViews} from './legacy/web/monster-render-state.mjs';
import {rasterTile} from './legacy/web/monster-cpu-template.mjs';

const shader=`
struct View { mvp:mat4x4<f32> };
@group(0) @binding(0) var<uniform> view:View;
@group(1) @binding(0) var tex:texture_2d<f32>;
@group(1) @binding(1) var samp:sampler;
struct In { @location(0) p:vec3<f32>,@location(1) uv:vec2<f32>,@location(2) color:vec3<f32> };
struct Out { @builtin(position) p:vec4<f32>,@location(0) uv:vec2<f32>,@location(1) color:vec3<f32> };
@vertex fn vs(v:In)->Out {return Out(view.mvp*vec4<f32>(v.p,1),v.uv,v.color);}
@fragment fn fs(v:Out)->@location(0) vec4<f32>{let c=textureSample(tex,samp,v.uv);if(c.a<=0.0){discard;}return vec4<f32>(c.rgb*v.color,c.a);}
`;
export class TeacherRenderer {
 static async create(device){
  const r=new TeacherRenderer(device);await r.init();return r;
 }
 constructor(device){this.d=device;this.assetKey=null;this.materialResources=[];this.materials=[];}
 async init(){
  const d=this.d,m=d.createShaderModule({code:shader}),info=await m.getCompilationInfo();
  if(info.messages.some(x=>x.type==='error'))throw Error(info.messages.map(x=>x.message).join('; '));
  this.viewLayout=d.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:'uniform',hasDynamicOffset:true,minBindingSize:64}}]});
  this.matLayout=d.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:'float'}},{binding:1,visibility:GPUShaderStage.FRAGMENT,sampler:{type:'filtering'}}]});
  const layout=d.createPipelineLayout({bindGroupLayouts:[this.viewLayout,this.matLayout]});
  this.pipelines=new Map();
  for(const cullMode of ['none','front','back'])for(const depthWriteEnabled of [true,false]){
   const p=await d.createRenderPipelineAsync({layout,vertex:{module:m,entryPoint:'vs',buffers:[{arrayStride:44,attributes:[{shaderLocation:0,offset:0,format:'float32x3'},{shaderLocation:1,offset:12,format:'float32x2'},{shaderLocation:2,offset:20,format:'float32x3'}]}]},fragment:{module:m,entryPoint:'fs',targets:[{format:'rgba8unorm',blend:{color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha',operation:'add'},alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha',operation:'add'}}}]},primitive:{topology:'triangle-list',frontFace:'ccw',cullMode},depthStencil:{format:'depth24plus',depthWriteEnabled,depthCompare:'less'}});
   this.pipelines.set(cullMode+':'+depthWriteEnabled,p);
  }
 }
 release(){for(const x of this.materialResources)x.destroy();this.materialResources=[];this.materials=[];this.assetKey=null;}
 bindMaterials(model){
  const key=model.modelId+':'+model.variant;
  if(this.assetKey===key)return;
  this.release();const d=this.d;
  for(const mat of model.materials){
   const tex=d.createTexture({size:[mat.width,mat.height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
   this.materialResources.push(tex);d.queue.writeTexture({texture:tex},mat.rgba,{bytesPerRow:mat.width*4,rowsPerImage:mat.height},[mat.width,mat.height]);
   const addr=axis=>mat.textureParams&(1<<(16+axis))?(mat.textureParams&(1<<(18+axis))?'mirror-repeat':'repeat'):'clamp-to-edge';
   const sampler=d.createSampler({magFilter:'nearest',minFilter:'nearest',addressModeU:addr(0),addressModeV:addr(1)});
   this.materials.push(d.createBindGroup({layout:this.matLayout,entries:[{binding:0,resource:tex.createView()},{binding:1,resource:sampler}]}));
  }
  this.assetKey=key;
 }
 async render(model,views,size=64,signal){
  if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
  const bounds=templateBoundsForViews(model,views),prepared={...model,templateBounds:bounds};
  const matrices=views.map(v=>templateMatrix(bounds,v.yaw,v.pitch));
  const physicalRadius=Math.hypot(...bounds.min.map((x,i)=>Math.max(Math.abs(x),Math.abs(bounds.max[i]))));
  const output=(rgba,i,backend)=>({rgba,width:size,height:size,anchorX:(matrices[i][12]+1)*size/2-.5,anchorY:(1-matrices[i][13])*size/2-.5,modelReferenceScale:Math.hypot(matrices[i][0],matrices[i][4],matrices[i][8])*size/2,modelRadius:physicalRadius,backend,view:views[i]});
  if(model.materials.some(m=>m.wireframe)){
   const out=[];for(let i=0;i<views.length;i++)out.push(output(await rasterTile(prepared,views[i],size,signal),i,'source-cpu-wireframe'));
   return out;
  }
  const d=this.d,cols=Math.min(4,views.length),rows=Math.ceil(views.length/cols),width=cols*size,height=rows*size,resources=[];
  const keep=x=>{resources.push(x);return x;};
  const buf=(data,usage)=>{const b=keep(d.createBuffer({size:Math.max(4,(data.byteLength+3)&~3),usage:usage|GPUBufferUsage.COPY_DST}));d.queue.writeBuffer(b,0,data);return b;};
  d.pushErrorScope('validation');
  let error,result;
  try{
   this.bindMaterials(model);
   const tex=keep(d.createTexture({size:[width,height],format:'rgba8unorm',usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC}));
   const dep=keep(d.createTexture({size:[width,height],format:'depth24plus',usage:GPUTextureUsage.RENDER_ATTACHMENT}));
   const stride=Math.ceil(64/d.limits.minUniformBufferOffsetAlignment)*d.limits.minUniformBufferOffsetAlignment;
   const uniform=new Float32Array(stride/4*views.length);matrices.forEach((m,i)=>uniform.set(m,i*stride/4));
   const ub=buf(uniform,GPUBufferUsage.UNIFORM),viewGroup=d.createBindGroup({layout:this.viewLayout,entries:[{binding:0,resource:{buffer:ub,size:64}}]});
   const ib=buf(model.indices,GPUBufferUsage.INDEX),shared=model.billboards?.length?null:buf(model.vertices,GPUBufferUsage.VERTEX);
   const e=d.createCommandEncoder(),colorView=tex.createView(),depthView=dep.createView();
   for(let i=0;i<views.length;i++){
    const v=orientMonsterVertices(model,views[i]),vb=shared??buf(v,GPUBufferUsage.VERTEX);
    const x=(i%cols)*size,y=Math.floor(i/cols)*size;
    const pass=e.beginRenderPass({colorAttachments:[{view:colorView,clearValue:{r:0,g:0,b:0,a:0},loadOp:i?'load':'clear',storeOp:'store'}],depthStencilAttachment:{view:depthView,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:'discard'}});
    pass.setViewport(x,y,size,size,0,1);pass.setScissorRect(x,y,size,size);pass.setBindGroup(0,viewGroup,[i*stride]);pass.setVertexBuffer(0,vb);pass.setIndexBuffer(ib,'uint32');
    for(const call of orderedMonsterDrawCalls(model,v,matrices[i])){
     const mat=model.materials[call.materialId];if(mat.cullBack&&mat.cullFront)continue;
     const key=(mat.cullBack?'back':mat.cullFront?'front':'none')+':'+(!mat.translucent||!!mat.depthWriteTranslucent);
     pass.setPipeline(this.pipelines.get(key));pass.setBindGroup(1,this.materials[call.materialId]);pass.drawIndexed(call.indexCount,1,call.firstIndex);
    }pass.end();
   }
   const pitch=Math.ceil(width*4/256)*256,read=keep(d.createBuffer({size:pitch*height,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}));
   e.copyTextureToBuffer({texture:tex},{buffer:read,bytesPerRow:pitch,rowsPerImage:height},[width,height]);d.queue.submit([e.finish()]);
   await read.mapAsync(GPUMapMode.READ);
   const a=new Uint8Array(read.getMappedRange());result=[];
   for(let i=0;i<views.length;i++){const tile=new Uint8ClampedArray(size*size*4),ox=(i%cols)*size,oy=Math.floor(i/cols)*size;for(let y=0;y<size;y++)tile.set(a.subarray((oy+y)*pitch+ox*4,(oy+y)*pitch+(ox+size)*4),y*size*4);result.push(output(tile,i,'webgpu'));}
   read.unmap();
  }catch(e){error=e;}
  const issue=await d.popErrorScope();for(const r of resources)r.destroy();
  if(error||issue)throw error??Error(issue.message);return result;
 }
}
