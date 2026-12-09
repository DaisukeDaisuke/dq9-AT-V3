// Dedicated, background-priority map/leader-coordinate worker.
// No map OCR, collision query or marker scan runs on the UI thread.
import './rom.js';
import './map.js';
import {RomInputs} from './source-runtime.mjs';
import {MotionHistory} from './motion-estimate.mjs';

let source, referenceKey='', queue=Promise.resolve();
const motion=new MotionHistory();
const progress=value=>postMessage({type:'progress',value});
const pause=()=>globalThis.scheduler?.yield?globalThis.scheduler.yield():Promise.resolve();
function pitchOf(c){return Math.round((c.source.includes('type4')?Math.round(c.pitch/(Math.PI/36))*Math.PI/36:c.pitch)*1e6)/1e6;}
async function dispatch(msg){
 const {id,type}=msg;
 try{
  if(type==='init'){
   source=await RomInputs.create(await msg.file.arrayBuffer(),{progress});
   referenceKey='';motion.reset();
   postMessage({id,value:{mapRecords:source.catalog.maps.length,mapReferences:source.refs.length,mapReferenceErrors:source.mapErrors,modelResources:source.models.size,romKey:source.romKey,encounterAudit:source.encounterAudit()}});
  }else if(type==='reset'){
   if(source){source.last=[];source.fingerprint=null;}referenceKey='';motion.reset();postMessage({id,value:true});
  }else if(type==='locate'){
   if(!source)throw Error('Location worker not initialized');
   const t0=performance.now(),rows=await source.identify(msg.frame,{progress,force:msg.force});
   const mapMs=performance.now()-t0;
   const maps=rows.map(r=>({reference:r.ref.path,mapIds:r.ref.records.map(m=>m.mapId),error:r.error,structure:r.structure,transform:r.transform,registration:r.registration,encounterLocations:r.ref.records.flatMap(m=>source.encounterNames(m.mapId))}));
   const mapNameEvidence=source.nameEvidence;
   if(!rows.length){motion.reset();postMessage({id,value:{time:msg.time,maps,mapMs,mapNameEvidence,contexts:[],markers:0}});return;}
   const ref=rows[0].ref,refKey=ref.path;
   let reference=null;
   if(referenceKey!==refKey){reference={width:ref.image.width,height:ref.image.height,rgba:ref.image.rgba.slice()};referenceKey=refKey;}
   const t1=performance.now(),input=source.positions(msg.frame,rows),positionMs=performance.now()-t1;
   const t2=performance.now(),contexts=[];
   for(const p of input.positions)for(const camera of source.cameras(p)){
    contexts.push({p:{record:{mapId:p.record.mapId,name:p.record.name,key:p.record.key,encounterLocations:source.encounterNames(p.record.mapId)},player:p.player,marker:p.marker,coordinate:p.coordinate,reference:p.reference,floorUnsupported:p.floorUnsupported,graph:source.projectionGraph(p)},camera,pitch:pitchOf(camera),id:contexts.length});
   }
   const motionEstimate=motion.update(msg.time,contexts);
   const value={time:msg.time,maps,mapMs,motionEstimate,positionMs,cameraMs:performance.now()-t2,mapNameEvidence,reference,contexts,markers:input.markers,diagnostics:input.diagnostics};
   postMessage({id,value},reference?[reference.rgba.buffer]:[]);
  }else throw Error('Unknown location request '+type);
 }catch(e){postMessage({id,error:String(e.stack||e)});}
}
self.onmessage=e=>{
 const msg=e.data;
 // The caller permits one in-flight request; a serial queue preserves reset
 // ordering even when a global OCR search is still completing.
 queue=queue.then(()=>globalThis.scheduler?.postTask?globalThis.scheduler.postTask(()=>dispatch(msg),{priority:'background'}):dispatch(msg)).catch(e=>postMessage({id:msg.id,error:String(e)}));
};
