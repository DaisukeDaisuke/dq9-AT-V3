(function(g){
'use strict';
const assert=(x,msg)=>{if(!x)throw Error(msg)};
const c={width:256,height:192,fx:190,fy:190,cx:128,cy:96,distance:20,pitch:0.5,targetHeight:1,near:1,far:100,yawMin:-Math.PI,yawMax:Math.PI};
function geometry(){
 const player=[3,2,1],nodes=[{id:7,xyz:[9,2,-2]},{id:42,xyz:[9,7,-2]},{id:1,xyz:[3,2,1]},{id:8,xyz:[45,2,45]}];let checked=0,cells=0;
 for(const node of nodes){const k=DQGeometry.coefficients(node.xyz,player,c),a=DQGeometry.build(node.xyz,player,c,{extent:1,pixelStep:1,scalePixelStep:1});cells+=a.length;
  for(let i=0;i<=2000;i++){const t=c.yawMin+i*(c.yawMax-c.yawMin)/2000,p=DQGeometry.project(k,t);if(p.depth<c.near||p.depth>c.far||p.u<0||p.u>c.width||p.v<0||p.v>c.height)continue;
   const q=a.find(x=>x.lo<=t+1e-8&&x.hi>=t-1e-8);assert(q,'Missing visible yaw '+node.id+' '+t);
   for(const [value,range] of [[p.u,q.uRange],[p.v,q.vRange],[p.scale,q.scaleRange]])assert(value>=range[0]-1e-6&&value<=range[1]+1e-6,'Range undercoverage');
   assert(Math.abs(p.u-q.u)<=1.00001&&Math.abs(p.v-q.v)<=1.00001&&Math.abs(p.scale-q.scale)<=1.00001,'Cell error');
   assert(p.u>=q.roi.x-1e-6&&p.u<=q.roi.x+q.roi.w+1e-6&&p.v>=q.roi.y-1e-6&&p.v<=q.roi.y+q.roi.h+1e-6,'Anchor outside ROI');checked++;
  }
 }
 const p=DQGeometry.project(DQGeometry.coefficients(nodes[0].xyz,player,c),0),q=DQGeometry.project(DQGeometry.coefficients(nodes[1].xyz,player,c),0);assert(p.scale!==q.scale,'Height must affect depth');
 const a=DQGeometry.consensus([[{lo:-1,hi:1},{lo:2,hi:3}],[{lo:0,hi:2.5}],[{lo:0.5,hi:1.5}]]);assert(a.compatible&&a.support===3&&a.intervals.length===1&&a.intervals[0][0]===0.5&&a.intervals[0][1]===1,'Common delta wrong');
 assert(!DQGeometry.consensus([[{lo:0,hi:1}],[{lo:2,hi:3}]]).compatible,'Conflict omitted');
 assert(DQGeometry.consensus([[{lo:0,hi:1}],[{lo:1,hi:2}]]).compatible,'Tangency missing');
 const box={x:{min:2.5,max:3.5},z:{min:.5,max:1.5}},camera={...c,yawMin:-.7,yawMax:.7},inverse=DQGeometry.inverseAnchors(nodes[0].xyz,player,camera,box,{extent:1}),byPixel=new Map();for(const h of inverse){const key=h.u+':'+h.v;const old=byPixel.get(key)??[];old.push(h);byPixel.set(key,old);}
 let inverseChecked=0;
 for(let i=0;i<=100;i++)for(const x of [2.5,3,3.5])for(const z of [.5,1,1.5]){
  const yaw=-.7+1.4*i/100,t=DQGeometry.project(DQGeometry.coefficients(nodes[0].xyz,[x,2,z],camera),yaw),u=Math.round(t.u),v=Math.round(t.v);
  if(u<0||u>=256||v<0||v>=192||t.depth<1||t.depth>100)continue;
  const candidates=byPixel.get(u+':'+v)??[];assert(candidates.some(q=>q.lo<=yaw+1e-8&&q.hi>=yaw-1e-8&&t.scale>=q.scaleRange[0]-1e-6&&t.scale<=q.scaleRange[1]+1e-6),'Inverse ROI undercoverage');inverseChecked++;
 }
 const plan=DQGeometry.scanlinePlan(nodes[0].xyz,player,camera,box,{extent:1}),fast=DQGeometry.scanlineCells(plan,1),fastKeys=new Set(fast.map(h=>h.u+':'+h.v));
 let scanChecked=0;
 for(const h of inverse){assert(fastKeys.has(h.u+':'+h.v),'Scanline lost reference pixel '+h.u+':'+h.v);const ds=DQGeometry.resolveCell(plan,h.u,h.v);assert(ds.some(([lo,hi])=>lo<=h.lo+1e-8&&hi>=h.hi-1e-8),'Deferred delta changed');scanChecked++;}
 let edgeChecked=0;
 const A=[5,2,-7],B=[11,2,5],edge=DQGeometry.edgePlan(A,B,2,player,camera,box,{extent:1});
 const edgePixels=new Set(DQGeometry.scanlineCells(edge,1).map(q=>q.u+':'+q.v));
 for(let i=0;i<=20;i++)for(let j=0;j<=40;j++)for(const x of [2.5,3,3.5])for(const z of [.5,1,1.5]){
  const n=A.map((v,k)=>v+(B[k]-v)*i/20),yaw=-.7+1.4*j/40,t=DQGeometry.project(DQGeometry.coefficients(n,[x,2,z],camera),yaw),u=Math.round(t.u),v=Math.round(t.v);
  if(u<0||u>=256||v<0||v>=192||t.depth<1||t.depth>100)continue;
  assert(edgePixels.has(u+':'+v),'Edge band lost visible projection');
  assert(DQGeometry.resolveCell(edge,u,v).some(([lo,hi])=>lo<=yaw+1e-8&&hi>=yaw-1e-8),'Edge delta lost true yaw');edgeChecked++;
 }
 return {edgeChecked,checked,cells,inverseChecked,inverseCells:inverse.length,scanChecked,scanlineCells:fast.length,stageHeightScales:[p.scale,q.scale],consensus:a.intervals};
}
async function gpu(){
 const matcher=await DQMatcher.Matcher.create(),width=64,height=64,rgba=new Uint8ClampedArray(width*height*4),t=new Uint8ClampedArray(8*8*4);
 for(let y=0;y<8;y++)for(let x=0;x<8;x++){const i=4*(y*8+x);t.set([x*32,y*32,240,255],i);}
 const referenceScale=10,teacher={id:'synthetic',species:1,width:8,height:8,rgba:t,anchorX:4,anchorY:7,referenceScale};
 const a={u:32,v:40,scale:20,lo:0,hi:1,node:7},bad={...a,u:10,node:9},wrongScale={...a,scale:10,node:11};
 for(let y=0;y<8;y++)for(let x=0;x<8;x++){const X=a.u+(x-4)*2,Y=a.v+(y-7)*2;rgba.set(t.subarray(4*(y*8+x),4*(y*8+x)+4),4*(Y*width+X));}
 matcher.prepare([teacher]);const times=[];let result;
 for(let i=0;i<4;i++){result=await matcher.match({width,height,rgba},[a,bad,wrongScale],{threshold:0.92});times.push(result.elapsedMs);}
 assert(result.hits.length===1&&result.hits[0].node===7&&result.hits[0].score>0.999,'GPU match incorrect: '+JSON.stringify(result.hits));
 const tile=new Uint8ClampedArray(12*12*4),solid=new Uint8ClampedArray(width*height*4),object=new Uint8ClampedArray(width*height*4);
 for(let y=3;y<9;y++)for(let x=3;x<9;x++)tile.set([220,50,20,255],4*(y*12+x));
 for(let i=0;i<width*height;i++)solid.set([220,50,20,255],i*4);
 for(let y=3;y<9;y++)for(let x=3;x<9;x++)object.set([220,50,20,255],4*((32+y-6)*width+32+x-6));
 matcher.prepare([{id:'outline',species:1,width:12,height:12,rgba:tile,anchorX:6,anchorY:6,referenceScale:10}]);
 const point={u:32,v:32,scale:10,lo:0,hi:0,node:1},negative=await matcher.match({width,height,rgba:solid},[point],{threshold:.86}),positive=await matcher.match({width,height,rgba:object},[point],{threshold:.86});
 assert(!negative.hits.length&&positive.hits.length===1,'Outline discrimination failed');
 const masked=rgba.slice();for(let i=0;i<masked.length;i+=4)masked[i+3]=0;
 matcher.prepare([teacher]);
 const hidden=await matcher.match({width,height,rgba:masked,hasMask:true},[a],{threshold:.92});
 assert(!hidden.hits.length,'Masked UI pixel reached GPU score');
 return {maskedUiRejected:true,hits:result.hits.map(h=>({node:h.node,score:h.score,scale:h.scale})),timesMs:times,pairs:result.pairs,outlineRejectedUniform:true};
}
g.DQTests={geometry,gpu};
})(globalThis);
