// Conservative temporal observation state. Screen visibility is not the
// game's IsVisible() or internal node index; neither is inferred from absence.
const uniq=a=>[...new Set(a)].sort((a,b)=>a-b);
const overlap=(a,b)=>a.some(x=>b.includes(x));
const edgesOf=a=>[...new Map(a.filter(Boolean).map(e=>[e.slice().sort((a,b)=>a-b).join(':'),e])).values()];
export function occupancy(hypotheses,allNodes,{complete=false}={}){
 // Exact AND/OR of supplied *internal* occupancy hypotheses only.
 const nodes=uniq(allNodes),index=new Map(nodes.map((n,i)=>[n,i])),words=Math.ceil(nodes.length/32),any=new Uint32Array(words),every=new Uint32Array(words);
 if(hypotheses.length)every.fill(0xffffffff);
 for(const h of hypotheses){const bits=new Uint32Array(words);for(const n of h){const i=index.get(n);if(i!==undefined)bits[i>>>5]|=1<<(i&31);}
  for(let i=0;i<words;i++){any[i]|=bits[i];every[i]&=bits[i];}}
 const certain=complete&&hypotheses.length?nodes.filter((n,i)=>every[i>>>5]&(1<<(i&31))):[];
 const possible=complete&&hypotheses.length?nodes.filter((n,i)=>any[i>>>5]&(1<<(i&31))):nodes;
 return {occupiedCertain:certain,occupiedPossible:possible,freeCertain:complete&&hypotheses.length?nodes.filter(n=>!possible.includes(n)):[]};
}
export class TrackState{
 constructor(){this.reset();}
 reset(){this.tracks=[];this.next=1;this.epoch=-1;this.lastTime=null;this.gaps=[];this.maps=[];this.nodeUniverse=new Map();}
 gap(time,reason){if(this.gaps.length>=256)this.gaps.shift();this.gaps.push({timestamp:time,reason});}
 update(obs){
  if(this.epoch!==obs.mapEpoch){this.tracks=[];this.epoch=obs.mapEpoch;this.lastTime=null;this.maps=[];}
  if(this.lastTime!==null&&obs.timestamp<this.lastTime)throw Error('Out-of-order frame observation');
  const time=obs.timestamp,contexts=obs.contexts??[],ids=uniq(contexts.map(c=>c.mapId)),all=uniq(contexts.flatMap(c=>c.nodeIds??[]));
  if(ids.length)this.maps=ids;
  for(const c of contexts){this.nodeUniverse.set(c.mapId,uniq([...(this.nodeUniverse.get(c.mapId)??[]),...(c.nodeIds??[])]));}
  // Fuse only observations of the same screen object; alternatives from
  // different player-height / map hypotheses remain attached to it.
  const detected=[];
  for(const c of contexts)for(const g of c.groups??[]){
   if(!g.speciesCandidates?.length)continue;
   let d=detected.find(d=>Math.hypot(d.u-g.u,d.v-g.v)<=7&&overlap(d.speciesCandidates,g.speciesCandidates));
   if(!d){d={u:g.u,v:g.v,speciesCandidates:[],geometricNodeCandidates:[],currentEdgeCandidates:[],alternatives:[],confidence:0};detected.push(d);}
   d.speciesCandidates=uniq([...d.speciesCandidates,...g.speciesCandidates]);d.geometricNodeCandidates=uniq([...d.geometricNodeCandidates,...g.nodeCandidates]);d.currentEdgeCandidates=edgesOf([...d.currentEdgeCandidates,...g.edgeCandidates]);
   d.alternatives.push({mapId:c.mapId,contextId:c.id,hypotheses:g.hypotheses,commonDelta:c.commonDelta});
   d.confidence=Math.max(d.confidence,g.best?.score??0);
  }
  const matches=detected.map(d=>this.tracks.filter(t=>t.status!=='unknown-retention'&&time-t.lastSeenAt<=15&&overlap(t.speciesCandidates,d.speciesCandidates)&&(overlap(t.geometricNodeCandidates,d.geometricNodeCandidates)||overlap(t.geometricNodeCandidates,d.currentEdgeCandidates.flat())||overlap(t.currentEdgeCandidates.flat(),d.geometricNodeCandidates)||overlap(t.currentEdgeCandidates.flat(),d.currentEdgeCandidates.flat())||(time-t.lastSeenAt<=1&&Math.hypot(t.u-d.u,t.v-d.v)<24))));
  for(const t of this.tracks){t.visible=false;t.status='unobserved-retained';}
  detected.forEach((d,i)=>{
   const candidates=matches[i];let t=candidates.length===1&&matches.filter(a=>a.includes(candidates[0])).length===1?candidates[0]:null;
   if(!t){t={trackId:this.next++,firstSeenAt:time,lastSeenAt:time,spawnTimeInterval:null,spawnTimeUpperBound:time,spawnNodeCandidates:ids.length===1?all.slice():[],currentNodeCandidates:ids.length===1?all.slice():[],spawnIfObservedAtBirth:d.alternatives.map(a=>({mapId:a.mapId,nodeIds:uniq(a.hypotheses.flatMap(h=>h.node!=null?[h.node]:h.edge??[])),conditional:true})),internalNodeKnown:false,associationCandidates:candidates.map(t=>t.trackId)};this.tracks.push(t);}
   Object.assign(t,d,{lastSeenAt:time,visible:true,status:'observed-hypothesis',associationCandidates:candidates.filter(x=>x!==t).map(x=>x.trackId)});
   // No hard spawn inference from first visibility or a nearest path node.
   if(all.length&&ids.length===1){t.spawnNodeCandidates=uniq([...t.spawnNodeCandidates,...all]);t.currentNodeCandidates=all.slice();}else if(ids.length>1){t.spawnNodeCandidates=[];t.currentNodeCandidates=[];}
  });
  this.lastTime=time;
  // Archive tracks after long non-observation, but do not assert despawn.
  // Preserve their IDs/history and do not let unbounded active matching grow.
  for(const t of this.tracks)if(!t.visible&&time-t.lastSeenAt>15)t.status='unknown-retention';
  // No verified internal-state transition law yet. Unobserved slots can
  // occupy any normal node, so the strict bounds must stay conservative.
  const observedPossible=uniq(this.tracks.filter(t=>t.status!=='unknown-retention').flatMap(t=>[...t.geometricNodeCandidates,...t.currentEdgeCandidates.flat()]));
  const occupancyByMap=[...this.nodeUniverse].map(([mapId,nodes])=>({mapId,...occupancy([],nodes)}));
  const occ=this.maps.length===1?occupancy([],this.nodeUniverse.get(this.maps[0])??[]):occupancy([],[]);
  return {...obs,mapId:ids.length===1?ids[0]:null,mapIdCandidates:ids.length?ids:this.maps,playerPositionBounds:contexts.map(c=>({mapId:c.mapId,bounds:c.playerBounds??null,player:c.player})),cameraDeltaIntervals:contexts.map(c=>({contextId:c.id,intervals:c.commonDelta?.intervals??[]})),monsters:structuredClone(this.tracks),...occ,occupancyByMap,observedGeometricNodePossible:observedPossible,occupancyBasis:'internal-state-not-observed; geometric evidence only',observationComplete:false,gaps:this.gaps.slice(),spawnEvents:[]};
 }
}
