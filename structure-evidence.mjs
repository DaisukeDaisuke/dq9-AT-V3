// Independent photometric structure evidence. A single gain + RGB offsets
// over the whole interior removes uniform lighting/fog without per-pixel fitting.
export function structureEvidence(frame,cell,teacher,region){
 const a=frame.rgba,s=cell.scale/teacher.referenceScale,obs=region.bits;
 let n=0,st=[0,0,0],si=[0,0,0],tt=0,ii=0,ti=0,used=0;
 for(const p of teacher.samples??[]){if(p.kind)continue;
  const x=Math.round(cell.u+p.x*s),y=Math.round(cell.v+p.y*s);
  if(x<0||x>=256||y<0||y>=192||x>=202&&y<36)continue;
  used++;const k=y*256+x;if(!(obs[k>>5]&(1<<(k&31))))continue;
  const t=[p.color&255,(p.color>>8)&255,(p.color>>16)&255],v=[a[4*k],a[4*k+1],a[4*k+2]];
  n++;for(let j=0;j<3;j++){st[j]+=t[j];si[j]+=v[j];tt+=t[j]*t[j];ii+=v[j]*v[j];ti+=t[j]*v[j];}
 }
 if(n<12)return {support:n,correlation:null,signal:0,coverage:n/Math.max(1,used)};
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],vt=Math.max(0,tt-dot(st,st)/n),vi=Math.max(0,ii-dot(si,si)/n),cov=ti-dot(st,si)/n;
 const signal=Math.sqrt(vi/(3*n)),teacherSignal=Math.sqrt(vt/(3*n));
 return {support:n,correlation:signal>=4&&teacherSignal>=4?Math.max(-1,Math.min(1,cov/Math.sqrt(vt*vi))):null,signal,teacherSignal,coverage:n/Math.max(1,used)};
}
export function visibleFraction(cell,teacher){
 const s=cell.scale/teacher.referenceScale,t=teacher.shape;
 if(!t)return 0;const x0=cell.u+(t.x0-.5-t.ax)*s,x1=cell.u+(t.x1+.5-t.ax)*s,y0=cell.v+(t.y0-.5-t.ay)*s,y1=cell.v+(t.y1+.5-t.ay)*s;
 const w=Math.max(0,Math.min(255.5,x1)-Math.max(-.5,x0)),h=Math.max(0,Math.min(191.5,y1)-Math.max(-.5,y0));return w*h/Math.max(.001,(x1-x0)*(y1-y0));
}

// Explained contrast in 8-bit RGB units, rather than a high correlation
// on nearly constant background. This is evidence, not a probability.
export function explainedContrast(iou,e,visible){return iou*Math.max(0,e.correlation??0)*e.signal*Math.sqrt(e.coverage)*Math.min(1,visible/.8);}
