import {mineRuntimeFonts} from './legacy/web/font-core.mjs';
import {buildMapNameDictionary,MapNameMatcher} from './legacy/web/map-name-match.mjs';
import {detectMapNameROI} from './legacy/web/map-name-roi.mjs';
// Source-bound automatic recognition input. Only pixels and caller ROM enter.
import {openMapRom} from './legacy/web/map-browser-preview/static-scene.mjs';
import {buildRomMapCatalog} from './legacy/web/map-browser-preview/rom-map-catalog.mjs';
import {MapRenderer} from './legacy/web/map-browser-preview/minimap-preview.mjs';
import {register,prepareFrame,prepareReference,fieldScene} from './map-registration.mjs';
import {markerCoordinateBinding,mapMarkerCoordinateCandidate} from './legacy/web/map-marker-coordinate.mjs';
import {calibratedPartyMarkerCandidates} from './legacy/web/party-marker-calibration.mjs';
import {planRomScene} from './legacy/web/map-browser-preview/rom-scene-plan.mjs';
import {loadRomFloorInstances,floorHeightsAtXZ} from './legacy/web/map-browser-preview/rom-floor-candidates.mjs';
import {readNativeType4Plan,cameraAtSourcePoint} from './legacy/web/map-browser-preview/native-type4-camera.mjs';
import {readRomCameraYawCandidates} from './legacy/web/map-browser-preview/read-rom-camera-yaw-candidates.mjs';
import {readRomMapCameraInputGate} from './legacy/web/map-browser-preview/rom-camera-input-gate.mjs';
import {readRomInitialCamera} from './legacy/web/map-browser-preview/rom-initial-camera.mjs';
import {readArm9Overlay,readInitialFieldPlayerHeight} from './legacy/web/map-browser-preview/rom-overlay.mjs';
import {fovHalfAngleFx,perspectiveFx} from './legacy/web/map-browser-preview/native/native-camera-fx.mjs';
import {readMonsterAssets} from './legacy/web/monster-assets.mjs';
import {MonsterGeometry} from './legacy/web/monster-geometry.mjs';
import {readNSBCA,sampleMatrices} from './legacy/web/monster-animation.mjs';
import {decodeCreatorMapSpecies} from './legacy/web/monster-creation-resources.mjs';
import {decodeEncounterStream} from './legacy/web/encounter-distribution.mjs';
import {readNaturalMonsterScaleRule,naturalMonsterScaleCandidates} from './legacy/web/monster-source-scale.mjs';
import {readFieldAnimationRules} from './legacy/web/monster-field-animation-state.mjs';
import {TeacherRenderer} from './teacher-renderer.mjs';
import {detectDSScreens} from './legacy/web/ds-screen-detect.mjs';
const tick=()=>new Promise(r=>setTimeout(r,0));
const check=signal=>{if(signal?.aborted)throw new DOMException('Cancelled','AbortError');};
const bytes=(nfs,path)=>new Uint8Array(nfs.readFile(path));
const tau=2*Math.PI;
const angle=x=>((x+Math.PI)%tau+tau)%tau-Math.PI;

export function videoLayout(video){
 const w=video.videoWidth,h=video.videoHeight;
 if(!w||!h)return null;
 if(w===1920&&h===1080)return{kind:'recording-side-1920',upper:[0,0,960,720],lower:[960,0,960,720]};
 if(w*3===h*8)return{kind:'native-horizontal',upper:[0,0,w/2,h],lower:[w/2,0,w/2,h]};
 if(w*3===h*2)return{kind:'native-vertical',upper:[0,0,w,h/2],lower:[0,h/2,w,h/2]};
 // Reuse source pixel-based map screen detection for nonstandard captures.
 const can=document.createElement('canvas'),scale=Math.min(1,640/w,480/h);can.width=Math.round(w*scale);can.height=Math.round(h*scale);
 const ctx=can.getContext('2d',{willReadFrequently:true});ctx.drawImage(video,0,0,can.width,can.height);const image=ctx.getImageData(0,0,can.width,can.height),result=detectDSScreens(image);
 if(!result.resolved)return null;
 const r=result.candidates[0],a=[r.x*w/can.width,r.y*h/can.height,r.w*w/can.width,r.h*h/can.height],candidates=[[a[0]+a[2],a[1],a[2],a[3]],[a[0],a[1]+a[3],a[2],a[3]]].filter(b=>b[0]+b[2]<=w+2&&b[1]+b[3]<=h+2);
 if(candidates.length!==1)return null;
 return {kind:'detected-adjacent-screen-hypothesis',upper:a,lower:candidates[0],detection:result};
}
function half(frame){
 const rgba=new Uint8ClampedArray(128*96*4);
 for(let y=0;y<96;y++)for(let x=0;x<128;x++){const j=(y*128+x)*4,i=(y*2*256+x*2)*4;for(let c=0;c<4;c++)rgba[j+c]=(frame.rgba[i+c]+frame.rgba[i+c+4]+frame.rgba[i+c+1024]+frame.rgba[i+c+1028])/4;}
 return{width:128,height:96,rgba};
}
// Independent RGB check rejects high grayscale-correlation peaks belonging to
// different map colors. The source matcher supplies translation, not identity.
function errorAt(frame,image,t,step=4){
 const errors=[];let eligible=0;
 for(let y=20;y<172;y+=step)for(let x=2;x<254;x+=step){
  eligible++;
  const u=Math.round(x*t.sx+t.ox),v=Math.round(y*t.sy+t.oy);
  if(u<0||v<0||u>=image.width||v>=image.height)continue;
  const a=4*(y*256+x),b=4*(v*image.width+u);
  if(image.rgba[b+3]<240)continue;
  let e=0;for(let c=0;c<3;c++){const d=(frame.rgba[a+c]-image.rgba[b+c])/255;e+=d*d;}errors.push(e/3);
 }
 const coverage=errors.length/eligible;
 if(coverage<.55)return{error:Infinity,coverage};
 errors.sort((a,b)=>a-b);
 // Dynamic markers and overlays can affect a small number of pixels. Use
 // only a bounded 12% trimmed residual, never fill missing image with black.
 const n=Math.floor(errors.length*.88),error=errors.slice(0,n).reduce((a,b)=>a+b,0)/n;
 return{error,coverage};
}
function sourceTransform(image){return{sx:1,sy:1,ox:(image.width-256)/2,oy:(image.height-192)/2};}
// Gradient correlation distinguishes road/river/contour geometry even when
// all parchment maps have nearly identical average RGB.
function structureAt(frame,image,t,step=2){
 const lum=(a,i)=>a[i]*.299+a[i+1]*.587+a[i+2]*.114;
 let aa=0,bb=0,ab=0,n=0;
 for(let y=22;y<170;y+=step)for(let x=2;x<254;x+=step){
  const u=Math.round(x*t.sx+t.ox),v=Math.round(y*t.sy+t.oy),ur=Math.round((x+1)*t.sx+t.ox),vd=Math.round((y+1)*t.sy+t.oy);
  if(u<0||v<0||ur>=image.width||vd>=image.height)continue;
  const i=4*(y*256+x),j=4*(v*image.width+u),jr=4*(v*image.width+ur),jd=4*(vd*image.width+u);
  if(image.rgba[j+3]<240||image.rgba[jr+3]<240||image.rgba[jd+3]<240)continue;
  const f=lum(frame.rgba,i),r=lum(image.rgba,j);
  const ax=lum(frame.rgba,i+4)-f,ay=lum(frame.rgba,i+1024)-f,bx=lum(image.rgba,jr)-r,by=lum(image.rgba,jd)-r;
  aa+=ax*ax+ay*ay;bb+=bx*bx+by*by;ab+=ax*bx+ay*by;n++;
 }
 return n&&aa>0&&bb>0?ab/Math.sqrt(aa*bb):0;
}
function chooseScores(rows){
 const eligible=rows.filter(r=>Number.isFinite(r.error)&&r.error<=.028).sort((a,b)=>b.structure-a.structure||a.error-b.error);
 const best=eligible[0];if(!best)return[];
 // Weak or conflicting images are not a license to generate a global teacher bank.
 if(best.structure<.035)return[];
 return eligible.filter(r=>r.structure>=best.structure*.75&&r.error<=best.error+.006);
}
function markerResidual(frame,ref,t,m){
 const x=Math.round(m.x),y=Math.round(m.y),u=Math.round(x*t.sx+t.ox),v=Math.round(y*t.sy+t.oy);
 if(x<0||y<0||x>=256||y>=192||u<0||v<0||u>=ref.width||v>=ref.height)return false;
 let e=0;const a=(y*256+x)*4,b=(v*ref.width+u)*4;
 for(let c=0;c<3;c++)e+=Math.abs(frame.rgba[a+c]-ref.rgba[b+c]);
 return ref.rgba[b+3]<240||e>50;
}

// Compare only sparse static pixels against the last registered observation.
// The name panel is checked separately, so similar parchment colors cannot
// silently carry an identity across a visible map-name change.
function mapFingerprint(frame){
 const data=frame.rgba,points=[],name=[];
 for(let y=24;y<168;y+=12)for(let x=6;x<254;x+=12){const i=4*(y*256+x);points.push(data[i],data[i+1],data[i+2]);}
 for(let y=2;y<14;y++)for(let x=82;x<254;x++){const i=4*(y*256+x);name.push(Math.min(data[i],data[i+1],data[i+2])>175?1:0);}
 return {points,name};
}
const mapFamily=s=>String(s??'').normalize('NFKC').replace(/\s+/g,'').replace(/(?:B?\d+F)$/i,'');
function sameName(a,b){if(!a||!b)return false;let white=0,diff=0;for(let i=0;i<a.name.length;i++){white+=a.name[i]|b.name[i];diff+=a.name[i]^b.name[i];}return white>=12&&diff<=Math.max(5,white*.12);}
function sameFingerprint(a,b){
 if(!sameName(a,b))return false;let changed=0;
 for(let i=0;i<a.points.length;i+=3)if(Math.abs(a.points[i]-b.points[i])+Math.abs(a.points[i+1]-b.points[i+1])+Math.abs(a.points[i+2]-b.points[i+2])>75)changed++;
 return changed<a.points.length/3*.06;
}
// Fixed gray leader glyph: a 3-channel match plus compact connected
// component and dark surround. No follower HUD calibration in the hot path.
function leaderCandidates(frame){
 const a=frame.rgba,w=256,h=192,mask=new Uint8Array(w*h),out=[];
 for(let i=20*w;i<172*w;i++){const j=i*4,r=a[j],g=a[j+1],b=a[j+2];if(r>=48&&r<=84&&g>=48&&g<=84&&b>=48&&b<=84&&Math.max(r,g,b)-Math.min(r,g,b)<=20)mask[i]=1;}
 for(let i=20*w;i<172*w;i++)if(mask[i]){
  const q=[i];mask[i]=0;let sx=0,sy=0,minX=w,maxX=0,minY=h,maxY=0;
  for(let j=0;j<q.length;j++){const n=q[j],x=n%w,y=n>>8;sx+=x+.5;sy+=y+.5;minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(x+dx<0||x+dx>=w)continue;const k=n+dy*w+dx;if(mask[k]){mask[k]=0;q.push(k);}}
  }
  if(q.length<3||q.length>30||maxX-minX>=8||maxY-minY>=8)continue;
  let dark=0,total=0;for(let y=Math.max(20,minY-2);y<=Math.min(171,maxY+2);y++)for(let x=Math.max(0,minX-2);x<=Math.min(255,maxX+2);x++){
   if(x>=minX&&x<=maxX&&y>=minY&&y<=maxY)continue;const k=4*(y*w+x);dark+=Math.max(a[k],a[k+1],a[k+2])<75;total++;
  }
  if(dark>=total*.12)out.push({x:sx/q.length,y:sy/q.length,bounds:{x:minX,y:minY,w:maxX-minX+1,h:maxY-minY+1},slotColorCandidates:[1]});
 }
 return out;
}
const bucketSize=4*4096;
function indexFloors(floors){
 const index=new Map(),large=[];
 for(const ins of floors.instances){
  const scale=2**ins.col.shift,[ox,,oz]=ins.positionFx;
  for(const rec of ins.col.records){if(rec.rawFlags&1||rec.normalFx[1]<=0x800)continue;
   const xs=rec.verticesQuantized.map(v=>v[0]*scale+ox),zs=rec.verticesQuantized.map(v=>v[2]*scale+oz);
   const x0=Math.floor(Math.min(...xs)/bucketSize),x1=Math.floor(Math.max(...xs)/bucketSize),z0=Math.floor(Math.min(...zs)/bucketSize),z1=Math.floor(Math.max(...zs)/bucketSize);
   if((x1-x0+1)*(z1-z0+1)>4096){large.push([ins,rec]);continue;}
   for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){const k=x+':'+z;if(!index.has(k))index.set(k,[]);index.get(k).push([ins,rec]);}
  }
 }
 return {index,large};
}
function indexedFloor(f,x,z){
 const key=Math.floor(x/bucketSize)+':'+Math.floor(z/bucketSize),groups=new Map();
 for(const [ins,rec] of [...(f.spatial.index.get(key)||[]),...f.spatial.large]){
  if(!groups.has(ins))groups.set(ins,[]);groups.get(ins).push(rec);
 }
 return floorHeightsAtXZ({...f,instances:[...groups].map(([ins,records])=>({...ins,col:{...ins.col,records}}))},x,z);
}

export class RomInputs{
 static async create(buffer,{progress=()=>{},teachersOnly=false}={}){
  const x=new RomInputs();x.raw=new Uint8Array(buffer);x.romKey=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');x.rom=DQRom.open(buffer);x.project=openMapRom(x.raw);
  x.catalog=buildRomMapCatalog(x.project);
  if(!teachersOnly){
 const r=await fetch(new URL('./legacy/web/wasm/map_render.wasm',import.meta.url));
  if(!r.ok)throw Error('Map WASM missing');
  const {instance}=await WebAssembly.instantiate(await r.arrayBuffer(),{});
  x.renderer=new MapRenderer(instance);
  x.refs=[];x.mapErrors=[];x.floorCache=new Map();x.cameraCache=new Map();x.graphCache=new Map();x.positionCache=new Map();x.projectionGraphCache=new Map();x.last=[];x.nameMatcher=null;x.nameEvidence=null;
  const paths=new Map();
  for(const record of x.catalog.maps)for(const m of record.minimapCandidates){if(!paths.has(m.path))paths.set(m.path,[]);paths.get(m.path).push(record);}
  for(const [path,records] of paths){
   try{const img=x.renderer.compose(x.catalog.minimap,path);x.refs.push({path,records,image:img});}
   catch(e){x.mapErrors.push({path,reason:e.message});}
   if((x.refs.length+x.mapErrors.length)%20===0){progress({stage:'map-index',references:x.refs.length,total:paths.size,errors:x.mapErrors.length});await tick();}
  }
  }
  // Parse model names from the ROM itself, not CSV or AI annotations.
  x.models=new Map();x.modelCatalog=new Map();
  const nat=bytes(x.project.nfs,'data/prm/mons_data2.nat'),d=new DataView(nat.buffer,nat.byteOffset,nat.byteLength),count=d.getUint32(0,true)&4095,pool=4+count*20,decoder=new TextDecoder('shift-jis');
  if(pool>nat.length)throw Error('Invalid model resource table');
  const str=o=>{if(o<0)return null;const p=pool+o,e=nat.indexOf(0,p);if(e<p||p>=nat.length)throw Error('Invalid model string');return decoder.decode(nat.subarray(p,e));};
  for(let i=0;i<count;i++){const p=4+i*20,id=d.getInt16(p+8,true),modelId=str(d.getInt32(p+4,true)),nameJa=str(d.getInt32(p,true));
   if(!modelId)continue;const row={monsterId:id,modelId,nameJa,idHex:id.toString(16).padStart(4,'0')};x.models.set(id,row);if(!x.modelCatalog.has(modelId))x.modelCatalog.set(modelId,[]);x.modelCatalog.get(modelId).push(row);}
  const catalogResponse=await fetch(new URL('./encounter-catalog.json',import.meta.url));if(!catalogResponse.ok)throw Error('Encounter catalog unavailable');
  x.encounterCatalog=await catalogResponse.json();
  x.encmons=bytes(x.project.nfs,'data/prm/encmons.bin');x.encounter=decodeEncounterStream(bytes(x.project.nfs,'data/prm/encfld.bin'));
  x.approvedTables=x.encounter.tables.filter(t=>Object.hasOwn(x.encounterCatalog.tables,t.tableId));
  x.approvedMapIds=new Set(x.approvedTables.map(t=>x.encounter.groups[t.mapGroupIndex].mapId));
  x.scaleRule=readNaturalMonsterScaleRule({sdk:x.project.sdk,fieldOverlay:readArm9Overlay(x.raw,17)});
  x.enemyNames=new Set(DQRom.gp2(DQRom.nitro(buffer).read('data/pack_lv5/enemy.gp2')).keys());
  x.yawSource=readRomCameraYawCandidates(x.project.sdk);x.height=readInitialFieldPlayerHeight(x.raw).heightFx;
  const a=x.project.sdk.read(0x020e955c,16384),v=new DataView(a.buffer,a.byteOffset,a.byteLength);
  x.trig=i=>[v.getInt16(i*4,true),v.getInt16(i*4+2,true)];
  return x;
 }
 encounterAudit(){
  const ids=new Set(this.approvedTables.map(t=>t.tableId)),missingTables=Object.keys(this.encounterCatalog.tables).map(Number).filter(id=>!ids.has(id)),speciesMismatches=[],missingModels=[],missingGraphs=[],missingReferences=[];
  for(const t of this.approvedTables){const actual=t.rows.filter(r=>r.weight>0&&!r.isTrapSpecies).map(r=>r.speciesId),expected=this.encounterCatalog.tables[t.tableId].spawn.map(r=>r.id);
   if(actual.some(id=>!expected.includes(id))||expected.some(id=>!actual.includes(id)))speciesMismatches.push(t.tableId);
   for(const id of actual){const m=this.models.get(id);if(!m||(!this.enemyNames.has(m.modelId+'_f.mon')&&!this.enemyNames.has(m.modelId+'.mon')))missingModels.push({tableId:t.tableId,id});}
  }
  if(this.refs)for(const id of this.approvedMapIds){if(!this.graph(id)?.nodes.length)missingGraphs.push(id);if(!this.refs.some(r=>r.records.some(m=>m.mapId===id)))missingReferences.push(id);}
  return {approvedTables:Object.keys(this.encounterCatalog.tables).length,romTables:ids.size,mapCount:this.approvedMapIds.size,missingTables,speciesMismatches,missingModels,missingGraphs,missingReferences,excludedTreasureTables:this.encounterCatalog.source.excluded};
 }
 encounterNames(mapId){return this.approvedTables.filter(t=>this.encounter.groups[t.mapGroupIndex]?.mapId===mapId).map(t=>({tableId:t.tableId,name:this.encounterCatalog.tables[t.tableId].name}));}
 graph(mapId){if(!this.graphCache.has(mapId)){const m=this.rom.maps.find(m=>m.mapId===mapId&&m.available);this.graphCache.set(mapId,m?this.rom.graph(m.graph):null);}return this.graphCache.get(mapId);}
 async identify(frame,{force=false,signal,progress=()=>{}}={}){
  const scene=fieldScene(frame);
  if(!scene.field){this.nameEvidence={scene,verification:'not-field'};return[];}
  const panel=detectMapNameROI({width:256,height:192,data:frame.rgba});
  if(!panel.resolved){this.nameEvidence={panel,verification:'no-map-panel'};return[];}
  const fingerprint=mapFingerprint(frame),old=this.nameEvidence;
  // Preserve last map across battles but never use its coordinates on a
  // non-field frame. Compare the name independently from the moving map.
  const nameSame=this.last.length&&this.fingerprint&&sameName(this.fingerprint,fingerprint);
  if(!force&&nameSame&&this.last.every(r=>r.ref.image.descriptor?.background!=='minimapbg2')&&sameFingerprint(this.fingerprint,fingerprint)){
   this.nameEvidence={...this.lastNameEvidence,panel,verification:'sparse-current-map-template'};return this.last;
  }
  const f=prepareFrame(frame);
  const select=rows=>{const sorted=rows.filter(r=>r.structure>=.36&&r.error<.09).sort((a,b)=>b.structure-a.structure||a.error-b.error);if(!sorted.length)return[];return sorted.filter(r=>r.structure>=sorted[0].structure-.035&&r.error<=sorted[0].error+.018);};
  const finish=(rows,evidence,verification)=>{this.last=rows;this.fingerprint=rows.length?fingerprint:null;this.nameEvidence={...evidence,panel,verification};this.lastNameEvidence=this.nameEvidence;return rows;};
  if(!force&&nameSame){
   const current=select(this.last.flatMap(r=>register(f,r.ref,{previous:r.transform})));
   if(current.length&&current[0].structure>=.62)return finish(current,this.lastNameEvidence,'tracked-current-map');
   // Large motion/seek: recover within the same known map before any other map.
   const reacquired=select(this.last.flatMap(r=>register(f,r.ref)));
   if(reacquired.length&&reacquired[0].structure>=.65)return finish(reacquired,this.lastNameEvidence,'reacquired-current-map');
  }
  let named=null,evidence={panel};
  try{
   this.nameMatcher??=new MapNameMatcher(buildMapNameDictionary(mineRuntimeFonts(this.project.nfs).glyphsBySize,this.catalog.maps));
   const p=panel.pixels,data=new Uint8ClampedArray(p.w*p.h*4);
   for(let y=0;y<p.h;y++)data.set(frame.rgba.subarray(4*((p.y+y)*256+p.x),4*((p.y+y)*256+p.x+p.w)),y*p.w*4);
   const matches=await this.nameMatcher.match({width:p.w,height:p.h,data},{threshold:185,shift:3});
   evidence={panel,candidates:matches.candidates.slice(0,8),whitePixels:matches.whitePixels};
   const best=matches.candidates[0],next=matches.candidates[1];
   if(best&&best.differencePerWhitePixel<=.65&&(!next||next.differencePerWhitePixel-best.differencePerWhitePixel>=.045)){
    // The visible floor suffix is not always included by the font matcher.
    // Expand to the entire same-name floor family, then register actual
    // geometry. Do not confuse encounter-table IDs with ROM map IDs.
    const base=mapFamily(best.name);named=new Set(this.catalog.maps.filter(r=>mapFamily(r.name)===base||best.mapIds.includes(r.mapId)).map(r=>r.mapId));
   }
  }catch(e){evidence.error=e.message;}
  // Uncertain text is not permission to search 281 maps on every frame.
  if(!named){this.nameEvidence={...evidence,verification:'name-unresolved'};return[];}
  const refs=this.refs.filter(ref=>ref.records.some(r=>named.has(r.mapId)));
  const centered=[];for(const ref of refs){check(signal);centered.push(...register(f,ref,{centerOnly:true}));}
  const direct=select(centered);
  if(direct.length&&direct[0].structure>=.83)return finish(direct,evidence,'name-family-centered-registration');
  const rows=[];for(const ref of refs){check(signal);rows.push(...register(f,ref));await tick();}
  return finish(select(rows),evidence,'name-family-rom-registration');
 }
 floors(record){
  if(!this.floorCache.has(record.key)){
   const plan=planRomScene(this.project,record);
   const f=loadRomFloorInstances(this.project,plan);f.spatial=indexFloors(f);this.floorCache.set(record.key,f);
  }return this.floorCache.get(record.key);
 }
 floor(record,xFx,zFx){
  const key=record.key+':'+xFx+':'+zFx;if(this.positionCache.has(key))return this.positionCache.get(key);
  const f=this.floors(record),hit=indexedFloor(f,xFx,zFx);
  if(this.positionCache.size>=256)this.positionCache.delete(this.positionCache.keys().next().value);
  this.positionCache.set(key,hit);return hit;
 }
 projectionGraph(p){
  if(this.projectionGraphCache.has(p.record.key))return this.projectionGraphCache.get(p.record.key);
  const nodes=[];
  for(const n of p.graph.nodes){
   nodes.push(n);
   // Native creation may terrain-adjust the source path-node height. Keep
   // the source node and every supported COL2 vertical intersection.
   const f=this.floor(p.record,n.xyz[0]*4096,n.xyz[2]*4096);
   for(const y of f.heightsFx)if(Math.abs(y/4096-n.xyz[1])>1/4096)nodes.push({...n,xyz:[n.xyz[0],y/4096,n.xyz[2]],heightSource:'COL2-actor-height-hypothesis'});
  }
  const graph={...p.graph,nodes};this.projectionGraphCache.set(p.record.key,graph);return graph;
 }
 positions(frame,rows){
  const leaders=leaderCandidates(frame),profile={candidates:leaders.length?leaders:calibratedPartyMarkerCandidates(frame).candidates},positions=[],diagnostics=[],seen=new Set();
  for(const row of rows){const {ref,transform:t}=row,img=ref.image;
   // Keep genuine first-slot color candidates; fallback is map-residual based.
   let ms=profile.candidates.filter(m=>m.slotColorCandidates.includes(1)&&markerResidual(frame,img,t,m)).map(m=>({x:m.x,y:m.y,bounds:m.bounds,source:'source-party-marker'}));
   if(!ms.length)ms=DQMap.markerCandidates(frame,{image:img},t).map(m=>({x:m.u,y:m.v,bounds:{x:m.bounds[0],y:m.bounds[1],w:m.bounds[2]-m.bounds[0]+1,h:m.bounds[3]-m.bounds[1]+1},source:'registered-map-residual-marker'}));
   for(const record of ref.records){
    if(!this.approvedMapIds.has(record.mapId)){diagnostics.push({mapId:record.mapId,reason:'no-confirmed-normal-encounter-table'});continue;}
    const binding=markerCoordinateBinding(img.descriptor,record.mapId),graph=this.graph(record.mapId);
    if(!graph){diagnostics.push({mapId:record.mapId,reason:'no-static-monster-graph'});continue;}
    if(binding.kind!=='physical-xz-under-ordinary-group'){diagnostics.push({mapId:record.mapId,reason:binding.kind});continue;}
    for(const m of ms){
     try{
      const imageX=m.x*t.sx+t.ox,imageY=m.y*t.sy+t.oy,coordinate=mapMarkerCoordinateCandidate({mapId:record.mapId,imageX,imageY,originPixel:img.originPixel,scale:img.descriptor.worldToMapScale,imageBounds:{left:imageX-Math.abs(t.sx),right:imageX+Math.abs(t.sx),top:imageY-Math.abs(t.sy),bottom:imageY+Math.abs(t.sy)}},binding);
      if(!coordinate.splitX||!coordinate.splitZ)continue;
      const xFx=coordinate.splitX.rawSigned32,zFx=coordinate.splitZ.rawSigned32,floor=this.floor(record,xFx,zFx);
      if(!floor.heightsFx.length){diagnostics.push({mapId:record.mapId,marker:m,x:coordinate.x,z:coordinate.z,reason:'no-source-floor',unsupported:floor.unsupported});continue;}
      for(const yFx of floor.heightsFx){const key=record.mapId+':'+xFx+':'+yFx+':'+zFx;if(seen.has(key))continue;seen.add(key);
       positions.push({record,graph,player:[xFx/4096,yFx/4096,zFx/4096],xyzFx:[xFx,yFx,zFx],marker:m,coordinate,reference:ref.path,mapError:row.error,floorUnsupported:floor.unsupported.length});
      }
     }catch(e){diagnostics.push({mapId:record.mapId,reason:e.message});}
    }
   }
  }
  return{positions,diagnostics,markers:profile.candidates.length};
 }
 cameras(p){
  const r=p.record;
  if(!this.cameraCache.has(r.key))this.cameraCache.set(r.key,{preset:readRomInitialCamera(this.project.sdk,r.cameraSelector),gate:readRomMapCameraInputGate(this.project,this.raw,r),type4:readNativeType4Plan(this.project,this.raw,r)});
  const info=this.cameraCache.get(r.key),s=info.preset;
  const f=info.f??=fovHalfAngleFx(s.halfFovFx,this.trig),pr=info.pr??=perspectiveFx({...f,aspectFx:s.aspectFx,nearFx:s.nearFx,farFx:s.farFx});
  const ordinary=this.yawSource.candidates.map(y=>angle(y.yawFx/this.yawSource.period*tau)),initial=ordinary[0],min=Math.min(...ordinary),max=Math.max(...ordinary);
  // The map gate controls input, not the current camera angle. The ordinary
  // source clamp defines the continuous domain, not a single initial angle.
  let yawMin=min,yawMax=max;
  const base={width:256,height:192,cx:128,cy:96,fx:pr[0]/4096*128,fy:pr[5]/4096*96,distance:s.radiusFx/4096,pitch:Math.asin(s.orbitHeightFx/s.radiusFx),targetHeight:this.height/8192,near:s.nearFx/4096,far:s.farFx/4096,yawMin,yawMax,source:'source ordinary follow camera, continuous yaw',mapAllowsShoulderInput:info.gate.mapAllowsShoulderInput};
  if(!info.type4.ready)return[{...base,type4Reason:info.type4.reason}];
  const [xFx,yFx,zFx]=p.xyzFx,camera=cameraAtSourcePoint(info.type4,{xFx,yFx,zFx,yawDegrees:initial*180/Math.PI});
  if(!camera.ready||!camera.type4.applied)return[base];
  const blend=camera.type4,offset=camera.targetFx.map((v,i)=>(v-p.xyzFx[i])/4096);
  const c={...base,distance:blend.orbitFx[2]/4096,pitch:Math.asin(blend.orbitFx[1]/blend.orbitFx[2]),targetHeight:offset[1],targetX:offset[0],targetZ:offset[2],source:'source type4 position blend, continuous actual yaw'};
  if(blend.blendFx===4096){const a=angle(blend.orbitFx[0]/25736*tau);return[{...c,yawMin:a,yawMax:a}];}
  // A nonzero blend has a shortest-yaw discontinuity. Conservatively retain
  // the complete continuous circle rather than incorrectly restricting yaw.
  return[{...c,yawMin:-Math.PI,yawMax:Math.PI}];
 }
 modelPlan(mapIds){
  const result=[],errors=[];
  for(const mapId of [...new Set(mapIds)]){
   const species=new Set(),tables=this.approvedTables.filter(t=>this.encounter.groups[t.mapGroupIndex]?.mapId===mapId);
   for(const t of tables){const allowed=new Set(this.encounterCatalog.tables[t.tableId].spawn.map(r=>r.id));for(const r of t.rows)if(r.weight>0&&!r.isTrapSpecies&&allowed.has(r.speciesId))species.add(r.speciesId);}
   if(!tables.length){errors.push({mapId,reason:'no-confirmed-normal-encounter-table'});continue;}
   const natural=new Set(species);
   // The creator can load species belonging to adjacent subareas. Until their
   // coexistence is ruled out, include non-trap registered models as conditional evidence.
   try{for(const n of decodeCreatorMapSpecies(this.encmons,mapId))if(n!==38&&n!==39)species.add(n);}catch(e){errors.push({mapId,reason:'creator-list-unresolved',detail:String(e)});}
   const scale=naturalMonsterScaleCandidates(this.encounter,this.scaleRule,{mapIds:[mapId],speciesIds:[...species]});
   const extra=[...species].filter(n=>!natural.has(n));
   const extraScale=extra.length?naturalMonsterScaleCandidates(this.encounter,this.scaleRule,{mapIds:[...this.approvedMapIds],speciesIds:extra}):null;
   for(const n of species){const model=this.models.get(n);
    if(!model){errors.push({mapId,species:n,reason:'no-ROM-model-resource'});continue;}
    const variant=this.enemyNames.has(model.modelId+'_f.mon')?'_f':this.enemyNames.has(model.modelId+'.mon')?'regular':null;
    if(!variant){errors.push({mapId,species:n,reason:'no-ROM-model-archive-member'});continue;}
    const scales=[...new Set([...scale.candidates.filter(r=>r.speciesId===n).map(r=>r.modelWorldScale),...(natural.has(n)?[]:(extraScale?.candidates??[]).filter(r=>r.speciesId===n).map(r=>r.modelWorldScale)),scale.creatorDefault.modelWorldScale])].filter(x=>x>0);
    for(const worldScale of scales)result.push({mapId,species:n,name:tables.flatMap(t=>this.encounterCatalog.tables[t.tableId].spawn).find(r=>r.id===n)?.name??model.nameJa,modelId:model.modelId,variant,worldScale,registeredOnly:!natural.has(n)});
   }
  }
  return{items:result,errors};
 }
}

// Cache data is derived only from the user's ROM, keyed by ROM digest,
// decoder revision, model variant, view and renderer parameters.
let teacherDB;
function openTeacherDB(){
 if(!globalThis.indexedDB)return Promise.resolve(null);
 return teacherDB??=new Promise(resolve=>{
  const req=indexedDB.open('dq9-v3-teacher-cache',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('models');
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null);req.onblocked=()=>resolve(null);
 });
}
async function cachedTeacher(key){
 const db=await openTeacherDB();if(!db)return null;
 return new Promise(resolve=>{const r=db.transaction('models','readonly').objectStore('models').get(key);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>resolve(null);});
}
async function saveTeacher(key,value){
 const db=await openTeacherDB();if(!db)return false;
 return new Promise(resolve=>{const tx=db.transaction('models','readwrite');tx.objectStore('models').put(value,key);tx.oncomplete=()=>resolve(true);tx.onerror=tx.onabort=()=>resolve(false);});
}

export async function buildTeachers(source,plan,matcher,{signal,progress=()=>{},pitches,cacheOnly=false}={}){
 if(pitches.length>1){
  const out={teachers:[],extentByMap:new Map(),coverage:[],errors:[],views:[],cacheHits:0,cacheMisses:0};
  for(const pitch of pitches){const b=await buildTeachers(source,plan,matcher,{signal,progress,pitches:[pitch],cacheOnly});out.teachers.push(...b.teachers);out.coverage.push(...b.coverage);out.errors.push(...b.errors);out.views.push(...b.views);out.cacheHits+=b.cacheHits;out.cacheMisses+=b.cacheMisses;for(const [id,extent]of b.extentByMap)out.extentByMap.set(id,Math.max(extent,out.extentByMap.get(id)??0));}
  return out;
 }
 const byModel=new Map(),teachers=[],errors=plan.errors.slice(),coverage=[],extentByMap=new Map(),seen=new Set();
 let geometry,renderer,cacheHits=0,cacheMisses=0;
 source.teacherMemory??=new Map();
 for(const p of plan.items){const key=p.modelId+':'+p.variant;if(!byModel.has(key))byModel.set(key,[]);byModel.get(key).push(p);}
 const views=Array.from(new Set(pitches.map(p=>Math.round(p*1e6)/1e6))).flatMap(pitch=>Array.from({length:16},(_,i)=>({yaw:i*tau/16,pitch})));
 const requests=[...byModel.values()];
 try{
  for(let i=0;i<requests.length;i++){
   check(signal);const rows=requests[i],{modelId,variant}=rows[0];
   const cacheKey=['shape-v4-20261209',source.romKey,modelId,variant,JSON.stringify(views),64].join(':');
   let entry=source.teacherMemory.get(cacheKey)??await cachedTeacher(cacheKey);
   if(entry){cacheHits++;progress({stage:'teacher-cache',modelId,model:i+1,models:requests.length,cacheHits});}
   else{
    cacheMisses++;
    geometry??=await MonsterGeometry.create();renderer??=await TeacherRenderer.create(matcher.device);
    let asset;
    progress({stage:'teacher-prebuild',modelId,variant,model:i+1,models:requests.length,teachers:teachers.length});
    try{asset=readMonsterAssets(source.project.nfs,source.modelCatalog,[{modelId,variant}]).models[0];}catch(e){errors.push({modelId,variant,reason:e.message});continue;}
    const clips=[{clip:'bind',animation:null,frames:1}],modelErrors=[];
    for(const a of asset.animations){try{const animation=readNSBCA(a.bytes);clips.push({clip:a.name,animation,frames:animation.numFrames});}catch(e){modelErrors.push({modelId,variant,clip:a.name,reason:e.message});}}
    let poses=0,failed=0;const templates=[],dedup=new Map();
    for(const clip of clips)for(let frame=0;frame<clip.frames;frame++){
     check(signal);
     try{
      const decoded=clip.animation?geometry.decode(asset,{localMatrices:sampleMatrices(clip.animation,frame),poseSource:{clip:clip.clip,frame,decoderVersion:'source-exact-nsbca',exactStoredFrame:true}}):geometry.decode(asset);
      const tiles=await renderer.render(decoded,views,64,signal);
      for(const tile of tiles){
       let samples;try{samples=DQMatcher.teacherSamples({...tile,referenceScale:tile.modelReferenceScale},64);}catch(e){failed++;continue;}
       const silhouette=new Uint32Array(128);let area=0,x0=64,y0=64,x1=-1,y1=-1;
       for(let y=0;y<64;y++)for(let x=0;x<64;x++)if(tile.rgba[4*(y*64+x)+3]>=128){silhouette[y*2+(x>>5)]|=1<<(x&31);area++;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
       const shape={bits:silhouette,area,x0,y0,x1,y1,ax:tile.anchorX,ay:tile.anchorY};
       const key=JSON.stringify([tile.modelReferenceScale,samples,Array.from(silhouette),shape.ax,shape.ay]),prior=dedup.get(key);
       if(prior){prior.poseAliases++;continue;}
       const t={samples,shape,modelId,variant,clip:clip.clip,frame,frames:clip.frames,yaw:tile.view.yaw,pitch:tile.view.pitch,modelReferenceScale:tile.modelReferenceScale,modelRadius:tile.modelRadius,poseAliases:1,backend:tile.backend};
       templates.push(t);dedup.set(key,t);
      }poses++;
     }catch(e){failed++;modelErrors.push({modelId,variant,clip:clip.clip,frame,reason:e.message});}
     if((poses+failed)%8===0){progress({stage:'teacher-prebuild',modelId,variant,model:i+1,models:requests.length,clip:clip.clip,frame,frames:clip.frames,teachers:teachers.length});await tick();}
    }
    entry={templates,errors:modelErrors,coverage:{modelId,variant,clips:clips.map(c=>[c.clip,c.frames]),poses,failed,uniqueTemplates:templates.length}};
    // Incomplete decoding is retried on a later load rather than permanently cached.
    if(templates.length&&!modelErrors.length)await saveTeacher(cacheKey,entry);
   }
   if(source.teacherMemory.size>=12)source.teacherMemory.delete(source.teacherMemory.keys().next().value);
   source.teacherMemory.set(cacheKey,entry);
   coverage.push(entry.coverage);errors.push(...entry.errors);
   if(cacheOnly)continue;
   for(const tile of entry.templates)for(const row of rows){
    const referenceScale=tile.modelReferenceScale/row.worldScale,extent=tile.modelRadius*row.worldScale;
    extentByMap.set(row.mapId,Math.max(extentByMap.get(row.mapId)||0,extent));
    const id=[modelId,variant,tile.clip,tile.frame,tile.yaw,tile.pitch,row.worldScale].join(':');
    const key=[row.mapId,row.species,id].join(':');if(seen.has(key))continue;seen.add(key);
    teachers.push({...tile,referenceScale,species:row.species,mapId:row.mapId,id,worldScale:row.worldScale,name:row.name,registeredOnly:!!row.registeredOnly});
   }
  }
 }finally{renderer?.release();}
 if(!cacheOnly&&!teachers.length)throw Error('No valid ROM-derived teacher images: '+JSON.stringify(errors.slice(0,5)));
 return{teachers,extentByMap,coverage,errors,views,cacheHits,cacheMisses};
}
