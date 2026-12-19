const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=path=>fs.readFileSync(path,'utf8');

test('the seven managed graph sinks are created and configured using Briefcase properties',()=>{
 const constants=read('src/constants.ts'),sinks=read('src/lib/ods-briefcase-client.ts');
 for(const folder of ['maestro-builder-rdf-sink','maestro-graphs-rdf-sink','maestro-ontology-cache-rdf-sink',
  'maestro-otc-transcoders-rdf-sink','maestro-shacl-policies-rdf-sink','maestro-state-machines-rdf-sink','maestro-tensor-rdf-sink'])
  assert.ok(constants.includes(folder),folder);
 assert.ok(sinks.includes('"briefcase.collection.create"'));
 assert.ok(sinks.includes('WEBDAV_RDF_GRAPH_PROPERTY'));
 assert.ok(sinks.includes('WEBDAV_RDF_SPONGER_PROPERTY'));
 assert.ok(sinks.includes('WEBDAV_RDF_SPONGER_OFF'));
 assert.ok(sinks.includes('"briefcase.property.set"'));
 assert.ok(sinks.includes('"briefcase.property.get"'));
 assert.doesNotMatch(sinks,/briefcase\.collection\.det\.configure|PROPPATCH/);
});

test('changed sink contents are fully cleared, then individual RDF resources are uploaded',()=>{
 const sinks=read('src/lib/ods-briefcase-client.ts'),route=read('src/app/proxy/api/service/route.ts');
 assert.ok(sinks.includes('for(let batch=0;batch<1000;batch++)'));
 assert.ok(sinks.includes('const deleted=new Set<string>()'));
 assert.ok(sinks.includes('for(const path of paths)'));
 assert.ok(sinks.includes('"briefcase.resource.delete"'));
 assert.ok(sinks.includes('RDF Sink folder could not be completely cleared'));
 assert.ok(sinks.includes('path:folder+"/"+file.name,content,type:file.type'));
 assert.ok(sinks.includes('"briefcase.resource.store"'));
 assert.doesNotMatch(sinks,/toBase64|content:toBase64|INSERT DATA|DELETE DATA|CLEAR GRAPH/);
 assert.ok(route.includes('form.set("content", content)'));
 assert.doesNotMatch(route,/Invalid base64 Briefcase|Buffer\.from|new Blob/);
});

test('DAV folder and target graph are verified before the digest is recorded',()=>{
 const sinks=read('src/lib/ods-briefcase-client.ts');
 const empty=sinks.indexOf('RdfSink:VerifyEmpty');
 const upload=sinks.indexOf('await callOdsBriefcaseOperation(session,"briefcase.resource.store"');
 const verify=sinks.indexOf('RdfSink:VerifyIngestion');
 const digest=sinks.indexOf('property:"maestro:sha256",value:digest');
 assert.ok(empty>=0&&upload>empty);
 assert.ok(verify>upload&&digest>verify);
 assert.ok(sinks.includes('RdfSink:VerifyExistingIngestion'));
 assert.ok(sinks.includes('RDF Sink resource verification failed'));
 assert.ok(sinks.includes('RDF Sink digest could not be verified'));
});

test('browser-local Tensor RDF assets remain available without the old graph writer',()=>{
 const assets=read('src/lib/client-graph-seed.ts');
 assert.ok(assets.includes('initializeBrowserGraphAssets'));
 assert.ok(assets.includes('readBrowserSeedTriples'));
 for(const old of ['seedPersonalGraphs','preparePersonalSeed','ensurePersonalTensorSeed','updatePersonal(','INSERT DATA','DELETE DATA','CLEAR GRAPH'])
  assert.ok(!assets.includes(old),old);
});

test('RDF MIME types distinguish N-Triples from N-Quads',()=>{
 const tar=read('src/lib/graph-seed-tar.ts');
 assert.ok(tar.includes('ext===".nt"?"application/n-triples"'));
 assert.ok(tar.includes('ext===".nq"||ext===".n4"?"application/n-quads"'));
});
