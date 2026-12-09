(function(){
'use strict';
const $=id=>document.getElementById(id),video=$('video'),top=$('top'),bottom=$('bottom');
const tc=top.getContext('2d',{willReadFrequently:true}),bc=bottom.getContext('2d',{willReadFrequently:true});
let rom,refs=[],gpu,teacherCount=0,frame,upperFrame,anchors=[],epoch=0,running=false,busy=false,selectedMaps=[],mapHypotheses=[],lastMapCheck=-Infinity,last=null,stream,url;
const state={status:'initializing'};window.dq9={state};
function status(s){state.status=s;$('status').textContent=s;}
function show(o){last=o;$('results').textContent=JSON.stringify(o,null,2);}
function fail(e){status(String(e.message||e));}
function wrap(fn){return async()=>{if(busy)return;busy=true;try{await fn();}catch(e){fail(e);}finally{busy=false;}};}
function nums(s,n){const a=s.trim().split(',').map(Number);if(!s.trim()||a.length!==n||!a.every(Number.isFinite))throw Error('数値入力が不正');return a;}
function crop(ctx,id){const [x,y,w,h]=nums($(id).value,4);if(!(x>=0&&y>=0&&w>0&&h>0&&x+w<=1.000001&&y+h<=1.000001))throw Error('画面範囲が不正');ctx.drawImage(video,x*video.videoWidth,y*video.videoHeight,w*video.videoWidth,h*video.videoHeight,0,0,256,192);return {width:256,height:192,rgba:ctx.getImageData(0,0,256,192).data};}
function capture(){if(!video.videoWidth||video.readyState<2)throw Error('映像が未読込');upperFrame=crop(tc,'upper');frame=crop(bc,'lower');state.time=video.currentTime;anchors=[];return frame;}
function put(canvas,img){canvas.width=img.width;canvas.height=img.height;canvas.getContext('2d').putImageData(new ImageData(img.rgba,img.width,img.height),0,0);}
function fillMaps(ids){const select=$('map');select.replaceChildren();selectedMaps=rom.maps.filter(m=>m.available&&(!ids||ids.includes(m.mapId)));if(ids&&selectedMaps.length>1)select.add(new Option('全地図候補（独立した仮説）','all'));for(let i=0;i<selectedMaps.length;i++){const m=selectedMaps[i];select.add(new Option(m.mapId+' '+m.name+' '+m.graph,String(i)));}if(!selectedMaps.length)throw Error('node graph のある地図候補なし');}
function mapView(){const m=selectedMaps[$('map').value==='all'?0:Number($('map').value)];if(!m)return;const r=refs.find(r=>r.mapIds.includes(m.mapId));if(r)put($('reference'),r.image);}
$('map').onchange=()=>{anchors=[];mapView();};
$('rom').onchange=wrap(async()=>{const file=$('rom').files[0];if(!file)return;stop();status('ROM解析中');const b=await file.arrayBuffer();rom=DQRom.open(b);mapHypotheses=[];lastMapCheck=-Infinity;const r=DQMap.references(b);refs=r.refs;state.rom={files:rom.fileCount,maps:rom.maps.length,graphs:rom.graphNames.length,referenceImages:refs.length,referenceErrors:r.errors};fillMaps(null);mapView();show(state.rom);status('ROM読込完了');});
function clearVideo(){mapHypotheses=[];lastMapCheck=-Infinity;if(url)URL.revokeObjectURL(url);if(stream)stream.getTracks().forEach(t=>t.stop());video.srcObject=null;}
$('movie').onchange=()=>{stop();clearVideo();const f=$('movie').files[0];if(f){url=URL.createObjectURL(f);video.src=url;video.load();}};
$('screen').onclick=wrap(async()=>{stop();clearVideo();stream=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});video.srcObject=stream;await video.play();});
$('jump').onclick=()=>{stop();video.currentTime=Number($('seek').value);};
$('capture').onclick=wrap(async()=>{capture();status('フレーム取得 '+state.time.toFixed(3)+' s');});
function identifyMap(){
 const transforms=JSON.parse($('registrations').value),result=DQMap.identify(upperFrame,refs,transforms);
 state.map=result;mapHypotheses=result.candidates;lastMapCheck=state.time;
 if(!result.candidates.length)throw Error('地図同定保留。候補を確定しません。');
 const ids=[...new Set(result.candidates.flatMap(x=>x.mapIds))];fillMaps(ids);mapView();
 return result;
}
$('identify').onclick=wrap(async()=>{if(!rom)throw Error('ROM未読込');capture();const result=identifyMap();show(result);status('地図候補 '+selectedMaps.map(m=>m.mapId).join(', ')+'。');});
function verifyMap(){
 // On a new/seeked frame, or once per second, recheck the registered map.
 // Cached hypotheses are checked at a one-second cadence; global search is entry/recovery only.
 if(!mapHypotheses.length||state.time<lastMapCheck||state.time-lastMapCheck>1){
  const old=refs.filter(r=>mapHypotheses.some(h=>r.key===h.key&&r.name===h.name));
  if(old.length){
   const result=DQMap.identify(upperFrame,old,mapHypotheses.map(h=>h.transform),{maxError:0.004,margin:0.002,step:8});
   if(result.candidates.length){lastMapCheck=state.time;return;}
  }
  identifyMap();
 }
}
function markerPositions(){
 if(!upperFrame||!mapHypotheses.length)throw Error('先に地図照合を実行してください');
 // Deduplicate identical ROM image / registration hypotheses.
 const candidates=[],keys=new Set();
 for(const h of mapHypotheses){const ref=refs.find(r=>r.key===h.key&&r.name===h.name),key=h.name+JSON.stringify(h.transform);if(!ref||keys.has(key))continue;keys.add(key);
  const found=DQMap.markerCandidates(upperFrame,ref,h.transform);
  for(const x of found)candidates.push({...x,reference:h.name,mapIds:h.mapIds});
 }
 return candidates;
}
$('marker').onclick=wrap(async()=>{capture();const result=markerPositions();state.markers=result;show(result);status('マーカー候補 '+result.length+' 件（位置だけで高さは確定しない）');});
function project(){
 if(!rom)throw Error('ROM未読込');if(!frame)capture();
 const maps=$('map').value==='all'?selectedMaps:[selectedMaps[Number($('map').value)]].filter(Boolean);
 if(!maps.length)throw Error('地図選択必須');
 const custom=$('camera').value.trim()?JSON.parse($('camera').value):null,extent=Number($('extent').value),pixelStep=Number($('step').value);
 if(custom&&(custom.width!==256||custom.height!==192))throw Error('DS原寸256x192の校正が必要');
 let positions;
 if($('worldTransform').value.trim()){
  const t=JSON.parse($('worldTransform').value);if(![...t.x,...t.z,t.y].every(Number.isFinite)||t.x.length!==3||t.z.length!==3)throw Error('XZ変換・既知Yが必要');
  positions=markerPositions().map(p=>({...p,player:[t.x[0]*p.mapX+t.x[1]*p.mapY+t.x[2],t.y,t.z[0]*p.mapX+t.z[1]*p.mapY+t.z[2]]}));
  if(!positions.length)throw Error('マーカー未検出・照合保留');
 }else positions=[{player:nums($('player').value,3),mapIds:maps.map(m=>m.mapId)}];
 const start=performance.now(),contexts=[];anchors=[];
 for(const m of maps)for(const p of positions){if(!p.mapIds.includes(m.mapId))continue;const graph=rom.graph(m.graph),id=contexts.length,c=custom??rom.initialCamera(m.cameraSelector);
  const edgeSpacing=Number($('edgeSpacing').value)||undefined;
  const cells=DQGeometry.anchors(graph,p.player,c,{extent,pixelStep,scalePixelStep:pixelStep,edgeSpacing});
  if(anchors.length+cells.length>200000)throw Error('全体ROIセル上限超過。認識を中断します。');
  anchors.push(...cells.map(a=>({...a,mapId:m.mapId,contextId:id})));
  contexts.push({id,mapId:m.mapId,graph:m.graph,player:p.player,nodes:graph.nodes.length,cells:cells.length,camera:c});
 }
 if(!contexts.length)throw Error('地図と位置の仮説が矛盾');
 const ms=performance.now()-start;
 state.projection={contexts,cells:anchors.length,elapsedMs:ms,model:custom?'user supplied orbit hypothesis':'ROM initial ordinary orbit hypothesis (live camera unverified)'};
 bc.putImageData(new ImageData(frame.rgba,256,192),0,0);
 bc.fillStyle='#ffcf45';bc.globalAlpha=0.5;
 for(const a of anchors){bc.fillRect(Math.round(a.u),Math.round(a.v),1,1);}bc.globalAlpha=1;
 const union=new Map();for(const a of anchors){const key=a.contextId+':'+a.node+':'+(a.edge??'');const r=a.roi,b=union.get(key);if(!b)union.set(key,{x:r.x,y:r.y,r:r.x+r.w,b:r.y+r.h});else{b.x=Math.min(b.x,r.x);b.y=Math.min(b.y,r.y);b.r=Math.max(b.r,r.x+r.w);b.b=Math.max(b.b,r.y+r.h);}}
 bc.strokeStyle='rgba(255,207,69,0.35)';for(const b of union.values())bc.strokeRect(b.x,b.y,b.r-b.x,b.b-b.y);
 return state.projection;
}
$('project').onclick=wrap(async()=>{capture();show(project());status('ROI生成完了');});
$('teachers').onchange=wrap(async()=>{const f=$('teachers').files[0];if(!f)return;if(!gpu)gpu=await DQMatcher.Matcher.create();const entries=JSON.parse(await f.text());const teachers=[];for(const t of entries){if(typeof t.image!=='string'||!t.image.startsWith('data:image/'))throw Error('教師画像はdata:image URLのみ');const im=new Image();im.src=t.image;await im.decode();const can=document.createElement('canvas');can.width=im.width;can.height=im.height;const ctx=can.getContext('2d');ctx.drawImage(im,0,0);teachers.push({...t,width:im.width,height:im.height,rgba:ctx.getImageData(0,0,im.width,im.height).data});}
 state.teacherBank=gpu.prepare(teachers);teacherCount=teachers.length;show(state.teacherBank);status('教師GPU登録完了');});
function groupHits(hits){
 // Greedy image-location clusters retain all species/node hypotheses. This is
 // provisional image association, not proof of independent individuals.
 const groups=[];for(const h of hits){let g=groups.find(g=>Math.hypot(g.u-h.u,g.v-h.v)<=4);if(!g){g={u:h.u,v:h.v,hits:[]};groups.push(g);}g.hits.push(h);}
 return groups;
}
async function recognize(){
 if(!gpu||!teacherCount)throw Error('教師バンク未登録');const start=performance.now();capture();if($('worldTransform').value.trim())verifyMap();project();
 const threshold=Number($('threshold').value);if(!(threshold>=0&&threshold<=1))throw Error('閾値が不正');
 const r=await gpu.match(frame,anchors,{threshold});
 if(r.overflow){show({status:'incomplete',reason:'GPU hit overflow',total:r.total});return;}
 const contexts=[];
 for(const context of state.projection.contexts){
  const gs=groupHits(r.hits.filter(h=>h.contextId===context.id)),common=DQGeometry.consensus(gs.map(g=>g.hits)),groups=gs.map((g,i)=>({u:g.u,v:g.v,hypotheses:common.groups[i].map(h=>({node:h.node,edge:h.edge,approximate:h.approximate??false,species:h.species,teacher:h.id,scale:h.scale,score:h.score,coverage:h.coverage,lo:h.lo,hi:h.hi}))}));
  bc.strokeStyle=common.compatible?'#80ffbf':'#ff6767';for(const g of groups)bc.strokeRect(g.u-4,g.v-4,8,8);
  contexts.push({...context,commonDelta:{support:common.support,compatible:common.compatible,intervals:common.intervals},groups});
 }
 const out={status:'uncalibrated-hypotheses',time:state.time,contexts,matchMs:r.elapsedMs,pairs:r.pairs,totalMs:performance.now()-start,spawnEvents:[]};
 state.last=out;show(out);status('仮説 '+contexts.reduce((n,c)=>n+c.groups.length,0)+' / '+out.totalMs.toFixed(2)+' ms（映像取得・GPU往復含む）');
}
$('match').onclick=wrap(recognize);
function stop(){running=false;epoch++;}
async function loop(id){if(!running||id!==epoch)return;if(!busy){busy=true;try{await recognize();}catch(e){fail(e);stop();}finally{busy=false;}}if(running&&id===epoch)video.requestVideoFrameCallback(()=>loop(id));}
$('run').onclick=wrap(async()=>{if(!video.requestVideoFrameCallback)throw Error('Video frame callback unavailable');await video.play();running=true;const id=++epoch;video.requestVideoFrameCallback(()=>loop(id));});
$('stop').onclick=stop;
$('export').onclick=()=>{if(!last)return;const a=document.createElement('a'),u=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)],{type:'application/json'}));a.href=u;a.download='dq9-v3-hypotheses.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
status('ROMと映像を選択してください。');
})();
