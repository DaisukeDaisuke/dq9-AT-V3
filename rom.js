/* Local-only NDS FNT/FAT, Level-5 GP2 and DQ9 path scripts.
 * Format references: user-provided node-dq9-tools_v2/gp2.js and dq9-at-engine/rom.py.
 * No old map-identification implementation is used. */
(function(g){
'use strict';
const ascii=new TextDecoder('ascii'),jp=new TextDecoder('shift-jis');
const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength);
const u16=(b,p)=>dv(b).getUint16(p,true),u32=(b,p)=>dv(b).getUint32(p,true);
function requireOK(ok,msg){if(!ok)throw Error(msg);}
function nitro(buffer){
 const b=new Uint8Array(buffer);requireOK(ascii.decode(b.subarray(12,16))==='YDQJ','Japanese YDQJ ROM required');
 const fo=u32(b,64),fl=u32(b,68),ao=u32(b,72),al=u32(b,76);
 requireOK(fo+fl<=b.length&&ao+al<=b.length,'Bad FNT/FAT');
 const f=b.subarray(fo,fo+fl),fat=b.subarray(ao,ao+al),entries=new Map(),seen=new Set();
 function walk(id,base){
  requireOK(!seen.has(id),'Cyclic FNT');seen.add(id);
  let p=u32(f,(id&4095)*8),index=u16(f,(id&4095)*8+4);
  while(true){requireOK(p<f.length,'Bad FNT');const k=f[p++];if(!k)break;
   const name=ascii.decode(f.subarray(p,p+(k&127)));p+=k&127;
   if(k&128){const child=u16(f,p);p+=2;walk(child,base+name+'/');}
   else{const start=u32(fat,index*8),end=u32(fat,index*8+4);index++;requireOK(start<=end&&end<=b.length,'Bad FAT');entries.set(base+name,[start,end]);}
  }
 }
 walk(0xf000,'');
 return {entries,read(name){const r=entries.get(name);requireOK(r,'Missing '+name);return b.subarray(...r);}};
}
function decompress(b,start,end){
 const header=u32(b,start),type=header&7,size=header>>>3;
 requireOK(size<=64*1024*1024&&start+4<=end&&end<=b.length,'Invalid GP2 block');
 let p=start+4,o=0;const out=new Uint8Array(size);
 const read=()=>{requireOK(p<end,'Truncated GP2');return b[p++];};
 if(type===0){requireOK(p+size<=end,'Truncated GP2 raw');return b.slice(p,p+size);}
 if(type===1){while(o<size){const flag=read();for(let bit=7;bit>=0&&o<size;bit--){
  if(flag&(1<<bit)){const a=read(),d=read(),n=(a>>>4)+3,dist=((a&15)<<8|d)+1;requireOK(dist<=o,'Invalid GP2 backreference');for(let k=0;k<n&&o<size;k++){out[o]=out[o-dist];o++;}}
  else out[o++]=read();
 }}}
 else if(type===4){while(o<size){const c=read(),n=(c&127)+(c&128?3:1);if(c&128){const x=read();for(let k=0;k<n&&o<size;k++)out[o++]=x;}else for(let k=0;k<n&&o<size;k++)out[o++]=read();}}
 else if(type===2||type===3){
  const width=1<<type,treeSize=(read()+1)*2,tree=new Uint8Array(treeSize);
  for(let i=1;i<treeSize;i++)tree[i]=read();let node=1,half=0;
  while(o<size){requireOK(p+4<=end,'Truncated GP2 Huffman');let bits=u32(b,p);p+=4;
   for(let i=0;i<32&&o<size;i++){const v=tree[node],right=bits>>>31;bits<<=1;node=(node&~1)+((v&63)+1)*2+right;requireOK(node<tree.length,'Bad GP2 Huffman tree');
    if((v<<right)&128){const x=tree[node];node=1;if(width===8)out[o++]=x;else if(!half){out[o]=x&15;half=1;}else{out[o++]|=(x&15)<<4;half=0;}}
   }
  }
 }else throw Error('Unsupported GP2 compression '+type);
 return out;
}
function gp2(b){
 requireOK(u32(b,0)===0x32435047,'Bad GP2 magic');
 const count=u16(b,4)&4095,infoStart=u16(b,6)*4,nameStart=u16(b,8)*4,dataStart=u16(b,10)*4,compressed=(u32(b,16)&0x10000000)===0;
 const info=decompress(b,infoStart,nameStart),names=decompress(b,nameStart,dataStart);
 requireOK(info.length>=12*count,'Bad GP2 info');
 const entries=Array.from({length:count},(_,i)=>({offset:(u32(info,i*12+4)&0xffffff)*4+dataStart,size:u32(info,i*12+8)&0xffffff})).sort((a,b)=>a.offset-b.offset);
 let p=0;const files=new Map();
 for(const e of entries){const end=names.indexOf(0,p);requireOK(end>=p&&e.offset+e.size<=b.length,'Bad GP2 member');const name=ascii.decode(names.subarray(p,end));p=end+1;files.set(name,()=>compressed?decompress(b,e.offset,e.offset+e.size):b.subarray(e.offset,e.offset+e.size));}
 return files;
}
function script(b){
 const count=u32(b,0),data=u32(b,4),size=u32(b,8);requireOK(data>=16&&data+size<=b.length,'Bad script');
 let p=16;const result=[];
 for(let i=0;i<count;i++){const op=u16(b,p),k=b[p+2],head=(3+Math.ceil(k/4)+3)&~3,values=[];requireOK(p+head+4*k<=data,'Bad script instruction');
  for(let j=0;j<k;j++){const type=(b[p+3+(j>>2)]>>(2*(j%4)))&3,at=p+head+j*4;
   if(type===1)values.push(dv(b).getInt32(at,true));else if(type===2)values.push(dv(b).getFloat32(at,true));else if(type===0){const offset=u32(b,at);if(offset===0xffffffff){values.push('');continue;}const start=data+offset,end=b.indexOf(0,start);requireOK(start>=data&&end>=start&&end<data+size,'Bad script string');values.push(jp.decode(b.subarray(start,end)));}else throw Error('Unsupported script parameter');
  }result.push([op,values]);p+=head+4*k;
 }return result;
}
function narc(b){requireOK(ascii.decode(b.subarray(0,4))==='NARC','Bad NARC');let p=u16(b,12),range,body;
 for(let i=0;i<u16(b,14);i++){const magic=ascii.decode(b.subarray(p,p+4)),len=u32(b,p+4);requireOK(len>=8&&p+len<=b.length,'Bad NARC chunk');
 if(magic==='BTAF'){requireOK(u16(b,p+8)===1,'Expected one path script');range=[u32(b,p+12),u32(b,p+16)];}
 if(magic==='GMIF')body=b.subarray(p+8,p+len);p+=len;}
 requireOK(body&&range&&range[0]<=range[1]&&range[1]<=body.length,'Bad NARC file');return body.subarray(...range);
}
function graph(b){
 let nodes=new Map(),edges=[],cap=0,ecap=0;const edge=(a,b)=>{if(nodes.has(a)&&nodes.has(b)&&edges.length<ecap)edges.push([a,b]);};
 for(const [op,v] of script(narc(b))){
  if(op===104){cap=v[0]&255;nodes=new Map();}
  else if(op===106){ecap=v[0]&255;edges=[];}
  else if(op===100){const id=v[0]&255;requireOK(!nodes.has(id)&&nodes.size<cap,'Bad node capacity');const xyz=v.slice(2,5).map(x=>Math.floor(Math.trunc(x*4096)/4096));requireOK(xyz.length===3&&xyz.every(x=>Number.isFinite(x)&&x>=-32768&&x<=32767),'Bad node XYZ');nodes.set(id,{id,mask:v[1]&255,xyz});}
  else if(op===101){if(v[0]!==v[1])edge(v[0],v[1]);}
  else if(op===102||op===103){let last=v[0];const tail=op===102?v.slice(1):Array.from({length:Math.max(0,v[1]-v[0])},(_,i)=>v[0]+i+1);for(const x of tail){edge(last,x);if(nodes.has(x))last=x;}}
  else requireOK([105,107,108,109].includes(op),'Unknown path opcode '+op);
 }
 return {nodes:[...nodes.values()],edges};
}
function open(buffer){
 const rom=nitro(buffer),files=gp2(rom.read('data/pack_lv5/path.gp2')),maps=[];
 for(const [op,v] of script(rom.read('data/map/maplist9.bin'))){if(op!==103)continue;requireOK(v.length===22,'Bad map record');const s=v[4].slice(0,6),name=s.length<6?s+'P00.bin':s.slice(0,3)+'P'+s.slice(4)+'.bin';maps.push({mapId:v[0],name:v[2],detail:v[5],graph:name,available:files.has(name)});}
 return {maps,graphNames:[...files.keys()],fileCount:rom.entries.size,graph(name){requireOK(files.has(name),'Path unavailable '+name);return graph(files.get(name)());}};
}
g.DQRom={open,nitro,gp2,script,graph};
})(globalThis);
