import './rom.js';
import './map.js';
import {RomInputs} from './source-runtime.mjs';
import {heroNode,heroCandidates,birthCandidates,cameraHypothesis,followTarget,pointProjection} from './node-lab-source.mjs';
let source,queue=Promise.resolve(),referenceKey='',history=[];
const progress=value=>postMessage({type:'progress',value});
async function dispatch(m){
 if(m.type==='init'){
  source=await RomInputs.create(await m.file.arrayBuffer(),{progress});
  referenceKey='';history=[];
  return {romKey:source.romKey,mapReferences:source.refs.length,mapReferenceErrors:source.mapErrors.length};
 }
 if(!source)throw Error('ROM not loaded');
 if(m.type==='reset'){source.last=[];source.fingerprint=null;referenceKey='';history=[];return true;}
 if(m.type!=='locate')throw Error('Unknown node lab request');
 // The lower game image is deliberately absent from this interface.
 const start=performance.now(),rows=await source.identify(m.upper,{progress,force:m.force}),mapMs=performance.now()-start;
 const maps=rows.map(r=>({reference:r.ref.path,mapIds:r.ref.records.map(x=>x.mapId),error:r.error,structure:r.structure}));
 if(!rows.length){history=[];return {time:m.time,status:'map-unobserved',maps,contexts:[],mapMs,mapEvidence:source.nameEvidence};}
 const t=performance.now(),pos=source.positions(m.upper,rows),positionMs=performance.now()-t,contexts=[];
 for(const p of pos.positions)for(const rawCamera of source.cameras(p)){
  if(!p.coordinate?.bounds)continue;
  const startGeometry=performance.now(),camera=cameraHypothesis(rawCamera,p.record.mapId),follow=followTarget(p.player,m.time,history,p.record.mapId);
  const anchors=heroCandidates(p.graph.nodes,p.player,p.coordinate.bounds),center=heroNode(p.graph.nodes,p.player);
  const floor=(x,z)=>source.floor(p.record,Math.round(x*4096),Math.round(z*4096)).heightsFx.map(y=>y/4096);
  const staticPoints=p.graph.nodes.map((n,index)=>({...n,index,kind:'static-ROM-node',...pointProjection(n.xyz,follow.player,camera)}));
  const births=birthCandidates(p.graph,p.player,anchors,floor).map(n=>({...n,...pointProjection(n.xyz,follow.player,camera)}));
  const projection={nodes:staticPoints,births,possible:staticPoints.filter(n=>n.status==='point-in-frame').length,elapsedMs:performance.now()-startGeometry,scope:'conditional point estimates; birth geometry before selection predicates; not actual actor association'};
  contexts.push({id:contexts.length,mapId:p.record.mapId,mapName:p.record.name,graphName:source.rom.maps.find(x=>x.mapId===p.record.mapId&&x.available)?.graph,player:p.player,bounds:p.coordinate.bounds,marker:p.marker,camera,follow,hero:{center,anchors},projection,edges:p.graph.edges.length,floorUnsupported:p.floorUnsupported});
 }
 history=contexts.length?[...history.filter(x=>x.time<m.time&&m.time-x.time<=.4),...contexts.map(c=>({mapId:c.mapId,player:c.player,time:m.time}))]:[];
 const ref=rows[0].ref;let reference=null;
 if(ref.path!==referenceKey){reference={width:ref.image.width,height:ref.image.height,rgba:ref.image.rgba.slice()};referenceKey=ref.path;}
 return {time:m.time,status:contexts.length?'node-geometry':'position-unobserved',maps,contexts,reference,mapMs,positionMs,diagnostics:pos.diagnostics,elapsedMs:performance.now()-start};
}
self.onmessage=({data:m})=>{queue=queue.then(async()=>{try{const value=await dispatch(m);postMessage({id:m.id,value},value?.reference?[value.reference.rgba.buffer]:[]);}catch(e){postMessage({id:m.id,error:String(e.stack||e)});}});};

