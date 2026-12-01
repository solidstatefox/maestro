const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const authority=require('./actor-query-authority-test-loader.cjs');
function load(path,imports={},globals={}) {
  const holder={exports:{}};
  const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(js,{module:holder,exports:holder.exports,require:id=>{assert.ok(id in imports,id);return imports[id]},AbortController,AbortSignal,DOMException,Headers,crypto:require('node:crypto').webcrypto,...globals});
  return holder.exports;
}
const names=load('src/lib/constants/query-component-names.ts');
const debug=load('src/lib/proxy-debug.ts',{'@/lib/maestro-client-logging':{}});
const observe=(subscribe=async()=>({streamId:'stream',close(){}}))=>load('src/lib/initialization-query-observation.ts',{'./app-lifecycle/actor-query-authority':authority,'./client-query-events':{subscribeMaestroQueryEvents:subscribe}});
const run=(fn,signal=new AbortController().signal)=>authority.runActorQuery('personal-initialization',signal,fn);
test('friendly names resolve all initialization labels and actual compact debug IDs',()=>{
 const expected={'GraphSeed:CheckDigests':'Check graph seed digests','GraphSeed:ReadDefinitions':'Read graph seed definitions','GraphSeed:Synchronize':'Synchronize graph seed definitions','GraphSeed:VerifyDefinitions':'Verify graph seed definitions','GraphSeed:VerifyDigests':'Verify graph seed digests','DigestConnect:Challenge':'Authentication challenge','DigestConnect:SeedDigests':'Authenticate and check seed digests','AuthBootstrap':'Authentication bootstrap','client-kinds:loadMaestroKinds':'Initialize Kinds','urn:maestro:component:graph-servers':'Personal graph directory','FacetLoader:properties':'Configure: Properties','FacetLoader:classes-sample-fallback':'Categories (sample fallback)','RecordDescription':'Record description','ResultsSearch:xy274q':'Results','BreadcrumbMenu:bb:count':'Breadcrumb alternatives count'};
 for(const [id,label] of Object.entries(expected)){assert.equal(names.friendlyQueryComponentName(id),label,id);if(!id.startsWith('urn:')&&id.length<=44)assert.equal(names.friendlyQueryComponentName(debug.proxyDebugHeaders('test',id)['X-Maestro-Debug-Component']),label,id);}
 assert.equal(names.friendlyQueryComponentName('NewFutureComponent'),'New Future Component');
 assert.equal(names.friendlyQueryComponentName('urn:maestro:component:facet:property:b9'),'Property facet');
});
test('only live initialization invocation creates a row; no debug label or header grants authority',async()=>{
 const o=observe();assert.equal(o.beginInitializationObservation(new AbortController().signal,'GraphSeed:CheckDigests','preparing'),undefined);
 const controller=new AbortController();const snapshots=[];const off=o.subscribeInitializationQueries(()=>snapshots.push(o.initializationQuerySnapshot()));
 await assert.rejects(run(async signal=>{const row=o.beginInitializationObservation(signal,'GraphSeed:CheckDigests','digest-lock');assert.equal(o.initializationQuerySnapshot()[0].stage,'digest-lock');controller.abort();assert.equal(o.initializationQuerySnapshot().length,0);row.update('dispatched',0);row.close();assert.equal(o.initializationQuerySnapshot().length,0);},controller.signal),{name:'AbortError'});off();assert.equal(snapshots.length,2);
});
test('actual shared telemetry reports proxy queue positions, dispatch, and cleans up',async()=>{
 let position,dispatch,closed=0;const o=observe(async(id,scope,signal,onPosition,componentScope,onDispatch)=>{assert.equal(scope,null);assert.equal(componentScope,null);position=onPosition;dispatch=onDispatch;return {streamId:'stream',close(){closed++}};});
 await run(async signal=>{const row=o.beginInitializationObservation(signal,'GraphSeed:ReadDefinitions','digest-lock');const original={method:'POST',headers:{'x-maestro-query-priority':'initialization','x-maestro-debug-component':'GraphSeed:ReadDefinitions'},signal,body:'exact payload'};
 const response=await o.fetchObservedInitialization('/proxy/api/sparql',original,async(url,init)=>{assert.equal(init.body,original.body);assert.equal(init.signal,signal);assert.equal(init.headers.get('x-maestro-query-priority'),'initialization');assert.equal(init.headers.get('x-maestro-telemetry-stream-id'),'stream');assert.equal(o.initializationQuerySnapshot()[0].stage,'sent');position(4);assert.equal(o.initializationQuerySnapshot()[0].queueIndex,4);position(2);assert.equal(o.initializationQuerySnapshot()[0].queueIndex,2);dispatch();assert.equal(o.initializationQuerySnapshot()[0].stage,'dispatched');return new Response('ok');},row);assert.equal(await response.text(),'ok');row.close();position(3);assert.equal(o.initializationQuerySnapshot().length,0);});assert.equal(closed,1);
});
test('telemetry failure does not block or replay SPARQL and repeated failures are cooled down',async()=>{
 let attempts=0,calls=0;const o=observe(async()=>{attempts++;throw Error('no telemetry')});await run(async signal=>{for(let i=0;i<2;i++){const row=o.beginInitializationObservation(signal,'GraphSeed:Synchronize','preparing');await o.fetchObservedInitialization('/proxy/api/sparql',{signal},async()=>{calls++;assert.equal(o.initializationQuerySnapshot()[0].stage,'sent');return new Response('ok')},row);row.close();}});assert.equal(calls,2);assert.equal(attempts,1);assert.equal(o.initializationQuerySnapshot().length,0);
});
test('direct Digest observations use the request deadline and disappear after failure or cancellation',async()=>{
 const o=observe();await run(async signal=>{const request=new AbortController();const derived=AbortSignal.any([signal,request.signal]);await assert.rejects(o.observeDirectInitializationFetch(signal,'/proxy/api/sparql',{signal:derived,headers:{'x-maestro-debug-component':'DigestConnect:Challenge'}},async()=>{assert.equal(o.initializationQuerySnapshot()[0].component,'DigestConnect:Challenge');request.abort();assert.equal(o.initializationQuerySnapshot().length,0);throw Error('failed');}),/failed/);});assert.equal(o.initializationQuerySnapshot().length,0);
});
test('tooltip maps both sources and does not expand foreground scheduler admission or cancellation',()=>{
 const app=fs.readFileSync('src/canvas/top/appbar-pane.tsx','utf8');assert.match(app,/showCancel \|\| initializationQueries.length/);assert.match(app,/friendlyQueryComponentName\(query.component\)/);assert.match(app,/friendlyQueryComponentName\(query.label\)/);assert.match(app,/cancelIndividualMaestroQuery\(query.id\)/);
 const queue=fs.readFileSync('src/lib/client-query-cache.ts','utf8');assert.match(queue,/query.viewOwnerKey === "personal:session"/);assert.match(queue,/workspace.ownsPendingKey\(query.viewOwnerKey\)/);
});
