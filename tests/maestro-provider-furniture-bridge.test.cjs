const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
function load(file, context) {
  const exports={};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,DOMException,AbortSignal,URL,console,...context});
  return exports;
}
const iri=load('src/lib/rdf-iri.ts',{});
const furniture=load('src/lib/provider-workspace-furniture.ts',{require:n=>{assert.equal(n,'./rdf-iri');return iri;}});
const facetLogEvents=[];
const facetPresentation=load("src/lib/provider-facet-presentation.ts",{require(name){
  assert.equal(name,"./maestro-client-logging");
  return {browserLog:{error:(...args)=>facetLogEvents.push(args)}};
}});
function bridgeFixture(){
  const window={};const requests=[],projectionRequests=[];
  const bridge=load('src/lib/maestro-provider-dom.ts',{window,require(name){
    if(name==='./provider-workspace-furniture')return furniture;
    if(name==='./provider-facet-presentation')return facetPresentation;
    if(name==='@/lib/maestro-provider-query-executor')return {executeProviderDerivedQuery:async(query,signal,scope)=>{requests.push({query,signal,scope});return 'ok';},executeProviderEvidenceQuery:async(query,signal,scope)=>{requests.push({query,signal,scope});return {status:200};}};
    if(name==='./fct-query-api')return {snapshotFctQueryXml:(xml,plane)=>`<clone plane="${plane}"/>`};
    if(name==='@/lib/facet-decoration-contract')return {publishXsltFacetDecorations(){},resetFacetDecorations(){}};
    if(name==='@/canvas/utils/fct-response')return {mergeValuesQueryClone:()=>'<query/>'};
    if(name==='@/lib/client-query-cache')return {cachedFetchFct:async(url,init)=>{projectionRequests.push({url,signal:init.signal});return await new Promise((resolve,reject)=>{const abort=()=>reject(new DOMException('Projection aborted','AbortError'));if(init.signal.aborted)abort();else init.signal.addEventListener('abort',abort,{once:true});});}};
    return {};
  }});
  return {bridge,api:bridge.installMaestroProviderBridge(),requests,projectionRequests};
}
test('actual provider browser bridge requires an approved current mount for Results publication and actions',async()=>{
  const {bridge,api,requests}=bridgeFixture(),urn='urn:maestro:component:view:provider';
  const a=new AbortController(),b=new AbortController();const scope={tab:'view',ribbon:'perspectives:urn:provider'};
  const channel=new furniture.ProviderFurnitureChannel(1);const rows=[{uri:'urn:a',title:'A',score:0},{uri:'urn:b',title:'B',score:1}];
  assert.throws(()=>api.publishResults({complete:true,rows},a.signal),/Inactive/);
  bridge.registerMaestroProviderMount(urn,a.signal,scope);
  assert.throws(()=>api.publishResults({complete:true,rows},a.signal),/no Results furniture/);
  let target='';bridge.registerProviderFurniture(a.signal,channel,id=>{target=id;});
  assert.equal(api.getMountSignal(urn),a.signal);
  api.publishResults({complete:true,rows},a.signal);assert.equal(api.getResultsPage(a.signal).rows[0].score,0);
  api.selectResult('urn:a',a.signal);assert.equal(api.getResultsPage(a.signal).selectedUri,'urn:a');
  api.highlightResult('urn:a',a.signal);assert.equal(api.getResultsPage(a.signal).highlightedUri,'urn:a');
  api.navigateQueryNode('node-a',a.signal);assert.equal(target,'node-a');
  assert.equal(await api.executeQuery({kind:'sparql'},a.signal),'ok');assert.equal(requests[0].scope,scope);
  bridge.registerMaestroProviderMount(urn,b.signal,scope);bridge.registerProviderFurniture(b.signal,channel);
  assert.throws(()=>api.publishResults({complete:true,rows},a.signal),/Inactive/);
  assert.throws(()=>api.executeQuery({},a.signal),/Inactive/);
  assert.throws(()=>api.navigateQueryNode('node-b',a.signal),/Inactive/);
  bridge.unregisterMaestroProviderMount(urn,a.signal);assert.equal(api.getMountSignal(urn),b.signal);
  api.publishResults({complete:true,rows},b.signal);b.abort();assert.throws(()=>api.getResultsPage(b.signal),/Inactive/);
  bridge.unregisterMaestroProviderMount(urn,b.signal);assert.equal(api.getMountSignal(urn),undefined);
});

test('authoring snapshot, vertex actions and evidence transport require exact approved mount',async()=>{
  const {bridge,api,requests}=bridgeFixture(),urn='urn:maestro:component:view:provider';
  const a=new AbortController(),scope={tab:'view',ribbon:'perspectives:urn:provider'},channel=new furniture.ProviderFurnitureChannel(1);
  bridge.registerMaestroProviderMount(urn,a.signal,scope);
  let highlighted='',bound;bridge.registerProviderFurniture(a.signal,channel,()=>{}, {queryXml:'<query/>',hostUrn:urn,highlightNode:id=>{highlighted=id;},bindResource:(...args)=>{bound=args;}});
  assert.equal(api.getWorkspaceContext(a.signal).queryXml,'<query/>');
  api.highlightQueryNode('b',a.signal);assert.equal(highlighted,'b');
  api.bindQueryNodeResource('b','c','urn:r',a.signal);assert.deepEqual(bound,['b','c','urn:r']);
  await api.executeEvidenceQuery({sparql:'SELECT * {}'},a.signal);assert.equal(requests[0].scope,scope);
  a.abort();assert.throws(()=>api.getWorkspaceContext(a.signal),/Inactive/);assert.throws(()=>api.executeEvidenceQuery({},a.signal),/Inactive/);assert.throws(()=>api.bindQueryNodeResource('b','c','urn:r',a.signal),/Inactive/);
});

test('facet presentation updates do not detach Results or execute queries and reject stale mounts',()=>{
 const {bridge,api,requests}=bridgeFixture(),urn='urn:provider',scope={tab:'view',ribbon:'perspectives:urn:provider'};
 const a=new AbortController(),b=new AbortController(),channel=new furniture.ProviderFurnitureChannel(1);
 bridge.registerMaestroProviderMount(urn,a.signal,scope);bridge.registerProviderFurniture(a.signal,channel);
 api.publishResults({complete:true,rows:[{uri:'urn:row',title:'Row',score:1}]},a.signal);
 bridge.updateProviderFacetValues(a.signal,{color:['red']});const updates=[];api.subscribeFacetValues(v=>updates.push(JSON.stringify(v)),a.signal);
 bridge.updateProviderFacetValues(a.signal,{color:['red','red']});bridge.updateProviderFacetValues(a.signal,{color:['blue']});
 assert.deepEqual(updates,['{"color":["red"]}','{"color":["blue"]}']);assert.equal(api.getResultsPage(a.signal).rows[0].uri,'urn:row');assert.equal(requests.length,0);
 bridge.registerMaestroProviderMount(urn,b.signal,scope);assert.throws(()=>bridge.updateProviderFacetValues(a.signal,{}),/Inactive/);
 a.abort();b.abort();assert.throws(()=>api.getFacetValues(b.signal),/Inactive/);
});

test('facet presentation listener failures use Maestro logging and preserve other subscribers',()=>{
  const controller=new AbortController();
  const channel=new facetPresentation.ProviderFacetPresentation(controller.signal);
  const received=[];let calls=0;const error=new Error('test listener failed');
  channel.subscribe(()=>{if(++calls>1)throw error;});
  channel.subscribe(values=>received.push(JSON.stringify(values)));
  const previous=facetLogEvents.length;
  channel.publish({color:['green']});
  assert.deepEqual(received,['{}','{"color":["green"]}']);
  assert.equal(facetLogEvents.length,previous+1);
  assert.equal(facetLogEvents[previous][0],'provider.facet-presentation.listener-failed');
  assert.equal(facetLogEvents[previous][1].error,error);
  controller.abort();
  assert.throws(()=>channel.publish({color:['blue']}),/abort/i);
});

test('provider share navigation is scoped to a registered current mount, including retained callbacks',()=>{
 const {bridge}=bridgeFixture(),urn='urn:maestro:component:view:provider',scope={tab:'view',ribbon:'perspectives:urn:provider'};
 const a=new AbortController(),b=new AbortController();let calls=0;
 assert.throws(()=>bridge.providerShareNavigation(a.signal),/Inactive/);
 bridge.registerMaestroProviderMount(urn,a.signal,scope);
 assert.throws(()=>bridge.providerShareNavigation(a.signal),/unavailable/);
 bridge.registerProviderShareNavigation(a.signal,{queryXml:'<query/>',openShareUrl:url=>{assert.equal(url,'https://maestro.example/?q=x');calls++;return true;}});
 const nav=bridge.providerShareNavigation(a.signal);assert.equal(nav.queryXml,'<query/>');assert.equal(nav.openShareUrl('https://maestro.example/?q=x'),true);
 bridge.registerMaestroProviderMount(urn,b.signal,scope);assert.throws(()=>nav.openShareUrl('https://maestro.example/?q=x'),/Inactive/);assert.equal(calls,1);
 bridge.registerProviderShareNavigation(b.signal,{queryXml:'<query/>',openShareUrl:()=>true});const next=bridge.providerShareNavigation(b.signal);b.abort();assert.throws(()=>next.openShareUrl('x'),/Inactive/);
});

test('Map value projection uses the registered mount lease and composes request cancellation',async()=>{
  const {bridge,api,projectionRequests}=bridgeFixture(),urn='urn:maestro:component:view:provider';
  const scope={tab:'view',ribbon:'perspectives:urn:provider'};
  const unregistered=new AbortController(),mount=new AbortController(),request=new AbortController();
  await assert.rejects(api.projectValues('<query/>',[],[{property:'urn:p',direction:'forward'}],unregistered.signal,request.signal),/Inactive provider mount/);
  bridge.registerMaestroProviderMount(urn,mount.signal,scope);
  const cancelledByRequest=api.projectValues('<query/>',[],[{property:'urn:p',direction:'forward'}],mount.signal,request.signal);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(projectionRequests.length,1);
  assert.notEqual(projectionRequests[0].signal,mount.signal);
  request.abort();
  await assert.rejects(cancelledByRequest,/aborted/i);
  assert.equal(mount.signal.aborted,false);
  assert.equal(await api.executeQuery({kind:'sparql'},mount.signal),'ok');
  const cancelledByMount=api.projectValues('<query/>',[],[{property:'urn:p',direction:'forward'}],mount.signal,new AbortController().signal);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(projectionRequests.length,2);
  mount.abort();
  await assert.rejects(cancelledByMount,/aborted/i);
});

test('provider scripts can create a detached FCT clone only inside the active mount',async()=>{
  const {bridge,api}=bridgeFixture(),urn='urn:maestro:component:view:provider';
  const mount=new AbortController(),scope={tab:'view',ribbon:'perspectives:urn:provider'};
  assert.throws(()=>api.cloneQuery('<query/>',mount.signal),/Inactive/);
  bridge.registerMaestroProviderMount(urn,mount.signal,scope);
  assert.equal(api.cloneQuery('<query/>',mount.signal),'<clone plane="data"/>');
  assert.equal(api.cloneQuery('<query/>',mount.signal,'exact'),'<clone plane="exact"/>');
  mount.abort();
  assert.throws(()=>api.cloneQuery('<query/>',mount.signal),/Inactive/);
});
