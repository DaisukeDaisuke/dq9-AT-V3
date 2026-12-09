import './geometry.js';
import {feasible,sceneHypotheses,groupEvidence} from './scene-consensus.mjs';
import {aggregate} from './recognition-scene.mjs';
import {ObservationState} from './track-association.mjs';
import {estimateStraight,predictStraight,comparePrediction,straightStep} from './motion-estimate.mjs';
const assert=(v,m)=>{if(!v)throw Error(m);};
export function testJoint(){
 const bounds={x:{min:0,max:2},z:{min:0,max:2}},domain=[[-.7,.7]],c={id:0,mapId:7402,camera:{yawMin:-.7,yawMax:.7},playerBounds:bounds,nodeIds:[1,2,3]};
 const a={node:1,species:83,contextId:0,u:70,v:80,scale:25,score:.8,rank:.65,contrastEvidence:15,method:'silhouette',lo:-.7,hi:.7,support:{points:[[0,0,0]],qx:0,qz:0,margin:.01,targetX:0,targetZ:0},regionBox:[60,50,80,80]};
 const b={...a,node:2,u:150,regionBox:[140,50,160,80],support:{...a.support,points:[[1,0,1]]}};
 assert(feasible(bounds,domain,[a]).length&&feasible(bounds,domain,[b]).length,'Individual feasibility');
 assert(!feasible(bounds,domain,[a,b]).length,'Same delta but different P must conflict');
 const same={...b,support:{...a.support,points:[[0,0,0]]}};
 assert(feasible(bounds,domain,[a,same]).length,'Consistent P lost');
 const other={...b,lo:.2,hi:.3},first={...a,lo:-.3,hi:-.2};
 assert(!feasible(bounds,domain,[first,other]).length,'Incompatible delta survived');
 const r=aggregate({hits:[a,b],summaries:[c]})[0];
 assert(r.preferredScene.items.length===1&&r.rawGroups.length===2,'Conflict restored raw groups');
 assert(r.sceneHypotheses.some(s=>s.items.length===0),'Empty scene absent');
 const rgb=aggregate({hits:[{...a,method:'rgb',score:.95}],summaries:[{...c}]})[0];assert(rgb.preferredScene.items.length===0&&rgb.rawGroups.length===1,'RGB-only candidate must stay unassigned');
 const tr=new ObservationState(),obs={mapEpoch:1,timestamp:1,time:1,contexts:[r]};
 const x=tr.update(obs),y=tr.update({...obs,timestamp:2,time:2,contexts:[]});
 assert(x.monstersAreHypotheses&&y.monsters.length===0&&y.retainedOffscreenObservations.length>0,'Unobserved hypotheses lost or promoted');
 assert(y.occupiedCertain.length===0&&y.freeCertain.length===0,'Unobserved internal occupancy asserted');
 const fit=estimateStraight(Array.from({length:6},(_,i)=>({t:i*.1,bounds:{x:{min:i*.1*5.7568359375-.5,max:i*.1*5.7568359375+.5},z:{min:-.5,max:.5}}})));
 assert(fit&&!fit.hardConstraint&&comparePrediction(predictStraight(fit,.6),{x:{min:2.9,max:4},z:{min:-.5,max:.5}}).intersects,'Conditional motion prediction');
 const step=straightStep(0,true,1);assert(step.distanceFx===0&&step.speedFx===40,'Old-speed displacement');
 // Actual camera projection: a common known P/delta must remain feasible.
 const camera={width:256,height:192,cx:128,cy:96,fx:362,fy:362,distance:14,pitch:.573823,targetHeight:.75,near:1,far:400,yawMin:-.7,yawMax:.7},P=[0,0,0],box={x:{min:-.5,max:.5},z:{min:-.5,max:.5}};
 let checked=0;
 for(const delta of [-.5,-.2,0,.2,.5]){
  const hs=[];
  for(const [i,N]of [[1,[1,0,2]],[2,[-1,0,1]],[3,[2,0,-1]]]){
   const v=DQGeometry.project(DQGeometry.coefficients(N,P,camera),delta),u=Math.round(v.u),y=Math.round(v.v);
   if(u<0||u>=256||y<0||y>=192)continue;
   const plan=DQGeometry.scanlinePlan(N,P,camera,box,{extent:1}),iv=DQGeometry.resolveCell(plan,u,y).find(([l,h])=>delta>=l-1e-8&&delta<=h+1e-8);
   assert(iv,'Single true projection lost');hs.push({node:i,lo:iv[0],hi:iv[1],support:DQGeometry.cellSupport(plan,u,y)});
  }
  if(hs.length>1){assert(feasible(box,[[-.7,.7]],hs).some(([l,h])=>delta>=l-1e-8&&delta<=h+1e-8),'Common true projection lost');checked++;}
 }
 return {commonPlayerConflictRejected:true,commonDeltaConflictRejected:true,emptyScene:true,offscreenEvidenceRetained:true,conditionalMotion:true,sharedProjectionChecks:checked};
}
