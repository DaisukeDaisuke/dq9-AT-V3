import {videoLayout} from './source-runtime.mjs';
import {rankBirthHistory,firstTrackObservation,visitFrames} from './node-lab-history.mjs';
import {latestTrackObservation,compareTrackMotion} from './node-lab-motion.mjs';

const $=id=>document.getElementById(id),v=$('video'),up=$('upper'),game=$('game');
const raw=document.createElement('canvas');raw.width=256;raw.height=192;
const ctx=raw.getContext('2d',{willReadFrequently:true});
const worker=new Worker(new URL('./node-lab-worker.mjs',import.meta.url),{type:'module'});
let nextId=0,pending=new Map(),ready=false,busy=false,running=false,layout=null,url=null,result=null,picture=null,history=[],stopToken=0,timer=null,last=-Infinity,romInfo=null,observation=null;
const status=s=>$('status').textContent=s;
worker.onmessage=({data:m})=>{if(m.type==='progress'){if(!ready)status(JSON.stringify(m.value));return;}const p=pending.get(m.id);if(!p)return;pending.delete(m.id);m.error?p.reject(Error(m.error)):p.resolve(m.value);};
worker.onerror=e=>{for(const p of pending.values())p.reject(Error(e.message||'worker error'));pending.clear();status(e.message||'worker error');};
function rpc(type,data={},transfer=[]){return new Promise((resolve,reject)=>{const id=++nextId;pending.set(id,{resolve,reject});worker.postMessage({id,type,...data},transfer);});}
function enable(){const ok=ready&&v.readyState>=2&&!busy&&!running;for(const id of ['once','current','follow','scan'])$(id).disabled=!ok;$('export').disabled=!history.length;}
function capture(r){ctx.drawImage(v,...r,0,0,256,192);return {width:256,height:192,rgba:ctx.getImageData(0,0,256,192).data};}
function put(canvas,img){canvas.width=img.width;canvas.height=img.height;canvas.getContext('2d').putImageData(new ImageData(img.rgba,img.width,img.height),0,0);}
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'?';
const color=id=>'hsl('+((id*137.508)%360)+' 85% 67%)';
const selected=()=>result?.contexts?.[Number($('context').value)]??null;
function viewContext(){
 return selected();
}
function render(){
 if(!picture)return;
 put(up,picture.upper);put(game,picture.lower);
 const c=viewContext();$('nodes').replaceChildren();$('pick').textContent='下画面の足元をクリック（手動観測）';
 if(!c){$('summary').textContent=result?.status??'';$('node').replaceChildren(new Option('全候補',''));return;}
 const a=up.getContext('2d'),b=game.getContext('2d');a.strokeStyle='#55edff';a.lineWidth=1;a.strokeRect(c.marker.x-4,c.marker.y-4,8,8);
 const wanted=$('node').value,possible=[...c.projection.nodes.filter(n=>n.status==='point-in-frame'||c.hero.anchors.some(a=>a.id===n.id)),...c.projection.births];
 const ids=[...new Set(possible.map(n=>n.id))];
 $('node').replaceChildren(new Option('全候補',''),...ids.map(id=>new Option('N'+id,String(id))));
 if(ids.some(id=>String(id)===wanted))$('node').value=wanted;
 const fmtXYZ=p=>p?.map(fmt).join(', ')??'不明';
 for(const n of possible){
  const tr=document.createElement('tr'),sw=document.createElement('span');sw.className='swatch';sw.style.background=color(n.id);
  const td=document.createElement('td');td.append(sw,'N'+n.id);tr.append(td);
  for(const value of [String(n.index),n.kind,fmtXYZ(n.xyz),n.screen?fmt(n.screen.u)+', '+fmt(n.screen.v):'不明',n.status]){const cell=document.createElement('td');cell.textContent=value;tr.append(cell);}
  tr.onclick=()=>{$('node').value=String(n.id);render();};$('nodes').append(tr);
  if($('node').value&&$('node').value!==String(n.id))continue;
  if(n.status!=='point-in-frame'||(! $('center').checked&&n.kind==='static-ROM-node')||(!$('birth').checked&&n.kind==='birth-position-hypothesis'))continue;
  const {u:x,v:y}=n.screen,isBirth=n.kind==='birth-position-hypothesis';
  b.fillStyle=isBirth?'#ff8b80':'#ffe06a';b.strokeStyle=b.fillStyle;b.lineWidth=1;
  b.beginPath();b.arc(x,y,isBirth?3:2,0,2*Math.PI);isBirth?b.fill():b.stroke();
  b.font='bold 10px sans-serif';b.lineWidth=2.5;b.strokeStyle='#101820';b.strokeText((isBirth?'B':'N')+n.id,x+4,y-4);b.fillText((isBirth?'B':'N')+n.id,x+4,y-4);
 }
 $('summary').textContent=c.mapName+' ('+c.mapId+') / '+c.graphName+' / 主人公 '+c.player.map(fmt).join(', ')+' / 主人公node '+c.hero.anchors.map(n=>'N'+n.id+' [index '+n.index+']').join(' or ')+' / 中心 N'+c.hero.center?.id+' / 静的画角内 '+c.projection.possible+' / 出現位置仮説 '+c.projection.births.length+' / '+fmt(c.projection.elapsedMs)+' ms';
 $('diagnostics').textContent=JSON.stringify({time:result.time,mapMs:result.mapMs,positionMs:result.positionMs,elapsedMs:result.elapsedMs,contextCount:result.contexts.length,playerBounds:c.bounds,hero:c.hero,follow:c.follow,camera:c.camera,marker:c.marker,groundLift:c.groundLift,geometryScope:c.projection.scope,rom:romInfo},null,2);
 if(observation&&observation.time===result.time){
  const [x,y]=observation.pixel,ids=[...new Set(observation.results.flatMap(r=>r.hits.map(h=>h.nearest?.id).filter(x=>x!=null)))],probes=[...new Set(observation.results.flatMap(r=>r.probeNodeIds??[]))];
  b.strokeStyle='#5ff4ff';b.lineWidth=1;b.beginPath();b.arc(x,y,4,0,2*Math.PI);b.stroke();b.fillStyle='#5ff4ff';b.font='bold 11px sans-serif';b.strokeStyle='#101820';b.lineWidth=2.5;
  const nearest=ids.length?ids.map(n=>'N'+n).join('/')+'?':'未解決',origins=[...new Set(observation.results.flatMap(r=>r.firstTrack?.originNodeIds??r.hits.map(h=>h.originHistory?.ranks[0]?.id).filter(x=>x!=null)))];
  const motions=observation.results.map(r=>r.motion).filter(Boolean),targets=[...new Set(motions.flatMap(m=>m.conditionalBestIds??[]))],separated=motions.length>0&&motions.every(m=>m.status==='conditional-target-separated')&&targets.length===1;
  const label=separated?'移動先 N'+targets[0]+'?':origins.length?'由来 '+origins.map(n=>'N'+n).join('/')+'?':'最近 '+nearest;b.strokeText(label,x+6,y-5);b.fillText(label,x+6,y-5);
  $('pick').textContent='足元 ['+x.toFixed(1)+', '+y.toFixed(1)+'] / 最近傍推定 '+nearest+' / '+label+' / 移動 '+motions.map(m=>m.status).join(', ')+' / 誤差端点プローブ '+(probes.join(', ')||'なし')+' / '+fmt(observation.elapsedMs)+' ms\n'+JSON.stringify(observation,null,2);
 }
}
function summaryRow(r){return {time:r.time,status:r.status,maps:[...new Set(r.maps.flatMap(m=>m.mapIds))],contexts:r.contexts.map(c=>({mapId:c.mapId,graph:c.graphName,player:c.player,hero:c.hero,follow:c.follow,camera:c.camera.yawStatus,visibleNodes:c.projection.nodes.filter(n=>n.status==='point-in-frame').map(n=>({id:n.id,index:n.index,xyz:n.xyz,screen:n.screen})),births:c.projection.births,geometryMs:c.projection.elapsedMs})),elapsedMs:r.elapsedMs??r.mapMs};}
async function analyze({force=false,draw=true}={}){
 layout??=videoLayout(v);if(!layout)throw Error('DS画面の配置を検出できません');
 const time=v.currentTime,upper=capture(layout.upper),lower=capture(layout.lower);
 const savedUpper={...upper,rgba:upper.rgba.slice()};
 const r=await rpc('locate',{upper,time,force},[upper.rgba.buffer]);
 if(r.reference){put($('reference'),r.reference);delete r.reference;}
 result=r;observation=null;picture={upper:savedUpper,lower};history.push(r);if(history.length>2000)history.shift();
 $('context').replaceChildren(...r.contexts.map((c,i)=>new Option(c.mapName+' / '+c.player.map(fmt).join(', ')+' / '+i,String(i))));
 if(draw)render();status(fmt(time)+' 秒 / '+r.status+' / '+r.contexts.length+' 仮説');enable();return r;
}
async function seek(t){
 if(!Number.isFinite(t)||t<0||t>v.duration)throw Error('動画範囲外');
 if(Math.abs(v.currentTime-t)<.00001&&!v.seeking)return;
 await new Promise((resolve,reject)=>{const done=()=>{v.removeEventListener('error',err);resolve();},err=()=>{v.removeEventListener('seeked',done);reject(Error('動画seek失敗'));};v.addEventListener('seeked',done,{once:true});v.addEventListener('error',err,{once:true});v.currentTime=t;});
 await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
}
function stop(){stopToken++;running=false;clearInterval(timer);timer=null;v.pause();enable();}
async function exclusive(fn){if(busy||running||!ready)return;busy=true;enable();try{return await fn();}catch(e){status(String(e.stack||e));throw e;}finally{busy=false;enable();}}
$('rom').onchange=async()=>{stop();ready=false;busy=true;enable();try{romInfo=await rpc('init',{file:$('rom').files[0]});ready=true;result=null;history=[];status('ROM準備完了');}catch(e){status(String(e));}finally{busy=false;enable();}};
$('movie').onchange=()=>{stop();layout=null;result=null;history=[];if(url)URL.revokeObjectURL(url);if($('movie').files[0]){url=URL.createObjectURL($('movie').files[0]);v.src=url;v.load();}if(ready)rpc('reset').catch(e=>status(String(e)));};
v.addEventListener('loadeddata',enable);v.addEventListener('ended',stop);
$('once').onclick=()=>exclusive(async()=>{await rpc('reset');await seek(Number($('seek').value));return analyze({force:true});}).catch(()=>{});
$('current').onclick=()=>exclusive(()=>analyze()).catch(()=>{});
$('stop').onclick=stop;
$('follow').onclick=async()=>{if(!ready||busy||running)return;running=true;last=-Infinity;enable();await v.play();timer=setInterval(async()=>{if(!running||busy||v.seeking||v.currentTime-last<.25)return;busy=true;last=v.currentTime;try{await analyze();}catch(e){status(String(e));stop();}finally{busy=false;enable();}},35);};
async function scan(from,to,step){
 if(!(Number.isFinite(from)&&Number.isFinite(to)&&Number.isFinite(step)&&from>=0&&to>=from&&to<=v.duration&&step>=.1&&(to-from)/step<=1200))throw Error('区間指定が不正（最大1201フレーム）');
 const token=++stopToken,rows=[];v.pause();await rpc('reset');history=[];
 for(let i=0;from+i*step<=to+1e-7&&token===stopToken;i++){
  await seek(from+i*step);const r=await analyze();rows.push(summaryRow(r));
  $('batch').textContent=JSON.stringify({samples:rows.length,statusCounts:rows.reduce((m,r)=>(m[r.status]=(m[r.status]??0)+1,m),{}),last:rows.at(-1)},null,2);
 }
 return rows;
}
$('scan').onclick=()=>exclusive(()=>scan(Number($('from').value),Number($('to').value),Number($('step').value))).catch(()=>{});
$('context').onchange=$('node').onchange=$('center').onchange=$('birth').onchange=render;
game.onclick=async e=>{
 const c=viewContext();if(!c||busy)return;stop();
 const r=game.getBoundingClientRect(),u=Math.max(0,Math.min(255,(e.clientX-r.left)*256/r.width)),w=Math.max(0,Math.min(191,(e.clientY-r.top)*192/r.height)),time=result.time;
 await exclusive(async()=>{const tag=$('track').value.trim().slice(0,64),q=await rpc('infer',{time,u,v:w});if(result?.time!==time)return;
  for(const r of q.results){
   for(const h of r.hits)h.originHistory=rankBirthHistory(history,r.mapId,time,h.xyz);
   r.firstTrack=firstTrackObservation(history,r.mapId,time,tag);
   const c=result.contexts.find(c=>c.id===r.contextId),originIds=r.firstTrack?.originNodeIds??[...new Set(r.hits.map(h=>h.originHistory?.ranks[0]?.id).filter(x=>x!=null))];
   const previous=latestTrackObservation(visitFrames(history,r.mapId,time),time,tag,r.mapId);
   r.motion=compareTrackMotion({nodes:c.projection.nodes,edges:c.graphEdges??[],previous,current:r,originIds,time});
  }
  observation={...q,pixel:[u,w],trackTag:tag};(result.manualObservations??=[]).push(observation);render();}).catch(()=>{});
};
$('export').onclick=()=>{const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify({schema:'dq9-node-lab-v3',frames:history},null,2)],{type:'application/json'}));a.href=u;a.download='node-lab.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
globalThis.nodeLab={get ready(){return ready;},get busy(){return busy;},get result(){return result;},get history(){return history;},analyzeAt:t=>exclusive(async()=>{await seek(t);return analyze({force:true});}),scan:(from,to,step)=>exclusive(()=>scan(from,to,step)),summaryRow};
enable();

