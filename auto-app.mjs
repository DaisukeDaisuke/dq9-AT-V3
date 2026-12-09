import {RomInputs,videoLayout,buildTeachers} from './source-runtime.mjs';
import {FastRecognizer} from './fast-recognition.mjs';
import {fieldScene,maskFieldHud} from './map-registration.mjs';
const $=id=>document.getElementById(id),v=$('video'),top=$('top'),bottom=$('bottom'),tc=top.getContext('2d',{willReadFrequently:true}),bc=bottom.getContext('2d',{willReadFrequently:true});
let source,matcher,fast,location,ready=false,busy=false,running=false,controller=null,epoch=0,url,stream,layout,last,bankKey='',bank=null,bankCache=new Map();
const state={phase:'idle',result:null,progress:null,source:null};
class LocationClient{
 constructor(){this.worker=new Worker(new URL('./location-worker.mjs',import.meta.url),{type:'module'});this.seq=0;this.pending=new Map();
  this.worker.onmessage=e=>{const m=e.data;if(m.type==='progress'){progress(m.value);return;}const p=this.pending.get(m.id);if(p){this.pending.delete(m.id);m.error?p.reject(Error(m.error)):p.resolve(m.value);}};
  this.worker.onerror=e=>{for(const p of this.pending.values())p.reject(Error(e.message||'Location worker error'));this.pending.clear();};
 }
 send(type,data={},transfer=[]){return new Promise((resolve,reject)=>{const id=++this.seq;this.pending.set(id,{resolve,reject});this.worker.postMessage({id,type,...data},transfer);});}
 close(){this.worker.terminate();for(const p of this.pending.values())p.reject(new DOMException('Cancelled','AbortError'));this.pending.clear();}
}
globalThis.dq9={state};
const status=(phase,msg)=>{state.phase=phase;$('status').textContent=msg;};
const diag=x=>{$('diagnostics').textContent=JSON.stringify(x,null,2);};
const report=x=>{last=x;state.result=x;$('results').textContent=JSON.stringify(x,null,2);};
const progress=x=>{state.progress=x;status(x.stage,JSON.stringify(x));};
function enabled(){const ok=ready&&v.readyState>=2&&!busy;$('start').disabled=$('once').disabled=!ok;const b=$('prebuild');if(b)b.disabled=!ready||busy;}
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
 try{status('rom-loading','ROM解析中');location?.close();location=new LocationClient();
 const [local,meta]=await Promise.all([file.arrayBuffer().then(buffer=>RomInputs.create(buffer,{progress,teachersOnly:true})),location.send('init',{file})]);
 source=local;matcher??=await DQMatcher.Matcher.create();fast=new FastRecognizer(matcher);ready=true;state.source={...meta,scaleRule:source.scaleRule};diag(state.source);status('ready','ROM準備完了。映像を選択して自動認識開始。');}
 catch(e){status('error',String(e.stack||e));}finally{enabled();}
};
function resetVideo(){stop();layout=null;location?.send('reset').catch(()=>{});if(url)URL.revokeObjectURL(url);stream?.getTracks().forEach(t=>t.stop());stream=null;v.srcObject=null;last=null;state.result=null;}
$('movie').onchange=()=>{resetVideo();const f=$('movie').files[0];if(f){url=URL.createObjectURL(f);v.src=url;v.load();}};
$('screen').onclick=async()=>{resetVideo();try{stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});v.srcObject=stream;await v.play();v.pause();}catch(e){status('error',String(e));}};
v.addEventListener('loadeddata',enabled);v.addEventListener('seeked',()=>{location?.send('reset').catch(()=>{});enabled();});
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
function compact(h){return {node:h.node,edge:h.edge,heightSource:h.heightSource,markerInterval:h.markerInterval,species:h.species,name:h.name,teacher:h.id,modelId:h.modelId,pose:h.clip,frame:h.frame,orientation:h.yaw,scale:h.scale,score:h.score,coverage:h.coverage,lo:h.lo,hi:h.hi};}
async function analyze(signal){
 const started=performance.now(),f=capture(),t0=performance.now();
 const scene=fieldScene(f.upper,f.lower);
 if(!scene.field){report({status:'non-field',time:f.time,scene,contexts:[],spawnEvents:[],pairs:0});status('non-field','戦闘・メニュー・暗転等: モンスター照合を実行しません');return;}
 const located=await location.send('locate',{frame:f.upper,time:f.time},[f.upper.rgba.buffer]);abort(signal);
 const {maps,mapMs,positionMs=0,cameraMs=0,mapNameEvidence,contexts,markers}=located;
 if(!maps.length){report({status:'map-unobserved',time:f.time,mapMs,mapNameEvidence,contexts:[],spawnEvents:[]});status('map-unobserved','マップが識別できないフレーム');return;}
 if(located.reference)put($('reference'),located.reference);
 if(!contexts.length&&maps.every(m=>!m.encounterLocations?.length)){report({status:'no-normal-encounter',time:f.time,maps,mapMs,contexts:[],pairs:0,spawnEvents:[]});status('no-normal-encounter','通常シンボルの出現対象外');return;}
 if(!contexts.length){report({status:'position-unobserved',time:f.time,maps,mapMs,positionMs,diagnostics:located.diagnostics,contexts:[],spawnEvents:[]});status('position-unobserved','マップは識別。主人公の世界座標候補が得られません。');return;}
 const mapIds=[...new Set(contexts.map(x=>x.p.record.mapId))].sort((a,b)=>a-b),pitches=[...new Set(contexts.map(x=>x.pitch))].sort((a,b)=>a-b),key=JSON.stringify([mapIds,pitches]);
 const prebuildStarted=performance.now();let prebuildMs=0;
 if(key!==bankKey){
  bank=bankCache.get(key);
  if(!bank){const plan=source.modelPlan(mapIds);if(!plan.items.length){report({status:'no-supported-normal-encounter',time:f.time,maps,contexts:[],diagnostics:plan.errors,spawnEvents:[],pairs:0});status('no-supported-normal-encounter','通常シンボル出現表がないマップ');return;}status('teacher-prebuild','ROMモデルから教師画像を生成中');bank=await buildTeachers(source,plan,matcher,{pitches,signal,progress});abort(signal);if(bankCache.size>=2)bankCache.delete(bankCache.keys().next().value);bankCache.set(key,bank);}
  const info=fast.prepare(bank);bankKey=key;prebuildMs=performance.now()-prebuildStarted;state.bank={key,mapIds,pitches,info,cacheHits:bank.cacheHits,cacheMisses:bank.cacheMisses,coverage:bank.coverage,errors:bank.errors,extentByMap:[...bank.extentByMap]};diag({source:state.source,bank:state.bank});
 }
 abort(signal);
 const r=await fast.match(maskFieldHud(f.lower),contexts);abort(signal);
 const summaries=r.summaries;
 bc.putImageData(new ImageData(f.lower.rgba,256,192),0,0);
 if(r.overflow){report({status:'incomplete-gpu-overflow',stage:r.stage,time:f.time,maps,contexts:summaries,spawnEvents:[]});return;}
 for(const c of summaries){
  const hits=r.hits.filter(h=>h.contextId===c.id),groups=groupHits(hits),common=DQGeometry.consensus(groups.map(g=>g.hits));
  c.commonDelta={support:common.support,compatible:common.compatible,intervals:common.intervals};c.groups=groups.map((g,i)=>{
   const hs=common.groups[i],identities=[...new Set(hs.map(h=>h.species))],nodes=[...new Set(hs.filter(h=>h.node!=null).map(h=>h.node))],edges=[...new Map(hs.filter(h=>h.edge).map(h=>[h.edge.join(':'),h.edge])).values()];
   bc.strokeStyle=common.compatible?'#7cffbd':'#ff7369';bc.strokeRect(g.u-5,g.v-5,10,10);
   return{u:g.u,v:g.v,speciesCandidates:identities,nodeCandidates:nodes,edgeCandidates:edges,spawnNodeKnown:false,best:hs.length?compact(hs[0]):null,candidateCount:hs.length,hypotheses:hs.map(compact)};
  });
 }
 const elapsedMs=performance.now()-started,out={status:'automatic-hypotheses',time:f.time,layout:layout.kind,maps,mapNameEvidence,markers,contexts:summaries,bank:{teachers:bank.teachers.length,models:bank.coverage.length,errors:bank.errors.length,cacheHits:bank.cacheHits,cacheMisses:bank.cacheMisses},timing:{mapMs,positionMs,cameraMs,prebuildMs,projectMs:r.projectMs,refineMs:r.refineMs,resolveMs:r.resolveMs,coarseMs:r.coarseMs,fineMs:r.fineMs,matchMs:r.coarseMs+r.fineMs,totalMs:elapsedMs},pairs:r.pairs,coarsePairs:r.coarsePairs,finePairs:r.finePairs,coarseCells:r.coarseCells,fineCells:r.fineCells,coarseTeachers:r.coarseTeachers,coarseHits:r.coarseHits,peaks:r.peaks,geometryCached:r.geometryCached,approximateCoarse:true,hits:r.hits.length,spawnEvents:[]};
 report(out);status(out.hits?'candidate-hypotheses':'no-hit','未確定の照合 '+out.hits+'候補 / '+elapsedMs.toFixed(1)+' ms（教師初回生成 '+prebuildMs.toFixed(1)+' ms）');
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
$('prebuild').onclick=async()=>{
 if(!ready||busy)return;stop();busy=true;enabled();controller=new AbortController();
 try{
  const pitches=[...new Set([0,1,2,3].map(i=>Math.round(source.rom.initialCamera(i).pitch*1e6)/1e6))];
  const items=[],seen=new Set();
  for(const r of source.modelPlan([...source.approvedMapIds]).items){
   if(seen.has(r.modelId+':'+r.variant))continue;seen.add(r.modelId+':'+r.variant);items.push({...r,mapId:0,worldScale:1});
  }
  const out=await buildTeachers(source,{items,errors:[]},matcher,{pitches,signal:controller.signal,progress,cacheOnly:true});
  state.prebuild={models:items.length,pitches,cacheHits:out.cacheHits,cacheMisses:out.cacheMisses,errors:out.errors};diag({source:state.source,prebuild:state.prebuild});status('ready','事前生成終了 '+JSON.stringify(state.prebuild));
 }catch(e){if(e.name!=='AbortError')status('error',String(e.stack||e));}finally{busy=false;enabled();}
};
$('export').onclick=()=>{if(!last)return;const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)],{type:'application/json'}));a.href=u;a.download='dq9-v3-automatic-observation.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
enabled();
