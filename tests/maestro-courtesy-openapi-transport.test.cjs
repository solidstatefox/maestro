const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = f => fs.readFileSync(f,'utf8');
function load(file, mocks) {
  const source=ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const module={exports:{}};
  vm.runInNewContext(source,{module,exports:module.exports,
    require(id){if (Object.hasOwn(mocks,id))return mocks[id];throw Error(`Unmocked ${id}`);},
    URL,Request,Response,Headers,AbortSignal,AbortController,TransformStream,
    TextDecoder,TextEncoder,JSON,Promise,Map,Set,Number,Object,Array,String,RegExp,Date,
    fetch(){throw Error('Local Maestro operations must not fetch third-party URLs');},
  },{filename:file});
  return module.exports;
}
const registry=load('src/lib/openapi-registry.ts',{});
const operations=['courtesyGraphServers','subscribeQueryEvents'];

test('courtesy digest and SSE are registered OpenAPI operations',()=>{
  for(const op of operations){
    const result=registry.resolveOpenApiOperation('maestroTransport',op);
    assert.ok(result,op);
    assert.equal(result.serviceKey,'maestroTransport');
    assert.equal(result.operationId,op);
    assert.equal(result.base,'http://localhost');
  }
  assert.equal(registry.resolveOpenApiOperation('maestroTransport','unknown'),null);
});

test('the local OpenAPI handler syncs digest without listing unchanged data',async()=>{
  const digest='sha256:'+'a'.repeat(64), endpt={id:'eu',label:'CORDIS',url:'https://cordis.europa.eu/datalab/sparql',group:'EU'};
  let digestCount=0,listCount=0,streams=0;
  const route=load('src/app/proxy/api/service/route.ts',{
    '@/lib/upstream-error':{describeUpstreamError:e=>String(e),sanitizeUpstreamDiagnostic:s=>s},
    'next/server':{NextResponse:{json:Response.json}},
    '@/lib/openapi-registry':registry,
    '@/lib/openai-chat-completions':{validateOpenAiChatPayload:()=>null},
    '@/lib/personal-sparql':{
      getCourtesyGraphServerDigest:async()=>{digestCount++;return digest;},
      getCourtesyGraphServerSnapshot:async()=>{listCount++;return {digest,endpoints:[endpt]};},
    },
    '@/lib/proxy-query-telemetry':{openProxyQueryTelemetry:(_request,id)=>{streams++;return new Response('event: ready\\ndata: {"id":"'+id+'"}\\n\\n',{headers:{'Content-Type':'text/event-stream'}});}},
  });
  const make=async obj=>route.POST(new Request('https://maestro.test/proxy/api/service',{method:'POST',headers:{origin:'https://maestro.test','Content-Type':'application/json'},body:JSON.stringify({service:'maestroTransport',...obj})}));
  let res=await make({operationId:'courtesyGraphServers',payload:{action:'sync',digest}});
  assert.equal(res.status,200);
  assert.equal((await res.json()).changed,false);
  assert.equal(digestCount,1);assert.equal(listCount,0);
  res=await make({operationId:'courtesyGraphServers',payload:{action:'sync',digest:'sha256:'+'b'.repeat(64)}});
  const listing=await res.json();
  assert.equal(res.status,200);assert.equal(listing.changed,true);
  assert.equal(listing.endpoints[0].url,endpt.url);assert.equal(listing.digest,digest);
  assert.equal(listCount,1);
  res=await make({operationId:'courtesyGraphServers',payload:{action:'eraseShared'}});
  assert.equal(res.status,400);
  res=await make({operationId:'subscribeQueryEvents',parameters:{id:'123e4567-e89b-42d3-a456-426614174001'}});
  assert.equal(res.headers.get('content-type'),'text/event-stream');assert.equal(streams,1);

});

test('the browser uses the local OpenAPI operations and has no old routes',()=>{
  const client=read('src/lib/client-query-events.ts');
  assert.match(client,/operationId: "subscribeQueryEvents"/);
  assert.doesNotMatch(read('src/lib/uri-labels.ts'),/recordUriObservations|flushUriObservations/);
  assert.equal(registry.resolveOpenApiOperation('maestroTransport','recordUriObservations'),null);
  const ws=read('src/canvas/utils/workspace-controller.tsx');
  assert.ok(ws.includes('operationId: "courtesyGraphServers"'));
  assert.doesNotMatch(ws,/graphServerDigest=/);
  for(const name of ['events','observations']) assert.equal(fs.existsSync(`src/app/proxy/api/${name}/route.ts`),false);
  assert.match(read('src/lib/proxy-query-telemetry.ts'),/openProxyQueryTelemetry\(request: Request, explicitId\?/);
  assert.doesNotMatch(read('src/canvas/controllers/authentication.ts'),/setLoginDialogOpen\(true\)/);
});

test('public Browse query identities use addr URL, not transient menu IDs',()=>{
  const ws=read('src/canvas/utils/workspace-controller.tsx');
  for(const n of ['queryIdentity','requestQueryIdentity','expectedLoadedIdentity','resultsCountRequestIdentity','recordGraphIdentity']) {
    assert.match(ws,new RegExp(`(?:const ${n} = )[^\\n]*queryGraphServer`),n);
  }
  assert.doesNotMatch(ws,/const graphRegistryReady = authRestoreComplete/);
  assert.match(ws,/setQueryAttribute\("addr", `\$\{graph\}@\$\{endpoint\.url\}`\)/);
});

test('the graph seed endpoint serves one deterministic gzip digest and the connection form shows the Briefcase URL',()=>{
  const archive=read('src/lib/graph-seed-archive.ts');
  const route=read('src/app/proxy/api/graph-seed/route.ts');
  const service=read('src/app/proxy/api/service/route.ts');
  const registry=read('src/lib/openapi-registry.ts');
  const appbar=read('src/canvas/top/appbar-pane.tsx');
  assert.match(archive,/gzipSync\(Buffer\.from\(canonicalNQuads/);
  assert.match(archive,/createHash\("sha256"\)\.update\(bytes\)/);
  assert.match(archive,/format: "N-Quads"/);
  assert.match(route,/restoredDigestRecord\(request\)/);
  assert.match(route,/if-none-match/);
  assert.match(route,/application\/gzip/);
  assert.match(route,/maestro-graph\.nq\.gz/);
  assert.doesNotMatch(service,/maestro-seed\/manifest\.json|seedManifest/);
  assert.doesNotMatch(registry,/seedManifest/);
  assert.match(appbar,/Briefcase URL:/);
});
