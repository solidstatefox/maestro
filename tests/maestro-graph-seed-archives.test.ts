import { test } from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { GRAPH_SEED_SINKS, GRAPH_SEED_RUNTIME_DIRECTORY } from "../src/constants";
import { buildGraphSeedArchives } from "../src/lib/graph-seed-archive";
import { gunzipSync } from "node:zlib";

function unpackTar(bytes:Buffer):Map<string,Buffer>{
  const files=new Map<string,Buffer>();
  let offset=0;
  while(offset+512<=bytes.length){
    const header=bytes.subarray(offset,offset+512);
    if(header.every(byte=>byte===0))break;
    const end=header.indexOf(0,0);
    const name=header.subarray(0,end<0?100:end).toString("utf8");
    const sizeText=header.subarray(124,136).toString("ascii").replace(/\0.*$/,"").trim();
    const size=sizeText?parseInt(sizeText,8):0;
    offset+=512;
    files.set(name,Buffer.from(bytes.subarray(offset,offset+size)));
    offset+=Math.ceil(size/512)*512;
  }
  return files;
}

test("the graph manifest produces seven deterministic directory archives with original RDF resources",async()=>{
  const prefix="https://example.test/ods/home/user";
  const first=await buildGraphSeedArchives(prefix);
  const second=await buildGraphSeedArchives(prefix);
  const sourceManifest=JSON.parse(await readFile(resolve("graph/manifest.json"),"utf8")) as Record<string,string>;
  assert.deepEqual(Object.keys(first).sort(),GRAPH_SEED_SINKS.map(item=>item.graph).sort());
  for(const sink of GRAPH_SEED_SINKS){
    const archive=first[sink.graph];
    assert.ok(archive.sourceFileCount>0,sink.graph);
    assert.ok(archive.quadCount>0,sink.graph);
    assert.match(archive.digest,/^sha256:[a-f0-9]{64}$/);
    assert.equal(archive.digest,second[sink.graph].digest);
    assert.deepEqual(archive.bytes,second[sink.graph].bytes);
    const files=unpackTar(gunzipSync(archive.bytes));
    const expected=Object.keys(sourceManifest).filter(file=>sourceManifest[file]===sink.graph).sort();
    assert.deepEqual([...files.keys()].sort(),expected,sink.graph);
    for(const file of expected)
      assert.deepEqual(files.get(file),await readFile(resolve("graph",file)),`${sink.graph}: ${file} must be preserved byte-for-byte`);
  }
  const prefixDigest=createHash("sha256").update(prefix).digest("hex");
  const runtimeDirectory=resolve(GRAPH_SEED_RUNTIME_DIRECTORY,prefixDigest);
  const digestFile=JSON.parse(await readFile(resolve(runtimeDirectory,"digests.json"),"utf8")) as {graphPrefixDigest:string;digests:Record<string,string>};
  assert.equal(digestFile.graphPrefixDigest,prefixDigest);
  for(const sink of GRAPH_SEED_SINKS){
    assert.equal(digestFile.digests[sink.archive],first[sink.graph].digest);
    assert.deepEqual(await readFile(resolve(runtimeDirectory,sink.archive)),first[sink.graph].bytes);
  }
  const manifest=JSON.parse(await readFile(resolve(runtimeDirectory,"manifest.json"),"utf8")) as {manifestDigest:string;artifacts:Record<string,{digest:string;file:string}>};
  assert.match(manifest.manifestDigest,/^sha256:[a-f0-9]{64}$/);
  for(const sink of GRAPH_SEED_SINKS){
    assert.equal(manifest.artifacts[sink.archive].digest,first[sink.graph].digest);
    assert.equal(manifest.artifacts[sink.archive].file,sink.archive);
  }
});
