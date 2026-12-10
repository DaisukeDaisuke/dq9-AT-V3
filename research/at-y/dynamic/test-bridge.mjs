import assert from 'node:assert/strict';
import {observationEnvelope,makeDynamicYInput} from './dynamic-y-bridge.mjs';
const o=observationEnvelope({timestamp:1,mapEpoch:2,mapIdCandidates:[1,2],monsters:[{speciesCandidates:[56,57]}]});
assert.deepEqual(o.mapIdCandidates,[1,2]);assert.equal(o.spawnCertified,false);assert.equal(o.nativeFrameKnown,false);
const source={graph:()=>({nodes:[{id:5,mask:0,xyz:[0,0,0]},{id:9,mask:0,xyz:[8,0,0]}],edges:[[5,9]]}),encounter:{groups:[{mapId:1,conditions:[0,0,0,0]}],tables:[{mapGroupIndex:0,tableId:12,flagsRaw:4<<21,rows:[{speciesId:56,weight:6,isTrapSpecies:false}]}]}};
const args={source,mapId:1,groupIndex:0,timingProvenance:'synthetic',associationProvenance:'synthetic',frames:[{frame:10,hero:[0,0,0],visible:[{track:'v1',species:56,xz:[8,0],spawnTable:99}]}]};
const d=makeDynamicYInput(args);assert.deepEqual(d.nodes[0].neighbors,[9]);assert.equal(d.groups[0].settings,4<<21);assert.equal(d.frames[0].visible[0].spawnTable,undefined);assert.equal(d.certifiedCutoff,false);
assert.throws(()=>makeDynamicYInput({...args,frames:[...args.frames,{frame:12,hero:[0,0,0],visible:[]}]}));
console.log('dynamic Y observation bridge regression OK');

const motion=makeDynamicYInput({...args,fieldParams:{56:{moveType:1,speed:1,detection:4,hidden:999}}});
assert.deepEqual(motion.fieldParams,{56:{moveType:1,speed:1,detection:4}});
assert.throws(()=>makeDynamicYInput({...args,fieldParams:{}}));
