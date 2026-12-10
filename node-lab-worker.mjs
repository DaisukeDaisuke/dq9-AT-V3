import './rom.js';
import './map.js';
import {RomInputs} from './source-runtime.mjs';
import {projectNodes} from './node-lab-geometry.mjs';
let source,queue=Promise.resolve(),referenceKey='';
const progress=value=>postMessage({type:'progress',value});
async function dispatch(m){
 if(m.type==='init'){
  source=await RomInputs.create(await m.file.arrayBuffer(),{progress});
  referenceKey='';
  return {romKey:source.romKey,mapReferences:source.refs.length,mapReferenceErrors:source.mapErrors.length};
 }
 if(!source)throw Error('ROM not loaded');
 if(m.type==='reset'){source.last=[];source.fingerprint=null;referenceKey='';return true;}
 if(m.type!=='locate')throw Error('Unknown node lab request');
 // The lower game image is deliberately absent from this interface.
 const start=performance.now(),rows=await source.identify(m.upper,{progress,force:m.force}),mapMs=performance.now()-start;
 const maps=rows.map(r=>({reference:r.ref.path,mapIds:r.ref.records.map(x=>x.mapId),error:r.error,structure:r.structure}));
 if(!rows.length)return {time:m.time,status:'map-unobserved',maps,contexts:[],mapMs,mapEvidence:source.nameEvidence};
 const t=performance.now(),pos=source.positions(m.upper,rows),positionMs=performance.now()-t,contexts=[];
 for(const p of pos.positions)for(const camera of source.cameras(p)){
  if(!p.coordinate?.bounds)continue;
  const projection=projectNodes(p.graph.nodes,p.player,p.coordinate.bounds,camera);
  contexts.push({id:contexts.length,mapId:p.record.mapId,mapName:p.record.name,graphName:source.rom.maps.find(x=>x.mapId===p.record.mapId&&x.available)?.graph,player:p.player,bounds:p.coordinate.bounds,marker:p.marker,camera,projection,edges:p.graph.edges.length,floorUnsupported:p.floorUnsupported});
 }
 const ref=rows[0].ref;let reference=null;
 if(ref.path!==referenceKey){reference={width:ref.image.width,height:ref.image.height,rgba:ref.image.rgba.slice()};referenceKey=ref.path;}
 return {time:m.time,status:contexts.length?'node-geometry':'position-unobserved',maps,contexts,reference,mapMs,positionMs,diagnostics:pos.diagnostics,elapsedMs:performance.now()-start};
}
self.onmessage=({data:m})=>{queue=queue.then(async()=>{try{const value=await dispatch(m);postMessage({id:m.id,value},value?.reference?[value.reference.rgba.buffer]:[]);}catch(e){postMessage({id:m.id,error:String(e.stack||e)});}});};

