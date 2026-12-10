// Research boundary: V3's recognition candidates are not proof of births,
// absolute frames, exact coordinates, identity or internal occupancy.
const need=(ok,message)=>{if(!ok)throw Error(message);};
const copy=x=>structuredClone(x);
const vec=(x,n)=>Array.isArray(x)&&x.length===n&&x.every(Number.isFinite);

// Capture the actual ObservationState.update result, including alternatives.
// No use of preferredScene to silently turn a hypothesis into certainty.
export function observationEnvelope(result){
  need(result&&Number.isFinite(result.timestamp)&&Number.isInteger(result.mapEpoch),'V3 observation required');
  return {schema:'dq9-at-scene-hypotheses-v1',frameId:result.frameId??null,timestamp:result.timestamp,mapEpoch:result.mapEpoch,
    mapIdCandidates:copy(result.mapIdCandidates??[]),contexts:copy(result.contexts??[]),
    monsters:copy(result.monsters??[]),association:copy(result.association??null),
    gaps:copy(result.gaps??[]),observationComplete:false,identityConfirmed:false,
    nativeFrameKnown:false,spawnCertified:false,internalOccupancyCertified:false};
}

// Build ONE explicit geometry/association/timing hypothesis for the Python
// dynamic solver. Caller must enumerate alternatives separately. This does
// not infer a native frame grid from video timestamps or fill unknown frames.
export function makeDynamicYInput({source,mapId,groupIndex,frames,timingProvenance,associationProvenance,fieldParams}){
  need(Number.isInteger(mapId)&&Number.isInteger(groupIndex),'explicit map and encounter section');
  need(typeof timingProvenance==='string'&&timingProvenance.length&&typeof associationProvenance==='string'&&associationProvenance.length,'explicit conditional assumptions');
  const graph=source.graph(mapId),section=source.encounter.groups[groupIndex];
  need(graph&&section?.mapId===mapId,'ROM graph/section mismatch');
  const nodes=graph.nodes.map(n=>({id:n.id,mask:n.mask,xyz:copy(n.xyz),neighbors:[]}));
  const byId=new Map(nodes.map(n=>[n.id,n]));
  for(const [a,b] of graph.edges){need(byId.has(a)&&byId.has(b),'edge endpoint missing');byId.get(a).neighbors.push(b);if(a!==b)byId.get(b).neighbors.push(a);}
  const tables=source.encounter.tables.filter(t=>t.mapGroupIndex===groupIndex);
  need(tables.length>0&&tables.every(t=>Number.isInteger(t.flagsRaw)&&t.rows.every(r=>!r.isTrapSpecies)),'unsupported table or special spawn');
  const groups=tables.map(t=>({id:t.tableId,settings:t.flagsRaw>>>0,monsters:t.rows.map(r=>({id:r.speciesId,weight:r.weight}))}));
  need(Array.isArray(frames)&&frames.length>0,'empty hypothesis');
  const seen=new Map();
  const clean=frames.map((f,i)=>{
    need(Number.isInteger(f.frame)&&(!i||f.frame===frames[i-1].frame+1)&&vec(f.hero,3)&&Array.isArray(f.visible),'explicit consecutive frame hypothesis and hero XYZ required');
    const ids=new Set();
    return {frame:f.frame,hero:copy(f.hero),visible:f.visible.map(m=>{
      need(typeof m.track==='string'&&m.track.length>0&&!ids.has(m.track)&&Number.isInteger(m.species)&&vec(m.xz,2),'explicit track/species/XZ hypothesis required');
      need(!seen.has(m.track)||seen.get(m.track)===m.species,'track species conflict');
      ids.add(m.track);seen.set(m.track,m.species);
      return {track:m.track,species:m.species,xz:copy(m.xz)};
    })};
  });
  // Optional ROM-derived movement parameters; no target actor data.
  let motion={};
  if(fieldParams!==undefined){
    need(fieldParams&&typeof fieldParams==='object'&&!Array.isArray(fieldParams),'ROM field parameter map required');
    for(const sp of new Set(groups.flatMap(g=>g.monsters.map(m=>m.id)))){
      const v=fieldParams[sp];
      need(v&&['moveType','speed','detection'].every(k=>Number.isInteger(v[k])&&v[k]>=0&&v[k]<=7),'missing or invalid field parameters for species '+sp);
      motion[sp]={moveType:v.moveType,speed:v.speed,detection:v.detection};
    }
  }
  return {schema:'dq9-dynamic-y-input-v1',zone:mapId,nodes,groups,frames:clean,fieldParams:motion,
    assumptions:{timingProvenance,associationProvenance,sectionConditions:copy(section.conditions),emptyEntry:'caller hypothesis'},
    modelComplete:false,certifiedCutoff:false};
}
