import './geometry.js';
import './rom.js';
import './map.js';
import './matcher.js';
import {RomInputs,buildTeachers} from './source-runtime.mjs';
import {FastRecognizer} from './fast-recognition.mjs';
import {ShapeMatcher} from './shape-matcher.mjs';
import {structureEvidence,visibleFraction,explainedContrast} from './structure-evidence.mjs';
let source,matcher,fast,shape,key='',bank,queue=Promise.resolve(),controller;
const progress=value=>postMessage({type:'progress',value});
async function prepare(m){
 if(m.key===key&&bank)return bank;
 const plan=source.modelPlan(m.mapIds);
 if(!plan.items.length)throw Error('No normal encounter models');
 controller=new AbortController();bank=await buildTeachers(source,plan,matcher,{pitches:m.pitches,progress,signal:controller.signal});
 fast.prepare(bank);shape.prepare(bank);key=m.key;return bank;
}
async function dispatch(m){
 if(m.type==='init'){source=await RomInputs.create(await m.file.arrayBuffer(),{progress,teachersOnly:true});matcher=await DQMatcher.Matcher.create();fast=new FastRecognizer(matcher);shape=new ShapeMatcher(matcher.device);await shape.init();return {ready:true,scaleRule:source.scaleRule};}
 if(m.type==='bank'){const b=await prepare(m);return {key,extentByMap:b.extentByMap,teachers:b.teachers.length,models:b.coverage.length,errors:b.errors,cacheHits:b.cacheHits,cacheMisses:b.cacheMisses};}
 if(m.type==='prebuild'){
  controller=new AbortController();const pitches=[...new Set([0,1,2,3].map(i=>Math.round(source.rom.initialCamera(i).pitch*1e6)/1e6))],items=[],seen=new Set();
  for(const r of source.modelPlan([...source.approvedMapIds]).items){const k=r.modelId+':'+r.variant;if(seen.has(k))continue;seen.add(k);items.push({...r,mapId:0,worldScale:1});}
  const out=await buildTeachers(source,{items,errors:[]},matcher,{pitches,signal:controller.signal,progress,cacheOnly:true});return {models:items.length,cacheHits:out.cacheHits,cacheMisses:out.cacheMisses,errors:out.errors};
 }
 if(m.type==='match'){
  if(m.key!==key)throw Error('Stale bank');
  const {g,regions,cells}=m.prepared,t=performance.now(),s=await shape.match(cells,regions),hits=[];
  // One component can have several species/pose hypotheses. Keep the
  // alternatives near the best score; do not turn ranking into certainty.
  const ranked=s.hits.map(h=>{const t=shape.teachers[h.teacherIndex],e=structureEvidence(m.frame,h,t,regions[h.region]),visible=visibleFraction(h,t);
   return {...h,iou:h.score,structure:e,visibleFraction:visible,contrastEvidence:explainedContrast(h.score,e,visible),rank:h.score*(.65+.35*Math.max(0,e.correlation??0))*Math.min(1,visible/.8)};
  }).sort((a,b)=>b.rank-a.rank);
  const by=new Map(),byContrast=new Map();
  for(const h of ranked){const k=h.mapId+':'+h.region;by.set(k,Math.max(by.get(k)??0,h.rank));byContrast.set(k,Math.max(byContrast.get(k)??0,h.contrastEvidence));}
  for(const h of ranked){const k=h.mapId+':'+h.region;
   if(h.iou<.60||(h.rank<by.get(k)-.10&&h.contrastEvidence<byContrast.get(k)*.75))continue;
   // Scores rank hypotheses only; weak/fragmentary observations remain
   // uncertain and cannot imply free/occupied internal nodes.
   for(const [j,pi] of cells[h.cell].planIds.entries()){const p=g.plans[pi],support=DQGeometry.cellSupport(p.plan,h.u,h.v);for(const [lo,hi] of cells[h.cell].intervals[j]){const {plan,...meta}=p,{planIds,intervals,...match}=h;const reg=regions[h.region];hits.push({...match,...meta,lo,hi,support,regionBox:[reg.x0,reg.y0,reg.x1,reg.y1],markerInterval:true});}}
  }
  // Keep the previous color matcher as complementary evidence, particularly
  // when local foreground separation is ambiguous or the background is busy.
  const rgb=await fast.match(m.frame,[],g);
  const all=[...hits,...(rgb.hits??[]).map(h=>({...h,method:'rgb'}))];
  all.sort((a,b)=>(b.rank??b.score)-(a.rank??a.score));
  return {hits:all,summaries:g.summaries,shapeHits:hits.length,rgbHits:rgb.hits?.length??0,shapePairs:s.pairs,rgbPairs:rgb.pairs??0,shapeMs:s.ms,gpuMs:performance.now()-t,overflow:!!s.overflow||!!rgb.overflow,truncated:m.prepared.truncated};
 }
 throw Error('Unknown GPU request');
}
self.onmessage=({data:m})=>{if(m.type==='cancel'){controller?.abort();return;}queue=queue.then(async()=>{try{postMessage({id:m.id,value:await dispatch(m)});}catch(e){postMessage({id:m.id,error:String(e.stack||e)});}});};
