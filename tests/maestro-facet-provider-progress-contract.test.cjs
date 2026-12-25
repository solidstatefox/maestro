const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const ts=require('typescript');const read=p=>fs.readFileSync(p,'utf8');
const {observeQueryQueueAdmission,inheritQueryQueueObservation,observeAdmittedQuery}=require('./query-queue-observation-test-loader.cjs');
test('admission observation follows real derived signals once, is isolated, and is revocable',()=>{
 const a=new AbortController(),b=new AbortController(),other=new AbortController(),derived=new AbortController();
 let count=0;const close=observeQueryQueueAdmission(a.signal,()=>count++);
 inheritQueryQueueObservation(a.signal,b.signal);inheritQueryQueueObservation(b.signal,derived.signal);
 observeAdmittedQuery(other.signal);assert.equal(count,0);observeAdmittedQuery(derived.signal);observeAdmittedQuery(a.signal);assert.equal(count,1);close();
 const c=new AbortController(),d=new AbortController();let late=0;const end=observeQueryQueueAdmission(c.signal,()=>late++);inheritQueryQueueObservation(c.signal,d.signal);end();observeAdmittedQuery(d.signal);assert.equal(late,0);
 const e=new AbortController(),f=new AbortController();observeQueryQueueAdmission(e.signal,()=>late++);inheritQueryQueueObservation(e.signal,f.signal);e.abort();observeAdmittedQuery(f.signal);assert.equal(late,0);
 const g=new AbortController();observeQueryQueueAdmission(g.signal,()=>{throw Error('observer failed')});assert.doesNotThrow(()=>observeAdmittedQuery(g.signal));
});
test('actual browser scheduler admits before dispatch and authenticated composition preserves observer without new headers',()=>{
 const cache=read('src/lib/client-query-cache.ts'),auth=read('src/lib/client-personal-request.ts');
 assert.match(cache,/inheritQueryQueueObservation\(signal, combinedSignal\)/);assert.match(auth,/inheritQueryQueueObservation\(init.signal, signal\)/);
 const start=cache.indexOf('if (background) requestQueue.push(job);');const queue=cache.slice(start,cache.indexOf('/** A fresh FCT',start));
 assert.ok(queue.indexOf('observeAdmittedQuery(init?.signal)')>queue.indexOf('requestQueue.splice'));assert.ok(queue.indexOf('observeAdmittedQuery(init?.signal)')<queue.indexOf('dispatchScheduledRequests()'));
 assert.doesNotMatch(read('src/lib/query-queue-observation.ts'),/fetch\(|Headers\(|setTimeout\(/);
});
test('only Categories and Personal participating headers display the XState progress glyph; no Graphs or tray changes',()=>{
 const pane=read('src/canvas/left/filter-pane.tsx'),cards=read('src/canvas/left/personal-widget-cards.tsx'),progress=read('src/canvas/diagnostics/facet-provider-progress.tsx');
 assert.match(pane,/Categories<\/button>\s*<FacetProviderIndicator\s*\/>\s*<LeftWidgetButtonTray/);
 assert.match(cards,/<FacetProviderProgress key=\{widgetKey\}/);assert.match(cards,/facetDiscovery\.participating\?\.has\(widgetPropertyIri\)/);assert.match(cards,/<FacetProviderIndicator\s*\/>\s*\{autoConfiguredFacetKeys/);
 assert.equal((pane.match(/<FacetProviderIndicator\s*\/>/g)||[]).length,1);assert.equal((cards.match(/<FacetProviderIndicator\s*\/>/g)||[]).length,1);
 assert.match(progress,/snapshot.matches\("animating"\)/);assert.match(progress,/activity.discovering && activity.requirePreflight && activity.potential !== true/);assert.match(progress,/<Sparkle className="size-3.5" \/>/);assert.match(cards,/enabled=\{Boolean\(facetDiscovery\?\.progressEnabled && facetDiscovery.participating\?\.has\(widgetPropertyIri\) && !widget.error\)\}/);assert.doesNotMatch(cards,/enabled=\{Boolean\(providerFeatureEnabled/);assert.match(progress,/motion-reduce:hidden/);assert.match(progress,/motion-reduce:block/);assert.doesNotMatch(progress,/setInterval|setTimeout|requestAnimationFrame/);
});
test('renderer completion is observed after commit for generic facet and Category presentations',()=>{
 const progress=read('src/canvas/diagnostics/facet-provider-progress.tsx'),tag=read('src/canvas/left/personal-tag-cloud.tsx'),category=read('src/canvas/left/facet-presentation.tsx');
 assert.match(progress,/useLayoutEffect\(\(\) => \{\s*if \(!identity \|\| !report\) return;\s*report\(\{ identity, ready \}\)/);
 assert.match(category,/useFacetProviderRendered\(Boolean\(result.key===key && \(!storage \|\| dimensionStorageReady===storage\)\)\)/);
 assert.match(tag,/useFacetProviderRendered\(!busy && \(!cooccurrenceKey \|\| cooccurring !== null/);
});

test('all new and changed source modules parse',()=>{
 for(const file of ['src/lib/app-lifecycle/facet-provider-progress.ts','src/lib/app-lifecycle/providers.ts','src/lib/query-queue-observation.ts','src/lib/client-query-cache.ts','src/lib/client-personal-request.ts','src/lib/client-facet-providers.ts','src/lib/client-facet-shacl.ts','src/lib/client-record-shacl.ts','src/lib/maestro-provider-query-executor.ts','src/lib/client-policy-approvals.ts','src/lib/fct-sparql-translator.ts','src/lib/fct-view-types.ts','src/canvas/controllers/workspace-interfaces.ts','src/canvas/diagnostics/facet-provider-progress.tsx','src/canvas/left/facet-presentation.tsx','src/canvas/left/filter-pane.tsx','src/canvas/left/personal-facet-providers.tsx','src/canvas/left/personal-widget-cards.tsx','src/canvas/left/personal-date-facet.tsx','src/canvas/left/personal-tag-cloud.tsx','tests/maestro-facet-provider-progress.test.ts']){
  const ast=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true,file.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);assert.deepEqual(ast.parseDiagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,' ')),[],file);
 }
});

test('the requested sparkle and sparkles sequence preserves the exact transform order, including the final four-corner composite',()=>{
 const source=read('src/lib/app-lifecycle/facet-provider-progress.ts');
 const frames=[...source.matchAll(/\{ icon: "(sparkles?)", transform: "([^"]+)" \}/g)].map(m=>[m[1],m[2]]);
 assert.deepEqual(frames,[['sparkle','none'],['sparkles','none'],['sparkles','matrix(0,1,1,0,0,0)'],['sparkle','none'],['sparkles','scaleX(-1)'],['sparkles','matrix(0,-1,-1,0,0,0)'],['sparkle','none'],['sparkles','none'],['sparkles','scaleX(-1)'],['sparkles','matrix(0,1,1,0,0,0)'],['sparkles','matrix(0,-1,1,0,0,0)']]);
 assert.match(source,/\{ layers: \[\s*\{ icon: "sparkles", transform: "none" \},\s*\{ icon: "sparkles", transform: "scaleX\(-1\)" \},\s*\] \}/m);
});
test('the stable progress wrapper fades through the full spectrum without restarting on glyph changes',()=>{
 const progress=read('src/canvas/diagnostics/facet-provider-progress.tsx'),css=read('src/app/globals.css');
 assert.match(progress,/<span className="maestro-facet-provider-spectrum[^"\n]*" role="status"/);
 assert.match(progress,/frame\.layers\.map\(\(layer, index\) => \{/);
 assert.match(progress,/className="absolute inset-0 size-full" style=\{\{ transform: layer.transform, transformOrigin: "center" \}\}/);
 assert.match(css,/animation: maestro-facet-provider-spectrum 3600ms linear infinite/);
 const keyframes=css.slice(css.indexOf('@keyframes maestro-facet-provider-spectrum'),css.indexOf('@media (prefers-reduced-motion: reduce)',css.indexOf('@keyframes maestro-facet-provider-spectrum')));
 assert.deepEqual([...keyframes.matchAll(/color: var\(--spectrum-([a-z]+)\)/g)].map(m=>m[1]),['red','orange','yellow','green','cyan','blue','violet']);
 assert.match(keyframes,/0%, 100% \{ color: var\(--spectrum-red\); \}/);
 assert.match(css,/@media \(prefers-reduced-motion: reduce\) \{\s*\.maestro-facet-provider-spectrum \{ animation: none; \}/);
 assert.match(css,/\.dark \.maestro-facet-provider-spectrum/);
});

test('Record uses the same XState animation and View count uses its tab background',()=>{
 const pane=read('src/canvas/right/pane.tsx'),progress=read('src/canvas/diagnostics/facet-provider-progress.tsx'),machine=read('src/lib/app-lifecycle/facet-provider-progress.ts'),bar=read('src/canvas/top/appbar-pane.tsx');
 assert.match(pane,/recordTitleLoading = Boolean\(selectedUri && \(isDescribing \|\| isLoadingRecordPolicy \|\| isValidatingRecord \|\| isFormattingRecord\) && !workspace.queryExecutionCancelled\)/);
 assert.match(pane,/<RecordProviderIndicator loading=\{recordTitleLoading\}/);assert.doesNotMatch(pane,/recordTitleShimmer|shimmer motion-reduce:shimmer-none/);
 assert.match(progress,/<ProgressGlyph context=\{context\} label="Loading Record"/);
 assert.match(machine,/outstanding\(context\) && visible\(context\) && !terminal\(context\)/);
 assert.match(bar,/bg-blue-600 dark:bg-blue-400[^"\n]*text-muted group-data-\[active\]\/view-tab:text-background/);
});
test('request observation carries real dispatch across derived signals and ignores stale observations',()=>{
 const {observeDispatchedQuery}=require('./query-queue-observation-test-loader.cjs');
 const a=new AbortController(),b=new AbortController(),events=[];
 const stop=observeQueryQueueAdmission(a.signal,()=>events.push('queued'),()=>events.push('running'));
 inheritQueryQueueObservation(a.signal,b.signal);observeAdmittedQuery(b.signal);observeDispatchedQuery(b.signal);observeDispatchedQuery(a.signal);stop();
 assert.deepEqual(events,['queued','running']);
 const c=new AbortController();observeQueryQueueAdmission(c.signal,()=>{},()=>events.push('late'));c.abort();observeDispatchedQuery(c.signal);assert.deepEqual(events,['queued','running']);
});
test('Configure observes existing request actor before retained count; UID glyphs and breadcrumb controls reuse shared components',()=>{
 const pane=read('src/canvas/left/configure-pane.tsx'),icons=read('src/components/ui/or-uid-label.tsx'),crumb=read('src/canvas/top/breadcrumb-renderers.tsx'),tree=read('src/canvas/utils/workspace-controller.tsx');
 assert.match(pane,/requestPending \? <ElapsedStatus/);assert.match(pane,/<IncompleteWidgetIndicator source=\{clockScope\} inheritColor/);
 assert.match(icons,/bare \? \[\.\.\.letter\] : \[letter\]/);assert.match(icons,/bare \? "Letter" : "SquareLetter"/);
 assert.match(crumb,/<OrUidIcon uid=\{breadcrumbNode\?\.attributes\.uid\} bare/);assert.match(tree,/<OrUidIcon uid=\{node.attributes.uid\} bare inheritColor/);
 assert.doesNotMatch(read('src/canvas/top/breadcrumb.tsx'),/border-l border-border/);assert.doesNotMatch(crumb,/<Separator orientation="vertical" className="my-2"\/>\s*<BreadcrumbNodeMinus/);
 assert.match(tree,/axisAvailable.*Prototypical<\/label>/);assert.match(tree,/const axisAvailable = foregroundCapabilities.axisAuthoring/);
});

// Execute the generic SHACL provider discovery through a deterministic RDF read boundary.
function loadModule(file,imports){const exports={};require('node:vm').runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(!(id in imports))throw Error(id);return imports[id];},AbortController,console,DOMParser:class{parseFromString(){return {querySelector:()=>null,getElementsByTagName:()=>[]};}}});return exports;}
const plain=value=>JSON.parse(JSON.stringify(value));
const val=value=>({type:'uri',value});
const graphImports={
 '@/constants':{GRAPH:{SHACL_POLICIES:'policies'},resolveGraph:(name,base)=>base+'/'+name},
 '@/components/ui/provider-icon':{isProviderIconName:name=>typeof name==='string'&&/^[a-z][a-z0-9-]*$/.test(name)},
 '@/lib/fct-iri':{fctQueryIriContext:()=>({expand:value=>value})},
};
test('generic provider discovery uses SHACL paths, approval, provenance and no datatype-specific reads',async()=>{
 const queries=[],observed=[],failures=[],provider='urn:provider:facet',property='urn:property:label',widget='urn:widget:facet';
 const module=loadModule('src/lib/client-facet-providers.ts',{
   ...graphImports,
   '@/lib/client-personal-sparql':{personalContext:async()=>({base:'urn:personal',addr:'urn:personal/query@https://example.org/sparql-auth'}),selectPersonal:async query=>{queries.push(query);return [{provider:val(provider),shape:val('urn:shape:facet'),declaredPath:val(property),property:val(property),icon:val('tags'),widget:val(widget),label:{type:'literal',value:'Facet widget'},stylesheet:{type:'literal',value:'<xsl:stylesheet/>'}}];}},
   '@/lib/client-record-shacl':{
     readClientShaclShapeTriples:async(_shape,_signal,_scope,_context,_clock,_revision,_ttl,onQuery)=>{onQuery?.('SELECT ?s ?p ?o WHERE { ?s ?p ?o }');return [];},
     validateClientShaclRows:async()=>({complete:true,conforms:true,violations:[]}),
   },
   '@/lib/client-facet-shacl':{
     readFacetShaclEvidence:async(property,_xml,context,_signal,onQuery)=>{onQuery?.({type:'facet-validation',property,label:'SHACL target discovery',query:'SELECT ?shape ?focus WHERE { ?shape ?p ?focus }',addr:context.addr});return {focusNodes:['urn:focus'],triples:[{subject:'urn:focus',subjectType:'uri',predicate:property,object:'value',objectType:'literal'}],traces:[]};},
     assertSupportedNeighborhood:()=>{},
     FacetShaclValidationError:class extends Error{},
   },
   '@/lib/shacl-prepared-cache':{personalShaclCacheScope:()=> 'scope'},
   '@/lib/policy-registry':{getOrLoadPolicyRegistry:async(_kind,_identity,_key,loader)=>loader(new AbortController().signal)},
   '@/lib/provider-xslt-query':{compileProviderXsltQuery:async()=>({sparql:'SELECT * WHERE {}',timeoutMs:1000}),transformProviderQueryResults:async()=>({documentElement:{localName:'provider-evidence',getAttribute:()=> 'false',getElementsByTagNameNS:()=>[]}})},
   '@/lib/maestro-provider-query-executor':{executeProviderEvidenceQuery:async()=>({status:200,partial:false,bytes:new ArrayBuffer(0)})},
   '@/lib/app-lifecycle/providers':{facetProviderApplicabilityKey:(xml,properties)=>JSON.stringify([xml,properties])},
   '@/lib/client-policy-approvals':{readClientPolicyApprovals:async(ids,_signal,_source,_scope,_clock,onQuery)=>{onQuery?.('SELECT ?provider ?status WHERE {}');return ids.map(uri=>({uri,status:'Approved'}));}},
   '@/lib/client-provider-provenance':{writeClientProviderDiscovery:async uris=>observed.push(...uris)},
   '@/lib/maestro-ui-component-ids':{UI_COMPONENT:{personalPane:'urn:personalPane'}},
 });
 const controller=new AbortController();
 const result=await module.discoverClientFacetProviders({
   properties:[property],queryXml:'<query/>',
   populations:[{property,nodeId:'a',queryXml:'<query/>',evidence:{complete:true,nodeId:'a',scope:'<query/>',items:[{predicate:property,datatype:'http://www.w3.org/2001/XMLSchema#string',count:1}]}}],
 },controller.signal,
   matches=>observed.push(...matches.map(item=>'match:'+item.uri)),message=>failures.push(message),entry=>queries.push(entry.query));
 assert.deepEqual(plain(result),{providers:[{uri:provider,property,icon:'tags',widget,label:'Facet widget',shapeUri:'urn:shape:facet',stylesheet:'<xsl:stylesheet/>'}]});
 assert.ok(queries.some(query=>query.includes('?widget a mui:FacetWidget')));
 assert.ok(queries.some(query=>query.includes('(mui:accepts|mui:inputShape) ?shape') && query.includes('sh:path ?declaredPath')));
 assert.ok(queries.some(query=>query.includes('SHACL target discovery') || query.includes('SELECT ?shape ?focus')));
 assert.ok(queries.some(query=>query.includes('FILTER (!BOUND(?facetDirection))')));
 const classResult=await module.discoverClientFacetProviders({properties:[property],queryXml:'<query/>',direction:'class'},controller.signal);
 assert.equal(classResult.providers.length,1);
 assert.ok(queries.some(query=>query.includes('FILTER (?facetDirection = "class")')));
 assert.ok(queries.every(query=>!query.includes('acceptedEvidence')));
 assert.ok(queries.every(query=>!query.includes('NumericRangeFacetWidget')&&!query.includes('DateRangeFacetWidget')));
 assert.ok(observed.includes('match:'+provider));
 assert.ok(observed.includes(provider));
 assert.deepEqual(failures,[]);
 controller.abort();
});
test('generic provider discovery does not issue a read for an empty property list',async()=>{
 let reads=0;
 const module=loadModule('src/lib/client-facet-providers.ts',{
   ...graphImports,
   '@/lib/client-personal-sparql':{personalContext:async()=>{reads++;return {base:'urn:personal'};},selectPersonal:async()=>{reads++;return [];}},
   '@/lib/client-record-shacl':{readClientShaclShapeTriples:async()=>[],validateClientShaclRows:async()=>({complete:true,conforms:true,violations:[]})},
   '@/lib/client-facet-shacl':{readFacetShaclEvidence:async()=>({focusNodes:[],triples:[],traces:[]}),assertSupportedNeighborhood:()=>{},FacetShaclValidationError:class extends Error{}},
   '@/lib/shacl-prepared-cache':{personalShaclCacheScope:()=> 'scope'},
   '@/lib/policy-registry':{getOrLoadPolicyRegistry:async(_kind,_identity,_key,loader)=>loader(new AbortController().signal)},
   '@/lib/provider-xslt-query':{compileProviderXsltQuery:async()=>({sparql:'',timeoutMs:1000}),transformProviderQueryResults:async()=>({})},
   '@/lib/maestro-provider-query-executor':{executeProviderEvidenceQuery:async()=>({status:200,partial:false,bytes:new ArrayBuffer(0)})},
   '@/lib/app-lifecycle/providers':{facetProviderApplicabilityKey:(xml,properties)=>JSON.stringify([xml,properties])},
   '@/lib/client-policy-approvals':{readClientPolicyApprovals:async()=>[]},
   '@/lib/client-provider-provenance':{writeClientProviderDiscovery:async()=>{}},
   '@/lib/maestro-ui-component-ids':{UI_COMPONENT:{personalPane:'urn:personalPane'}},
 });
 const result=await module.discoverClientFacetProviders({properties:[],queryXml:'<query/>'});
 assert.deepEqual(plain(result),{providers:[]});
 assert.equal(reads,0);
});
test('approval lookup consumes one positive-fact SELECT, keeps curator grants and rejects unknown providers',async()=>{
 const queries=[],mui='gttp://ggg.maestro.ecosys/ns/ui#';
 const facts=[{policy:val('urn:direct'),flag:val('isProvider')},{policy:val('urn:direct'),assertion:val(mui+'Approved')},{policy:val('urn:direct'),flag:val('isPerspective')},{policy:val('urn:grant'),flag:val('isProvider')},{policy:val('urn:grant'),flag:val('curated')},{policy:val('urn:pending'),flag:val('isProvider')},{policy:val('urn:curator'),flag:val('isCurator')},{policy:val('urn:curator'),flag:val('curated')}];
 const approval=loadModule('src/lib/client-policy-approvals.ts',{
   ...graphImports,
   '@/lib/client-personal-sparql':{personalContext:async()=>({base:'urn:personal'}),selectPersonal:async q=>{queries.push(q);return facts;}},
   '@/lib/shacl-prepared-cache':{personalShaclCacheScope:()=> 'scope'},
   '@/lib/perspective-discovery-cache':{getOrLoadPerspectiveDiscovery:async(_key,_ttl,loader,signal)=>loader(signal??new AbortController().signal)},
 });
 const rows=await approval.readClientPolicyApprovals(['urn:direct','urn:grant','urn:pending','urn:curator','urn:missing']);
 assert.deepEqual(plain(rows.map(r=>r.status)),['Approved','Approved','Pending','Pending',null]);assert.equal(rows[0].providerKind,'perspectives');assert.equal(queries.length,1);assert.doesNotMatch(queries[0],/OPTIONAL/);assert.match(queries[0],/implementationDigest/);assert.match(queries[0],/approvedDigest/);
 if(process.env.MAESTRO_APPROVAL_TEST_QUERY_FILE)fs.writeFileSync(process.env.MAESTRO_APPROVAL_TEST_QUERY_FILE,queries[0]);
});
