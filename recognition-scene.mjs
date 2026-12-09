import {groupEvidence,sceneHypotheses,intersectIntervals} from './scene-consensus.mjs';
export function compact(h){return {node:h.node,edge:h.edge,species:h.species,name:h.name,teacher:h.id,pose:h.clip,frame:h.frame,orientation:h.yaw,scale:h.scale,score:h.score,rank:h.rank,iou:h.iou,contrastEvidence:h.contrastEvidence,structure:h.structure,colorEvidence:h.colorEvidence,colorConflict:h.colorConflict,colorUnresolved:h.colorUnresolved,colorBonus:h.colorBonus,registeredOnly:h.registeredOnly,visibleFraction:h.visibleFraction,method:h.method,lo:h.lo,hi:h.hi,u:h.u,v:h.v,support:h.support,regionBox:h.regionBox};}
function uniqueHits(hits){
 const by=new Map();
 for(const h of hits){const k=[h.node,h.edge?.join(':'),h.species,h.method,h.u,h.v,Math.fround(h.scale),h.lo,h.hi,h.regionBox?.join(':')].join('|');
  const prev=by.get(k),ids=[...new Set([...(prev?.sceneIds??[]),...(h.sceneIds??[])])];
  if(!prev||(h.contrastEvidence??h.score)+(h.colorBonus??0)>(prev.contrastEvidence??prev.score)+(prev.colorBonus??0))by.set(k,{...h,sceneIds:ids});else prev.sceneIds=ids;}
 return [...by.values()];
}
function group(g,hits,sceneIds=[]){
 const hs=uniqueHits(hits),best=hs.slice().sort((a,b)=>(b.contrastEvidence??0)+(b.colorBonus??0)-(a.contrastEvidence??0)-(a.colorBonus??0)||b.score-a.score)[0];
 return {groupId:g.id,u:best?.u??g.u,v:best?.v??g.v,regionBox:g.box,sceneIds,speciesCandidates:[...new Set(hs.map(h=>h.species))],nodeCandidates:[...new Set(hs.filter(h=>h.node!=null).map(h=>h.node))],edgeCandidates:[...new Map(hs.filter(h=>h.edge).map(h=>[h.edge.join(':'),h.edge])).values()],best:best?compact(best):null,hypotheses:hs.map(h=>({...compact(h),sceneIds:h.sceneIds})),candidateCount:hits.length,spawnNodeKnown:false};
}
export function aggregate(r){
 const summaries=r.summaries;
 for(const c of summaries){
  const hits=r.hits.filter(h=>h.contextId===c.id),raw=groupEvidence(hits),joint=sceneHypotheses(raw,c);
  c.rawGroups=raw.map(g=>group(g,g.hits));
  c.sceneHypotheses=joint.scenes.map((s,i)=>({id:i,score:s.score,intervals:s.intervals,items:s.items.map(({groupId,hit})=>({groupId,...compact(hit)})),identityConfirmed:false}));
  c.preferredScene=c.sceneHypotheses[0]??null;
  c.sceneSearch={truncated:joint.truncated,tested:joint.tested,rejected:joint.rejected,emptyScenePossible:true,hardConstraint:false,assumption:joint.assumption};
  // Group membership in alternative joint scenes is explicit. Never return
  // the unconstrained raw groups as if they all existed in the same frame.
  const by=new Map();
  for(const [i,s] of joint.scenes.entries())for(const {groupId,hit} of s.items){
   if(!by.has(groupId))by.set(groupId,{hits:[],ids:new Set()});
   const g=by.get(groupId);g.ids.add(i);
   for(const [lo,hi] of intersectIntervals(s.intervals,[[hit.lo,hit.hi]]))g.hits.push({...hit,lo,hi,sceneIds:[i]});
  }
  c.groups=[...by.entries()].map(([id,v])=>group(raw[id],v.hits,[...v.ids]));
  c.commonDelta={support:c.preferredScene?.items.length??0,compatible:true,intervals:c.preferredScene?.intervals??[],sceneId:c.preferredScene?.id??null,notUnique:joint.truncated||joint.scenes.length>1};
 }
 return summaries;
}
export function preferredContext(contexts){return contexts.filter(c=>c.preferredScene).sort((a,b)=>(b.preferredScene.temporalScore??b.preferredScene.score)-(a.preferredScene.temporalScore??a.preferredScene.score))[0]??null;}
