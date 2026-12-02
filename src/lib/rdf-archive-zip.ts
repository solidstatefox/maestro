/** Dependency-free ZIP32 (stored entries) for portable RDF exports. No network or compression runtime. */
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes:Uint8Array){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function archiveZip(entries:readonly {name:string;content:string}[]):Blob {
  if(entries.length>65535)throw new Error('Too many ZIP entries.');
  const files:BlobPart[]=[],directory:BlobPart[]=[];let offset=0,dirSize=0;
  for(const entry of entries){
    const name=encoder.encode(entry.name),data=encoder.encode(entry.content),crc=crc32(data);
    if(name.length>65535||offset+data.length+30+name.length>0xffffffff)throw new Error('Archive exceeds ZIP32 capacity.');
    const local=new ArrayBuffer(30+name.length),l=new DataView(local);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,data.length,true);l.setUint32(22,data.length,true);l.setUint16(26,name.length,true);new Uint8Array(local,30).set(name);
    const central=new ArrayBuffer(46+name.length),c=new DataView(central);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);new Uint8Array(central,46).set(name);
    files.push(local,data);directory.push(central);offset+=local.byteLength+data.length;dirSize+=central.byteLength;
  }
  if(offset+dirSize+22>0xffffffff)throw new Error('Archive exceeds ZIP32 capacity.');
  const end=new ArrayBuffer(22),e=new DataView(end);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,dirSize,true);e.setUint32(16,offset,true);
  return new Blob([...files,...directory,end],{type:'application/zip'});
}
