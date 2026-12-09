import {register,prepareFrame,fieldScene,maskFieldHud} from './map-registration.mjs';
const assert=(x,m)=>{if(!x)throw Error(m);};
const image=(w,h)=>({width:w,height:h,rgba:new Uint8ClampedArray(w*h*4)});
function rect(img,x,y,w,h,color){for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++)if(u>=0&&v>=0&&u<img.width&&v<img.height)img.rgba.set(color,4*(v*img.width+u));}
export function testRegistration(){
 const ref=image(224,256),paper=[224,166,80,255],dark=[125,80,35,255];
 for(const [x,y,w,h] of [[25,15,160,9],[25,15,7,100],[60,72,130,7],[100,120,10,105],[20,155,160,6],[170,90,9,150],[9,230,90,8],[210,20,8,100],[50,90,13,36]])rect(ref,x,y,w,h,dark);
 const sample=(ox,oy)=>{const f=image(256,192);rect(f,0,0,256,192,paper);for(let y=0;y<192;y++)for(let x=0;x<256;x++){const u=x+ox,v=y+oy;if(u>=0&&v>=0&&u<ref.width&&v<ref.height){const i=4*(v*ref.width+u);if(ref.rgba[i+3])f.rgba.set(ref.rgba.subarray(i,i+4),4*(y*256+x));}}return f;};
 const r={path:'synthetic',image:ref},first=register(prepareFrame(sample(-16,96)),r)[0];
 assert(first&&Math.abs(first.transform.ox+16)<=1&&Math.abs(first.transform.oy-96)<=1,'Scrolling acquisition failed '+JSON.stringify(first?.transform));
 const second=register(prepareFrame(sample(-20,90)),r,{previous:first.transform})[0];
 assert(second&&Math.abs(second.transform.ox+20)<=1&&Math.abs(second.transform.oy-90)<=1,'Scrolling tracking failed '+JSON.stringify(second?.transform));
 const lower=image(256,192);rect(lower,0,0,256,192,[40,110,80,255]);assert(fieldScene(sample(-20,90),lower).field,'Field rejected');
 rect(lower,20,40,216,2,[240,240,240,255]);rect(lower,20,160,216,2,[240,240,240,255]);
 assert(!fieldScene(sample(-20,90),lower).field,'Menu passed');
 assert(!fieldScene(image(256,192),lower).field,'Black/battle upper passed');
 const mask=maskFieldHud(lower);assert(mask.hasMask&&mask.rgba[4*(20*256+230)+3]===0&&lower.rgba[4*(20*256+230)+3]===255,'HUD mask failed');
 return {acquired:first.transform,tracked:second.transform,fieldGate:true,hudMask:true};
}
