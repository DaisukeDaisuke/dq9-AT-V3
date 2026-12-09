// Conditional motion hypotheses, not a replacement for observed marker bounds.
// Source: func_0203348c, UpdateGameObjectTurn_02033710, GameTime.cpp.
// USA names identify the decompilation translation units with JPN branches.
export const DEFAULT_MOTION={maxSpeedFx:0x189,accelerationFx:0x28,turnFx:0x324,piFx:0x3244};
export function straightStep(speedFx,moving,ticks,{maxSpeedFx,accelerationFx}=DEFAULT_MOTION){
 if(!Number.isInteger(ticks)||ticks<0||ticks>3)throw Error('Native tick count outside 0..3');
 const step=accelerationFx*ticks;
 // Native displacement uses the old speed, capped separately at vmax.
 const distanceFx=Math.max(0,Math.min(speedFx,maxSpeedFx))*ticks;
 const next=moving?(speedFx<maxSpeedFx?speedFx+step:speedFx-maxSpeedFx<step?maxSpeedFx:speedFx-step):(speedFx>0?speedFx-step:0);
 return {speedFx:(next<<16)>>16,distanceFx};
}
function axisFit(rows,axis){
 const t0=rows[0].t,ts=rows.map(r=>r.t-t0),ys=rows.map(r=>(r.bounds[axis].min+r.bounds[axis].max)/2);
 const mt=ts.reduce((a,b)=>a+b,0)/ts.length,my=ys.reduce((a,b)=>a+b,0)/ys.length;
 const denom=ts.reduce((s,t)=>s+(t-mt)**2,0);
 let min=-Infinity,max=Infinity;
 for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
  const dt=ts[j]-ts[i];if(dt<=0)continue;
  min=Math.max(min,(rows[j].bounds[axis].min-rows[i].bounds[axis].max)/dt);
  max=Math.min(max,(rows[j].bounds[axis].max-rows[i].bounds[axis].min)/dt);
 }
 return {min,max,fit:denom?ts.reduce((s,t,i)=>s+(t-mt)*(ys[i]-my),0)/denom:0};
}
export function estimateStraight(rows,{ticksPerSecond=60,params=DEFAULT_MOTION}={}){
 if(rows.length<4||rows.at(-1).t-rows[0].t<.25)return null;
 const t0=rows[0].t,x=axisFit(rows,'x'),z=axisFit(rows,'z');
 const speed=params.maxSpeedFx/4096*ticksPerSecond,mag=Math.hypot(x.fit,z.fit);
 if(x.min>x.max||z.min>z.max||mag<speed*.65||mag>speed*1.4)return null;
 const vx=x.fit*speed/mag,vz=z.fit*speed/mag;
 const make=(axis,v)=>({min:Math.max(...rows.map(r=>r.bounds[axis].min-v*(r.t-t0))),max:Math.min(...rows.map(r=>r.bounds[axis].max-v*(r.t-t0)))});
 const origin={x:make('x',vx),z:make('z',vz)};
 if(origin.x.min>origin.x.max||origin.z.min>origin.z.max)return null;
 return {kind:'conditional-straight-saturated',t0,last:rows.at(-1).t,velocity:{x:vx,z:vz},origin,velocityBounds:{x:[x.min,x.max],z:[z.min,z.max]},sourceSpeed:speed,fitSpeed:mag,ticksPerSecond,assumptions:['constant heading','ordinary initialized maximum speed','60 ticks/sec hypothesis','no obstacle or scripted displacement'],hardConstraint:false};
}
export function predictStraight(fit,t){
 if(!fit||t-fit.last>.5||t<fit.last)return null;
 const dt=t-fit.t0,out={};
 for(const axis of ['x','z'])out[axis]={min:fit.origin[axis].min+fit.velocity[axis]*dt,max:fit.origin[axis].max+fit.velocity[axis]*dt};
 return out;
}
export function comparePrediction(pred,observed){
 if(!pred)return null;
 const overlap={},center={};let intersects=true,inside=true;
 for(const axis of ['x','z']){const p=pred[axis],o=observed[axis];overlap[axis]={min:Math.max(p.min,o.min),max:Math.min(p.max,o.max)};intersects&&=overlap[axis].min<=overlap[axis].max;center[axis]=(p.min+p.max)/2;inside&&=center[axis]>=o.min&&center[axis]<=o.max;}
 return {intersects,centerInside:inside,overlap:intersects?overlap:null,center};
}

export class MotionHistory {
 constructor(){this.reset();}
 reset(){this.rows=[];this.key=null;}
 update(time,contexts){
  const positions=new Map();
  for(const c of contexts){const p=c.p,box=p.coordinate?.bounds;if(!box)continue;
   const key=JSON.stringify([p.record.mapId,box.x.min,box.x.max,box.z.min,box.z.max]);
   positions.set(key,{mapId:p.record.mapId,bounds:{x:{min:box.x.min,max:box.x.max},z:{min:box.z.min,max:box.z.max}}});}
  if(positions.size!==1){this.reset();return {kind:'motion-unresolved',reason:'ambiguous or absent marker',hardConstraint:false};}
  const row={t:time,...positions.values().next().value},prev=this.rows.at(-1);
  if(this.key!==row.mapId||prev&&(time<=prev.t||time-prev.t>.5))this.reset();
  this.key=row.mapId;
  const fit=estimateStraight(this.rows.slice(-6)),pred=predictStraight(fit,time),comparison=comparePrediction(pred,row.bounds);
  this.rows.push(row);if(this.rows.length>6)this.rows.shift();
  return {kind:fit?'conditional-straight-test':'marker-only',mapId:row.mapId,observed:row.bounds,fit,prediction:pred,comparison,hardConstraint:false};
 }
}
