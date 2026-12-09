import './geometry.js';
import {FastRecognizer} from './fast-recognition.mjs';
import {foreground,shapeCells,features} from './foreground.mjs';
let kernel,graphs=new Map(),geometryCache=new Map(),bankKey='';
self.onmessage=async({data:m})=>{try{
 if(m.type==='init'){kernel=await WebAssembly.instantiate(m.module);features({rgba:new Uint8Array(256*192*4)},kernel);postMessage({id:m.id,value:{ready:true}});return;}
 if(m.type!=='prepare')throw Error('Unknown CPU request');
 const start=performance.now(),contexts=m.contexts;
 for(const c of contexts){const k=c.p.record.key;if(c.p.graph)graphs.set(k,c.p.graph);else c.p.graph=graphs.get(k);if(!c.p.graph)throw Error('Missing graph '+k);}
 if(m.key!==bankKey){bankKey=m.key;geometryCache.clear();}
 const receiver={bank:{extentByMap:m.extentByMap},geometryCache};
 const g=FastRecognizer.prototype.geometry.call(receiver,contexts),projectMs=performance.now()-start;
 const t=performance.now(),fg=foreground(m.frame,kernel),cells=shapeCells(g,fg.regions);
 const shapeCellStats={total:cells.length,node:cells.filter(c=>c.planIds.some(i=>g.plans[i].node!=null)).length,edge:cells.filter(c=>c.planIds.some(i=>g.plans[i].edge)).length};
 const value={g,regions:fg.regions,cells,shapeCellStats,truncated:fg.truncated,projectMs,foregroundMs:performance.now()-t,cpuMs:performance.now()-start};
 postMessage({id:m.id,value},fg.regions.map(r=>r.bits.buffer));
}catch(e){postMessage({id:m.id,error:String(e.stack||e)});}};
