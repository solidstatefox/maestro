const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=path=>fs.readFileSync(path,'utf8');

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

test('each gzip archive is consolidated per graph before 1000-triple INSERT batching',()=>{
 const sinks=read('src/lib/client-graph-seed-sync.ts'),ingest=read('src/lib/client-rdf-ingest.ts');
 const parseLoop=sinks.indexOf('for(const [fileIndex,file] of files.entries())');
 const batchLoop=sinks.indexOf('for(const update of clientRdfInsertBatches(targetGraph,graphTriples))');
 assert.ok(parseLoop>=0&&batchLoop>parseLoop,'all archive documents are parsed before graph INSERT batching');
 assert.ok(sinks.indexOf('if(!graphTriples.length)',parseLoop)<batchLoop,'empty graph is rejected before insertion');
 assert.ok(!sinks.includes('clientRdfInsertBatches(targetGraph,triples)'),'no per-file graph INSERT batches');
 assert.equal((sinks.match(/clientRdfInsertBatches\(targetGraph,graphTriples\)/g)||[]).length,1,'one consolidated batch sequence per graph');
 assert.ok(ingest.includes('CLIENT_RDF_INSERT_BATCH_SIZE=1000'));
 assert.ok(ingest.includes('offset+=CLIENT_RDF_INSERT_BATCH_SIZE'));
 assert.ok(ingest.includes('triples.slice(offset,offset+CLIENT_RDF_INSERT_BATCH_SIZE)'));
 assert.ok(ingest.includes('crypto.randomUUID()'),'blank nodes retain identity across SPARQL request boundaries via skolem IRIs');
 assert.ok(sinks.includes('value:`${fileIndex}:${term.value}`'),'blank-node labels are scoped to their source RDF document');
});


test('Personal Graph Index and VoID maintenance is explicitly user-invoked',()=>{
 const transport=read('src/lib/client-personal-sparql.ts');
 const manager=read('src/lib/client-personal-graph-manager.ts');
 const sheet=read('src/canvas/tab/view/personal-graph-manager.tsx');
 const updateStart=transport.indexOf('export async function updatePersonal(');
 const updateEnd=transport.indexOf('export async function personalExists',updateStart);
 assert.ok(updateStart>=0&&updateEnd>updateStart);
 const updateBody=transport.slice(updateStart,updateEnd);
 assert.doesNotMatch(updateBody,/indexMutation|catalogUpsert|catalogDrop|GraphIndex/,
  'ordinary personal graph writes do not invalidate or rewrite VoID metadata');
 const readStart=manager.indexOf('export async function readPersonalGraphs(');
 const bootstrapStart=manager.indexOf('export async function bootstrapPersonalGraphIndex(',readStart);
 assert.ok(readStart>=0&&bootstrapStart>readStart);
 assert.doesNotMatch(manager.slice(readStart,bootstrapStart),/bootstrapSelect|catalogUpsert|bootstrapMarkerUpdate/,
  'reading the graph inventory is read-only');
 assert.ok(manager.includes('export async function bootstrapPersonalGraphIndex('));
 const bootstrapStart=manager.indexOf('export async function bootstrapPersonalGraphIndex(');
 const bootstrapEnd=manager.indexOf('export async function countPersonalGraph(',bootstrapStart);
 assert.ok(bootstrapEnd>bootstrapStart);
 assert.ok(manager.slice(bootstrapStart,bootstrapEnd).includes('bootstrapSelect'),
  'each explicit refresh rediscovers newly seeded known graphs');
 assert.ok(manager.slice(bootstrapStart,bootstrapEnd).includes("if(!initial.bootstrapped)"),
  'the bootstrap marker is written once, while graph discovery repeats on demand');
 assert.ok(sheet.includes('Refresh VoID'));
 assert.ok(sheet.includes("onClick={()=>void refresh(true,'',true)}"));
 assert.ok(sheet.includes('if(persistIndex&&measure&&c.personal){const indexed=await bootstrapPersonalGraphIndex(c.personal,signal,scope,report,pendingIndexGraphs);setPendingIndexGraphs(previous=>previous.filter(target=>!indexed.some(graph=>graph.iri===target)));}'));
 assert.ok(sheet.includes('setPendingIndexGraphs(previous=>previous.includes(target)?previous:[...previous,target])'));
 assert.ok(manager.includes('additionalTargets:readonly string[]=[]'));
 assert.ok(manager.includes('...additionalTargets,ctx.base,graphServerStatusGraph(ctx.base)'));
 assert.ok(sheet.includes("onClick={()=>void refresh(true,'',true)"));
 assert.match(sheet,/const refresh=async\(measure=false,root='',persistIndex=false\)/);
 assert.match(sheet,/refreshGraphServerStatistics\(c,iri,previous,signal,scope,persistIndex\)/);
 assert.match(manager,/persistIndex=false\):Promise<GraphMeasurement>/);
 assert.match(manager,/if\(persistIndex&&result\.measured\.length&&!result\.incomplete/);
 assert.match(manager,/export async function countPersonalGraph[\s\S]*?Counting is read-only/);
 assert.match(manager,/export async function addPersonalSubgraph[\s\S]*?await countPersonalGraph\(ctx,target,signal,scope\);return target/);
});

test('HTTP 304 revalidation is the sole condition that skips graph seed mutations',()=>{
 const sinks=read('src/lib/client-graph-seed-sync.ts');
 const route=read('src/app/graph/[...path]/route.ts');
 const fetch=sinks.indexOf('cache:"no-cache"');
 const notModified=sinks.indexOf('response.status===304||response.headers.get("X-Maestro-Graph-Revalidation")==="not-modified"');
 const body=sinks.indexOf('response.arrayBuffer()');
 const clear=sinks.indexOf('CLEAR SILENT GRAPH');
 const insert=sinks.indexOf('clientRdfInsertBatches(targetGraph,graphTriples)');
 assert.ok(fetch>=0&&notModified>fetch,'archive fetch performs standard HTTP revalidation');
 assert.ok(body>notModified&&clear>body&&insert>clear,'archive body parsing and graph mutations occur only after the 304 skip');
 assert.ok(route.includes('"X-Maestro-Graph-Revalidation": "not-modified"'),'the route marks origin 304 responses for browser Fetch');
 assert.ok(route.includes('"X-Maestro-Graph-Revalidation": "modified"'),'the route clears the marker on changed 200 representations');
 assert.doesNotMatch(sinks,/readGraphSeedEtags|commitGraphSeedEtag|provisionedEtags|http-etag-match/,'there is no second persisted ETag mechanism');
 const session=read('src/lib/client-digest-session.ts');
 assert.doesNotMatch(session,/graphSeedEtags|readGraphSeedEtags|commitGraphSeedEtag/,'ETags are not persisted in the Personal GS session');
});
