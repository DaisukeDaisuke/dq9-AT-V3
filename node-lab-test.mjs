import {projectNodes,projectNodesReference,forward,planNode,cellIntervals,candidatesAt} from './node-lab-geometry.mjs';
import {heroNode,heroCandidates,spawnPoint,birthCandidates,cameraHypothesis,followTarget,pointProjection} from './node-lab-source.mjs';
import {GROUND_LIFT,cameraRay,hitTriangle,rankNodes,boundaryMargin,inferGroundNode,floorTriangles} from './node-lab-inverse.mjs';
import {rankBirthHistory,firstTrackObservation} from './node-lab-history.mjs';
import {rankDirectedMotion} from './node-lab-motion.mjs';
export function runNodeLabTests(){
 const start=performance.now(),assert=(ok,msg)=>{if(!ok)throw Error(msg);};let cases=0,samples=0;
 const camera={width:64,height:48,cx:32,cy:24,fx:90.5,fy:90.4921875,distance:14,pitch:.5738229938210979,targetHeight:.75,near:1,far:400,yawMin:-Math.PI/4,yawMax:Math.PI/4};
 const p=[0,.1,0],bounds={x:{min:-1,max:1},z:{min:-1,max:1}};
 const inputs=[
  {n:[3,1,-2],b:bounds,c:camera},
  {n:[0,1,0],b:bounds,c:{...camera,yawMin:-Math.PI,yawMax:Math.PI}},
  {n:[0,1,-8],b:bounds,c:camera},
  {n:[-8,1,5],b:bounds,c:{...camera,yawMin:-Math.PI,yawMax:Math.PI}},
  {n:[3,1,-2],b:{x:{min:0,max:0},z:{min:0,max:0}},c:camera},
  {n:[3,1,-2],b:{x:{min:0,max:0},z:{min:-1,max:1}},c:camera},
  {n:[3,1,-2],b:bounds,c:{...camera,yawMin:0,yawMax:0}},
  {n:[3,5,-2],b:bounds,c:{...camera,yawMin:-Math.PI,yawMax:Math.PI}},
  {n:[3,-2,-2],b:bounds,c:camera},
  {n:[3,1,14],b:bounds,c:{...camera,yawMin:-Math.PI,yawMax:Math.PI}},
  {n:[-4,1,-3],b:bounds,c:{...camera,targetX:.5,targetZ:-.5}},
  {n:[2,1,-3],b:bounds,c:{...camera,yawMin:2.8,yawMax:3.6}}
 ];
 let seed=12345;const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
 for(let i=0;i<18;i++){const a=(rand()-.5)*Math.PI,n=[(rand()-.5)*32,(rand()-.5)*8,(rand()-.5)*32],w=rand()*1.5,z=rand()*1.5;inputs.push({n,b:{x:{min:-w,max:w},z:{min:-z,max:z}},c:{...camera,yawMin:a,yawMax:a+rand()*2.5}});}
 for(const {n,b,c} of inputs){
  const node={id:7,xyz:n},fast=projectNodes([node],p,b,c).nodes[0],ref=projectNodesReference([node],p,b,c).nodes[0];
  assert(JSON.stringify(fast.rows)===JSON.stringify(ref.rows),'boundary/reference mismatch case '+cases+' '+JSON.stringify({n,b,c,fast:fast.cells,ref:ref.cells}));
  const mask=new Uint8Array(c.width*c.height);for(const r of fast.rows)for(const [l,h]of r.spans)for(let u=l;u<=h;u++)mask[r.v*c.width+u]=1;
  // Forward samples are only an independent coverage test, not the algorithm.
  for(let i=0;i<180;i++){
   const pos=[b.x.min+(b.x.max-b.x.min)*rand(),p[1],b.z.min+(b.z.max-b.z.min)*rand()],yaw=c.yawMin+(c.yawMax-c.yawMin)*rand(),q=forward(n,pos,c,yaw),u=Math.round(q.u),v=Math.round(q.v);
   if(q.depth<c.near||q.depth>c.far||u<0||u>=c.width||v<0||v>=c.height)continue;
   samples++;assert(mask[v*c.width+u],'forward projection lost case '+cases+' '+JSON.stringify({u,v,yaw,pos,n}));
   const iv=cellIntervals(planNode(node,p,b,c),u,v);assert(iv.some(([l,h])=>l-1e-7<=yaw&&yaw<=h+1e-7),'true yaw lost case '+cases);
  }
  cases++;
 }
 const identical=[{id:1,xyz:[3,1,-2]},{id:2,xyz:[3,1,-2]}],r=projectNodes(identical,p,bounds,camera),first=r.nodes[0].rows[0],u=first.spans[0][0];
 assert(candidatesAt(identical,p,bounds,camera,u,first.v).length===2,'must preserve duplicate position IDs');
 const singular={id:1,xyz:[0,p[1]+camera.targetHeight+camera.distance*Math.sin(camera.pitch),0]};
 assert(projectNodes([singular],p,bounds,camera).nodes[0].status==='singular-height','singular must stay unresolved');
 return {cases,samples,elapsedMs:performance.now()-start,passed:true};
}
export function runNodeSourceTests(){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const nodes=[{id:9,xyz:[-2,1,0]},{id:3,xyz:[0,1,0]},{id:20,xyz:[20,1,0]}],graph={nodes,edges:[[9,3],[3,20]]};
 assert(heroNode(nodes,[-.1,.2,0]).id===9,'negative floor and first-index tie');
 assert(heroNode(nodes,[0,.2,0]).index===1,'internal index distinct from ID');
 const anchors=heroCandidates(nodes,[-.1,.2,0],{x:{min:-1,max:0},z:{min:0,max:0}});
 assert(anchors.length===2&&anchors[0].id===9&&anchors[1].id===3,'uncertainty must retain discrete alternatives');
 const n=spawnPoint([0,1,0],[0,1,0],[20,1,0]);assert(n[0]===20,'source zero distance branch retains node');
 const q=spawnPoint([0,1,3],[0,1,0],[20,1,0]);assert(Math.abs(q[0]-Math.sqrt(91))<1e-9,'source segment shift');
 assert(spawnPoint([0,1,11],[0,1,0],[20,1,0])===null,'distance rejection');
 const births=birthCandidates(graph,[0,1,3],[{id:3,index:1,representative:[0,1,3]}],()=>[.2]);
 assert(births.some(n=>n.id===20&&n.index===2&&n.xyz[1]===.2),'ID and terrain height preserved');
 const c={width:256,height:192,cx:128,cy:96,fx:362,fy:362,pitch:.57,distance:14,targetHeight:.75,near:1,far:400,yawMin:-.78,yawMax:.78,source:'source ordinary follow camera, continuous yaw',mapAllowsShoulderInput:false};
 assert(cameraHypothesis(c,20001).yawMin===0&&cameraHypothesis(c,20001).yawMax===0,'observed Wolllo conditional yaw');
 assert(pointProjection([0,1,0],[0,1,0],cameraHypothesis(c,20002)).screen===null,'unresolved yaw must not invent a point');
 const f=followTarget([2,1,0],1,[{mapId:20001,time:.9,player:[0,1,0]}],20001);
 assert(Math.abs(f.player[0]-1)<1e-8,'lag interpolation');
 return {passed:true,checks:10};
}
export function runNodeInverseTests(){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const c={width:256,height:192,cx:128,cy:96,fx:362,fy:361.96875,distance:14,pitch:.5738229938210979,targetHeight:.75,near:1,far:400,yawMin:0,yawMax:0};
 const p=[-40,.2,2],nodes=[{id:38,xyz:[-52,1,-1]},{id:39,xyz:[-37,1,0]}],target=[-42.5,.2,-.4];
 const triangles=floorTriangles({instances:[{positionFx:[0,0,0],col:{shift:12,records:[{rawFlags:0,normalFx:[0,4096,0],verticesQuantized:[[-100,.2-GROUND_LIFT,-100],[100,.2-GROUND_LIFT,-100],[100,.2-GROUND_LIFT,100]]},{rawFlags:0,normalFx:[0,4096,0],verticesQuantized:[[-100,.2-GROUND_LIFT,-100],[100,.2-GROUND_LIFT,100],[-100,.2-GROUND_LIFT,100]]}]}}]});
 let checks=0;
 for(const yaw of [0,-.7,.7,2.5])for(const q of [target,[-39,.2,-4],[-41,.2,2]]){
  const camera={...c,yawMin:yaw,yawMax:yaw},screen=forward(q,p,camera,yaw);
  const r=cameraRay(screen.u,screen.v,p,camera);
  const h=triangles.map(t=>hitTriangle(r,t.vertices)).filter(Boolean)[0];
  assert(h&&Math.hypot(...h.xyz.map((x,i)=>x-q[i]))<1e-8,'perspective ray inverse mismatch');checks++;
 }
 const screen=forward(target,p,c,0),r=inferGroundNode({u:screen.u,v:screen.v,player:p,camera:c,nodes,triangles,bounds:{center:p,x:{min:p[0]-.3,max:p[0]+.3},z:{min:p[2]-.3,max:p[2]+.3}}});
 assert(r.hits.length===1&&r.hits[0].nearest.id===39,'nearest node different from static center');checks++;
 assert(r.probeNodeIds.length===1&&r.probeNodeIds[0]===39,'marker sensitivity');checks++;
 assert(boundaryMargin(nodes,[-44.5,.2,-.5],rankNodes(nodes,[-44.5,.2,-.5])[0])<1e-8,'Voronoi margin at equal distance');checks++;
 assert(inferGroundNode({u:100,v:100,player:p,camera:{...c,yawMax:.5},nodes,triangles}).status==='yaw-unresolved','unknown yaw is not a fake fixed point');checks++;
 return {passed:true,checks};
}
export function runNodeHistoryTests(){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);},birth=(id,xyz)=>({id,index:id,anchorId:38,xyz,kind:'birth-position-hypothesis'}),frame=(time,mapId,births)=>({time,contexts:[{mapId,projection:{births}}]});
 const f=[frame(1,20001,[birth(39,[-46.7,.2,-.6]),birth(38,[-52,.2,-1])]),frame(2,20001,[birth(38,[-49,.2,-1])])];
 const r=rankBirthHistory(f,20001,2,[-46.6,.2,-.65]);assert(r.ranks[0].id===39&&r.ranks[0].birthTime===1,'history must retain world-space origin despite current hero movement');
 f[1].manualObservations=[{trackTag:'A',results:[{mapId:20001,hits:[{originHistory:r}]}]}];
 assert(firstTrackObservation(f,20001,3,'A').originNodeIds[0]===39,'retain manually associated initial origin');
 f.push(frame(3,20002,[]),frame(4,20001,[birth(38,[-49,.2,-1])]));
 assert(rankBirthHistory(f,20001,4,[-46.6,.2,-.65]).ranks[0].id===38,'do not reuse prior map visit');
 assert(firstTrackObservation(f,20001,4,'A')===null,'no cross-visit identity');
 return {passed:true,checks:4};
}

export function runNodeMotionTests(){
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 // Actual v7 observations of story.dsm / story-78000.dst:
 // target changes at F79147, F79149, F79339, before position changes.
 // Previous node is supplied only for this conditional transition test.
 const nodes=[{"id":9,"xyz":[-16,1,3]},{"id":10,"xyz":[-4,1,1]},{"id":11,"xyz":[5,1,-1]},{"id":12,"xyz":[7,1,-15]},{"id":13,"xyz":[19,1,-16]},{"id":14,"xyz":[28,1,-21]},{"id":15,"xyz":[23,1,-4]},{"id":16,"xyz":[34,1,-13]},{"id":19,"xyz":[8,1,-26]},{"id":29,"xyz":[24,1,-30]},{"id":67,"xyz":[17,1,8]}];
 const edges=[[10,9],[10,11],[11,12],[11,67],[11,15],[13,15],[13,14],[13,12],[13,19],[13,29],[13,16]];
 const rows=[
  {from:10,to:11,a:[0.782470703125,0.201171875,-3.941650390625],b:[1.195556640625,0.201171875,-3.7646484375]},
  {from:11,to:10,a:[4.998779296875,0.201171875,-1.0009765625],b:[4.484375,0.201171875,-0.88818359375]},
  {from:13,to:19,a:[19,0.201171875,-16],b:[18.40966796875,0.201171875,-16.4912109375]}
 ];
 let checks=0;const details=[];
 for(const r of rows){
  const a={xyz:r.a,radiusXZ:0},b={xyz:r.b,radiusXZ:0};
  const stationary=rankDirectedMotion(nodes,edges,[r.from],a,a);
  assert(stationary.status==='direction-unresolved'&&stationary.conditionalBestIds.length===0,'no observable displacement at actual node switch');checks++;
  const m=rankDirectedMotion(nodes,edges,[r.from],a,b);
  assert(m.status==='direction-separated'&&m.conditionalBestIds[0]===r.to,'actual transition direction: '+r.from+' to '+r.to);checks++;
  const uncertain=rankDirectedMotion(nodes,edges,[r.from],{...a,radiusXZ:1},{...b,radiusXZ:1});
  assert(uncertain.status==='direction-unresolved','must not convert marker uncertainty to a confident node switch');checks++;
  details.push({from:r.from,to:r.to,distanceXZ:m.distanceXZ,angleDeg:m.ranks[0].angleDeg,uncertain:uncertain.status});
 }
 const approach=rankDirectedMotion(nodes,edges,[10],{xyz:[-6,.2,1],radiusXZ:0},{xyz:[-5.5,.2,1],radiusXZ:0});
 assert(approach.conditionalBestIds.includes(10),'movement toward current destination must be allowed');checks++;
 return {passed:true,checks,details};
}
