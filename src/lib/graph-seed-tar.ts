import { ungzip } from "pako";
export type ExtractedRdfFile={name:string;path:string;bytes:Uint8Array;type:string};
const RDF_EXT=/\.(?:ttl|nt|n3|trig|nq|n4|rdf|rdfs|owl|xml)$/i;
function flattenedName(path:string):string{
  const parts=path.split("/").filter(Boolean);
  if(!parts.length||parts.some(part=>part==="."||part===".."||!/^[A-Za-z0-9_.-]+$/.test(part)))throw new Error("Unsafe path in graph archive.");
  return parts.join("__");
}
function contentType(name:string):string{
  const ext=name.slice(name.lastIndexOf(".")).toLowerCase();
  return ext===".rdf"||ext===".rdfs"||ext===".owl"||ext===".xml"?"application/rdf+xml":
    ext===".nt"?"application/n-triples":ext===".nq"||ext===".n4"?"application/n-quads":ext===".trig"?"application/trig":
    ext===".n3"?"text/n3":"text/turtle";
}
function octal(header:Uint8Array,start:number,length:number):number{
  const raw=new TextDecoder().decode(header.subarray(start,start+length)).replace(/\0.*$/,"").trim();
  if(!raw)return 0;
  if(!/^[0-7]+$/.test(raw))throw new Error("Invalid size in graph archive.");
  return Number.parseInt(raw,8);
}
export function extractGraphTarGzip(compressed:Uint8Array):ExtractedRdfFile[]{
  const tar=ungzip(compressed);
  const files:ExtractedRdfFile[]=[];
  const names=new Set<string>();
  let offset=0;
  while(offset+512<=tar.length){
    const header=tar.subarray(offset,offset+512);
    if(header.every(byte=>byte===0))break;
    const end=header.indexOf(0,0);
    const path=new TextDecoder().decode(header.subarray(0,end<0?100:end));
    const size=octal(header,124,12);
    const type=header[156];
    offset+=512;
    if(size<0||offset+size>tar.length)throw new Error("Truncated graph archive.");
    if(type===0||type===48){
      if(!RDF_EXT.test(path))throw new Error("Graph archive contains a non-RDF resource.");
      const name=flattenedName(path);
      if(names.has(name))throw new Error("Graph archive contains duplicate flattened resource names.");
      names.add(name);
      files.push({name,path,bytes:tar.slice(offset,offset+size),type:contentType(name)});
    }
    offset+=Math.ceil(size/512)*512;
  }
  if(!files.length)throw new Error("Graph archive contained no RDF resources.");
  return files;
}
