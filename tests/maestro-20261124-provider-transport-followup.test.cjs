const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
const accepted=['https://schema.org/EntryPoint','http://www.w3.org/ns/dcat#DataService','http://www.w3.org/ns/dcat#Distribution','http://www.w3.org/ns/sparql-service-description#Service'];
function load(p, deps={}) {
 const module={exports:{}};
 const compiled=ts.transpileModule(read(p),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('module','exports','require',compiled)(module,module.exports,id=>{if(id in deps)return deps[id];throw Error('Unexpected dependency '+id);});
 return module.exports;
}
test('proxy failures and upstream HTTP evidence are independent; cancellation is not an outage',async()=>{
 const m=load('src/lib/proxy-transport-observation.ts');
 await assert.rejects(m.observeProxyFetch('/proxy/api/fct',{},async()=>{throw new TypeError('Failed to fetch');}),/Maestro proxy unavailable/);
 assert.equal(m.lastProxyTransportObservation().state,'unavailable');
 const proxy=await m.observeProxyFetch('/proxy/api/sparql',{},async()=>new Response('',{status:502}));
 assert.equal(m.lastProxyTransportObservation().state,'reachable');
 assert.equal(m.observedUpstreamStatus(proxy),null);
 assert.equal(m.observedUpstreamStatus(new Response('',{status:502,headers:{'X-Maestro-Upstream-Source':'network','X-Maestro-Upstream-Status':'401'}})),401);
 const controller=new AbortController();controller.abort();
 await assert.rejects(m.observeProxyFetch('/proxy/api/fct',{signal:controller.signal},async()=>{throw controller.signal.reason;}),{name:'AbortError'});
 assert.equal(m.lastProxyTransportObservation().state,'reachable');
});
test('upstream transport wrapper preserves cause without confusing cancellation',async()=>{
 const m=load('src/lib/upstream-error.ts');const cause=new Error('ECONNREFUSED');
 await assert.rejects(m.withUpstreamTransport(async()=>{throw cause;}),e=>e instanceof m.UpstreamTransportError && e.cause===cause);
 const c=new AbortController();c.abort();await assert.rejects(m.withUpstreamTransport(async()=>{throw cause;},c.signal),e=>e===cause);
});
test('personal facet cancellation remains owner-scoped and no transport grace timer aborts live rows',()=>{
 const source=read('src/canvas/left/filter.tsx');
 assert.doesNotMatch(source,/watchPersonalFacetDeadline|stopDeadline|timeoutReason/);
 assert.match(source,/signal: controller\.signal/);
 assert.match(source,/controller\.abort\(\)/);
});
test('DCAT discovery enriches only the bound Results page and never contacts candidates',async()=>{
 const calls=[];
 const m=load('src/lib/client-endpoint-discovery.ts',{'./fct-client':{fctProjectPage:async(xml,uris,columns,signal)=>{calls.push({xml,uris,columns,signal});return uris.map(uri=>({uri,properties:new Map([['http://www.w3.org/1999/02/22-rdf-syntax-ns#type',[{value:accepted[1],type:'uri'}]],['http://www.w3.org/ns/dcat#endpointURL',[{value:'https://example.org/sparql'}]],['http://purl.org/dc/terms/title',[{value:'Example',lang:'en'}]],['http://purl.org/dc/terms/conformsTo',[{value:'SPARQL'}]]])}));}},'./graph-server-directory':{validGraphServerUrl:s=>s.startsWith('https://')?s:null}});
 const xml='<query addr="@https://source.example/sparql"><view type="list"/></query>',uris=['https://source.example/service'];
 const signal=new AbortController().signal;
 const result=await m.projectGraphServerPage(xml,uris.map(uri=>({uri,title:"fallback"})),[],true,signal,undefined,undefined,undefined,accepted);
 assert.equal(result.length,1);assert.equal(result[0].title,'Example');assert.equal(result[0].likelySparql,true);
 assert.deepEqual(result[0].services,uris);
 assert.equal(calls.length,1);assert.equal(calls[0].xml,xml);assert.deepEqual(calls[0].uris,uris);assert.equal(calls[0].signal,signal);assert.deepEqual(calls[0].columns.map(p=>p.property),['http://www.w3.org/1999/02/22-rdf-syntax-ns#type','https://schema.org/url','https://schema.org/description','http://www.w3.org/2000/01/rdf-schema#label','http://www.w3.org/ns/dcat#endpointURL','http://www.w3.org/ns/dcat#accessURL','http://www.w3.org/ns/sparql-service-description#endpoint','http://www.w3.org/ns/sparql-service-description#supportedLanguage','http://purl.org/dc/terms/title','http://purl.org/dc/terms/description','http://purl.org/dc/terms/conformsTo']);
});
test('Record auto formatting and automatic header collapse are gated by the Format pin',()=>{
 const browse=read('src/canvas/utils/workspace-controller.tsx'),pivot=read('src/canvas/controllers/record-session-controller.tsx');
 assert.match(browse,/policies\.find\(policy => policy\.templates\.length > 0\)/);
 assert.match(browse,/setRecordFormatEnabled\(Boolean\(preferredTemplate\)\)/);
 assert.match(browse,/!preview && !enrichLinkedResources && !localRerender && formatMode\.ready && !formatMode\.pinned && formatMode\.isCurrent\(\)/);
 assert.match(browse,/const recordFormatPreferenceLoaded = !recordFormatMemorySnapshot\.matches\("restoring"\)/);
 assert.match(pivot,/setFormatEnabled\(Boolean\(template\)\)/);
 assert.match(pivot,/formatMode\.ready && !formatMode\.pinned && formatMode\.isCurrent\(\)/);
 assert.match(pivot,/memoryLease\.isCurrent\(\) && \(saved \|\| savedTemplate === ""\)/);
 assert.match(pivot,/own\.recordPolicyCheckedUri !== selectedUri/);
 const pane=read('src/canvas/right/pane.tsx');
 assert.match(pane,/if \(currentChoice\) manualRecordFormatSelectionRef\.current = currentChoice;/);
});
test('DCAT and native EntryPoint preserve page membership even with the same endpoint; dataset reads do not block cards',async()=>{
 const d='http://www.w3.org/ns/dcat#',t='http://purl.org/dc/terms/',s='https://schema.org/',rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
 const url='https://example.org/sparql',other='https://other.example/query';
 const registry=[{id:'existing',url,label:'Registered',group:'Shared'},{id:'wrong',url:'https://unrelated.example/sparql',label:'Service',group:'Shared'}];
 const props=entries=>new Map(entries.map(([p,...values])=>[p,values.map(value=>typeof value==='string'?{value}:value)]));
 const page=[{uri:'urn:native',title:'Registered'},{uri:'urn:eu',title:'Service'},{uri:'urn:distribution',title:'Distribution'},{uri:'https://catalog.example/no-url',title:'Missing URL'}];
 const records=[{uri:'urn:native',properties:props([[rdf,s+'EntryPoint'],[s+'url',url]])},{uri:'urn:eu',properties:props([[rdf,d+'DataService'],[d+'endpointURL',url,other],[t+'title',{value:'Titel',lang:'de'},{value:'Service',lang:'en'}],[t+'description','European data'],[t+'conformsTo','SPARQL'],[d+'servesDataset','urn:dataset','urn:dataset2','urn:dataset3','urn:dataset4']])},{uri:'urn:distribution',properties:props([[rdf,d+'Distribution'],[d+'accessURL',url,'javascript:alert(1)'],[d+'servesDataset','urn:dataset2']])},{uri:'urn:outside',properties:props([[d+'endpointURL','https://outside.example/sparql']])}];
 let reads=0;const m=load('src/lib/client-endpoint-discovery.ts',{'./fct-client':{fctProjectPage:async(xml,uris)=>{reads++;assert.deepEqual(uris,reads===1?page.map(row=>row.uri):[page[0].uri]);return records.filter(row=>uris.includes(row.uri)||row.uri==='urn:outside');}},'./graph-server-directory':{validGraphServerUrl:value=>{try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.toString():null;}catch{return null;}}}});
 const signal=new AbortController().signal;
 const rows=await m.projectGraphServerPage('live',page,registry,true,signal,undefined,undefined,undefined,accepted);
 assert.deepEqual(rows.map(row=>row.uri),page.map(row=>row.uri));assert.deepEqual(rows.map(row=>row.endpoint),[url,url,url,'']);assert.equal(rows[0].endpointId,'existing');assert.equal(rows[1].endpointId,'existing');assert.equal(rows[1].title,'Service');assert.equal(rows[1].description,'European data');assert.deepEqual(rows[0].services,['urn:native']);assert.deepEqual(rows[1].services,['urn:eu']);assert.deepEqual(rows[2].datasetLabels,[]);assert.deepEqual(rows[1].standards,['SPARQL']);assert.equal(rows[3].title,'Missing URL');
 assert.equal(reads,1);const native=await m.projectGraphServerPage('live',[page[0]],registry,false,signal,undefined,undefined,undefined,accepted);assert.equal(native[0].endpoint,url);assert.equal(native[0].applicability,'applicable');assert.equal(reads,2);
 const promoted=m.selectPageGraphServer(rows,registry[0]);assert.deepEqual(promoted.map(row=>row.uri),page.map(row=>row.uri));
 const moved=m.selectPageGraphServer([rows[3],...rows.slice(0,3)],registry[0]);assert.deepEqual(moved.map(row=>row.uri),[rows[3].uri,rows[0].uri,rows[1].uri,rows[2].uri]);
 const added=m.selectPageGraphServer(rows,registry[1]);assert.equal(added.length,4);assert.deepEqual(added.map(row=>row.uri),page.map(row=>row.uri));
});
test('five pages sharing an endpoint retain all 20 resource identities per page',()=>{
 const m=load('src/lib/client-endpoint-discovery.ts',{'./fct-client':{},'./graph-server-directory':{validGraphServerUrl:s=>s.startsWith('https://')?s:null}});
 for(let pageIndex=0;pageIndex<5;pageIndex++){
  const page=Array.from({length:20},(_,i)=>({uri:`urn:service:${pageIndex*20+i}`,title:'SPARQL Endpoint'}));
  const records=page.map(({uri})=>({uri,properties:new Map([['http://www.w3.org/ns/dcat#endpointURL',[{value:'https://example.org/sparql'}]]])}));
  const rows=m.normalizeGraphServerPage(page,records,[],true);
  assert.equal(rows.length,20);assert.deepEqual(rows.map(row=>row.uri),page.map(row=>row.uri));assert.ok(rows.every(row=>row.services.length===1));
 }
});
test('optional summary failures preserve cards and never survive cancellation',async()=>{
 const d='http://www.w3.org/ns/dcat#';const uri='https://catalog.example/resource';const dataset='https://catalog.example/dataset/'+ 'x'.repeat(100);
 let reads=0;const m=load('src/lib/client-endpoint-discovery.ts',{'./fct-client':{fctProjectPage:async()=>{reads++;if(reads%2===0)throw Error('optional label lookup failed');return [{uri,properties:new Map([[d+'endpointURL',[{value:'https://example.org/sparql'}]],[d+'servesDataset',[{value:dataset}]]])}];}},'./graph-server-directory':{validGraphServerUrl:s=>s.startsWith('https://')?s:null}});
 const rows=await m.projectGraphServerPage('live',[{uri,title:'Service'}],[],true,new AbortController().signal,async()=>{throw Error('optional summary failed');});assert.equal(rows.length,1);assert.equal(rows[0].uri,uri);assert.equal(reads,1);assert.deepEqual(rows[0].datasetLabels,[]);
 const controller=new AbortController();controller.abort();await assert.rejects(m.projectGraphServerPage('live',[{uri,title:'Service'}],[],true,controller.signal),{name:'AbortError'});
});
test('Graph Servers renders one original XSLT grid and uses the same committed rows for health and registration',()=>{
 const page=read('src/canvas/tab/view/page.tsx'),controller=read('src/canvas/utils/workspace-controller.tsx'),view=read('src/canvas/tab/view/view-components.tsx'),xsl=read('graph/maestro-entrypoint-view.ttl');
 assert.doesNotMatch(page,/Discovered data services|dcatDiscovery|nativeGraphServerPerspective/);
 assert.match(controller,/return \{ html, count: displayRows.length, graphRows \}/);assert.match(controller,/selectPageGraphServer\(populationGraphRows/);assert.match(controller,/graphServerViewRows: perspectivePageReady \? viewRenderResult.graphRows : \[\]/);
 assert.match(view,/GraphServerStatusHistory endpoint=\{row.endpoint\}/);assert.match(view,/onRegisterEndpoint\(\{endpoint:row.endpoint/);
 assert.match(xsl,/data-view-title="Graph Servers"/);assert.match(xsl,/@protocols/);assert.doesNotMatch(xsl,/@datasets/);assert.match(view,/data-maestro-dataset-slot/);
});

test('SD Service uses asserted endpoints, preserves service identity and supplies additional actions without manufacturing rows',async()=>{
 const sd='http://www.w3.org/ns/sparql-service-description#',rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#type',first='https://example.org/query',second='https://other.example/query';
 const page=[{uri:'urn:service:one',title:'One'},{uri:'urn:service:two',title:'Two'},{uri:'https://catalog.example/no-endpoint',title:'Unknown'}];
 const records=page.map((row,i)=>({uri:row.uri,properties:new Map([[rdf,[{value:sd+'Service'}]],[sd+'endpoint',i===2?[]:i===0?[{value:first},{value:second},{value:'javascript:bad'}]:[{value:first}]]])}));
 const m=load('src/lib/client-endpoint-discovery.ts',{'./fct-client':{fctProjectPage:async(xml,uris,columns)=>{assert.deepEqual(uris,page.map(row=>row.uri));assert.ok(columns.some(p=>p.property===sd+'endpoint'));return records;}},'./graph-server-directory':{validGraphServerUrl:s=>s.startsWith('https://')?s:null}});
 const rows=await m.projectGraphServerPage('live',page,[{id:'second',url:second,label:'Other',group:'Shared'}],true,new AbortController().signal,undefined,undefined,undefined,accepted);
 assert.deepEqual(rows.map(row=>row.uri),page.map(row=>row.uri));assert.deepEqual(rows.map(row=>row.endpoint),[first,first,'']);assert.ok(rows[0].likelySparql);assert.deepEqual(rows[0].endpointAlternatives,[{endpoint:second,endpointId:'second'}]);assert.deepEqual(rows[0].services,[page[0].uri]);
 const promoted=m.selectPageGraphServer(rows,{id:'second',url:second,label:'Other',group:'Shared'});assert.equal(promoted.length,3);assert.equal(promoted[0].uri,page[0].uri);assert.equal(promoted[0].endpoint,second);assert.equal(promoted[0].endpointAlternatives[0].endpoint,first);
 const provider=read('graph/maestro-widget-providers.ttl');assert.match(provider,/sd-service-input> a mui:InputShape, sh:NodeShape[\s\S]*sh:class <http:\/\/www.w3.org\/ns\/sparql-service-description#Service>/);assert.match(provider,/\?service a sd:Service ; sd:endpoint \?endpoint/);
 const view=read('src/canvas/tab/view/view-components.tsx');assert.match(view,/row.endpointAlternatives/);assert.match(view,/service\?\.endpointAlternatives\?\.find/);
});

function cardMetadataFixture(respond){
 return load('src/lib/graph-server-card-metadata.ts',{'./rdf-iri':{isValidRdfIri:s=>/^[a-z][a-z0-9+.-]*:/i.test(s)},'./maestro-provider-query-executor':{executeProviderEvidenceQuery:async(q,signal,scope)=>{signal.throwIfAborted();assert.equal(scope.ribbon,'perspectives:gttp://ggg.maestro.ecosys/shacl/provider/entrypoint');return {partial:false,bytes:new TextEncoder().encode(JSON.stringify(await respond(q,signal)))};}}});
}
test('Graph card summary is explicitly scoped, bounded, high-level and retains all eight SD formats',async()=>{
 const root='urn:service',formats=['Turtle','RDF_XML','N-Triples','JSON-LD','SPARQL_Results_JSON','SPARQL_Results_XML','SPARQL_Results_CSV','SPARQL_Results_TSV'];
 const m=cardMetadataFixture(q=>{assert.match(q.sparql,/GRAPH <urn:graph>/);assert.match(q.sparql,/LIMIT 500 OFFSET 0/);assert.match(q.sparql,/sd:resultFormat/);assert.doesNotMatch(q.sparql,/extensionFunction|extensionAggregate|schema:target/);return {results:{bindings:formats.map(value=>({root:{value:root,type:'uri'},field:{value:'resultFormats',type:'literal'},value:{value:'http://www.w3.org/ns/formats/'+value,type:'uri'}}))}};});
 const result=await m.readGraphCardSummaries('urn:graph@https://source.example/sparql',[root],new AbortController().signal);assert.equal(result.get(root).resultFormats.length,8);assert.ok(result.get(root).resultFormats.includes('SPARQL JSON'));
});
test('dataset count displays returned partial numbers including zero, without inventing absent groups',async()=>{
 const root='urn:service',other='urn:other',observed=[];let response={results:{bindings:[{root:{value:root,type:'uri'},count:{value:'5',type:'literal'}},{root:{value:other,type:'uri'},count:{value:'0',type:'literal'}}]}};
 const m=cardMetadataFixture(q=>{assert.match(q.sparql,/COUNT\(DISTINCT \?dataset\)/);assert.match(q.sparql,/void:sparqlEndpoint/);assert.match(q.sparql,/dcat:servesDataset/);assert.match(q.sparql,/sd:defaultDataset/);return response;});
 const signal=new AbortController().signal;await m.readGraphCardDatasetCounts('@https://source.example/sparql',[root,other],signal,(...args)=>observed.push(args));assert.deepEqual(observed,[[root,5],[other,0]]);
 response={...response,incomplete:true};await m.readGraphCardDatasetCounts('@https://source.example/sparql',[root,other],signal,(...args)=>observed.push(args));assert.deepEqual(observed,[[root,5],[other,0],[root,5],[other,0]]);
 response={results:{bindings:[{root:{value:root,type:"uri"},count:{value:"0",type:"literal"}}]},incomplete:true};let diagnostic;await m.readGraphCardDatasetCounts("@https://source.example/sparql",[root,other],signal,(...args)=>observed.push(args),d=>diagnostic=d);assert.deepEqual(observed.slice(4),[[root,0]]);assert.equal(diagnostic.incomplete,true);
 const abort=new AbortController();abort.abort();await assert.rejects(m.readGraphCardDatasetCounts('@https://source.example/sparql',[root],abort.signal,()=>assert.fail()),{name:'AbortError'});
});
test('SD service is the only added SD input declaration; metadata does not promote related datasets',()=>{
 const rdf=read('graph/maestro-widget-providers.ttl');
 assert.match(rdf,/sd-service-input> a mui:InputShape[\s\S]*?sh:class <http:\/\/www.w3.org\/ns\/sparql-service-description#Service>/);
 const source=read('src/lib/client-endpoint-discovery.ts');
 assert.doesNotMatch(source,/SD\+'(?:Dataset|NamedGraph|GraphCollection|Graph)'/);
 const metadata=read('src/lib/graph-server-card-metadata.ts');
 assert.doesNotMatch(metadata,/\?service \(sd:defaultDataset\|sd:availableGraphs\)/);
});
test('dataset count portals are independent of immutable XSLT and use the foreground generation',()=>{
 const page=read('src/canvas/tab/view/page.tsx'),view=read('src/canvas/tab/view/view-components.tsx'),controller=read('src/canvas/utils/workspace-controller.tsx');
 assert.match(page,/bindForegroundTask\(workspace.foregroundCoordinator/);assert.match(page,/readGraphCardDatasetCounts/);assert.match(page,/return\(\)=>intent.abort\(\)/);assert.doesNotMatch(controller,/readGraphCardDatasetCounts/);assert.match(view,/datasetSlots.map/);assert.match(view,/createPortal\(<div className="flex items-center justify-between/);
});

test('mixed Results population is unchanged; only positive declared type evidence grants interactivity',async()=>{
 const rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#type', sd='http://www.w3.org/ns/sparql-service-description#', url='https://example.org/sparql';
 const page=[{uri:'urn:graph',title:'Graph'},{uri:'urn:service',title:'Service'},{uri:'urn:dataset',title:'Dataset'},{uri:'urn:unknown',title:'Unknown'},{uri:'literal',title:'literal',termType:'literal'}];
 const records=page.slice(0,4).map((row,i)=>({uri:row.uri,properties:new Map([[rdf,i===3?[]:[{value:[sd+'NamedGraph',sd+'Service',sd+'Dataset'][i],type:'uri'}]],[sd+'endpoint',[{value:url}]],['http://purl.org/dc/terms/description',[{value:'Metadata survives'}]]])}));
 const registry=[{id:'registered',url,label:'Registered',group:'Public'}];
 let partial=false;const m=load('src/lib/client-endpoint-discovery.ts',{'./fct-client':{fctProjectPage:async(_xml,uris,_columns,_signal,_bookmark,_fresh,_scope,onIncomplete)=>{assert.deepEqual(uris,page.slice(0,4).map(row=>row.uri));if(partial)onIncomplete('partial');return records;}},'./graph-server-directory':{validGraphServerUrl:s=>s.startsWith('https://')?s:null}});
 const read=()=>m.projectGraphServerPage('live',page,registry,true,new AbortController().signal,undefined,undefined,undefined,accepted);
 const rows=await read();assert.deepEqual(rows.map(row=>row.uri),page.map(row=>row.uri));assert.deepEqual(rows.map(row=>row.applicability),['not-applicable','applicable','not-applicable','unknown','unknown']);
 assert.deepEqual(rows.map(row=>row.endpointId),['','registered','','','']);assert.equal(rows[0].description,'Metadata survives');assert.equal(rows[0].endpoint,url);assert.deepEqual(rows[0].types,[sd+'NamedGraph']);assert.deepEqual(rows[4].services,[]);
 assert.deepEqual(m.selectPageGraphServer(rows,registry[0]).map(row=>row.uri),page.map(row=>row.uri));
 partial=true;const incomplete=await read();assert.ok(incomplete.every(row=>row.applicability==='unknown'&&!row.endpointId));assert.equal(incomplete[1].types[0],sd+'Service');
 const view=fs.readFileSync('src/canvas/tab/view/view-components.tsx','utf8');assert.match(view,/data-maestro-muted-card/);assert.match(view,/control.replaceWith\(text\)/);assert.match(view,/row\?\.applicability==="applicable" && row.endpoint/);
});
