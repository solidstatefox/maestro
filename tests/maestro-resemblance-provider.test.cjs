const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
function load(file,imports={},globals={}) {
  const exports={}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,DOMException,URL,...globals,require:n=>{if(!(n in imports))throw new Error(n);return imports[n];}});return exports;
}
const plain=x=>JSON.parse(JSON.stringify(x));
const iri=load('src/lib/rdf-iri.ts');
const furniture=load('src/lib/provider-workspace-furniture.ts',{'./rdf-iri':iri});
const author=load('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':load('src/lib/fct-node-identity.ts',{'../constants':load('src/constants.ts')})});
const presentation=load('src/lib/tensor/resemblance-presentation.ts',{'../provider-workspace-furniture':furniture,'../sankey-query-tree':load('src/lib/sankey-query-tree.ts')});
const term=value=>({type:'uri',value});
const node=(id,name,attributes={},children=[])=>({id,name,attributes,children});
test('Axis editor is a declared capability of approved Results furniture only',()=>{
 const ns=furniture.FURNITURE_NS;
 assert.equal(furniture.decodeProviderEditorTab('',undefined),undefined);
 assert.equal(furniture.decodeProviderEditorTab(ns+'AxisEditor','results-and-provider'),'axis');
 assert.throws(()=>furniture.decodeProviderEditorTab(ns+'AxisEditor'),/Unsupported/);
 assert.throws(()=>furniture.decodeProviderEditorTab(ns+'ArbitraryScript','results-and-provider'),/Unsupported/);
 const rdf=fs.readFileSync('graph/tensor/provider.ttl','utf8'),manifest=JSON.parse(fs.readFileSync('graph/manifest.json','utf8'));
 assert.equal(manifest['tensor/provider.ttl'],'shacl-policies');
 assert.match(rdf,/mui:queryTreeEditorTab mui:AxisEditor/);assert.match(rdf,/mui:accepts/);assert.match(rdf,/mui:PerspectiveWidget/);
 assert.doesNotMatch(rdf,/mui:status|mui:approval/);
});
test('positive prototype configuration preserves canonical identities and the original tree',()=>{
 const tree={name:'query',attributes:{id:'a',ctr:'20'},children:[node('b','property',{iri:'urn:p'},[node('c','value'),node('d','value')])]};
 const before=JSON.stringify(tree),first=author.setPrototypicalValue(tree,'b','c'),both=author.setPrototypicalValue(first,'b','d');
 assert.equal(JSON.stringify(tree),before);assert.deepEqual(plain(author.axisFeatureIds(author.findAuthoringNode(first,'b'))),['c']);
 assert.deepEqual(plain(author.axisFeatureIds(author.findAuthoringNode(both,'b'))),['c','d']);
 assert.equal(author.childNamed(author.findAuthoringNode(both,'c'),'axis'),undefined);
 assert.equal(author.weightFor(author.childNamed(author.findAuthoringNode(both,'b'),'axis'),'c'),5);
 const w=author.childNamed(author.findAuthoringNode(both,'b'),'axis').children.find(n=>n.attributes.feature==='c');assert.deepEqual(plain(w.attributes),{feature:'c'});
 const hard=author.setCompulsoryValue(both,'b','c');assert.deepEqual(plain(author.axisFeatureIds(author.findAuthoringNode(hard,'b'))),['d']);
 const none=author.setCompulsoryValue(hard,'b','d');assert.equal(author.childNamed(author.findAuthoringNode(none,'b'),'axis'),undefined);
 const again=author.setPrototypicalValue(none,'b','c');assert.equal(author.weightFor(author.childNamed(author.findAuthoringNode(again,'b'),'axis'),'c'),5);
});
test('ranking projection preserves complete order, zero scores, rejects unresolved and distinguishes scoped blank-node roots',()=>{
 const result={complete:true,unresolved:[],rejected:[],ranked:[{root:term('urn:b'),score:1},{root:term('urn:a'),score:0}]};
 const rows=presentation.resultRows(result,x=>x);
 assert.deepEqual(plain(rows.map(r=>[r.uri,r.score])),[['urn:b',1],['urn:a',0]]);
 assert.equal(presentation.currentRankedPage(result,{rows:[rows[1]]})[0].root.value,'urn:a');
 assert.throws(()=>presentation.resultRows({...result,unresolved:[{}]},x=>x),/indeterminate/);
 assert.throws(()=>presentation.resultRows({...result,ranked:[{root:{type:'bnode',value:'b'},score:1}]},x=>x),/response-local/);
 const bn=presentation.resultRows({...result,ranked:[{root:{type:'bnode',value:'b',scope:'s'},score:1}]},x=>x)[0];
 assert.equal(bn.uri,furniture.providerBlankNodeKey('s','b'));assert.equal(bn.title,'_:b');assert.deepEqual(plain(furniture.validateProviderResults({complete:true,rows:[bn]})[0].blankNode),{scope:'s',label:'b'});
 assert.throws(()=>presentation.currentRankedPage(result,{rows:[{uri:'urn:missing'}]}),/not part/);
});
test('interpolated vertices preserve actual winners, child traces and prototype anchors',()=>{
 const axes=[{branch:{id:'b',iri:'urn:p'},features:[{id:'c',term:term('urn:prototype'),children:[]}]},{branch:{id:'d',iri:'urn:q'},features:[{id:'e',term:term('urn:other'),children:[]}]}];
 const child={axes:[]};const trace={axes:[{branchId:'b',features:[{featureId:'c',state:'scored',closeness:.8,winner:'second',pairs:[{candidate:term('urn:first'),candidateKey:'first',state:'scored',closeness:.2},{candidate:term('urn:second'),candidateKey:'second',state:'scored',closeness:.8,child}]}]},{branchId:'d',features:[{featureId:'e',state:'scored',closeness:0,winner:null,pairs:[]}]}]};
 const geom=presentation.makeSpiderGeometry(axes,[{key:'urn:r',label:'R',color:'#123456',trace}],x=>x);
 assert.deepEqual(plain(geom.series[0].vertices.map(v=>[v.angle,v.radius])),[[0,1],[180,1]]);
 const [winning,alternative,missing]=geom.series[1].vertices;
 assert.equal(winning.term.value,'urn:second');assert.equal(winning.angle,0);assert.equal(winning.child,child);assert.equal(alternative.angle,90);assert.equal(alternative.term.value,'urn:first');assert.equal(missing.angle,180);assert.equal(missing.term,undefined);
});

test('actual evidence transport retains upstream completion witness and never uses ranked Results XML',async()=>{
 let response,request;
 const transport=load('src/lib/maestro-provider-query-executor.ts',{
  '@/lib/client-query-cache':{maestroQueryFetch:async(url,init)=>{request={url,init};return response;}},
  '@/lib/upstream-error':{sanitizeUpstreamDiagnostic:s=>s},
  './personal-auth':{loadPersonalAuthSession:async()=>null},
  './provider-evidence-auth':{providerEvidenceSession:()=>null},
  './client-personal-request':{personalAuthenticatedFetch:()=>{throw Error('Unexpected authenticated request');}},
  './query-queue-observation':{inheritQueryQueueObservation:()=>{}},
  './app-lifecycle/actor-query-authority':{inheritActorQueryAuthority:()=>{}},
  '@/lib/sparql-results-xml':{sparqlBindingsToXml:()=>{throw new Error('Unexpected lossy conversion');}}
 },{crypto:require('node:crypto').webcrypto});
 const body=JSON.stringify({head:{vars:['tensorRoot']},results:{bindings:[]}}),query={addr:'https://example.org/sparql',sparql:'SELECT * WHERE {}',timeoutMs:3000,maxResponseBytes:1024},scope={tab:'view',ribbon:'perspectives:urn:r'},signal=new AbortController().signal;
 response=new Response(body,{headers:{'X-Maestro-Upstream-Status':'200'}});
 const result=await transport.executeProviderEvidenceQuery(query,signal,scope);
 assert.equal(result.status,200);assert.equal(result.partial,false);assert.ok(result.scope);assert.equal(request.url,'/proxy/api/sparql');
 assert.deepEqual(JSON.parse(request.init.body),{addr:query.addr,query:query.sparql,responseScope:'request',maxResponseBytes:1024});
 response=new Response(body,{headers:{'X-Maestro-Upstream-Status':'200'}});const {maxResponseBytes:unused,...uncapped}=query;await transport.executeProviderEvidenceQuery(uncapped,signal,scope);assert.deepEqual(JSON.parse(request.init.body),{addr:query.addr,query:query.sparql,responseScope:'request'});assert.equal(request.init.headers['x-maestro-view-ribbon'],scope.ribbon);
 for(const headers of [{'X-Maestro-Upstream-Status':'206'},{'X-Maestro-Upstream-Status':'200','X-Maestro-Incomplete':'true'},{'X-Maestro-Upstream-Status':'200','X-Maestro-Upstream-SQL-State':'S1TAT'},{}]){response=new Response(body,{headers});await assert.rejects(transport.executeProviderEvidenceQuery(query,signal,scope),/Incomplete or unverified/);}
});

test('green birthplace focus ranks every distinct actual child, not root persons or winners alone',()=>{
 const branch=(id,iri,children=[])=>({id,iri,direction:'forward',label:iri,children});
 const governor=branch('d','governor'),area=branch('e','area total sq mi'),rank=branch('f','population rank'),timezone=branch('g','timezone');
 const birthplace=branch('b','birth place',[governor,area,rank,timezone]);
 const governorAxis={branch:governor,features:[{id:'h',term:term('urn:BradLittle'),children:[]}]};
 const parentAxis={branch:birthplace,features:[{id:'c',term:term('urn:Idaho'),children:[governorAxis]}]};
 const child=(place,name,score,witnessRows=[1])=>({candidate:term(place),prototype:term('urn:Idaho'),state:'scored',score,witnessRows,axes:[{branchId:'d',predicate:'governor',direction:'forward',features:[{featureId:'h',state:'scored',closeness:score,winner:name,winners:[name],pairs:[{state:'scored',candidateKey:name,candidate:term(name),closeness:score,raw:score,witnessRows}]}]}]});
 const winner=child('urn:Idaho','urn:actualGovernor',.6),alternative=child('urn:other','urn:otherGovernor',.3);
 const pair=(c)=>({candidateKey:c.candidate.value,candidate:c.candidate,closeness:c.score,raw:c.score,state:'scored',child:c});
 const trace=(pairs)=>({axes:[{branchId:'b',predicate:'birth place',direction:'forward',features:[{featureId:'c',winner:'urn:Idaho',winners:['urn:Idaho'],state:'scored',closeness:.6,pairs}]}]});
 const root1={root:term('urn:john'),score:.6,trace:trace([pair(alternative),pair(winner)])};
 const root2={root:term('urn:jane'),score:.6,trace:trace([pair(child('urn:Idaho','urn:actualGovernor',.6,[10]))])};
 const result={complete:true,ranked:[root1,root2,{root:term('urn:missing'),score:0,trace:{axes:[]}}],unresolved:[],rejected:[],evidenceScope:'s'};
 const authoring={rootId:'a',configurationFocusId:'b',presentationBranches:[birthplace],prototype:{axes:[parentAxis]}};
 const before=JSON.stringify({authoring,result});
 const population=presentation.focusTensorPopulation(authoring,result,x=>x);
 assert.equal(population.focusLabel,'birth place');
 const rows=presentation.focusedResultRows(population,x=>x);
 assert.deepEqual(plain(rows.map(r=>[r.uri,r.score])),[['urn:Idaho',.6],['urn:other',.3]]);
 const channel=new furniture.ProviderFurnitureChannel(1),owner=new AbortController();channel.attach(owner.signal);channel.publish(owner.signal,{complete:true,rows});
 const geometry=presentation.focusedPageGeometry(population,channel.read(owner.signal),x=>x);
 assert.deepEqual(plain(geometry.anchors.map(a=>[a.branchId,a.angle,!!a.unscored])),[['d',0,false],['e',90,true],['f',180,true],['g',270,true]]);
 assert.equal(geometry.series[1].key,'urn:Idaho');assert.equal(geometry.series[1].vertices[0].term.value,'urn:actualGovernor');assert.equal(geometry.series[1].vertices[0].radius,.6);
 assert.equal(rows[0].badges[0].distance,.4);assert.equal(rows[0].badges[0].raw,.6);
 channel.setPage(1);assert.equal(presentation.focusedPageGeometry(population,channel.read(owner.signal),x=>x).series[1].key,'urn:other');
 const root=presentation.focusTensorPopulation({...authoring,configurationFocusId:'a'},result,x=>x);assert.deepEqual(plain(root.entries.map(e=>e.key)),['urn:john','urn:jane','urn:missing']);
 assert.equal(presentation.focusedResultRows(root,x=>x)[0].badges.length,2);assert.equal(JSON.stringify({authoring,result}),before);
 const deeper=presentation.focusTensorPopulation({...authoring,configurationFocusId:'d'},result,x=>x);assert.deepEqual(plain(deeper.entries.map(e=>e.key)),['urn:actualGovernor','urn:otherGovernor']);
 const conflicting={...result,ranked:[root1,{...root2,trace:trace([pair(child('urn:Idaho','urn:actualGovernor',.9))])}]};assert.throws(()=>presentation.focusTensorPopulation(authoring,conflicting,x=>x),/conflicting correlated/);
 const unknown={...result,ranked:[{...root1,trace:trace([{...pair(winner),state:'unknown',closeness:null}])}]};assert.throws(()=>presentation.focusTensorPopulation(authoring,unknown,x=>x),/indeterminate/);
});
test('single-axis geometry is one exact dot per result, with coincident counts and complete raw evidence badges',()=>{
 const axis={branch:{id:'b',iri:'urn:birthplace'},features:[{id:'c',term:term('urn:Idaho'),children:[]}]};
 const pair=(value,q,raw)=>({candidate:term(value),candidateKey:value,state:'scored',raw,closeness:q});
 const trace={axes:[{branchId:'b',predicate:'urn:birthplace',direction:'forward',metric:{iri:'urn:metric'},features:[{featureId:'c',state:'scored',closeness:.1,winner:'urn:x',winners:['urn:x'],pairs:[pair('urn:y',0,120),pair('urn:x',.1,90)]}]}]};
 const geom=presentation.makeSpiderGeometry([axis],[{key:'urn:r1',label:'One',color:'#123456',trace},{key:'urn:r2',label:'Two',color:'#234567',trace}],x=>x);
 assert.deepEqual(plain(geom.series.map(s=>s.vertices.map(v=>[v.angle,v.radius]))),[[[0,1]],[[0,.1]],[[0,.1]]]);
 assert.deepEqual(plain(presentation.singleAxisCoincidences(geom)),[{radius:.1,count:2,labels:['One','Two']}]);
 assert.deepEqual(plain(presentation.traceBadges(trace,x=>x).map(b=>[b.value,b.distance,b.raw,b.rawLabel,b.winner])),[['urn:y',1,120,'urn:metric',false],['urn:x',.9,90,'urn:metric',true]]);
 assert.deepEqual(plain(presentation.singleAxisCoincidences(geom,new Set(['urn:r1']))),[]);
});
test('resource pivot keeps scoped blank nodes separate and does not invent scores for structural evidence',()=>{
 const branch={id:'b',iri:'urn:p',children:[]},authoring={rootId:'a',configurationFocusId:'b',presentationBranches:[branch],prototype:{axes:[]}};
 const evidence={scope:'s',complete:true,rows:[{bindings:{b:{type:'bnode',value:'x',scope:'s'}}},{bindings:{b:term('urn:b')}},{bindings:{b:term('urn:b')}},{bindings:{b:{type:'literal',value:'42'}}}]};
 const result={complete:true,ranked:[],unresolved:[],rejected:[],evidenceScope:'s'};
 const population=presentation.focusTensorPopulation(authoring,result,x=>x,evidence);
 const rows=presentation.focusedResultRows(population,x=>x);assert.equal(rows.length,2);assert.ok(rows.every(r=>r.score===undefined));
 const blank=rows.find(r=>r.blankNode);assert.equal(blank.uri,furniture.providerBlankNodeKey('s','x'));assert.equal(blank.title,'_:x');
 const channel=new furniture.ProviderFurnitureChannel(2),owner=new AbortController();channel.attach(owner.signal);channel.publish(owner.signal,{complete:true,rows});channel.select(blank.uri);assert.equal(channel.read(owner.signal).selectedUri,blank.uri);
 assert.throws(()=>furniture.validateProviderResults({complete:true,rows:[{...blank,blankNode:{scope:'different',label:'x'}}]}),/Invalid/);
 assert.throws(()=>furniture.validateProviderResults({complete:true,rows:[{uri:'urn:a',title:'A',badges:[{label:'x',value:'y',distance:NaN}]}]}),/badge/);
 assert.throws(()=>presentation.focusTensorPopulation(authoring,result,x=>x,{...evidence,scope:'different'}),/scope/);
});
test('Providers approval marker uses the actual normal, hover and selected button backgrounds',()=>{
 const ribbon=fs.readFileSync('src/canvas/tab/view/ribbon.tsx','utf8');assert.match(ribbon,/group\/provider-button flex min-w-24/);assert.match(ribbon,/text-sky-100 dark:text-sky-950/);assert.match(ribbon,/text-background group-hover\/provider-button:text-accent/);
});

test('Axis editor uses shared Kind operand validation and registry-driven required parameters',()=>{
 const ui=fs.readFileSync('src/components/ui/tensor-axis-editor.tsx','utf8');
 assert.match(ui,/const required=param\.required/);assert.match(ui,/"aria-required":required/);assert.match(ui,/"aria-invalid":Boolean\(invalid\)/);assert.match(ui,/htmlFor=\{id\}/);assert.match(ui,/parseAxisParameter\(param,value\)/);assert.match(ui,/resolveTensorOperand\(prototypeTerm\(n\),d\.input,kinds\)/);assert.match(ui,/disabled=\{Boolean\(validationError\|\|shareError\|\|!registry\|\|!mathReady\)\}/);assert.doesNotMatch(ui,/Required if declared/);
 const mount=fs.readFileSync('src/canvas/tab/view/resemblance-provider.tsx','utf8');assert.match(mount,/snapshotMaestroKindDefinitions\(\)/);assert.match(mount,/JSON\.stringify\(\[evidenceKey,kinds\.revision,plan\.authoring\.rankKey/);assert.match(mount,/worker.call\("compute",\{plan,evidence:response,registry:registry.workerSource\(\),kinds,remoteEntryPoints\},signal,phase,\[response.bytes\],remote\)/);assert.doesNotMatch(mount,/loadMaestroKinds\(/);
 const controller=fs.readFileSync('src/canvas/utils/workspace-controller.tsx','utf8');assert.match(controller,/queryTree\.attributes\.addr,kindsRevision\]\)/);assert.match(controller,/providerFurnitureKey: foregroundCapabilities.furnitureKey/);const authority=fs.readFileSync('src/lib/app-lifecycle/query-view-ownership.ts','utf8');assert.match(authority,/provider.editorTab === "axis"/);assert.match(authority,/implementation, e.providerRevision/);
});

test('recursive correspondence comes from actual traces and supports a single pair or empty candidate side',()=>{
 const keys=load('src/lib/sankey-query-tree.ts');
 const project=load('src/lib/tensor/correspondence-graph.ts',{'../sankey-query-tree':keys});
 const leaf={branch:{id:'r'},features:[{id:'u',term:{type:'literal',value:'83571'},children:[]}]};
 const outer={branch:{id:'l'},features:[{id:'q',term:term('urn:Idaho'),children:[leaf]}]};
 const target={type:'literal',value:'83571'},key=keys.sankeyTermKey(target);
 const nested={candidate:term('urn:Idaho'),axes:[{branchId:'r',features:[{featureId:'u',prototype:leaf.features[0].term,winners:[key],pairs:[{candidate:target,candidateKey:key,state:'scored',closeness:1}]}]}]};
 const root={candidate:term('urn:John'),axes:[{branchId:'l',features:[{featureId:'q',pairs:[{candidate:term('urn:Idaho'),candidateKey:keys.sankeyTermKey(term('urn:Idaho')),child:nested}]}]}]};
 const graph=project.projectTraceCorrespondence([outer],[root],'r',x=>x);
 assert.equal(graph.nodes.length,2);assert.equal(graph.links.length,1);assert.equal(graph.links[0].winner,true);assert.equal(graph.links[0].similarity,1);
 const empty=project.projectTraceCorrespondence([outer],[],'r',x=>x);assert.equal(empty.nodes.length,0);assert.equal(empty.links.length,0);
 assert.equal(project.rootContextsForFocus([root],'l','a',term('urn:Idaho'))[0],root);
});
test('focused structural party badges use outgoing correlated evidence, not incoming governor comparison',()=>{
 const entry={key:'urn:governor',term:term('urn:governor'),score:1,incoming:{axis:{predicate:'governor'},feature:{},pair:{candidate:term('urn:governor')}}};
 const population={focusId:'n',axes:[],branches:[{id:'a3',iri:'party',direction:'forward',children:[]}],entries:[entry]};
 const evidence={complete:true,rows:[{root:term('urn:John'),bindings:{n:entry.term,a3:term('urn:Republican')}},{root:term('urn:Jane'),bindings:{n:term('urn:other'),a3:term('urn:Democrat')}},{root:term('urn:John2'),bindings:{n:entry.term,a3:term('urn:Republican')}}]};
 const hard=[node('n','property',{rid:'h'},[node('a3','property',{rid:'m'},[node('a4','value',{datatype:'uri'})])])];
 const result=presentation.withFocusedStructuralBadges(population,evidence,x=>x,'a',hard);
 assert.deepEqual(plain(presentation.focusedEntryBadges(result.entries[0],x=>x)),[{label:'party',value:'urn:Republican'}]);
 const structural=presentation.withFocusedStructuralBadges(population,evidence,x=>x,'a');
 assert.deepEqual(plain(presentation.focusedEntryBadges(structural.entries[0],x=>x)),[{label:'party',value:'urn:Republican'}]);
 const disabled=structuredClone(hard);disabled[0].children[0].children[0].attributes.enabled='false';
 assert.deepEqual(plain(presentation.focusedEntryBadges(presentation.withFocusedStructuralBadges(population,evidence,x=>x,'a',disabled).entries[0],x=>x)),[{label:'party',value:'urn:Republican'}]);
 const role={...population,branches:[{...population.branches[0],direction:'reverse'}]};
 assert.deepEqual(plain(presentation.focusedEntryBadges(presentation.withFocusedStructuralBadges(role,evidence,x=>x,'a',hard).entries[0],x=>x)),[{label:'party of',value:'urn:Republican'}]);
 assert.equal(result.entries[0].score,1);assert.equal(presentation.focusedEntryBadges(entry,x=>x).length,0);
});
test('ordinary execution identity ignores axis-only allocation changes but retains actual constraints',()=>{
 const {ordinaryFctExecutionTree}=load('src/lib/fct-execution-tree.ts',{'./population-source':load('src/lib/population-source.ts'),'./fct-node-identity':load('src/lib/fct-node-identity.ts',{'../constants':load('src/constants.ts')})});
 const tree={name:'query',attributes:{id:'a',ctr:'16',uctr:'a',rctr:'a'},children:[node('b','property',{iri:'urn:p',rid:'a'},[node('c','value',{datatype:'uri'}),node('d','view',{type:'list'})])]};
 const edited=structuredClone(tree);edited.attributes.ctr='30';edited.attributes.tensor='true';edited.children[0].children.push(node('e','axis',{},[node('f','weight',{feature:'c'})]));
 const original=JSON.stringify(edited);assert.deepEqual(plain(ordinaryFctExecutionTree(edited)),plain(ordinaryFctExecutionTree(tree)));assert.equal(JSON.stringify(edited),original);
 edited.children[0].children[0].text='urn:changed';assert.notDeepEqual(plain(ordinaryFctExecutionTree(edited)),plain(ordinaryFctExecutionTree(tree)));
});
test('unranked query provenance is owned by the active furniture mount and cleared on detach',()=>{
 const channel=new furniture.ProviderFurnitureChannel(6),owner=new AbortController(),other=new AbortController();channel.attach(owner.signal);
 const query={xml:'<query/>',sparql:'SELECT ?s WHERE { ?s ?p ?o }',addr:'$ALL$@https://example.org/sparql'};
 assert.throws(()=>channel.publishPopulationQuery(other.signal,query),/Inactive/);channel.publishPopulationQuery(owner.signal,query);
 assert.deepEqual(plain(channel.getSnapshot().populationQuery),query);channel.publish(owner.signal,{complete:true,rows:[]});assert.deepEqual(plain(channel.getSnapshot().populationQuery),query);
 channel.detach(owner.signal);assert.equal(channel.getSnapshot().populationQuery,undefined);
});

test('provider Results uses exactly the Browse joined toggle presentation and actual population source',()=>{
 const browse=fs.readFileSync('src/canvas/center/pane.tsx','utf8'),provider=fs.readFileSync('src/canvas/tab/view/provider-workspace-panes.tsx','utf8'),inspector=fs.readFileSync('src/canvas/utils/query-inspector.tsx','utf8');
 const group=browse.match(/<ButtonGroup\s+aria-label="Results, badges, and query inspector"\s+className="([^"]+)"/)[1];
 const toggle=browse.match(/className="(size-9 shrink-0 border-0 p-0 text-sm data-\[state=on\][^"]+)"/)[1];
 assert.ok(provider.includes(group));assert.ok(provider.includes(toggle));assert.ok(inspector.includes(toggle));
 assert.match(inspector,/buttonGroupTrigger && !buttonText[\s\S]*?<Toggle pressed=\{open\}/);
 assert.match(provider,/query:page.populationQuery.xml/);assert.match(provider,/query:page.populationQuery.sparql/);
});


test('Axis normalization label and accessible name use the closed unit interval',()=>{
 const ui=fs.readFileSync('src/components/ui/tensor-axis-editor.tsx','utf8');
 assert.ok(ui.includes('<strong>Normalization</strong> <MathNotation markup={normalizationNotation}/>'));
 assert.match(ui,/const normalizationNotation=.*<mi>ν<\/mi>.*<mi>δ<\/mi>.*<mo>∈<\/mo><mo>\[<\/mo><mn>0<\/mn><mo>,<\/mo><mn>1<\/mn><mo>\]<\/mo>/);
 assert.ok(ui.includes('ariaLabel="Normalization ν(δ(?p, ?o1, ?o2)) ∈ [0,1]"'));
 assert.ok(!ui.includes('∈ (0,1)'));
});

test('a compulsory structural branch is an unscored anchor, not a score or a lost recursive vertex',()=>{
 const school={id:'d',iri:'urn:school',direction:'forward',children:[]},country={id:'i',iri:'urn:country',direction:'forward',children:[]};
 const axis={branch:school,features:[{id:'d',term:{type:'bnode',value:'prototype',scope:'p'},children:[]}]};
 const child={axes:[]};
 const pairs=['first','second'].map(value=>({candidate:{type:'bnode',value,scope:'response'},candidateKey:value,state:'scored',closeness:.7,raw:.7,child}));
 const trace={axes:[{branchId:'d',predicate:'urn:school',direction:'forward',features:[{featureId:'d',state:'scored',closeness:.7,winner:'first',winners:['first'],pairs}]}]};
 const entry={key:'urn:B',term:term('urn:B'),score:.7,trace};
 const population={axes:[axis],branches:[school,country],entries:[entry]};
 const page={rows:presentation.focusedResultRows(population,x=>x)};
 const geom=presentation.focusedPageGeometry(population,page,x=>x);
 assert.equal(geom.anchors.length,2);assert.equal(geom.anchors[1].branchId,'i');assert.equal(geom.anchors[1].unscored,true);
 assert.equal(geom.series[1].vertices.length,2);assert.ok(geom.series[1].vertices.every(v=>v.branchId==='d'&&v.child===child));
 assert.equal(geom.series[1].vertices.filter(v=>v.winner).length,1);assert.equal(page.rows[0].badges.length,2);assert.equal(page.rows[0].score,.7);
 const one=presentation.makeSpiderGeometry([axis],[{key:entry.key,label:'B',color:'#123456',trace}],x=>x);
 assert.equal(one.series[1].vertices.length,1);assert.equal(one.series[1].vertices[0].values.length,2);
});

test('complete evidence beyond former 5000-row ceiling is accepted, but truncation still fails',()=>{
 const tree=load('src/lib/sankey-query-tree.ts');
 const sankey=load('src/lib/sankey-evidence.ts',{'./sankey-query-tree':tree});
 const {decodeTensorEvidence,expandFeatureTree}=load('src/lib/tensor/evidence.ts',{'../sankey-query-tree':tree,'../sankey-evidence':sankey});
 const branch={id:'b',iri:'urn:p',direction:'forward',hardRid:'b',children:[]};
 const plan={branches:[branch],prototype:{axes:[{branch,features:[{children:[]}]}]}};
 const projection={rootColumn:'tensorRoot',countColumn:'tensorCount',columns:[{branchId:'b',column:'tensorV1'}],paths:[['b']]};
 const bindings=Array.from({length:5001},(_,i)=>({tensorRoot:term('urn:candidate:'+i),tensorV1:term('urn:value:'+i),tensorCount:{type:'literal',value:'5001'}}));
 const response={status:200,partial:false,scope:'exact',payload:{head:{vars:['tensorRoot','tensorV1','tensorCount']},results:{bindings}}};
 const evidence=decodeTensorEvidence(plan,projection,response);
 assert.equal(evidence.rows.length,5001);assert.equal(expandFeatureTree(plan,evidence).length,5001);
 assert.throws(()=>decodeTensorEvidence(plan,projection,{...response,payload:{...response.payload,results:{bindings:bindings.slice(0,5000)}}}),/row count mismatch/);
});

test('Tensor provider removes auxiliary graph routing before compiling the worker plan',()=>{
 const source=fs.readFileSync('src/canvas/tab/view/resemblance-provider.tsx','utf8');
 assert.match(source,/delete executionAttributes\["aux-addr"\]/);
 assert.match(source,/delete executionAttributes\["xmlns:math"\]/);
 assert.match(source,/readTensorEvidenceLimit\(maestroStorageGet\(TENSOR_EVIDENCE_LIMIT_STORAGE_KEY\)\)/);assert.match(source,/compileTensorExecutionPlanFromXml\(executionXml,registry,evidenceLimit\)/);
});
