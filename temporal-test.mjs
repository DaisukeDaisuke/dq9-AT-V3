import {conflictIndex,applyConflictColor} from './conflict-color.mjs';
import {edgeObservation,seedMotion,continueMotion,preferredAssignment} from './edge-motion.mjs';
import {ObservationState} from './track-association.mjs';
const assert=(x,m)=>{if(!x)throw Error(m);};
export function testTemporal(){
 const policy={schemaVersion:1,romKey:'x',mapIds:[1,2],maps:{1:{required:[[1,3]],conditional:[],registered:[],incomplete:[]}}};
 const idx=conflictIndex(policy,'x'),region={bits:new Uint32Array(1536)},frame={rgba:new Uint8Array(256*192*4)};
 const pack=(r,g,b)=>r|(g<<8)|(b<<16);
 const colors=[pack(0,45,245),pack(120,120,120)];
 const teachers=colors.map(color=>({referenceScale:1,samples:Array.from({length:16},(_,i)=>({x:i%4,y:Math.floor(i/4),color}))}));
 const hits=()=>[1,3].map((species,teacherIndex)=>({species,teacherIndex,mapId:1,region:0,cell:0,u:100,v:100,scale:1,iou:.95}));
 for(let y=100;y<104;y++)for(let x=100;x<104;x++){const k=y*256+x;region.bits[k>>5]|=1<<(k&31);frame.rgba.set([15,60,255,255],k*4);}
 let h=hits(),r=applyConflictColor(h,frame,teachers,[region],idx);assert(r.evaluated===2&&h[0].colorBonus>0&&h[1].colorBonus<0,'blue competition');
 for(let y=100;y<104;y++)for(let x=100;x<104;x++)frame.rgba.set([100,100,100,255],(y*256+x)*4);
 h=hits();r=applyConflictColor(h,frame,teachers,[region],idx);assert(h[1].colorBonus>0,'gray competition');
 h=hits().map(x=>({...x,mapId:2}));assert(applyConflictColor(h,frame,teachers,[region],idx).evaluated===0,'unrelated map color work');
 h=hits();assert(applyConflictColor(h,frame,teachers,[region],conflictIndex(policy,'other')).evaluated===0,'wrong ROM policy applied');
 const obs=(lo,hi)=>edgeObservation({edge:[1,2],support:{points:[[0,0,0],[10,0,0]]}},{x:{min:lo,max:hi},z:{min:-.1,max:.1}});
 const a=obs(1,1.04),b=obs(1.55,1.63),c=obs(2.11,2.2),d=obs(2.68,2.77);
 let m=continueMotion(seedMotion([a]),[b],.25);m=continueMotion(m,[c],.25);m=continueMotion(m,[d],.25);
 assert(m.length&&m.every(x=>x.direction===1&&x.speedFx===154&&x.targetNode===2&&x.observations===4),'constant speed / direction interval');
 assert(continueMotion(m,[obs(0,0.1)],.25).length===0,'reverse jump accepted');
 const rev=edgeObservation({edge:[2,1],support:{points:[[10,0,0],[0,0,0]]}},{x:{min:1,max:1.04},z:{min:-.1,max:.1}});
 assert(Math.abs(rev.lo-a.lo)<1e-8&&Math.abs(rev.hi-a.hi)<1e-8,'edge canonicalization');
 const p=(id,trackId,weight)=>({id,trackId,weight,preferred:true});
 const assignment=preferredAssignment([{id:1,predecessors:[p(10,4,9),p(11,5,8)]},{id:2,predecessors:[p(10,4,7)]}]);
 assert(assignment.assigned.get(1).trackId===5&&assignment.assigned.get(2).trackId===4,'one-to-one optimum');
 // Integration through the observation graph: motion candidates, not certainty.
 const tr=new ObservationState();let value;
 for(let i=0;i<4;i++){
  const x=1+i*154/4096*15;
  const h={species:3,edge:[1,2],node:null,scale:20,u:100,v:100,lo:0,hi:0,score:.9,contrastEvidence:25,method:'silhouette',support:{qx:x,qz:0,margin:.025,points:[[0,0,0],[10,0,0]]}};
  const ctx={id:0,mapId:1,playerBounds:{x:{min:0,max:0},z:{min:0,max:0}},camera:{},groups:[{groupId:0,hypotheses:[h]}],preferredScene:{score:17,items:[{groupId:0,...h}]},nodeIds:[1,2]};
  value=tr.update({mapEpoch:1,timestamp:i*.25,time:i*.25,contexts:[ctx]});
 }
 assert(value.monsters[0].alternatives[0].conditionalTargetNode===2,'graph does not expose directed edge target');
 assert(value.occupiedCertain.length===0&&value.freeCertain.length===0,'conditional target promoted to certainty');
 const missing=tr.update({mapEpoch:1,timestamp:1,time:1,contexts:[]});assert(missing.monsters.length===0&&missing.occupiedCertain.length===0,'missing actor asserted');

 // A middle frame has a real alternative for the earlier/later species.
 // Forward evidence alone is insufficient; two-sided evidence may revise
 // the scene preference without creating any detection in a missing frame.
 const smoother=new ObservationState();
 function makeFrame(id,time,options){
  const hs=options.map(([species,score],i)=>({species,node:1,scale:20,u:100,v:100,lo:0,hi:0,score:.9,contrastEvidence:score+8,method:'silhouette',sceneIds:[i],support:{qx:0,qz:0,margin:.02,points:[[0,0,0]]}}));
  const scenes=hs.map((h,i)=>({id:i,score:options[i][1],intervals:[[0,0]],items:[{groupId:0,...h}]}));
  return {frameId:id,mapEpoch:1,timestamp:time,time,contexts:[{id:0,mapId:1,playerBounds:{x:{min:0,max:0},z:{min:0,max:0}},camera:{},groups:[{groupId:0,hypotheses:hs}],preferredScene:scenes[0],sceneHypotheses:scenes,nodeIds:[1]}]};
 }
 smoother.update(makeFrame(1,0,[[83,6]]));
 const middle=smoother.update(makeFrame(2,.25,[[108,5.5],[83,3.5]]));
 assert(middle.contexts[0].preferredScene.items[0].species===108,'forward preference unexpectedly changed');
 smoother.update(makeFrame(3,.5,[[83,6]]));
 const last=smoother.update(makeFrame(4,.75,[[83,6]]));
 const revision=last.finalizedObservations.find(r=>r.frameId===2);
 assert(revision?.revised&&revision.sceneId===1&&revision.bidirectionalLinks[0]?.species===83,'two-sided observed candidate was not restored');
 assert(!revision.hardConstraint,'temporal preference asserted certainty');

 return {fixedLagRevision:true,selectiveChroma:true,sharedGain:true,directedEdge:true,constantSpeed:true,oneToOne:true,conditionalNode:true,offscreenNotCertain:true};
}
