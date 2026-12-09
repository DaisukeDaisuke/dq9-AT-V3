import {RomInputs,videoLayout,buildTeachers} from './source-runtime.mjs';
const $=id=>document.getElementById(id),v=$('video'),top=$('top'),bottom=$('bottom'),tc=top.getContext('2d',{willReadFrequently:true}),bc=bottom.getContext('2d',{willReadFrequently:true});
let source,matcher,ready=false,busy=false,running=false,controller=null,epoch=0,url,stream,layout,last,bankKey='',bank=null,bankCache=new Map();
const state={phase:'idle',result:null,progress:null,source:null};globalThis.dq9={state};
const status=(phase,msg)=>{state.phase=phase;$('status').textContent=msg;};
const diag=x=>{$('diagnostics').textContent=JSON.stringify(x,null,2);};
const report=x=>{last=x;state.result=x;$('results').textContent=JSON.stringify(x,null,2);};
const progress=x=>{state.progress=x;status(x.stage,JSON.stringify(x));};
function enabled(){const ok=ready&&v.readyState>=2&&!busy;$('start').disabled=$('once').disabled=!ok;}
function stop(){running=false;epoch++;controller?.abort();v.pause();enabled();}
function abort(signal){if(signal.aborted)throw new DOMException('中止','AbortError');}
function put(can,img){can.width=img.width;can.height=img.height;can.getContext('2d').putImageData(new ImageData(img.rgba,img.width,img.height),0,0);}
function frame(ctx,r){ctx.drawImage(v,...r,0,0,256,192);return {width:256,height:192,rgba:ctx.getImageData(0,0,256,192).data};}
function capture(){
 if(v.readyState<2)throw Error('映像が未準備です');
 layout??=videoLayout(v);if(!layout)throw Error('上下・左右のDS画面を自動検出できません');
 return{upper:frame(tc,layout.upper),lower:frame(bc,layout.lower),time:v.currentTime};
}
$('rom').onchange=async()=>{
 stop();const file=$('rom').files[0];if(!file)return;ready=false;enabled();bankKey='';bankCache.clear();bank=null;source=null;state.source=null;
 try{status('rom-loading','ROM解析中');source=await RomInputs.create(await file.arrayBuffer(),{progress});matcher??=await DQMatcher.Matcher.create();ready=true;state.source={mapRecords:source.catalog.maps.length,mapReferences:source.refs.length,mapReferenceErrors:source.mapErrors,modelResources:source.models.size,yawSource:source.yawSource,scaleRule:source.scaleRule};diag(state.source);status('ready','ROM準備完了。映像を選択して自動認識開始。');}
 catch(e){status('error',String(e.stack||e));}finally{enabled();}
};
function resetVideo(){stop();layout=null;if(source)source.last=[];if(url)URL.revokeObjectURL(url);stream?.getTracks().forEach(t=>t.stop());stream=null;v.srcObject=null;last=null;state.result=null;}
$('movie').onchange=()=>{resetVideo();const f=$('movie').files[0];if(f){url=URL.createObjectURL(f);v.src=url;v.load();}};
$('screen').onclick=async()=>{resetVideo();try{stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});v.srcObject=stream;await v.play();v.pause();}catch(e){status('error',String(e));}};
v.addEventListener('loadeddata',enabled);v.addEventListener('seeked',()=>{if(source)source.last=[];enabled();});
$('jump').onclick=()=>{stop();v.currentTime=Number($('seek').value);};
$('stop').onclick=stop;
// Pitches describe the teacher viewpoint only. Camera yaw stays continuous.
// Ordinary pitch uses ROM value; area blends use a bounded 5° teacher bin.
function templatePitch(c){return Math.round((c.source.includes('type4')?Math.round(c.pitch/(Math.PI/36))*Math.PI/36:c.pitch)*1e6)/1e6;}
function groupHits(hits){
 const out=[];
 for(const h of hits){let g=out.find(x=>Math.hypot(x.u-h.u,x.v-h.v)<=4);if(!g){g={u:h.u,v:h.v,hits:[]};out.push(g);}g.hits.push(h);}
 return out;
}
function compact(h){return {node:h.node,edge:h.edge,heightSource:h.heightSource,markerInterval:h.markerInterval,species:h.species,teacher:h.id,modelId:h.modelId,pose:h.clip,frame:h.frame,orientation:h.yaw,scale:h.scale,score:h.score,coverage:h.coverage,lo:h.lo,hi:h.hi};}
async function analyze(signal){
 const started=performance.now(),f=capture(),t0=performance.now();
 const rows=await source.identify(f.upper,{signal,progress});abort(signal);
 const mapMs=performance.now()-t0;
 if(!rows.length){report({status:'map-unobserved',time:f.time,mapMs,contexts:[],spawnEvents:[]});status('map-unobserved','マップが識別できないフレーム');return;}
 put($('reference'),rows[0].ref.image);
 const mapNameEvidence=source.nameEvidence;
 const maps=rows.map(r=>({reference:r.ref.path,mapIds:r.ref.records.map(m=>m.mapId),error:r.error,structure:r.structure,transform:r.transform,registration:r.registration}));
 const t1=performance.now(),input=source.positions(f.upper,rows),positionMs=performance.now()-t1;
 if(!input.positions.length){report({status:'position-unobserved',time:f.time,maps,mapMs,positionMs,diagnostics:input.diagnostics,contexts:[],spawnEvents:[]});status('position-unobserved','マップは識別。主人公の世界座標候補が得られません。');return;}
 const t2=performance.now(),contexts=[];
 for(const p of input.positions)for(const camera of source.cameras(p))contexts.push({p,camera,pitch:templatePitch(camera),id:contexts.length});
 const cameraMs=performance.now()-t2,mapIds=[...new Set(contexts.map(x=>x.p.record.mapId))].sort((a,b)=>a-b),pitches=[...new Set(contexts.map(x=>x.pitch))].sort((a,b)=>a-b),key=JSON.stringify([mapIds,pitches]);
 const prebuildStarted=performance.now();let prebuildMs=0;
 if(key!==bankKey){
  bank=bankCache.get(key);
  if(!bank){const plan=source.modelPlan(mapIds);status('teacher-prebuild','ROMモデルから教師画像を生成中');bank=await buildTeachers(source,plan,matcher,{pitches,signal,progress});abort(signal);if(bankCache.size>=2)bankCache.delete(bankCache.keys().next().value);bankCache.set(key,bank);}
  const info=matcher.prepare(bank.teachers);bankKey=key;prebuildMs=performance.now()-prebuildStarted;state.bank={key,mapIds,pitches,info,coverage:bank.coverage,errors:bank.errors,extentByMap:[...bank.extentByMap]};diag({source:state.source,bank:state.bank});
 }
 abort(signal);
 const projectStarted=performance.now(),anchors=[],summaries=[];
 for(const c of contexts){const {p,camera,id,pitch}=c,extent=bank.extentByMap.get(p.record.mapId);
  if(!(extent>0)){summaries.push({id,mapId:p.record.mapId,status:'no-teachers',player:p.player});continue;}
  const graph=source.projectionGraph(p);
  const cells=DQGeometry.anchors(graph,p.player,camera,{extent,pixelStep:1,scalePixelStep:1,playerBounds:p.coordinate.bounds});
  if(anchors.length+cells.length>200000)throw Error('ROI候補上限を超えました。フレーム認識は未完了。');
  for(const a of cells)anchors.push({...a,contextId:id,mapId:p.record.mapId,pitch});
  summaries.push({id,mapId:p.record.mapId,mapName:p.record.name,reference:p.reference,player:p.player,marker:p.marker,camera,nodes:p.graph.nodes.length,cells:cells.length,modelRadius:extent,floorUnsupported:p.floorUnsupported});
 }
 // Identical f32 projections share GPU work, but retain all world/node hypotheses.
 const unique=[],provenance=[],index=new Map();
 for(const a of anchors){const key=[a.mapId,a.pitch,Math.fround(a.u),Math.fround(a.v),Math.fround(a.scale)].join(':');let i=index.get(key);if(i===undefined){i=unique.length;index.set(key,i);unique.push(a);provenance.push([]);}provenance[i].push(a);}
 const projectMs=performance.now()-projectStarted;
 const r=await matcher.match(f.lower,unique,{threshold:.82,capacity:100000});abort(signal);
 r.hits=r.hits.flatMap(h=>provenance[h.cell].map(a=>({...h,...a})));
 bc.putImageData(new ImageData(f.lower.rgba,256,192),0,0);
 bc.fillStyle='rgba(255,212,80,.4)';for(const a of anchors)bc.fillRect(Math.round(a.u),Math.round(a.v),1,1);
 if(r.overflow){report({status:'incomplete-gpu-overflow',time:f.time,maps,contexts:summaries,totalHits:r.total,pairs:r.pairs,spawnEvents:[]});return;}
 for(const c of summaries){
  const hits=r.hits.filter(h=>h.contextId===c.id),groups=groupHits(hits),common=DQGeometry.consensus(groups.map(g=>g.hits));
  c.commonDelta={support:common.support,compatible:common.compatible,intervals:common.intervals};c.groups=groups.map((g,i)=>{
   const hs=common.groups[i],identities=[...new Set(hs.map(h=>h.species))],nodes=[...new Set(hs.map(h=>h.node))];
   bc.strokeStyle=common.compatible?'#7cffbd':'#ff7369';bc.strokeRect(g.u-5,g.v-5,10,10);
   return{u:g.u,v:g.v,speciesCandidates:identities,nodeCandidates:nodes,best:hs.length?compact(hs[0]):null,candidateCount:hs.length,hypotheses:hs.map(compact)};
  });
 }
 const elapsedMs=performance.now()-started,out={status:'automatic-hypotheses',time:f.time,layout:layout.kind,maps,mapNameEvidence,markers:input.markers,contexts:summaries,bank:{teachers:bank.teachers.length,models:bank.coverage.length,errors:bank.errors.length},timing:{mapMs,positionMs,cameraMs,prebuildMs,projectMs,matchMs:r.elapsedMs,totalMs:elapsedMs},pairs:r.pairs,uniqueCells:unique.length,logicalCells:anchors.length,gpuHits:r.total??0,hits:r.hits.length,spawnEvents:[]};
 report(out);status('recognized','自動照合 '+out.hits+'候補 / '+elapsedMs.toFixed(1)+' ms（教師初回生成 '+prebuildMs.toFixed(1)+' ms）');
}
async function runFrame(id,continuous){
 if(id!==epoch||busy||!ready)return;
 busy=true;enabled();controller=new AbortController();
 // Frame pixels and timestamp are captured together. Avoid pausing playback
 // on each GPU dispatch; first-load prebuild may pause the initial frame.
 if(!continuous||!bank)v.pause();
 try{await analyze(controller.signal);}catch(e){if(e.name!=='AbortError'){status('error',String(e.stack||e));running=false;}}
 finally{busy=false;enabled();}
 if(id!==epoch)return;
 if(continuous&&running){if(v.paused)await v.play();v.requestVideoFrameCallback(()=>runFrame(id,true));}
}
$('once').onclick=()=>{stop();runFrame(epoch,false);};
$('start').onclick=()=>{stop();running=true;runFrame(epoch,true);};
$('export').onclick=()=>{if(!last)return;const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)],{type:'application/json'}));a.href=u;a.download='dq9-v3-automatic-observation.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
enabled();
