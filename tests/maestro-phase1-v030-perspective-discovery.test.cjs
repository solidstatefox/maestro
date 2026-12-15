const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
let ts;
try {ts = require('typescript');} catch {try {ts = require('/opt/nvm/versions/node/v22.16.0/lib/node_modules/typescript');} catch {ts = null;}}
const source = filename => fs.readFileSync(path.join(root,filename),'utf8');
const provider = 'gttp://ggg.maestro.ecosys/shacl/provider/entrypoint';
const template = 'gttp://ggg.maestro.ecosys/shacl/view#EntryPointCards';
const klass = 'https://schema.org/EntryPoint';
function loadDiscovery(decisions, captured, fixtureRows, probeProviderPopulation, returnExports = false) {
  if (!ts) throw new Error('TypeScript compiler not available');
  const transpiled = ts.transpileModule(source('src/lib/personal-sparql-reads.ts'), {
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const module = {exports:{}};
  const row = {provider:{value:provider},matchedClass:{value:klass},template:{value:template},stylesheet:{value:'<xsl:stylesheet version="1.0"/>'},label:{value:'Graph Servers'}};
  const context = {
    module,exports:module.exports,AbortSignal,
    // Test guard: provider discovery must use the instrumented proxy transport,
    // not a direct browser fetch that would bypass queue/clock attribution.
    fetch:async()=>{throw Error('discovery bypassed maestroQueryFetch');},
    require(name){
      if(name==='./provider-workspace-furniture') {const out={};vm.runInNewContext(ts.transpileModule(source('src/lib/provider-workspace-furniture.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:out,DOMException,require(name){if(name!=="./rdf-iri")throw Error(name);const rdf={};vm.runInNewContext(ts.transpileModule(source("src/lib/rdf-iri.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:rdf,URL});return rdf;}});return out;}
      if(name==='./builtin-analyses') {const out={};vm.runInNewContext(ts.transpileModule(source('src/lib/builtin-analyses.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:out});return out;}
      if(name==='@/lib/ribbon-discovery-limits') return {ribbonDiscoveryLimit:(_key,value)=>value,RIBBON_DISCOVERY_DEFAULTS:{perspectives:1000,analysis:50},readRibbonDiscoveryLimits:()=>({perspectives:1000,analysis:50})};
      if(name==='@/lib/constants/graphs') return { GRAPH:{SHACL_POLICIES:'shacl-policies',STATUS:'status',POLICY_APPROVALS:'policy-approvals',APPBAR:'appbar'}, resolveGraph:(key,base)=>base+'/'+({ 'shacl-policies':'shacl/policies',status:'status','policy-approvals':'status',appbar:'appbar'}[key]||key) };
      if(name==='@/lib/client-personal-request') return {personalAuthenticatedFetch:async(session,url,args,transport)=>{assert.equal(JSON.parse(args.body).personalRead,true);return transport(url,args);}};
      if(name==='@/lib/personal-endpoints') return {personalWriteEndpoint:()=> 'https://personal.example/sparql-auth'};
      if(name==='@/lib/client-query-cache') return {maestroQueryFetch: async (url,args)=>{
        assert.equal(url,'/proxy/api/sparql');
        assert.equal(args.method,'POST');
        assert.equal(args.headers['Content-Type'],'application/json');
        assert.equal(args.headers['X-Maestro-Debug-Source'],'urn:maestro:component:view-discover');
        const body=JSON.parse(args.body);
        captured.push(body.query);
        return {ok:true,status:200,headers:{get:()=> 'application/sparql-results+json'},text:async()=>JSON.stringify({results:{bindings:fixtureRows ?? [row]}})};
      }};
      if(name==='@/lib/proxy-debug') return {proxyDebugHeaders:(source,component)=>({
        'X-Maestro-Debug-Source':source,'X-Maestro-Debug-Component':component,
      })};
      if(name==='@/lib/personal-auth') return {loadPersonalAuthSession:async()=>({graphPrefix:'https://personal.example/u',graphStore:'https://personal.example/sparql'}),graphForPrefix:x=>x};
      if(name==='@/lib/client-policy-approvals') return {readClientPolicyApprovals:async uris=>typeof decisions === "function" ? decisions(uris) : uris.map(uri=>({uri,status:typeof decisions === "string" ? decisions : decisions[uri]}))};
      if(name==='@/lib/provider-population-probe' && probeProviderPopulation) return {probeProviderPopulation};
      if(name==='@/lib/upstream-error') return {describeUpstreamError: error => String(error?.message ?? error), sanitizeUpstreamDiagnostic: text => String(text)};
      throw new Error('unexpected require: '+name);
    },
  };
  vm.runInNewContext(transpiled,context,{filename:'personal-sparql-reads.ts'});
  return returnExports ? module.exports : module.exports.discoverViews;
}
test('Graph Servers can match population classes, not merely explicit FCT class constraints', {skip:!ts}, async()=>{
  const queries=[];
  const views=await loadDiscovery('Approved',queries)([klass]);
  assert.equal(views.length,1);
  assert.equal(views[0].uri,provider);
  assert.equal(views[0].matchedClass,klass);
  assert.equal(queries.length,1);
  assert.match(queries[0],/OPTIONAL \{ \?shapeUri sh:class \?matchedClass \}/);
  assert.match(queries[0],/OPTIONAL \{ \?shapeUri sh:targetClass \?targetClass \}/);
  assert.doesNotMatch(queries[0],/\?policy mui:status mui:Approved/);
  assert.doesNotMatch(queries[0],/\?curator mui:status/);
});
test('Only effectively Approved providers enter the View ribbon', {skip:!ts}, async()=>{
  const views=await loadDiscovery('Pending',[])([klass]);
  assert.equal(views.length,0);
});
test('Contextual SHACL targets also work without explicit classes', {skip:!ts}, async()=>{
  const queries=[];
  const views=await loadDiscovery('Approved',queries)([],undefined,[provider]);
  assert.equal(views.length,1);
  assert.match(queries[0],/\?provider a mui:Provider ; mui:widget \?template ; mui:accepts \?shapeUri/);
  assert.doesNotMatch(queries[0],/VALUES \?matchedClass/);
});
test('RDF Graph Servers widget is a Perspective and remains a CardGrid',()=>{
  const ttl=source('graph/maestro-widget-providers.ttl');
  assert.match(ttl,/<gttp:\/\/ggg\.maestro\.ecosys\/shacl\/view#EntryPointCards> a mui:CardGridWidget, mui:PerspectiveWidget/);
});
test('View discovery uses current FCT Categories evidence and scoped XState result, not a React copy',()=>{
  const w=source('src/canvas/utils/workspace-controller.tsx');
  assert.match(w,/const categoryFacetScopeKey = JSON\.stringify\(\[classFacetQueryXml, queryGraphServer, queryRefreshRevision, retryCategories\]\)/);
  assert.match(w,/const facetScopeKey = categoryFacetScopeKey;/);
  assert.match(w,/setClassFacetsResultKey\(facetScopeKey\)/);
  assert.match(w,/classFacetsResultKey === categoryFacetScopeKey/);
  assert.match(w,/classFacets\.filter\(item => Number\(item\.count\) > 0\)/);
  assert.match(w,/viewDiscoverySnapshot\.context\.key === viewDiscoveryScope/);
  assert.doesNotMatch(w,/setDiscoveredViews\(/);
  assert.doesNotMatch(w,/viewPanel === "perspectives" && !queryContextReady\)/);
});
test('Cross-library Base Tooltip + Radix Dropdown triggers do not nest native button hosts',()=>{
  const sources=['src/canvas/utils/workspace-controller.tsx','src/canvas/top/appbar-pane.tsx',
    'src/canvas/top/breadcrumb-renderers.tsx','src/components/ui/left-widget-button-tray.tsx'];
  for (const file of sources) assert.doesNotMatch(source(file), /TooltipTrigger render=\{<DropdownMenuTrigger asChild>/,
    file+' retains a two-library nested-trigger composition');
});

test('Seeded Bookmarks, Kanban and EU Data Explorer keep independent approved widget identities', {skip:!ts}, async()=>{
  const b='gttp://ggg.maestro.ecosys/shacl/provider/bookmarks-perspective';
  const k='gttp://ggg.maestro.ui/provider/kanban';
  const e='gttp://ggg.maestro.ecosys/eu-data/provider';
  const bc='http://www.w3.org/2002/01/bookmark#Bookmark', ec='http://data.europa.eu/s66#Project';
  const row=(uri,label,template,stylesheet,matchedClass)=>Object.fromEntries(Object.entries({provider:uri,label,template,stylesheet,matchedClass}).map(([name,value])=>[name,{value}]));
  const widget=(file,marker)=>{
    const candidates=[...source(file).matchAll(/"""([\s\S]*?)"""/g)].map(match=>match[1]);
    const result=candidates.find(text=>text.includes(marker)&&text.includes('xsl:stylesheet'));
    assert.ok(result,file+' contains '+marker);return result;
  };
  const br=row(b,'Bookmarks','gttp://ggg.maestro.ecosys/shacl/template#BookmarksPerspective',widget('graph/maestro-personal-perspectives.ttl','data-view-title="Bookmarks"'),bc);
  const kr=row(k,'Kanban','gttp://ggg.maestro.ecosys/shacl/template#KanbanPerspective',widget('graph/kanban/provider.ttl','data-view-title="Kanban"'),'');
  const er=row(e,'EU Data Explorer','gttp://ggg.maestro.ecosys/eu-data/widget#Perspective',widget('graph/eu-data/provider.ttl','data-view-title="EU Data Explorer"'),ec);
  const duplicate={...er,provider:{value:e+'/duplicate'},label:{value:'Other label'}};
  const unrelated=row(provider,'Graph Servers',template,'<xsl:stylesheet/>',klass);
  const decisions={[b]:'Approved',[k]:'Approved',[e]:'Approved',[e+'/duplicate']:'Approved',[provider]:'Approved'};
  const fixture=[br,kr,er,duplicate,unrelated,br];
  const bookmarkViews=await loadDiscovery(decisions,[],fixture)([bc],undefined,[k]);
  assert.equal(Array.from(bookmarkViews,v=>v.uri).join(','),[b,k].join(','));
  assert.match(bookmarkViews[0].stylesheet,/data-view-title="Bookmarks"/);
  assert.doesNotMatch(bookmarkViews[0].stylesheet,/data-kanban-column/);
  const euViews=await loadDiscovery(decisions,[],fixture)([ec],undefined,[k]);
  assert.equal(Array.from(euViews,v=>v.uri).join(','),[k,e].join(','));
  const noApproval=await loadDiscovery({...decisions,[k]:'Pending'},[],fixture)([bc],undefined,[k]);
  assert.equal(Array.from(noApproval,v=>v.uri).join(','),b);
});

test('Generic Perspective results are keyed to exact provider and query; personal collections cannot receive Kanban HTML',()=>{
  const w=source('src/canvas/utils/workspace-controller.tsx'), page=source('src/canvas/tab/view/page.tsx'), ribbon=source('src/canvas/tab/view/ribbon.tsx');
  assert.match(w,/!personalPerspectiveFromUri\(selectedView\.uri\)/);
  assert.match(w,/selectProviderCatalog\(viewRenderSnapshot, genericPerspectiveActive \? viewRenderInputKey : ""\)/);
  assert.match(w,/viewRenderController\.execute\(viewRenderInputKey, intent => queryViewController\.execute\(foregroundOwner, async signal =>/);
  assert.match(page,/personalKind && !viewProvider[\s\S]*?<PersonalPerspectives key=\{`\$\{selectedViewUri\}:\$\{workspace\.foregroundGeneration\}`\}/);
  assert.match(ribbon,/const title = view\.label/);
  assert.match(w,/viewDiscoveryController\.cancel\(\)/);
  assert.doesNotMatch(w,/setViewDiscoveryLoading\(/);
});

const dcatQuery = `<?xml version="1.0" encoding="UTF-8"?>
<query xmlns="http://openlinksw.com/services/facets/1.0" addr="@https://data.europa.eu/sparql" src="urn:maestro:providers:perspectives" id="a" ctr="382" uctr="a" rctr="q" classTree="true">
  <property iri="http://purl.org/dc/terms/conformsTo" rid="o" id="aj"><value datatype="uri" id="ak">https://www.w3.org/TR/sparql11-protocol/</value></property>
  <property iri="http://www.w3.org/ns/dcat#servesDataset" rid="p" group="true" id="al"/>
  <view type="list" limit="100" offset="0" id="ai"/>
</query>`;
test('DCAT class evidence admits Graph Servers, but an approved runtime needs positive focus evidence', {skip:!ts}, async()=>{
  const dcat='http://www.w3.org/ns/dcat#DataService', map='gttp://ggg.maestro.ui/provider/map';
  const row=fields=>Object.fromEntries(Object.entries(fields).map(([k,value])=>[k,{value}]));
  const recipes=[...source('graph/maestro-widget-providers.ttl').matchAll(/rdf:value """(PREFIX dcat:[\s\S]*?)"""/g)].map(m=>m[1]);
  assert.equal(recipes.length,2);
  const graphRows=recipes.map(endpointDiscoveryQuery=>row({provider,template,matchedClass:dcat,label:'Graph Servers',stylesheet:'<xsl:stylesheet/>',endpointDiscoveryQuery}));
  const mapRow=row({provider:map,template:'urn:map-template',label:'Map',stylesheet:'<xsl:stylesheet id="map"/>',shapeUri:'urn:map-shape',runtimePredicate:'urn:geo-predicate',queryStylesheet:'map-query',resultStylesheet:'map-result'});
  const queries=[], calls=[];
  const probe=async(...args)=>{calls.push(args); return false;};
  const views=await loadDiscovery('Approved',queries,[...graphRows,...graphRows,mapRow],probe)([dcat],undefined,[],dcatQuery);
  assert.deepEqual(Array.from(views,v=>v.uri),[provider]);
  assert.deepEqual(Array.from(views[0].endpointDiscoveryQueries),recipes);
  assert.match(queries[0], /OPTIONAL \{ \?shapeUri mui:endpointDiscoveryQuery/);
  assert.deepEqual(calls[0].slice(0,4),[dcatQuery,'urn:map-shape','map-query',map]);
  const withGeo=await loadDiscovery('Approved',[],[...graphRows,mapRow],async()=>true)([dcat],undefined,[],dcatQuery);
  assert.deepEqual(Array.from(withGeo,v=>v.uri),[provider,map]);
  const pending=await loadDiscovery({[provider]:'Approved',[map]:'Pending'},[],[...graphRows,mapRow],async()=>{throw Error('Unapproved runtime executed');})([dcat],undefined,[],dcatQuery);
  assert.deepEqual(Array.from(pending,v=>v.uri),[provider]);
  const noContext=await loadDiscovery('Approved',[],[mapRow],async()=>{throw Error('No FCT scope');})([],undefined,[]);
  assert.equal(noContext.length,0);
});

test('a completed negative revalidation cannot retain a formerly selected runtime',()=>{
  const w=source('src/canvas/utils/workspace-controller.tsx');
  assert.match(w,/selectEligiblePerspectives\(viewActorSnapshot,perspectiveScope\)/);
  assert.match(w,/discoverCurrentHistoryQueryProviders\(currentHistoryQueryId,queryXml,signal,operationClockId,policyApprovalRevision\)/);\n  assert.match(w,/discoverViews\(classes,signal,contextual\.queryProviders/);
});


test('Code Block and ribbon use byte-identical discovery SELECTs and the personal graph address', async () => {
  const captured = [];
  const api = loadDiscovery('Approved', captured, undefined, undefined, true);
  const target = api.personalDiscoveryTarget({graphPrefix:'https://personal.example/u',graphStore:'https://personal.example/sparql'});
  assert.equal(target.addr,'https://personal.example/u/shacl/policies@https://personal.example/sparql-auth');
  await api.discoverViews([klass]);
  assert.equal(captured[0], api.buildViewDiscoverySparql(target.graphs));
  await api.discoverAnalyses([klass], undefined, [provider]);
  const analysis = api.buildAnalysisDiscoverySparql(target.graphs, [klass], [provider]);
  assert.equal(captured[1], analysis);
  assert.ok(analysis.includes(`<${klass}>`));
  assert.ok(analysis.includes(`?uri IN (<${provider}>)`));
  assert.ok(!api.buildAnalysisDiscoverySparql(target.graphs, [klass]).includes(`?uri IN (<${provider}>)`));
});

 test('configured ribbon limits are dispatched verbatim; capped responses cannot certify eligibility',async()=>{
  const captured=[];const api=loadDiscovery('Approved',captured,undefined,undefined,true);
  const target=api.personalDiscoveryTarget({graphPrefix:'https://personal.example/u',graphStore:'https://personal.example/sparql'});
  await api.discoverViews([klass],undefined,[],undefined,250);
  assert.equal(captured[0],api.buildViewDiscoverySparql(target.graphs,250));
  assert.match(captured[0],/LIMIT 250$/);
  await api.discoverAnalyses([klass],undefined,[],100);
  assert.equal(captured[1],api.buildAnalysisDiscoverySparql(target.graphs,[klass],[],100));
  assert.match(captured[1],/LIMIT 100$/);
  const capped=loadDiscovery("Approved",[],Array.from({length:25},()=>({})),undefined,true);
  await assert.rejects(capped.discoverViews([klass],undefined,[],undefined,25),/bounded result size/);
  await assert.rejects(capped.discoverAnalyses([klass],undefined,[],25),/Sheet LIMIT/);
});

 test('Analysis approval failure is isolated to the failed batch', async()=>{
 const rows=Array.from({length:21},(_,i)=>({uri:{value:`urn:analysis:${i}`},label:{value:`Provider ${i}`},icon:{value:'chart-radar'},stylesheet:{value:'<xsl:stylesheet/>'}}));
 const api=loadDiscovery(uris=>{if(uris.includes('urn:analysis:0')) throw Error('approval unavailable');return uris.map(uri=>({uri,status:'Approved'}));},[],rows,undefined,true);
 const result=await api.discoverAnalyses([klass]);
 assert.equal(result.items.length,1); assert.equal(result.items[0].uri,'urn:analysis:20'); assert.equal(result.warnings.length,1);
 });


test('Only approved eligible widgets can request complete three-pane furniture', async()=>{
  const ns='gttp://ggg.maestro.ecosys/ns/ui#';
  const row=(fields)=>Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,{value}]));
  const ordinary=row({provider:'urn:ordinary',template:'urn:ordinary-widget',matchedClass:klass,stylesheet:'<xsl:stylesheet id="ordinary"/>'});
  const three=row({provider:'urn:three',template:'urn:three-widget',matchedClass:klass,stylesheet:'<xsl:stylesheet id="three"/>',workspaceLayout:ns+'ThreePaneLayout',centerPane:ns+'ResultsPane',rightPane:ns+'ProviderPane'});
  const incomplete=row({provider:'urn:invalid',template:'urn:invalid-widget',matchedClass:klass,stylesheet:'<xsl:stylesheet id="bad"/>',workspaceLayout:ns+'ThreePaneLayout'});
  const queries=[];
  const approved=await loadDiscovery('Approved',queries,[ordinary,three,incomplete])([klass]);
  assert.equal(approved.length,2);
  assert.equal(approved.find(item=>item.uri==='urn:three').furniture,'results-and-provider');
  assert.equal(approved.find(item=>item.uri==='urn:ordinary').furniture,undefined);
  assert.match(queries[0],/OPTIONAL \{ \?template mui:workspaceLayout \?workspaceLayout \}/);
  const denied=await loadDiscovery({'urn:ordinary':'Approved','urn:three':'Pending'},[],[ordinary,three])([klass]);
  assert.equal(denied.length,1);
  assert.equal(denied[0].uri,'urn:ordinary');
  const conflict={...three,rightPane:{value:ns+'RecordPane'}};
  const conflicting=await loadDiscovery('Approved',[],[three,conflict,ordinary])([klass]);
  assert.equal(conflicting.length,1);
  assert.equal(conflicting[0].uri,'urn:ordinary');
  assert.equal((await loadDiscovery('Approved',[],[three])(['urn:other'])).length,0);
});

// Exercise discovery and the actual renderer predicates using the same
// provider declaration delivered in the personal seed graph. No mock approval
// is permitted to bypass the real discovery filtering.
test('Graph Manager declares approved full-content execution without furniture or query templates',async()=>{
  const rdf=source('graph/graph-manager/provider.ttl'), ns='gttp://ggg.maestro.ecosys/ns/ui#';
  const uri='gttp://ggg.maestro.ui/provider/graph-manager';
  const widget=rdf.match(/mui:widget <([^>]+)>/)[1];
  const stylesheet=rdf.match(/mui:templateContent """([\s\S]+?)"""/)[1];
  assert.match(rdf,/mui:icon "folder-tree"/);
  assert.doesNotMatch(rdf,/mui:(?:workspaceLayout|queryTemplate|resultTemplate)\b/);
  const capability=rdf.match(/mui:perspectiveExecution mui:(\w+)/)[1];
  const row=Object.fromEntries(Object.entries({provider:uri,template:widget,stylesheet,matchedClass:klass,icon:'folder-tree',execution:ns+capability}).map(([k,v])=>[k,{value:v,type:k==='execution'?'uri':undefined}]));
  const queries=[];
  const approved=await loadDiscovery('Approved',queries,[row])([klass]);
  assert.equal(approved.length,1);assert.equal(approved[0].execution,'provider-host');assert.equal(approved[0].furniture,undefined);assert.equal(approved[0].queryStylesheet,'');
  assert.match(queries[0],/OPTIONAL \{ \?template mui:perspectiveExecution \?execution \}/);
  assert.equal((await loadDiscovery('Pending',[],[row])([klass])).length,0);
  assert.equal((await loadDiscovery('Approved',[],[row])(['urn:unmatched'])).length,0);
  for(const invalid of [{value:ns+'Unsupported',type:'uri'},{value:ns+capability,type:'literal'}])assert.equal((await loadDiscovery('Approved',[],[{...row,execution:invalid}])([klass])).length,0);
  const {execution,...without}=row;
  assert.equal((await loadDiscovery('Approved',[],[row,without])([klass])).length,0);
  const ordinary=(await loadDiscovery('Approved',[],[without])([klass]))[0];
  // Execute the shared routing helper and the exact predicates used by the
  // React view and XState-owned plain XSLT rendering path.
  const exports={};vm.runInNewContext(ts.transpileModule(source('src/lib/provider-workspace-furniture.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:()=>({})});
  const usesPerspectiveProviderHost=exports.usesPerspectiveProviderHost;
  const controller=source('src/canvas/utils/workspace-controller.tsx'),page=source('src/canvas/tab/view/page.tsx');
  const generic=controller.match(/const genericPerspectiveActive = ([\s\S]*?);/)[1];
  const runtime=page.match(/const providerSelected = ([\s\S]*?);/)[1];
  function routes(selectedView,ready=true){const ctx={selectedView,selectedRdfProvider:selectedView,selectedViewUri:selectedView?.uri,personalPerspectiveFromUri:()=>null,foregroundCapabilities:{perspective:ready},workspace:{viewPanel:'perspectives'},usesPerspectiveProviderHost};return [vm.runInNewContext(generic,ctx),vm.runInNewContext(runtime,ctx)];}
  assert.deepEqual(routes(approved[0]),[false,true]);assert.deepEqual(routes(ordinary),[true,false]);assert.deepEqual(routes(undefined),[false,false]);
  assert.deepEqual(routes({...ordinary,queryStylesheet:'q',resultStylesheet:'r'}),[false,true]);
  assert.deepEqual(routes({...ordinary,furniture:'results-and-provider'}),[false,false]);
  assert.match(page,/foregroundCapabilities\.perspective \? <PerspectiveProviderRuntime/);
  assert.match(source('src/canvas/tab/view/perspective-provider-runtime.tsx'),/<MaestroProviderHost/);
  const host=source('src/components/ui/maestro-provider-host.tsx');assert.match(host,/if \(!approved \|\| !foregroundReady \|\| !foregroundCoordinator\) return;/);assert.match(host,/foregroundCoordinator\.execute\(scope,/);
  assert.match(host,/if \(current\(\)\) mountMaestroProviderHtml/);
  // Exercise the unchanged real stylesheet guard with an XML validator and
  // Saxon transform double. No XSLT engine or DOM execution is simulated as a
  // real browser test.
  const saxon={};let transforms=0;vm.runInNewContext(ts.transpileModule(source('src/lib/maestro-browser-xslt.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:saxon,performance,DOMException,window:{SaxonJS:{XPath:{evaluate:()=>{transforms++;return '<section/>';}}}},require:name=>name==='fast-xml-parser'?{XMLValidator:{validate:()=>true}}:{reportRecordPerformance(){}}});
  await assert.rejects(saxon.transformWithMaestroSaxon(stylesheet,'<query/>'),/External resource access and extensions/);assert.equal(transforms,0);
  assert.equal(await saxon.transformWithMaestroSaxon(stylesheet,'<query/>',{providerExecutableMarkup:true}),'<section/>');assert.equal(transforms,1);
  await assert.rejects(saxon.transformWithMaestroSaxon(stylesheet.replace('<section','<xsl:include href="https://example.org/a"/><section'),'<query/>',{providerExecutableMarkup:true}),/External resource access and extensions/);assert.equal(transforms,1);
});

test('discovery returns all declared class alternatives even when only one matches population', {skip:!ts}, async()=>{
 const types=[klass,'http://www.w3.org/ns/dcat#DataService','http://www.w3.org/ns/dcat#Distribution','http://www.w3.org/ns/sparql-service-description#Service'];
 const rows=types.map(matchedClass=>Object.fromEntries(Object.entries({provider,template,matchedClass,stylesheet:'<xsl:stylesheet/>',label:'Graph Servers'}).map(([k,value])=>[k,{value,type:k==='matchedClass'?'uri':'literal'}])));
 const views=await loadDiscovery('Approved',[],rows)([types[3]]);
 assert.equal(views.length,1);assert.deepEqual(Array.from(views[0].acceptedClasses),types.sort());
});


test('AppBar discovery lifecycle fields are exposed through the narrow controller-derived workspace contract', () => {
  const interfaces = source('src/canvas/controllers/workspace-interfaces.ts');
  const direct = interfaces.match(/export type AppBarDirectWorkspace = Pick<WorkspaceController,([\s\S]*?)>;/)?.[1];
  assert.ok(direct, 'AppBarDirectWorkspace must remain a controller-derived Pick');
  assert.match(interfaces, /export type AppBarWorkspace = AppBarDirectWorkspace & SettingsPaneWorkspace;/);
  const controller = source('src/canvas/utils/workspace-controller.tsx');
  const appbar = source('src/canvas/top/appbar-pane.tsx');
  for (const key of ['viewDiscoveryWaiting', 'viewDiscoveryStage']) {
    assert.ok(direct.includes(`"${key}"`), `${key} is missing from AppBarDirectWorkspace`);
    assert.ok(controller.includes(`const ${key} =`), `${key} must be derived by the workspace controller`);
    assert.ok(controller.includes(`    ${key},`), `${key} must be returned by the workspace controller`);
    assert.ok(appbar.includes(`    ${key},`), `${key} must be available to AppBarSection`);
  }
});
