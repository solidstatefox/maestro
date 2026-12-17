const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const vm = require('node:vm');
const ts = require('typescript');
const { Agent } = require('undici');
const read = p => fs.readFileSync(p, 'utf8');
function load(source, mocks = {}, globals = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
  assert.equal(code.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length, 0);
  vm.runInNewContext(code.outputText, { module, exports: module.exports,
    require: id => { if (Object.hasOwn(mocks,id)) return mocks[id]; throw Error(`unexpected dependency ${id}`); },
    Request, Response, Headers, URL, URLSearchParams, AbortController, AbortSignal, DOMException, Error, Map, Set, WeakMap, Promise, JSON, TextDecoder, TextEncoder, ...globals });
  return module.exports;
}
const anytime=load(read('src/lib/virtuoso-anytime.ts'));
const data={head:{vars:['c1','n']},results:{bindings:[{c1:{type:'uri',value:'urn:predicate'},n:{type:'literal',value:'7'}}]}};
const body=JSON.stringify(data);
function pause(ms){return new Promise(r=>setTimeout(r,ms));}
async function fixture(handler, run) {
 const server=http.createServer(handler);
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 try {return await run(`http://127.0.0.1:${server.address().port}/sparql`);}
 finally {server.closeAllConnections();await new Promise(r=>server.close(r));}
}
for(const partial of [false,true]) test(`delayed headers AND delayed body retain ${partial?'actual S1TAT partial':'full'} rows`,async()=>{
 let dispatcher;let dispatchOptions;const original=Agent.prototype.dispatch;
 Agent.prototype.dispatch=function(options,handler){dispatchOptions=options;return original.call(this,options,handler);};
 const {withVirtuosoReadDispatcher}=load(read('src/lib/virtuoso-read-transport.ts'),{undici:{Agent}},{fetch});
 const cooldown=load(read('src/lib/endpoint-cooldown.ts'),{'./upstream-error':load(read('src/lib/upstream-error.ts'))});
 try{
  await fixture(async(req,res)=>{
   let request='';for await(const chunk of req) request+=chunk;
   assert.equal(new URLSearchParams(request).get('timeout'),'1');
   await pause(65);res.writeHead(200,{'Content-Type':'application/sparql-results+json',...(partial?{'X-SQL-State':'S1TAT'}:{})});
   res.write(body.slice(0,20));await pause(65);res.end(body.slice(20));
  },async url=>{
   const owner=new AbortController();
   const init=withVirtuosoReadDispatcher({method:'POST',body:new URLSearchParams({query:'SELECT * WHERE {}',timeout:'1'}),signal:owner.signal});
   const response=await cooldown.restrictedRead(url,init,(u,opts)=>{dispatcher=opts.dispatcher;assert.equal(opts.signal,owner.signal);return fetch(u,opts);});
   const text=await response.text();assert.deepEqual(JSON.parse(text),data);
   assert.equal(anytime.isVirtuosoAnytime(response,text),partial);
   assert.equal(dispatchOptions.headersTimeout,0);assert.equal(dispatchOptions.bodyTimeout,0);
   assert.equal(owner.signal.aborted,false);
  });
 }finally{Agent.prototype.dispatch=original;await dispatcher?.close();}
});
test('explicit cancellation still interrupts receipt of a delayed response body',async()=>{
 let dispatcher;const {fetchVirtuosoRead}=load(read('src/lib/virtuoso-read-transport.ts'),{undici:{Agent},'./endpoint-cooldown':load(read('src/lib/endpoint-cooldown.ts'),{'./upstream-error':load(read('src/lib/upstream-error.ts'))})},{fetch});
 try {await fixture((_req,res)=>{res.writeHead(200);res.write('{');},async url=>{
  const owner=new AbortController();const response=await cooldown.restrictedRead(url,withVirtuosoReadDispatcher({signal:owner.signal}),(u,o)=>{dispatcher=o.dispatcher;return fetch(u,o);});
  owner.abort();await assert.rejects(response.text(),{name:'AbortError'});
 });}finally{await dispatcher?.destroy();}
});
test('a real result literal is not mistaken for an Anytime diagnostic',()=>{
 const literal=JSON.stringify({head:{vars:['x']},results:{bindings:[{x:{type:'literal',value:'S1TAT ANYTIME timeout'}}]}});
 assert.equal(anytime.isVirtuosoAnytime(new Response(literal),literal),false);
 assert.equal(anytime.isVirtuosoAnytime(new Response(body,{status:206}),body),true);
 assert.equal(anytime.isVirtuosoAnytime(new Response(body,{headers:{'X-SQL-State':'S1TAT'}}),body),true);
 assert.equal(anytime.isVirtuosoAnytime(new Response('network unavailable',{status:504}),'network unavailable'),false);
 assert.equal(anytime.anytimeResponseHeaders(new Response(body,{status:206}),true)['X-Maestro-Incomplete'],'true');
});
function extracted(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b);}
for(const kind of ['fct','sparql'])test(`${kind} route delegates endpoint transactions to the single shared SPARQL transport`,()=>{
 const route=read(`src/app/proxy/api/${kind}/route.ts`);
 assert.match(route,/executeGraphServerSparql/);
 assert.doesNotMatch(route,/fetchVirtuosoRead/);
 const shared=read('src/lib/server-sparql-endpoint.ts');
 assert.match(shared,/withGraphServerSlot/);
 assert.match(shared,/restrictedRead/);
 assert.match(shared,/withVirtuosoReadDispatcher/);
 assert.match(shared,/buildGraphServerRequestUrl/);
 if(kind==='sparql') assert.match(route,/qleverProbe/);
});
test('SPARQL health probes delegate GET and POST transactions to the shared endpoint transport',()=>{
 const health=read('src/lib/sparql-health-probe.ts');
 assert.match(health,/executeGraphServerSparql/);
 assert.doesNotMatch(health,/restrictedRead\(/);
 const shared=read('src/lib/server-sparql-endpoint.ts');
 assert.match(shared,/method\?: "GET" \| "POST"/);
 assert.match(shared,/input\.queryParameters/);
});
test('FCT timeout is not duplicated in the SPARQL form body',()=>{
 const fct=read('src/app/proxy/api/fct/route.ts');
 const sparql=read('src/app/proxy/api/sparql/route.ts');
 assert.match(fct,/RDF Hydra metadata, not this route, defines endpoint timeout parameters/);
 assert.doesNotMatch(fct,/timeout: String\(timeoutMs\)/);
 assert.match(sparql,/localTimeout: writing/);
});
test('ordinary browser reads have no queue-plus-delivery watchdog',async()=>{
 const source=read('src/lib/client-query-cache.ts');let release,networkSignal,queued;const completeness=[];const m=load(source,{
  './virtuoso-anytime':anytime,
  '@/lib/proxy-transport-observation':{observeProxyFetch:async(_input,init)=>{networkSignal=init.signal;return new Promise(r=>release=r);},stopProxyQueryGeneration(){},resumeProxyQueryGeneration(){}},
  '@/lib/sparql-request-attribution':{requireSparqlAttribution(){}},
  '@/lib/app-lifecycle/query-view-ownership':require('./maestro-view-query-test-shim.cjs'),
    "./query-queue-observation":require("./query-queue-observation-test-loader.cjs"),
    "./app-lifecycle/actor-query-authority":require("./actor-query-authority-test-loader.cjs"), './maestro-language':{maestroLanguageHeader:()=> 'en'},
  './maestro-concurrency':{readMaestroConcurrency:()=>({proxyConnections:1})},
  './maestro-query-execution-clock': { getMaestroOperationClock: () => ({ setPhase() {} }) },
  './client-query-events':{subscribeMaestroQueryEvents:async(_id,_signal,notify)=>{queued=notify;return {close(){}}}},
  './maestro-incomplete-results':{setMaestroIncompleteResults(source,state){completeness.push({source,...state});}},'@/lib/graph-server-compiler-profile-cache':{getCachedGraphServerCompilerProfile:()=>null},'./maestro-query-timeouts':{configuredTimeoutMs:()=>1000,resolveFctRequestTimeout:(_source,body)=>({body})}
 },{crypto:require('node:crypto').webcrypto,AbortSignal:{any:AbortSignal.any,timeout(){throw Error('local read watchdog armed');}}});
 const workspace=require('./maestro-view-query-test-shim.cjs').createMaestroQueryViewCoordinator();
 workspace.start();m.registerMaestroQueryWorkspace('test-workspace',workspace);
 const owner=new AbortController();const promise=m.maestroQueryFetch('/proxy/api/sparql',{method:'POST',body:'SELECT * WHERE {}',signal:owner.signal,headers:{'x-maestro-view-tab':'browse','x-maestro-debug-component':'test-anytime'}});
 for(let i=0;i<12&&!release;i++)await Promise.resolve();assert.ok(release);queued(0,'https://example.org/sparql','light',0,0,0);assert.equal(networkSignal.aborted,false);
 release(new Response(body,{headers:{'X-Maestro-Incomplete':'true'}}));assert.equal(await (await promise).text(),body);
 assert.ok(completeness.some(state=>state.source==='test-anytime'&&state.incomplete===true));
});
test('invalid result documents cannot be turned into successful invented rows',()=>{
 const fct=read('src/app/proxy/api/fct/route.ts'),sparql=read('src/app/proxy/api/sparql/route.ts');
 const parse=load(extracted(fct,'function parseResults(','\nconst VIRTRDF_LABEL')+'\nmodule.exports.parse=parseResults;').parse;
 assert.equal(parse('S1TAT error without rows'),null);assert.equal(parse('{"head":{"vars":["c1"]},"results":{"bindings":[null]}}'),null);assert.equal(parse(body).results.bindings.length,1);
 assert.doesNotMatch(sparql,/parseSparqlResults\(responseText\) \?\? \(incomplete \?/);
 assert.match(fct,/if \(!parsed\) return fctUpstreamFailure\("fct-json", response, text, activeQuery, executionEndpoint/);
  assert.match(fct,/partial \? "No usable result set delivered by graph server" : "Invalid SPARQL Results JSON returned by graph server"/);
  assert.doesNotMatch(fct,/if \(!parsed\) return fctError\(/);
 assert.match(sparql,/if \(!parsed\) return NextResponse.json\(\{ error: "No usable SPARQL result/);
});
test('optional datatype probe failure preserves successful primary rows and forbids caching missing evidence',async()=>{
 const source=read('src/app/proxy/api/fct/route.ts');const code=extracted(source,'    let datatypeEvidence: Array<','    const xml = fctResponseXml({');
 const m=load(`module.exports.run=async()=>{const bindings=${body}.results.bindings;const compiled={datatypeEvidenceQuery:'SELECT * WHERE {}',timeoutMs:1};const countOnly=false,partial=false,hasStatusConstraints=false,isValidate=false,componentRetry=false,evidenceRequestedForView=false,executionEndpoint='urn:source';const request={signal:new AbortController().signal};${code}\nreturn {bindings,datatypeEvidenceUnavailable,datatypeEvidence};};`,{}, {executeSparql:async()=>{throw new Error('mock network loss');},proxyLog(){},describeUpstreamError:e=>String(e)});
 const out=await m.run();assert.equal(out.bindings[0].n.value,'7');assert.equal(out.datatypeEvidenceUnavailable,true);assert.equal(out.datatypeEvidence.length,0);
 assert.match(source,/!datatypeEvidenceUnavailable && !countFreeFallback/);assert.match(read('src/lib/client-query-cache.ts'),/!response.headers.has\("x-maestro-enrichment-unavailable"\)/);
});
test('no component-owned read deadline is reintroduced in common query consumers',()=>{
 for(const path of ['src/canvas/left/filter.tsx','src/lib/app-lifecycle/view-discovery.ts','src/lib/app-lifecycle/query-context.ts','src/lib/app-lifecycle/provider-validation.ts','src/lib/provider-endpoint-recipes.ts','src/canvas/utils/workspace-controller.tsx'])assert.doesNotMatch(read(path),/watchPersonalFacetDeadline|QUERY_OPERATION_WATCHDOG_MS|upstreamDeliveryTimeoutMs/,path);
 assert.match(read('src/canvas/left/filter.tsx'),/signal: controller\.signal/);
});
