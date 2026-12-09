import {videoLayout} from './source-runtime.mjs';
import {fieldScene,maskFieldHud} from './map-registration.mjs';
import {ObservationState} from './track-association.mjs';
import {aggregate,preferredContext} from './recognition-scene.mjs';
const $=id=>document.getElementById(id),v=$('video'),tc=$('top').getContext('2d',{willReadFrequently:true}),bc=$('bottom').getContext('2d',{willReadFrequently:true});
const rawCtx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});rawCtx.canvas.width=256;rawCtx.canvas.height=192;
const state={phase:'idle',result:null,progress:null,source:null,metrics:{}};globalThis.dq9={state};
const status=(phase,msg)=>{state.phase=phase;$('status').textContent=msg;};
const diag=x=>{$('diagnostics').textContent=JSON.stringify(x,null,2);};
const progress=x=>{state.progress=x;if(!running)status(x.stage,JSON.stringify(x));};
class RPC{
 constructor(path){this.path=path;this.pending=new Map();this.id=0;this.worker=new Worker(new URL(path,import.meta.url),{type:'module'});this.worker.onmessage=e=>{const m=e.data;if(m.type==='progress'){progress(m.value);return;}const p=this.pending.get(m.id);if(!p)return;this.pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error)):p.resolve(m.value);};this.worker.onerror=e=>this.close(Error(e.message||path+' worker error'));}
 send(type,data={},transfer=[],timeout=0){return new Promise((resolve,reject)=>{const id=++this.id,p={resolve,reject};this.pending.set(id,p);if(timeout)p.timer=setTimeout(()=>{this.pending.delete(id);reject(Error('Worker timeout: '+this.path));this.close(Error('Worker restarted'));},timeout);try{this.worker.postMessage({id,type,...data},transfer);}catch(e){this.pending.delete(id);clearTimeout(p.timer);reject(e);}});}
 close(error=new DOMException('Cancelled','AbortError')){this.worker.terminate();for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();}
}
let location,gpu,module,slots=[],file,ready=false,running=false,busy=false,locating=false,gpuBusy=false,bank=null,bankLoading=null,epoch=0,mapEpoch=0,mapSignature='',layout,url,stream,timer,lastSample=-Infinity,lastLocated=-Infinity,sequence=0,commitSeq=0,records=new Map(),gpuQueue=[],history=[],tracker=new ObservationState(),metrics;
const makeMetrics=()=>({captured:0,committed:0,dropped:0,cpuCompleted:0,gpuCompleted:0,recognizedFrames:0,droppedByReason:{},cpuMs:[],gpuMs:[],latencyMs:[],finalizedLatencyMs:[],finalizedCount:0,revisedCount:0,start:performance.now()});
metrics=makeMetrics();
const remember=(a,x)=>{a.push(x);if(a.length>200)a.shift();};
const median=a=>a.length?a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)]:0;
const p95=a=>a.length?a.slice().sort((a,b)=>a-b)[Math.min(a.length-1,Math.ceil(a.length*.95)-1)]:0;
function updateMetrics(){state.metrics={...metrics,cpuMs:median(metrics.cpuMs),gpuMs:median(metrics.gpuMs),latencyMs:median(metrics.latencyMs),latencyP95Ms:p95(metrics.latencyMs),finalizedLatencyMs:median(metrics.finalizedLatencyMs),finalizedLatencyP95Ms:p95(metrics.finalizedLatencyMs),elapsedMs:performance.now()-metrics.start,activeCpu:slots.filter(s=>s.busy).length,gpuQueue:gpuQueue.length,gpuBusy,workers:slots.length,throughput:metrics.recognizedFrames*1000/Math.max(1,performance.now()-metrics.start),observationThroughput:metrics.committed*1000/Math.max(1,performance.now()-metrics.start)};}
function enabled(){const ok=ready&&v.readyState>=2&&!busy;$('start').disabled=!ok||running;$('once').disabled=!ok||running;$('prebuild').disabled=!ready||running||busy;}
function put(can,img){can.width=img.width;can.height=img.height;can.getContext('2d').putImageData(new ImageData(img.rgba,img.width,img.height),0,0);}
function frame(ctx,r){ctx.drawImage(v,...r,0,0,256,192);return {width:256,height:192,rgba:ctx.getImageData(0,0,256,192).data};}
function capture(lower=true){if(v.readyState<2)throw Error('映像が未準備です');layout??=videoLayout(v);if(!layout)throw Error('DS画面を自動検出できません');return {upper:frame(tc,layout.upper),lower:lower?frame(rawCtx,layout.lower):null,time:v.currentTime};}
function report(r){
 for(const f of r.finalizedObservations??[]){const old=history.findLast(h=>h.frameId===f.frameId&&h.mapEpoch===r.mapEpoch);if(old){old.temporalFinalization=f;metrics.finalizedCount++;if(f.revised)metrics.revisedCount++;if(Number.isFinite(old.captureClock)){f.captureToFinalMs=performance.now()-old.captureClock;remember(metrics.finalizedLatencyMs,f.captureToFinalMs);}}}
 state.result=r;history.push(r);if(history.length>2000)history.shift();
 // Do not stringify the entire accumulated hypothesis graph on every frame.
 // Full observations and all candidate links remain in the JSON export.
 const candidates=(r.monsters??[]).slice().sort((a,b)=>b.rank-a.rank).slice(0,12).map(g=>({u:g.u,v:g.v,species:g.speciesCandidates,best:g.best,alternatives:g.alternatives.map(a=>({id:a.id,species:a.species,preferredTrackId:a.preferredTrackId,length:a.length,conditionalTargetNode:a.conditionalTargetNode,continuousMotion:a.continuousMotion,predecessorCount:a.predecessorIds.length}))}));
 $('results').textContent=JSON.stringify({status:r.status,time:r.time,mapIdCandidates:r.mapIdCandidates,observationGroups:r.monsters?.length??0,rawGroups:r.contexts?.reduce((n,c)=>n+(c.rawGroups?.length??0),0),preferredScene:preferredContext(r.contexts??[])?.preferredScene,sceneSearch:r.contexts?.map(c=>({id:c.id,...c.sceneSearch})),association:r.association,temporalPreference:r.temporalPreference,finalizedObservations:r.finalizedObservations,retainedOffscreen:r.retainedOffscreenObservations?.length??0,candidates,observedInternalNodeCandidates:r.observedInternalNodeCandidates,color:r.color,occupiedCertain:r.occupiedCertain,occupiedPossible:r.occupiedPossible,freeCertain:r.freeCertain,motionEstimate:r.motionEstimate,timing:r.timing,observationComplete:r.observationComplete,note:'画像は同一δ・同一主人公XZで成立する上位場面仮説。代替場面と未割当候補はJSON保存に含みます。確定個体数ではありません。'},null,2);
 updateMetrics();diag({source:state.source,bank:state.bank,metrics:state.metrics});
}
function flush(){
 while(records.has(commitSeq+1)){
  const q=records.get(commitSeq+1);if(!q.done)break;records.delete(++commitSeq);
  if(q.epoch!==epoch||q.mapEpoch!==mapEpoch){metrics.dropped++;continue;}
  if(q.drop){metrics.dropped++;metrics.droppedByReason[q.drop]=(metrics.droppedByReason[q.drop]??0)+1;tracker.gap(q.time,q.drop);history.push({frameId:q.id,timestamp:q.time,mapEpoch:q.mapEpoch,status:'observation-gap',reason:q.drop,observationComplete:false});if(history.length>2000)history.shift();continue;}
  const aggregateStart=performance.now();const result=tracker.update({...q.result,frameId:q.id,timestamp:q.time,mapEpoch:q.mapEpoch,captureClock:q.started});if(result.timing)result.timing.trackMs=performance.now()-aggregateStart;metrics.committed++;if(q.result.timing?.gpuMs!==undefined&&!q.result.overflow)metrics.recognizedFrames++;if(q.preview){bc.putImageData(new ImageData(q.preview,256,192),0,0);bc.font='9px sans-serif';bc.lineWidth=1;const c=preferredContext(result.contexts??[]),items=c?.preferredScene?.items??[];for(const h of items){bc.strokeStyle=h.node!=null?'#7cffbd':'#ffbf70';bc.strokeRect(h.u-4,h.v-4,8,8);bc.fillStyle=bc.strokeStyle;bc.fillText((h.name??h.species)+'? '+(h.node!=null?'N'+h.node:'E'+(h.edge??[]).join('-')),Math.max(0,Math.min(180,h.u+5)),Math.max(10,h.v-5));}}remember(metrics.latencyMs,performance.now()-q.started);report(result);
  status(result.hits?'candidate-hypotheses':result.status,'観測 '+q.time.toFixed(2)+' 秒 / '+(result.hits??0)+' 候補 / '+state.metrics.throughput.toFixed(2)+' fps');
 }
 updateMetrics();
}
function drop(q,reason){if(!q||q.done)return;q.done=true;q.drop=reason;flush();}
function clearPipeline(reason){for(const q of records.values())if(!q.done){q.done=true;q.drop=reason;}flush();records.clear();commitSeq=sequence;gpuQueue=[];}
function stop(){running=false;clearInterval(timer);timer=null;clearPipeline('stopped');epoch++;v.pause();gpu?.worker.postMessage({type:'cancel'});enabled();}
async function makeSlot(i){const rpc=new RPC('./cpu-worker.mjs');await rpc.send('init',{module},[],10000);return {i,rpc,busy:false,graphs:new Set()};}
async function setup(f){
 stop();ready=false;busy=true;enabled();file=f;location?.close();gpu?.close();for(const s of slots)s.rpc.close();slots=[];bank=null;bankLoading=null;tracker.reset();mapSignature='';mapEpoch++;
 try{
  status('rom-loading','ROM・WASM準備中');
  module=await WebAssembly.compileStreaming(fetch(new URL('./recognition-kernel.wasm',import.meta.url)));
  location=new RPC('./location-worker.mjs');gpu=new RPC('./gpu-worker.mjs');
  const [meta,gm,pool]=await Promise.all([location.send('init',{file}),gpu.send('init',{file}),Promise.all(Array.from({length:Math.max(2,Math.min(6,Math.floor((navigator.hardwareConcurrency??4)/2)))},(_,i)=>makeSlot(i)))]);
  slots=pool;state.source={...meta,scaleRule:gm.scaleRule,workerCount:slots.length,conflictPolicyValid:gm.conflictPolicyValid};ready=true;status('ready','ROMと'+slots.length+' CPU Worker・GPU Worker準備完了');
 }catch(e){status('error',String(e.stack||e));}finally{busy=false;enabled();}
}
$('rom').onchange=()=>{const f=$('rom').files[0];if(f)setup(f);};
function resetVideo(){stop();layout=null;location?.send('reset').catch(()=>{});if(url)URL.revokeObjectURL(url);stream?.getTracks().forEach(t=>t.stop());stream=null;v.srcObject=null;state.result=null;tracker.reset();history=[];mapSignature='';mapEpoch++;lastSample=-Infinity;lastLocated=-Infinity;}
$('movie').onchange=()=>{resetVideo();const f=$('movie').files[0];if(f){url=URL.createObjectURL(f);v.src=url;v.load();}};
$('screen').onclick=async()=>{resetVideo();try{stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});v.srcObject=stream;await v.play();v.pause();}catch(e){status('error',String(e));}};
v.addEventListener('loadeddata',enabled);v.addEventListener('ended',()=>{running=false;clearInterval(timer);enabled();});
v.addEventListener('seeking',()=>{clearPipeline('seek');epoch++;mapEpoch++;mapSignature='';tracker.reset();lastSample=-Infinity;lastLocated=-Infinity;location?.send('reset').catch(()=>{});});
v.addEventListener('seeked',enabled);
$('jump').onclick=()=>{stop();v.currentTime=Number($('seek').value);};$('stop').onclick=stop;
function newRecord(time){const q={id:++sequence,time,epoch,mapEpoch,started:performance.now(),done:false};records.set(q.id,q);metrics.captured++;return q;}
function finish(q,result){if(q.done)return;q.result=result;q.done=true;flush();}
async function pumpGpu(){
 if(gpuBusy||!gpuQueue.length)return;
 const q=gpuQueue.shift();if(q.done||q.epoch!==epoch||q.mapEpoch!==mapEpoch){drop(q,'stale-gpu');pumpGpu();return;}
 gpuBusy=true;
 try{
  const r=await gpu.send('match',{key:q.key,frame:q.lower,prepared:q.prepared},[q.lower.rgba.buffer,...q.prepared.regions.map(r=>r.bits.buffer)]);
  if(q.done||q.epoch!==epoch||q.mapEpoch!==mapEpoch)return;
  metrics.gpuCompleted++;remember(metrics.gpuMs,r.gpuMs);
  const jointStart=performance.now(),contexts=aggregate(r),jointMs=performance.now()-jointStart;
  finish(q,{status:r.overflow?'incomplete-gpu':'automatic-hypotheses',time:q.time,maps:q.located.maps,motionEstimate:q.located.motionEstimate,contexts,bank:state.bank,hits:r.hits.length,shapeHits:r.shapeHits,rgbHits:r.rgbHits,color:r.color,pairs:r.shapePairs+r.rgbPairs,timing:{mapMs:q.located.mapMs,positionMs:q.located.positionMs,cpuMs:q.cpuMs,projectMs:q.projectMs,foregroundMs:q.foregroundMs,gpuMs:r.gpuMs,shapeMs:r.shapeMs,jointMs,totalMs:performance.now()-q.started},regionCount:q.regionCount,shapeCellStats:q.prepared.shapeCellStats,proposalTruncated:r.truncated,overflow:r.overflow});
 }catch(e){drop(q,String(e));if(q.epoch===epoch)status('error',String(e));}finally{gpuBusy=false;pumpGpu();}
}
async function cpu(q,slot){
 slot.busy=true;
 try{
  const contexts=q.located.contexts.map(c=>{const k=c.p.record.key,p={...c.p};if(slot.graphs.has(k))delete p.graph;else slot.graphs.add(k);return {...c,p};});
  const prepared=await slot.rpc.send('prepare',{contexts,frame:q.lower,extentByMap:bank.extentByMap,key:q.key},[],5000);
  if(q.done||q.epoch!==epoch||q.mapEpoch!==mapEpoch)return;
  q.prepared=prepared;q.cpuMs=prepared.cpuMs;q.projectMs=prepared.projectMs;q.foregroundMs=prepared.foregroundMs;q.regionCount=prepared.regions.length;
  metrics.cpuCompleted++;remember(metrics.cpuMs,q.cpuMs);
  // A bounded queue: never accumulate seconds of stale imagery.
  // Age-based bound: prefer timely observations rather than dropping merely
  // because two independent workers finished together.
  while(gpuQueue.length&&(performance.now()-gpuQueue[0].started>850||gpuQueue.length>=4))drop(gpuQueue.shift(),'gpu-backpressure');
  gpuQueue.push(q);pumpGpu();
 }catch(e){drop(q,String(e));slot.rpc.close();try{const fresh=await makeSlot(slot.i);slots[slot.i]=fresh;}catch(err){status('error',String(err));}}finally{slot.busy=false;updateMetrics();}
}
async function ensureBank(contexts,key){
 if(bank?.key===key)return bank;
 if(bankLoading)return bankLoading;
 bankLoading=gpu.send('bank',{key,mapIds:[...new Set(contexts.map(c=>c.p.record.mapId))],pitches:[...new Set(contexts.map(c=>c.pitch))]});
 try{bank=await bankLoading;state.bank={...bank,extentByMap:[...bank.extentByMap]};return bank;}finally{bankLoading=null;}
}
function noteMissed(time,period){
 if(!Number.isFinite(lastSample))return;
 const n=Math.min(1000,Math.max(0,Math.floor((time-lastSample+.005)/period)-1));
 for(let i=1;i<=n;i++)drop(newRecord(lastSample+period*i),'sampling-overrun');
}
async function tick(single=false){
 if(!ready||v.seeking||(!running&&!single)||v.readyState<2)return;
 const time=v.currentTime,period=1/Number($('fps')?.value??4);
 if(locating){if(!single&&time>=lastSample+period-.005){noteMissed(time,period);lastSample=time;drop(newRecord(time),'location-backpressure');}return;}
 // Location requests are needed for sampled observations, not intervening
 // frames whose CPU/GPU results would never be used. Keep the serial
 // map cache, but avoid occupying it with non-observation work.
 if(!single&&time<lastSample+period-.005)return;
 const sample=true;
 const f=capture(sample);lastLocated=time;locating=true;const currentEpoch=epoch;let q;
 try{
  if(sample){if(!single)noteMissed(time,period);lastSample=time;q=newRecord(time);const scene=fieldScene(f.upper,f.lower);if(!scene.field){finish(q,{status:'non-field',time,scene,contexts:[],hits:0,pairs:0});return;}}
  const loc=await location.send('locate',{frame:f.upper,time},[f.upper.rgba.buffer]);if(currentEpoch!==epoch){drop(q,'stale-location');return;}
  if(loc.reference)put($('reference'),loc.reference);
  const sig=[...new Set(loc.maps.flatMap(m=>m.mapIds))].sort((a,b)=>a-b).join(':');
  if(sig&&sig!==mapSignature){for(const old of records.values())if(old!==q&&!old.done)drop(old,'map-change');mapSignature=sig;mapEpoch++;if(q)q.mapEpoch=mapEpoch;tracker.reset();}
  if(!q)return;
  if(!loc.contexts.length){finish(q,{status:loc.maps.length?'position-unobserved':'map-unobserved',time,maps:loc.maps,contexts:[],hits:0,pairs:0,diagnostics:loc.diagnostics});return;}
  const ids=[...new Set(loc.contexts.map(c=>c.p.record.mapId))].sort((a,b)=>a-b),pitches=[...new Set(loc.contexts.map(c=>c.pitch))].sort((a,b)=>a-b),key=JSON.stringify([ids,pitches]);
  // Never switch the resident bank while older GPU work still refers to it.
  if(bank?.key!==key){if(gpuBusy||gpuQueue.length||slots.some(s=>s.busy)){drop(q,'bank-transition');return;}if(!single){if(!bankLoading){ensureBank(loc.contexts,key).catch(e=>status('error',String(e)));}drop(q,'teacher-prebuild');return;}await ensureBank(loc.contexts,key);}
  if(currentEpoch!==epoch||bank?.key!==key){drop(q,'bank-unavailable');return;}
  const slot=slots.find(s=>!s.busy);if(!slot){drop(q,'cpu-backpressure');return;}
  q.located=loc;q.key=key;q.preview=f.lower.rgba;q.lower=maskFieldHud(f.lower);cpu(q,slot);
 }catch(e){drop(q,String(e));status('error',String(e.stack||e));}finally{locating=false;}
}
$('once').onclick=async()=>{stop();metrics=makeMetrics();busy=true;enabled();try{await tick(true);while(records.size&&ready)await new Promise(r=>setTimeout(r,20));}finally{busy=false;enabled();}};
$('start').onclick=async()=>{if(!ready||running||busy)return;tracker.reset();mapEpoch++;metrics=makeMetrics();running=true;lastSample=-Infinity;lastLocated=-Infinity;enabled();try{await v.play();timer=setInterval(()=>tick().catch(e=>status('error',String(e))),35);tick();}catch(e){running=false;status('error',String(e));enabled();}};
$('prebuild').onclick=async()=>{if(!ready||running||busy)return;busy=true;enabled();try{state.prebuild=await gpu.send('prebuild');diag({source:state.source,prebuild:state.prebuild});status('ready','教師事前生成終了');}catch(e){status('error',String(e));}finally{busy=false;enabled();}};
$('export').onclick=()=>{const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify({schema:'dq9-at-observation-v5',frames:history,metrics:state.metrics},null,2)],{type:'application/json'}));a.href=u;a.download='dq9-v3-observations.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
enabled();
