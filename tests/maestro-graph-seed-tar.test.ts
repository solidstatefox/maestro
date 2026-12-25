import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { extractGraphTarGzip } from "../src/lib/graph-seed-tar";

function tar(files:Array<{path:string;content:Buffer}>):Buffer{
  const entries:Buffer[]=[];
  for(const file of files){
    const h=Buffer.alloc(512,0);Buffer.from(file.path).copy(h,0);
    Buffer.from(file.content.length.toString(8).padStart(11,"0")+"\0").copy(h,124);
    h.fill(0x20,148,156);h[156]=0x30;
    Buffer.from("ustar\0").copy(h,257);Buffer.from("00").copy(h,263);
    const sum=h.reduce((n,b)=>n+b,0);
    Buffer.from(sum.toString(8).padStart(7,"0")+"\0").copy(h,148);
    entries.push(h,file.content,Buffer.alloc((512-file.content.length%512)%512));
  }
  return Buffer.concat([...entries,Buffer.alloc(1024)]);
}
test("graph tar extraction flattens nested paths without basename collisions",()=>{
  const compressed=gzipSync(tar([
    {path:"graphs/src/app/model.ttl",content:Buffer.from("@prefix ex: <urn:ex:> .")},
    {path:"graphs/src/canvas/model.ttl",content:Buffer.from("@prefix ex: <urn:canvas:> .")},
    {path:"shacl-policies/email/provider.ttl",content:Buffer.from("@prefix sh: <urn:sh:> .")}
  ]));
  const files=extractGraphTarGzip(compressed);
  assert.deepEqual(files.map(f=>f.name),["graphs__src__app__model.ttl","graphs__src__canvas__model.ttl","shacl-policies__email__provider.ttl"]);
  assert.ok(files.every(f=>f.type==="text/turtle"));
});
test("graph tar extraction rejects unsafe and non-RDF entries",()=>{
  const unsafe=gzipSync(tar([{path:"../escape.ttl",content:Buffer.from("x")}]))
  assert.throws(()=>extractGraphTarGzip(unsafe),/Unsafe path/);
  const nonRdf=gzipSync(tar([{path:"notes.txt",content:Buffer.from("x")}]))
  assert.throws(()=>extractGraphTarGzip(nonRdf),/non-RDF/);
});

test("graph tar extraction assigns RDF-specific N-Triples and N-Quads MIME types",()=>{
  const compressed=gzipSync(tar([
    {path:"graphs/source.nt",content:Buffer.from("<urn:s> <urn:p> <urn:o> .")},
    {path:"graphs/source.nq",content:Buffer.from("<urn:s> <urn:p> <urn:o> <urn:g> .")},
    {path:"graphs/source.n4",content:Buffer.from("<urn:s> <urn:p> <urn:o> <urn:g> .")}
  ]));
  const files=extractGraphTarGzip(compressed);
  assert.deepEqual(files.map(file=>file.type),["application/n-triples","application/n-quads","application/n-quads"]);
});
