const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
function load(file, context) {
  const exports={};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,DOMException,URL,console,...context});
  return exports;
}
const iri=load('src/lib/rdf-iri.ts',{});
const furniture=load('src/lib/provider-workspace-furniture.ts',{require:n=>{assert.equal(n,'./rdf-iri');return iri;}});
function bridgeFixture(){
  const window={};const requests=[];
  const bridge=load('src/lib/maestro-provider-dom.ts',{window,require(name){
    if(name==='./provider-workspace-furniture')return furniture;
    if(name==='@/lib/maestro-provider-query-executor')return {executeProviderDerivedQuery:async(query,signal,scope)=>{requests.push({query,signal,scope});return 'ok';},executeProviderEvidenceQuery:async(query,signal,scope)=>{requests.push({query,signal,scope});return {status:200};}};
    if(name==='@/lib/facet-decoration-contract')return {publishXsltFacetDecorations(){},resetFacetDecorations(){}};
    return {};
  }});
  return {bridge,api:bridge.installMaestroProviderBridge(),requests};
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
