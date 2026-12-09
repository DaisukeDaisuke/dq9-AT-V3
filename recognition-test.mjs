import {foreground} from './foreground.mjs';
import {structureEvidence,visibleFraction} from './structure-evidence.mjs';
import {occupancy,TrackState} from './tracker.mjs';
const assert=(v,m)=>{if(!v)throw Error(m);};
export function testRecognition(){
 const rgba=new Uint8ClampedArray(256*192*4);for(let i=0;i<256*192;i++)rgba.set([85,115,105,255],4*i);
 for(let y=50;y<75;y++)for(let x=85;x<105;x++)rgba.set([185,90,55,255],4*(y*256+x));
 const f=foreground({rgba,width:256,height:192});
 assert(f.regions.some(r=>r.x0===85&&r.x1===104&&r.y0===50&&r.y1===74&&r.area===500),'Automatic foreground missing object');
 const o=occupancy([[2,3,5],[2,4,5],[2,5,6]],[1,2,3,4,5,6],{complete:true});
 assert(JSON.stringify(o.occupiedCertain)==='[2,5]'&&JSON.stringify(o.freeCertain)==='[1]','Occupancy intersection failed');
 assert(occupancy([[2]],[1,2,3]).occupiedCertain.length===0,'Incomplete hypotheses cannot assert occupancy');
 const tr=new TrackState(),obs={mapEpoch:1,timestamp:1,contexts:[{id:0,mapId:7402,nodeIds:[1,2,3],groups:[{u:70,v:80,speciesCandidates:[83],nodeCandidates:[2],edgeCandidates:[],hypotheses:[{node:2,species:83}],best:{score:.75}}]}]};
 const x=tr.update(obs),y=tr.update({...obs,timestamp:2,contexts:[]});
 assert(x.monsters.length===1&&y.monsters.length===1&&!y.monsters[0].visible&&y.monsters[0].spawnNodeCandidates.length===3,'Off-screen retention or birth uncertainty lost');
 assert(y.occupiedCertain.length===0&&y.occupiedPossible.length===3&&y.freeCertain.length===0,'Unobserved slot must not assert free');
 const q=tr.update({...obs,mapEpoch:2,timestamp:3,contexts:[{id:0,mapId:20002,nodeIds:[10,11],groups:[]}]});
 assert(q.monsters.length===0&&q.occupiedPossible.join(',')==='10,11','Map epoch must isolate state');
 const a={u:90,v:70,scale:1},shape={x0:0,y0:0,x1:19,y1:19,ax:10,ay:10},t={shape,referenceScale:1};assert(visibleFraction(a,t)>.99&&visibleFraction({...a,u:0},t)<.6,'Clipping evidence failed');
 return {foregroundRegions:f.regions.length,occupancy:o,offscreenRetained:true,mapEpoch:true,clipEvidence:true};
}
