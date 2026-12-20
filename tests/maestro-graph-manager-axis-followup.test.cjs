const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
function load(file,imports={}){
 const mod={exports:{}};
 new Function('require','module','exports',ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>{if(!(name in imports))throw Error(name);return imports[name]},mod,mod.exports);
 return mod.exports;
}
const graph=load('src/lib/personal-graph-tree.ts',{'./rdf-iri':load('src/lib/rdf-iri.ts')});
const base='https://store.example/ods/home/alice/query',scope={tab:'view',ribbon:'perspectives:gttp://ggg.maestro.ui/provider/graph-manager'},ctx={base,session:{id:1},addr:base+'@https://store.example/sparql-auth'};
const rows=[{iri:base,count:2},{iri:base+'#history',count:4},{iri:base+'/tensor',count:8},{iri:base+'/tensor/r/a',count:12},{iri:base+'/tensor/r/b',count:6},{iri:base+'/tensor/rival/x',count:1},{iri:base+'/urn:example:data',count:3},{iri:base+'/empty',count:0}];
test('graph tree preserves URI and URN separators, empty graphs and exact rollups',()=>{
 const root=graph.personalGraphTree(base,rows),tensor=root.children.find(c=>c.label==='/tensor'),r=tensor.children.find(c=>c.label==='/r');
 assert.equal(root.total,36);assert.equal(root.own,2);assert.equal(tensor.total,27);assert.equal(tensor.own,8);assert.equal(r.total,18);assert.equal(r.actual,false);assert.equal(root.children.find(c=>c.label==='/empty').actual,true);
 assert.equal(root.children.find(c=>c.label==='/urn').children[0].children[0].iri,base+'/urn:example:data');
 assert.deepEqual(graph.tensorGraphCounts(base,rows).map(g=>g.iri),[base+'/tensor/r/a',base+'/tensor/r/b']);
 assert.throws(()=>graph.personalGraphTree(base,[...rows,rows[0]]),/Duplicate/);
 for(const iri of [base+'evil/tensor/r/a','https://store.example/ods/home/bob/query/tensor/r/x',base+'/bad>'])assert.equal(graph.isPersonalGraph(base,iri),false);
});
const guard=load('src/lib/personal-update-graph-guard.ts',{'../constants':load('src/constants.ts')});
const registry=load('src/lib/constants/graphs.ts',{'../../constants':load('src/constants.ts')});
const index=load('src/lib/personal-graph-index.ts',{'./personal-graph-tree':graph,'./personal-update-graph-guard':guard,'./constants/graphs':registry});
const lit=value=>({type:'literal',value:String(value)}),uri=value=>({type:'uri',value});
function bindings(data,boot=true){
 const entries=data.map((g,i)=>({entry:uri('urn:entry:'+i),description:uri('urn:desc:'+i),g:uri(g.iri),...(g.count===null?{}:{n:lit(g.count)})}));
 return boot?[{boot:lit(1)},...entries]:entries;
}
function fixture(data=rows,transform=(bindings)=>bindings,{boot=true,known=[],statistics}={}){
 const calls=[],writes=[];let catalog=data,initialized=boot;
 const api=load('src/lib/client-personal-graph-manager.ts',{'./personal-graph-tree':graph,'./personal-graph-index':index,'./constants/graphs':registry,'./graph-context':{graphServerStatusGraph:b=>b+'/graph/server-status'},'./client-personal-sparql':{
   personalContext:async()=>ctx,
   selectPersonal:async(q,c,s,source,authority,sc,validate)=>{s.throwIfAborted();assert.equal(c,ctx);assert.equal(sc,scope);assert.equal(authority,'view');calls.push(q);let result;
    if(q===index.catalogSelect(base))result=bindings(catalog,initialized);
    else if(q===index.catalogWitnessSelect(base,'members'))result=[{n:lit(catalog.length)}];
    else if(q===index.catalogWitnessSelect(base,'triples'))result=[{n:lit(55)}];
    else if(q.startsWith('SELECT DISTINCT ?g')){assert.doesNotMatch(q,/GRAPH \?g/);result=known.map(g=>({g:uri(g)}));}
    else if(statistics)result=statistics(q);
    else {assert.match(q,/SELECT \(COUNT\(\*\) AS \?n\) WHERE \{ GRAPH </);result=[{n:lit(0)}];}
    result=transform(result,q,calls.length);assert.equal(typeof validate,'function');validate(result);return result;},
   updatePersonal:async(q,s,_,source,session,authority,sc)=>{s.throwIfAborted();assert.equal(session,ctx.session);assert.equal(sc,scope);assert.equal(authority,'view');writes.push(q);if(q===index.bootstrapMarkerUpdate(base)){initialized=true;catalog=[...catalog,{iri:index.indexGraph(base),count:null},...known.filter(g=>!catalog.some(r=>r.iri===g)).map(iri=>({iri,count:null}))];}}
 }});return {api,calls,writes};
}
test('ordinary inventory reads only the bound SD/VoID index using independent witnesses, including unknown and empty counts',async()=>{
 const data=[...rows,{iri:base+'/unknown',count:null},{iri:base+'/index',count:null}],f=fixture(data),signal=new AbortController().signal;
 assert.deepEqual(await f.api.readPersonalGraphs(ctx,signal,scope),[...data.slice(0,-1),{iri:base+'/index',count:55}]);assert.equal(f.calls.length,3);for(const q of f.calls)assert.doesNotMatch(q,/GRAPH \?g/);assert.doesNotMatch(f.calls[2],/COUNT|\{\s*SELECT/);assert.equal(f.writes.length,0);
 assert.equal(graph.personalGraphTree(base,data).total,null);
});
test('one-time bootstrap checks only fixed known graphs and preserves existing entries',async()=>{
 const pending=base+'/tensor/new',f=fixture([],(x)=>x,{boot:false,known:[base+'#history',pending]});const result=await f.api.bootstrapPersonalGraphIndex(ctx,new AbortController().signal,scope,undefined,[pending]);
 assert.deepEqual(result,[{iri:base+'/index',count:55},{iri:base+'#history',count:null},{iri:pending,count:null}]);assert.ok(f.calls[3].includes(`<${pending}>`));assert.equal(f.calls.length,7);assert.equal(f.writes.length,2);assert.match(f.writes[0],/sparql-service-description#namedGraph/);assert.match(f.writes[1],/prov#Activity/);
 await f.api.bootstrapPersonalGraphIndex(ctx,new AbortController().signal,scope,undefined,[pending]);assert.equal(f.calls.length,14);assert.equal(f.writes.length,3);
});
test('Graph Manager clear/delete use explicit graph targets; bulk drop only indexed tensor/r/',async()=>{
 const f=fixture(),a=new AbortController();await f.api.mutatePersonalGraph(ctx,base+'/tensor','clear',a.signal,scope);await f.api.mutatePersonalGraph(ctx,base+'#history','delete',a.signal,scope);
 assert.equal(await f.api.deleteTensorGraphs(ctx,a.signal,scope),2);
 assert.deepEqual(f.writes,[`CLEAR SILENT GRAPH <${base}/tensor>`,`DROP SILENT GRAPH <${base}#history>`,`DROP SILENT GRAPH <${base}/tensor/r/a>`,`DROP SILENT GRAPH <${base}/tensor/r/b>`]);
 await assert.rejects(f.api.mutatePersonalGraph(ctx,base+'other','delete',a.signal,scope),/outside/);await assert.rejects(f.api.mutatePersonalGraph(ctx,base+'/index','delete',a.signal,scope),/protected/);a.abort();await assert.rejects(f.api.deleteTensorGraphs(ctx,a.signal,scope),/abort/i);assert.equal(f.writes.length,4);
});
test('malformed, foreign, duplicate, truncated or incomplete index responses block all bulk deletion',async()=>{
 for(const data of [[...rows,{iri:base+'foreign',count:1}],[...rows,rows[0]]]){const f=fixture(data);await assert.rejects(f.api.deleteTensorGraphs(ctx,new AbortController().signal,scope),/Invalid or duplicate/);assert.equal(f.writes.length,0);}
 for(const change of [()=>[],b=>b.slice(0,-1),b=>[{...b[0],n:lit('bad')}],b=>b.map((r,i)=>i===0?{...r,n:lit('1.5')}:r),b=>b.map((r,i)=>i===2?{...r,description:b[1].description}:r),b=>[...b,{boot:lit(1)}]]){
  const f=fixture(rows,(b,q)=>q===index.catalogSelect(base)?change(b):b);await assert.rejects(f.api.deleteTensorGraphs(ctx,new AbortController().signal,scope),/invalid|Invalid|Incomplete/);assert.equal(f.writes.length,0);
 }
 for(const bad of [[],[{n:lit('bad')}],[{n:lit(0)},{n:lit(rows.length)}],[{n:lit(0)}]]){
  const f=fixture(rows,(b,q)=>q===index.catalogWitnessSelect(base,'members')?bad:b);await assert.rejects(f.api.deleteTensorGraphs(ctx,new AbortController().signal,scope),/Invalid|Incomplete/);assert.equal(f.writes.length,0);
 }
 const f=fixture([]);assert.deepEqual(await f.api.readPersonalGraphs(ctx,new AbortController().signal,scope),[]);
});
test('plus registers only a valid suffix, checks exact graph count and rejects duplicates or traversal',async()=>{
 const f=fixture(),s=new AbortController().signal;
 assert.equal(await f.api.addPersonalSubgraph(ctx,base+'/tensor','child',s,scope),base+'/tensor/child');assert.equal(f.calls.length,4);assert.equal(f.writes.length,0);assert.match(f.calls[3],/GRAPH <[^>]+\/tensor\/child>/);
 for(const suffix of ['','..','.','x/y','#x','urn:x','%2e%2e','x>','x\n'])assert.throws(()=>index.subgraphIri(base,base,suffix),/suffix/);
 await assert.rejects(f.api.addPersonalSubgraph(ctx,base,'tensor',s,scope),/already registered/);
 assert.throws(()=>index.subgraphIri(base,base+'/index','x'),/reserved/);
});
test('catalog write maintenance recognizes only target templates; metadata uses public vocabulary and safe single-graph templates',async()=>{
 const target=base+'/a',readOnly=base+'/lookup';
 assert.deepEqual(index.indexMutation(base,`DELETE { GRAPH <${target}> { ?s ?p ?o } } WHERE { GRAPH <${readOnly}> { ?s ?p ?o } }`),{targets:[target],mode:'invalidate'});
 assert.deepEqual(index.indexMutation(base,`CLEAR SILENT GRAPH <${target}>`),{targets:[target],mode:0});
 assert.deepEqual(index.indexMutation(base,`DROP SILENT GRAPH <${target}>`),{targets:[target],mode:'drop'});
 assert.equal(index.indexMutation(base,`CLEAR GRAPH <${base}/index>`),undefined);
 for(const q of [await index.catalogUpsert(base,[target],'register'),await index.catalogUpsert(base,[target],'invalidate'),await index.catalogUpsert(base,[target],0),index.catalogDrop(base,target),index.bootstrapMarkerUpdate(base)]){
  const parsed=guard.inspectPersonalUpdateGraphs(q);assert.equal(parsed.hasImplicitGraph,false);assert.ok(parsed.graphs.every(g=>g===base+'/index'));assert.ok(guard.hasExplicitPersonalUpdateTemplates(parsed.structure));assert.match(q,/http:\/\/www.w3.org\/ns\/sparql-service-description#/);assert.doesNotMatch(q,/ggg.maestro|mui:/);
 }
});
test('failed index cannot expose stale destructive controls; UI exposes suffix dialog and cached unknown counts',()=>{
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');assert.match(ui,/!ctx\?\.personal\|\|!inventoryValid/);assert.match(ui,/tree&&ctx&&/);assert.match(ui,/personal=\{inventoryValid\?personal:undefined\}/);assert.match(ui,/"Unavailable"/);assert.doesNotMatch(ui,/Graphs registered in the personal SD\/VoID index/);assert.match(ui,/<ErrorDetails prefix="Graph Manager" error=\{error\}/);assert.match(ui,/<Plus className="size-4"\/>/);assert.match(ui,/Graph suffix/);assert.match(ui,/Refresh subtree and counts/);assert.match(ui,/const canMutate=!!personal&&node.actual&&!reserved/);
});
test('proxy admits only exact explicit single graph DROP with existing namespace and Status guards',()=>{
 const guard=load('src/lib/personal-update-graph-guard.ts',{'../constants':load('src/constants.ts')}),g=base+'/tensor/r/a';assert.equal(guard.explicitPersonalGraphDropTarget(`DROP GRAPH <${g}>`),g);assert.equal(guard.explicitPersonalGraphDropTarget(`DROP SILENT GRAPH <${g}>`),g);
 for(const q of ['DROP ALL','DROP DEFAULT','DROP NAMED','DROP GRAPH ?g',`DROP GRAPH <${g}>; DROP ALL`,`DROP GRAPH <${g}> #x\rDROP ALL`,`DROP SILENT ALL`,`DROP SILENT GRAPH <${g}>; DROP ALL`,`DROP GRAPH <${g}\\u0020>`])assert.equal(guard.explicitPersonalGraphDropTarget(q),undefined,q);
 const route=read('src/app/proxy/api/sparql/route.ts');assert.match(route,/graphs\.every\(within\)/);assert.match(route,/safeTemplates \|\| safeLoad \|\| safeDrop/);assert.match(route,/graphs\.includes\(resolveGraph\(GRAPH.STATUS,base\)\)/);
});
test('selected base ticks and thumb share logarithmic coordinates without changing the authored Scale',()=>{
 const {scaleTicks}=load('src/lib/tensor/scale-preview.ts'),{distanceScaleRange,scaleFromExponent}=load('src/lib/tensor/scale-suggestion.ts');
 assert.deepEqual(scaleTicks(0,4).map(t=>t.fraction),[0,.25,.5,.75,1]);assert.deepEqual(scaleTicks(0,4).map(t=>10**t.exponent),[1,10,100,1000,10000]);
 for(const b of [2,10,Math.E]){const r=distanceScaleRange([420],120,b),ticks=scaleTicks(r.min,r.max);assert.ok(Math.abs(scaleFromExponent(r.value,b)-120)<1e-9);assert.ok(ticks.every(t=>Math.abs(t.fraction-(t.exponent-r.min)/(r.max-r.min))<1e-12));}
 assert.deepEqual(scaleTicks(1,1),[]);
});
test('normalizer sensitivity matches kernels for registered scale-dependent formulas',()=>{
 const {scalePreview}=load('src/lib/tensor/scale-preview.ts');for(const s of [10,120,1000]){assert.equal(scalePreview('normalization.linear',0,s),1);assert.equal(scalePreview('normalization.linear',s,s),0);assert.equal(scalePreview('normalization.linear',s*2,s),0);assert.equal(scalePreview('normalization.reciprocal',s,s),.5);assert.equal(scalePreview('normalization.exponential',s,s),Math.exp(-1));assert.equal(scalePreview('normalization.gaussian',s*2,s),Math.exp(-4));}assert.ok(scalePreview('normalization.linear',5,100)>scalePreview('normalization.linear',5,10));assert.equal(scalePreview('unknown',1,10),undefined);
});
test('provider and Axis UI have generic mount, matching InputGroup controls, leading Tree indicators, and unified math',()=>{
 const manifest=JSON.parse(read('graph/manifest.json'));assert.equal(manifest['graph-manager/provider.ttl'],'shacl-policies');assert.match(read('graph/graph-manager/provider.ttl'),/a mui:Provider/);
 const bridge=read('src/lib/maestro-provider-dom.ts');assert.match(bridge,/scope.tab!=="view"\|\|scope.ribbon!=="perspectives:gttp:\/\/ggg.maestro.ui\/provider\/graph-manager"/);assert.match(bridge,/library=await import\("@\/canvas\/tab\/view\/personal-graph-manager"\);requireMountScope\(signal\)/);
 const toggle=read('src/components/ui/population-source-toggle.tsx');assert.match(toggle,/InputGroupButton[^>]*variant="ghost" size="icon-sm"/);assert.doesNotMatch(toggle,/ring-1 ring-inset|variant="outline"|border-r border-border/);
 const controller=read('src/canvas/utils/workspace-controller.tsx');assert.match(controller,/isRootCarrierRow&&<PopulationSourceToggles[^\n]+\n\s*\{NodeIcon/);
 const editor=read('src/components/ui/tensor-axis-editor.tsx');assert.match(editor,/param\.label\|\|param\.name/);assert.match(editor,/<MathNotation markup=\{distanceNotation\}/);assert.match(editor,/<MathNotation markup=\{normalizationNotation\}/);assert.match(editor,/const \[initialScale\]=useState/);
});
test('sensitivity preview labels both axes and distinguishes a finite zero from asymptotic decay',()=>{
 const editor=read('src/components/ui/tensor-axis-editor.tsx');assert.match(editor,/Normalized resemblance ν\(δ\)/);assert.match(editor,/Candidate value \(distance from prototype\)/);assert.match(editor,/Raw distance δ/);assert.match(editor,/controls how quickly resemblance falls to zero/);assert.match(editor,/controls how quickly resemblance approaches zero/);assert.match(editor,/rather than reaching zero at a finite distance/);
});
test('Sunburst reuses the separator visual tokens without replacing its resize buttons or handlers',()=>{
 const facet=read('src/canvas/left/facet-presentation.tsx');assert.match(facet,/outline outline-1 outline-border/);assert.match(facet,/pointer-events-none absolute left-1\/2 top-1\/2[^\n]*rounded-full bg-border group-hover:bg-primary/);assert.match(facet,/onPointerUp=\{finish\} onPointerCancel=\{finish\} onLostPointerCapture=\{finish\}/);assert.match(facet,/event\.currentTarget\.setPointerCapture\(event\.pointerId\)/);assert.doesNotMatch(facet,/<ResizablePanelGroup/);
});

test('Virtuoso aggregate mismatch regression: 15 entries and a separate scalar witness, no joined aggregate bindings',async()=>{
 const data=Array.from({length:15},(_,i)=>({iri:base+'/graph-'+i,count:i===3?56:null}));
 const f=fixture(data);assert.deepEqual(await f.api.readPersonalGraphs(ctx,new AbortController().signal,scope),data);
 assert.match(f.calls[0],/^SELECT \(COUNT\(DISTINCT \?entry\) AS \?n\)/);assert.match(f.calls[1],/^SELECT \(COUNT\(\*\) AS \?n\)/);
 assert.doesNotMatch(f.calls[2],/\?total|\?indexCount|COUNT|\{\s*SELECT/);
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');const tray=ui.slice(ui.indexOf('<ButtonGroup className="shrink-0"'),ui.indexOf('</ButtonGroup>'));
 assert.match(tray,/<RefreshCw className="size-4 animate-spin motion-reduce:animate-none"\/>:<FolderSync className="size-4"\/>[\s\S]*<ListChevronsDownUp[\s\S]*<ListChevronsUpDown[\s\S]*<Plus className="size-4"\/>[\s\S]*<X className="size-4"\/>[\s\S]*<Trash2 className="size-4"\/>/);
 assert.equal((tray.match(/variant="outline"/g)||[]).length,5);
 assert.equal((tray.match(/variant="destructive"/g)||[]).length,0);
 for(const label of ['Clear','Delete']){
  const button=tray.match(new RegExp(`<Button[^>]*aria-label=\\{\\\`${label} [^>]*>`))?.[0];
  assert.ok(button,label);assert.match(button,/variant="outline"/);assert.match(button,/className=\{destructiveStyle\}/);assert.match(ui,/destructiveStyle='text-destructive hover:bg-destructive\/10 hover:text-destructive/);assert.match(ui,/focus-visible:ring-destructive\/20/);assert.match(button,/size="icon-sm"/);
 }
 assert.match(ui,/<ConfirmAction open=\{action!==null\}/);
});

test('Graph Manager unknown counts stay distinct from zero and rollups remain unknown until descendants are measured',()=>{
 const data=[{iri:base+'/index',count:79},{iri:base+'/tensor',count:0},{iri:base+'/tensor/r/a',count:null}];
 const root=graph.personalGraphTree(base,data);assert.equal(root.total,null);const tensor=root.children.find(c=>c.label==='/tensor');assert.equal(tensor.own,0);assert.equal(tensor.total,null);assert.equal(tensor.children[0].total,null);
 assert.equal(graph.personalGraphTree(base,data.map(g=>({...g,count:g.count??3}))).total,82);
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');assert.match(ui,/n===null\?'—':n.toLocaleString\(\)/);assert.match(ui,/Refresh subtree and counts/);
});

test('node trays render only applicable actions, using one joined group and fresh subtree targets',()=>{
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');const tray=ui.slice(ui.indexOf('<ButtonGroup className="shrink-0"'),ui.indexOf('</ButtonGroup>'));
 assert.equal((tray.match(/<Button type="button"/g)||[]).length,5);assert.match(tray,/\{canAdd&&<Tooltip/);assert.match(tray,/\{canMutate&&<>/);assert.match(ui,/const canAdd=!!personal&&!reserved/);assert.match(ui,/const canMutate=!!personal&&node.actual&&!reserved&&node.iri!==resolveGraph\(GRAPH.STATUS,personal.base\)/);
 assert.match(ui,/onCount=\{iri=>void refresh\(true,iri\)\}/);assert.doesNotMatch(ui,/aria-label="Refresh index and counts"/);assert.doesNotMatch(ui,/<Calculator|disabled=\{busy\|\|reserved\}/);
 const root=graph.personalGraphTree(base,rows),tensor=root.children.find(c=>c.label==='/tensor'),virtual=tensor.children.find(c=>c.label==='/r');
 assert.deepEqual(graph.graphNodeCountTargets(virtual),[base+'/tensor/r/a',base+'/tensor/r/b']);assert.equal(graph.graphNodeCountTargets(root).length,rows.length);assert.ok(!graph.graphNodeCountTargets(virtual).includes(virtual.iri));
 assert.deepEqual(graph.graphSubtreeTargets([...rows,{iri:base+'/tensor/r/new',count:0}],virtual.iri),[base+'/tensor/r/a',base+'/tensor/r/b',base+'/tensor/r/new']);
 assert.match(ui,/readGraphServerInventory\(c,signal,scope,measure,page=>[\s\S]*graphSubtreeTargets\(rows,root\)/);
});
test('personal graph Home href uses the canonical Home reset on a supplied snapshot and exact personal endpoint',()=>{
 const tree={name:'query',attributes:{graph:'https://public.example/graph',addr:'https://public.example/graph@https://public.example/sparql',inference:'yes'},children:[{name:'class'},{name:'property'}]};let resets=0;
 const {personalGraphHomeHref}=load('src/lib/personal-graph-home.ts',{'./fct-query-api':{fctQueryTreeApi:{resetQuery(t){assert.equal(t,tree);resets++;return {...t,children:[{name:'text',text:''},{name:'view',attributes:{type:'list',offset:'0'}}]};}},serializeFctQuery:JSON.stringify},'./personal-graph-tree':graph,'./graph-server-directory':{validGraphServerUrl:s=>s.startsWith('https://')?s:null}});
 for(const g of [base,base+'/tensor',base+'#history',base+'/virtual']){
  const href=new URL(personalGraphHomeHref(tree,base,g,'https://store.example/sparql','https://maestro.example/?tab=2&history=old#old'));
  const q=JSON.parse(href.searchParams.get('q'));assert.equal(q.attributes.graph,g);assert.equal(q.attributes.addr,g+'@https://store.example/sparql');assert.equal(q.attributes.inference,'yes');assert.deepEqual(q.children.map(n=>n.name),['text','view']);assert.equal(href.searchParams.has('tab'),false);assert.equal(href.searchParams.has('history'),false);assert.equal(href.hash,'');
 }
 assert.equal(resets,4);assert.equal(tree.children.length,2);assert.equal(tree.children[0].name,'class');assert.throws(()=>personalGraphHomeHref(tree,base,base+'evil','https://store.example/sparql','https://maestro.example/'),/Invalid/);
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');assert.match(ui,/<a href=\{href\}/);assert.match(ui,/event.preventDefault\(\);onNavigate\(href\)/);assert.match(ui,/graphServerHomeHref\(sourceTree,iri\|\|\x27\$ALL\$\x27,ctx.endpoint/);assert.match(ui,/navigation.openShareUrl\(href\)/);
 assert.match(read('src/canvas/tab/view/page.tsx'),/onOpenShareUrl=\{workspace.openPinnedShareUrl\}/);assert.match(read('src/lib/maestro-provider-dom.ts'),/library.mountPersonalGraphManager\(target,signal,scope,providerShareNavigation\(signal\)\)/);
});

test('graph links serialize the real FCT Home reset without changing the authoritative live tree',()=>{
 const identity=load('src/lib/fct-node-identity.ts',{'../constants':load('src/constants.ts')});
 const address=load('src/lib/fct-execution-address.ts',{'../constants':load('src/constants.ts')});
 const dependencies=load('src/lib/fct-query-dependencies.ts',{'./fct-execution-address':address});
 const serialize=load('src/lib/fct-query-serialize.ts',{'./fct-node-identity':identity,'./fct-query-dependencies':dependencies,'./rdf-prefixes':{RDF_PREFIXES:[],compactRdfIri:()=>null}});
 const store=load('src/lib/fct-query.ts',{react:{useMemo:x=>x,useSyncExternalStore:()=>({})},'../constants':load('src/constants.ts'),'./fct-node-identity':identity,'./tensor/axis-authoring':load('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),'./fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},'./fct-query-serialize':serialize,'./fct-value-references':load('src/lib/fct-value-references.ts')});
 const {personalGraphHomeHref}=load('src/lib/personal-graph-home.ts',{'../constants':load('src/constants.ts'),'./fct-query-api':store,'./personal-graph-tree':graph,'./graph-server-directory':{validGraphServerUrl:s=>new URL(s).href}});
 const node=(id,name,attributes={},children=[],text)=>({id,name,attributes,children,text});
 const tree=identity.ensureFctQueryIds({name:'query',attributes:{id:'a',addr:'https://public.example/graph@https://public.example/sparql',graph:'https://public.example/graph',inference:'yes'},children:[node('b','class',{iri:'urn:class'}),node('c','property',{iri:'urn:predicate'},[node('d','value',{datatype:'uri'},[],'urn:value'),{...node('e','view',{type:'text',limit:'50',offset:'100'}),uiKey:'query-view'}]) ]});
 const before=JSON.stringify(tree),liveBefore=JSON.stringify(store.fctQueryTreeApi.getTree());
 for(const g of [base,base+'#history',base+'/virtual']){
  const q=new URL(personalGraphHomeHref(tree,base,g,'https://store.example/sparql','https://maestro.example/?tab=2')).searchParams.get('q');
  const expected=store.fctQueryTreeApi.resetQuery(tree);expected.attributes={...expected.attributes,graph:g,addr:g+'@https://store.example/sparql'};
  assert.equal(q,serialize.serializeFctQuery(expected));assert.match(q,/<view[^>]*type="list"[^>]*limit="50"[^>]*offset="0"/);assert.doesNotMatch(q,/<class|<property|<value|<text/);
 }
 assert.equal(JSON.stringify(tree),before);assert.equal(JSON.stringify(store.fctQueryTreeApi.getTree()),liveBefore);
});

test('VoID counts are independently rolled up, including zero and unknown, without claiming cross-graph distinctness',()=>{
 const data=[{iri:base+'/a',count:3,subjects:2,predicates:1,objects:2},{iri:base+'/a/b',count:5,subjects:3,predicates:2,objects:4},{iri:base+'/empty',count:0}];
 const root=graph.personalGraphTree(base,data);assert.deepEqual(root.rolled,{count:8,subjects:5,predicates:3,objects:6});
 const unknown=graph.personalGraphTree(base,[...data,{iri:base+'/unknown',count:4}]);assert.deepEqual(unknown.rolled,{count:12,subjects:null,predicates:null,objects:null});
 assert.throws(()=>graph.personalGraphTree(base,[{iri:base+'/bad',count:1,subjects:2}]),/Invalid/);
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');assert.match(ui,/subjects:'\?s',predicates:'\?p',objects:'\?o'/);assert.match(ui,/sum of per-graph distinct counts/);
});
test('public tree supports multiple origins, exact URI and URN paths, and an Everywhere root',()=>{
 const data=[{iri:'https://a.example:8000/g/a',count:3,subjects:2,predicates:1,objects:2},{iri:'https://b.example/g',count:4,subjects:2,predicates:2,objects:2},{iri:'urn:dataset:graph#x',count:1,subjects:1,predicates:1,objects:1}];
 const root=graph.graphServerTree('https://endpoint.example/sparql',data);assert.equal(root.iri,'');assert.equal(root.total,8);assert.equal(root.children.length,3);assert.deepEqual(graph.graphNodeCountTargets(root).sort(),data.map(g=>g.iri).sort());
 assert.deepEqual(graph.graphSubtreeTargets(data,'urn:dataset'),['urn:dataset:graph#x']);assert.deepEqual(graph.graphSubtreeTargets(data,''),data.map(g=>g.iri));
});
test('measured VoID statistics are all written, invalidated together and zeroed on CLEAR',async()=>{
 const g=base+'/a',stats={count:7,subjects:4,predicates:2,objects:6};const q=await index.catalogUpsert(base,[g],stats);
 for(const [key,n] of [['triples',7],['distinctSubjects',4],['properties',2],['distinctObjects',6]]){assert.ok(q.includes(`void#${key}> ${n}`));assert.ok(index.catalogSelect(base).includes(`void#${key}>`));assert.ok((await index.catalogUpsert(base,[g],0)).includes(`void#${key}> 0`));assert.ok((await index.catalogUpsert(base,[g],'invalidate')).includes(`void#${key}> ?old_`));}
 assert.match(index.graphStatisticsSelect(base,g),/COUNT\(DISTINCT \?s\) AS \?ns.*COUNT\(DISTINCT \?p\) AS \?np.*COUNT\(DISTINCT \?o\) AS \?no/);assert.throws(()=>index.graphStatisticsSelect(base,base+'other'),/outside/);
 assert.ok(guard.hasExplicitPersonalUpdateTemplates(guard.inspectPersonalUpdateGraphs(q).structure));
 const f=fixture(rows,(b,q)=>q===index.catalogSelect(base)?b.map(r=>r.g?.value===base?{...r,ns:lit(1),np:lit(1),no:lit(2)}:r):b);
 const data=await f.api.readPersonalGraphs(ctx,new AbortController().signal,scope);assert.deepEqual(data[0],{iri:base,count:2,subjects:1,predicates:1,objects:2});
 const valid=[{n:lit(7),ns:lit(4),np:lit(2),no:lit(6)}];assert.deepEqual(f.api.parseGraphStatistics(valid),stats);for(const bad of [[],[{}],[{...valid[0],no:lit(8)}],[{...valid[0],ns:lit('NaN')}], [...valid,...valid]])assert.throws(()=>f.api.parseGraphStatistics(bad),/Invalid/);
});
function serverFixture({registered=true,session=true,askFails=false,publicRows=[],discoveryRows=[],incomplete=false,respond}={}){
 const calls=[],publicEndpoint='https://public.example/sparql',personalEndpoint='https://store.example/sparql',authEndpoint='https://store.example/sparql-auth',sessionCtx={base,addr:base+'@'+authEndpoint,session:{graphStore:personalEndpoint}};
 let api;
 const transport=async (url,init)=>{assert.equal(url,'/proxy/api/sparql');assert.equal(init.signal.aborted,false);const body=JSON.parse(init.body);assert.ok(!body.personalRead&&!body.personalWrite&&!body.update);assert.equal(init.headers['x-maestro-component-retry'],'1');calls.push({kind:'public',body});const q=body.query;
  let data=publicRows;
  const offset=Number(/OFFSET (\d+)/.exec(q)?.[1]??0);
  if(q.includes('SELECT DISTINCT ?g WHERE')){const source=q.includes('GRAPH ?g')?discoveryRows:publicRows;data=[...new Map(source.map(row=>[row.g.value,{g:row.g}])).values()].slice(offset,offset+1000);}
  else if(q.includes('VALUES ?g')){const values=/VALUES \?g \{([^}]+)\}/.exec(q)?.[1]??'';data=publicRows.filter(row=>values.includes(`<${row.g.value}>`));}
  const result=respond?.(q,data)??{results:{bindings:data},incomplete};return new Response(JSON.stringify(result),{status:200});};
 api=load('src/lib/client-graph-server-inventory.ts',{'./client-personal-sparql':{personalContext:async()=>{if(!session)throw new Error('no session');return sessionCtx;},askPersonal:async(q,c,s,source,sc)=>{assert.equal(c,sessionCtx);assert.equal(sc,scope);s.throwIfAborted();calls.push({kind:'ask',query:q});if(askFails)throw new Error('denied');return registered;}},'./client-personal-graph-manager':{readPersonalGraphs:async()=>{calls.push({kind:'personal'});return rows;},measurePersonalGraph:async()=>{calls.push({kind:'measure-personal'});return {count:2,subjects:1,predicates:1,objects:2};},parseGraphStatistics:fixture().api.parseGraphStatistics,measureStatisticsWithFallback:fixture().api.measureStatisticsWithFallback,refreshPersonalGraphStatistics:fixture().api.refreshPersonalGraphStatistics},'./app-lifecycle/foreground-sparql':{foregroundSparqlTransport:sc=>{assert.equal(sc,scope);return transport;}},'./constants/graphs':registry,'./graph-server-directory':{validGraphServerUrl:s=>{try{return new URL(s).href;}catch{return null;}}},'./rdf-iri':load('src/lib/rdf-iri.ts'),'./personal-graph-tree':graph});
 return {api,calls,publicEndpoint,personalEndpoint,authEndpoint,sessionCtx};
}
test('personal registry ASK and matching restored session are both necessary; public reads cannot inherit write authority',async()=>{
 const s=new AbortController().signal,f=serverFixture();
 const c=await f.api.graphServerInventoryContext(f.personalEndpoint,s,scope);assert.equal(c.personal,f.sessionCtx);assert.match(f.calls[0].query,/^ASK WHERE/);assert.match(f.calls[0].query,/PersonalGraphServer/);assert.ok(f.calls[0].query.includes(f.personalEndpoint));assert.deepEqual(await f.api.readGraphServerInventory(c,s,scope),rows);
 const auth=await f.api.graphServerInventoryContext(f.authEndpoint,s,scope);assert.equal(auth.personal,f.sessionCtx);assert.ok(f.calls.at(-1).query.includes(f.personalEndpoint));
 const foreign=await f.api.graphServerInventoryContext(f.publicEndpoint,s,scope);assert.equal(foreign.personal,undefined);assert.match(foreign.notice,/no matching authenticated session/);
 const unregistered=serverFixture({registered:false});assert.equal((await unregistered.api.graphServerInventoryContext(unregistered.personalEndpoint,s,scope)).personal,undefined);
 const absent=serverFixture({session:false});assert.equal((await absent.api.graphServerInventoryContext(absent.publicEndpoint,s,scope)).personal,undefined);assert.equal(absent.calls.length,0);
 const denied=serverFixture({askFails:true});await assert.rejects(denied.api.graphServerInventoryContext(denied.personalEndpoint,s,scope),/denied/);assert.equal((await denied.api.graphServerInventoryContext(denied.publicEndpoint,s,scope)).personal,undefined);
});
test('public graph discovery reuses SD/VoID, remains read-only, and only explicitly falls back to bounded graph enumeration',async()=>{
 const signal=new AbortController().signal;const published=[{g:uri('urn:graph:x'),n:lit(10),ns:lit(6),np:lit(2),no:lit(8)}];const f=serverFixture({registered:false,publicRows:published});
 const c=await f.api.graphServerInventoryContext(f.publicEndpoint,signal,scope);assert.deepEqual(await f.api.readGraphServerInventory(c,signal,scope),[{iri:'urn:graph:x',count:10,subjects:6,predicates:2,objects:8}]);assert.match(f.calls.at(-1).body.query,/sd:namedGraph[\s\S]*void:distinctSubjects[\s\S]*void:properties[\s\S]*void:distinctObjects/);assert.doesNotMatch(f.calls.at(-1).body.query,/GRAPH \?g/);assert.equal(f.calls.at(-1).body.addr,'@'+f.publicEndpoint);
 const empty=serverFixture({registered:false,discoveryRows:[{g:uri('urn:graph:new')}]});const e=await empty.api.graphServerInventoryContext(empty.publicEndpoint,signal,scope);assert.deepEqual(await empty.api.readGraphServerInventory(e,signal,scope),[]);assert.equal(empty.calls.length,2);assert.deepEqual(await empty.api.readGraphServerInventory(e,signal,scope,true),[{iri:'urn:graph:new',count:null,subjects:null,predicates:null,objects:null}]);assert.match(empty.calls.at(-1).body.query,/GRAPH \?g.*LIMIT 1000 OFFSET 0/);
 const bad=serverFixture({incomplete:true});await assert.rejects(bad.api.readGraphServerInventory({endpoint:bad.publicEndpoint},signal,scope),/incomplete/);
 assert.throws(()=>f.api.parsePublishedNamedGraphs(f.publicEndpoint,[...published,{...published[0],n:lit(11)}]),/Conflicting/);
 assert.deepEqual(f.api.parsePublishedNamedGraphs(f.publicEndpoint,Array(1001).fill(published[0])),[{iri:'urn:graph:x',count:10,subjects:6,predicates:2,objects:8}]);
 const stats=serverFixture({publicRows:[{n:lit(10),ns:lit(6),np:lit(2),no:lit(8)}]});assert.deepEqual(await stats.api.measureGraphServerGraph({endpoint:stats.publicEndpoint},'urn:graph:x',signal,scope),{count:10,subjects:6,predicates:2,objects:8});assert.match(stats.calls[0].body.query,/GRAPH <urn:graph:x>/);assert.throws(()=>stats.api.publicGraphStatisticsSelect('urn:x> }'),/Invalid/);
});

test('public named-graph inventory pages 1000 distinct graph identities and hydrates metadata independently',async()=>{
 const data=Array.from({length:2001},(_,i)=>({g:uri('urn:graph:'+String(i).padStart(4,'0')),n:lit(5),ns:lit(2),np:lit(1),no:lit(3)}));
 // A graph can have multiple metadata rows; they must not consume page slots.
 const published=[data[0],{g:data[0].g,n:lit(5)},...data.slice(1)];
 const f=serverFixture({publicRows:published}),pages=[];const signal=new AbortController().signal;
 const result=await f.api.readGraphServerInventory({endpoint:f.publicEndpoint},signal,scope,false,rows=>pages.push(rows.length));
 assert.equal(result.length,2001);assert.deepEqual(pages,[1000,2000,2001]);assert.deepEqual(result.map(row=>row.iri),data.map(row=>row.g.value));
 assert.deepEqual(f.calls.filter(c=>c.body.query.includes('SELECT DISTINCT ?g WHERE')).map(c=>Number(/OFFSET (\d+)/.exec(c.body.query)[1])),[0,1000,2000]);
 assert.ok(f.calls.every(c=>c.body.query.length<=100000));assert.ok(f.calls.filter(c=>c.body.query.includes('VALUES ?g')).every(c=>!c.body.query.includes('OFFSET')));
 const fallback=serverFixture({discoveryRows:data});assert.equal((await fallback.api.readGraphServerInventory({endpoint:fallback.publicEndpoint},signal,scope,true)).length,2001);
 const exact=serverFixture({discoveryRows:data.slice(0,2000)});assert.equal((await exact.api.readGraphServerInventory({endpoint:exact.publicEndpoint},signal,scope,true)).length,2000);assert.match(exact.calls.at(-1).body.query,/OFFSET 2000/);
 const duplicate=serverFixture({publicRows:data,respond:(q,d)=>q.includes('OFFSET 1000')?{results:{bindings:[{g:data[0].g}]}}:undefined});await assert.rejects(duplicate.api.readGraphServerInventory({endpoint:duplicate.publicEndpoint},signal,scope),/overlapping/);
 const incomplete=serverFixture({publicRows:data,respond:(q,d)=>q.includes('OFFSET 1000')?{results:{bindings:[]},incomplete:true}:undefined});await assert.rejects(incomplete.api.readGraphServerInventory({endpoint:incomplete.publicEndpoint},signal,scope),/incomplete/);
 const missing=serverFixture({publicRows:data,respond:(q,d)=>q.includes('VALUES ?g')?{results:{bindings:d.slice(1)}}:undefined});await assert.rejects(missing.api.readGraphServerInventory({endpoint:missing.publicEndpoint},signal,scope),/Incomplete named graph metadata/);
 const controller=new AbortController();const aborted=serverFixture({publicRows:data});await assert.rejects(aborted.api.readGraphServerInventory({endpoint:aborted.publicEndpoint},controller.signal,scope,false,()=>controller.abort()),{name:'AbortError'});assert.equal(aborted.calls.filter(c=>c.body.query.includes('OFFSET')).length,1);
});
test('incomplete combined statistic fallback is bounded, retains successful and cached values, and honors cancellation',async()=>{
 const signal=new AbortController().signal;
 const f=serverFixture({respond:q=>q.includes('AS ?n) (COUNT')?{results:{bindings:[]},incomplete:true}:q.includes('AS ?ns')?{results:{bindings:[]},incomplete:true}:q.includes('AS ?n)')?{results:{bindings:[{n:lit(20)}]}}:q.includes('AS ?np')?{results:{bindings:[{np:lit(3)}]}}:{results:{bindings:[{no:lit(10)}]}}});
 const result=await f.api.refreshGraphServerStatistics({endpoint:f.publicEndpoint},'urn:graph:x',{count:null,subjects:7},signal,scope);
 assert.deepEqual(result.statistics,{count:20,subjects:7,predicates:3,objects:10});assert.deepEqual(result.measured,['count','predicates','objects']);assert.equal(result.errors.length,2);assert.equal(f.calls.length,5);assert.match(result.errors[1],/subjects:.*incomplete response/);
 const fast=serverFixture({publicRows:[{n:lit(10),ns:lit(6),np:lit(2),no:lit(8)}]});assert.equal((await fast.api.refreshGraphServerStatistics({endpoint:fast.publicEndpoint},'urn:graph:x',{count:null},signal,scope)).errors.length,0);assert.equal(fast.calls.length,1);
 const m=fixture().api;let calls=0;await assert.rejects(m.measureStatisticsWithFallback(async()=>{calls++;throw Error('HTTP 401 unauthorized');},'GRAPH <urn:g> { ?s ?p ?o }',{count:null},signal),/401/);assert.equal(calls,1);
 const a=new AbortController();await assert.rejects(m.measureStatisticsWithFallback(async()=>{a.abort();throw Error('Personal SPARQL query returned an incomplete result.');},'GRAPH <urn:g> { ?s ?p ?o }',{count:null},a.signal),{name:'AbortError'});
 const bad=await m.measureStatisticsWithFallback(async q=>{if(q.includes('AS ?n) (COUNT'))throw Error('Personal SPARQL query returned an incomplete result.');const alias=/AS (\?\w+)/.exec(q)[1].slice(1);return [{[alias]:lit(alias==='n'?1:2)}];},'GRAPH <urn:g> { ?s ?p ?o }',{count:null},signal);assert.deepEqual(bad.statistics,{count:1,subjects:null,predicates:null,objects:null});assert.ok(bad.errors.length>1);
});
test('recursive graph expansion preserves sibling state and does not re-open contracted descendants',()=>{
 const root=graph.personalGraphTree(base,rows),tensor=root.children.find(n=>n.label==='/tensor'),r=tensor.children.find(n=>n.label==='/r');
 const sibling=base+'/urn';const initial=new Set([sibling]);const collapsed=graph.setSubtreeExpanded(initial,tensor,false);assert.ok(collapsed.has(tensor.iri)&&collapsed.has(r.iri)&&collapsed.has(sibling));assert.deepEqual([...initial],[sibling]);
 const opened=graph.setSubtreeExpanded(collapsed,tensor,true);assert.deepEqual([...opened],[sibling]);assert.deepEqual(graph.branchGraphIds(r.children[0]),[]);
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');assert.match(ui,/branch&&<Tooltip>[\s\S]*ListChevronsDownUp[\s\S]*ListChevronsUpDown/);assert.match(ui,/nodeError&&<ErrorDetails[^>]*iconOnly/);assert.match(ui,/aria-busy=\{loading\}/);assert.doesNotMatch(ui,/Reading or updating graphs|Graphs registered in the personal SD\/VoID index/);
});

test('authenticated personal fallback displays incomplete statistics without persisting them',async()=>{
 const signal=new AbortController().signal,target=base+'/a';
 const f=fixture(rows,x=>x,{statistics:q=>{if(q.includes('AS ?n) (COUNT')||q.includes('AS ?ns'))throw Error('Personal SPARQL query returned an incomplete result.');const alias=/AS (\?\w+)/.exec(q)[1].slice(1);return [{[alias]:lit({n:10,np:2,no:6}[alias])}];}});
 const result=await f.api.refreshPersonalGraphStatistics(ctx,target,{count:null,subjects:3},signal,scope);
 assert.deepEqual(result.statistics,{count:10,subjects:3,predicates:2,objects:6});assert.equal(f.calls.length,5);assert.equal(f.writes.length,0);assert.equal(result.incomplete,true);
 const bad=fixture(rows,x=>x,{statistics:()=>{throw Error('Personal SPARQL query returned an incomplete result.');}});assert.equal((await bad.api.refreshPersonalGraphStatistics(ctx,target,{count:null},signal,scope)).errors.length,5);assert.equal(bad.writes.length,0);
 const complete=fixture(rows,x=>x,{statistics:()=>[{n:lit(10),ns:lit(6),np:lit(2),no:lit(8)}]});
 await complete.api.refreshPersonalGraphStatistics(ctx,target,{count:null},signal,scope);assert.equal(complete.writes.length,0);
 await complete.api.refreshPersonalGraphStatistics(ctx,target,{count:null},signal,scope,true);assert.equal(complete.writes.length,1);assert.match(complete.writes[0],/void#triples> 10/);
});

test('Graph Manager refresh glyph and header follow shared Maestro styling; Sheet preferences precede panel mount',()=>{
 const ui=fs.readFileSync('src/canvas/tab/view/personal-graph-manager.tsx','utf8'),css=fs.readFileSync('src/app/globals.css','utf8'),workspace=fs.readFileSync('src/canvas/workspace.tsx','utf8'),layout=fs.readFileSync('src/canvas/browse-pane-layout.tsx','utf8');
 assert.match(ui,/loading\?<RefreshCw className="size-4 animate-spin motion-reduce:animate-none"\/>:<FolderSync className="size-4"\/>/);assert.match(ui,/bg-muted\/70 py-2 text-xs font-semibold/);assert.match(css,/svg\.lucide \{ stroke-width: var\(--maestro-icon-stroke-width\)/);assert.match(workspace,/browsePanePreference.loaded && <BrowsePanePositionContext.Provider/);assert.match(layout,/setPreference\(\{order:readBrowsePaneOrder[\s\S]*sizes:readBrowsePaneSizes[\s\S]*loaded:true\}/);
});

test('Anytime refresh keeps returned zero and numbers without persisting incomplete measurements',async()=>{
 const signal=new AbortController().signal,m=fixture().api;
 const result=await m.measureStatisticsWithFallback(async(q,report)=>{report('Anytime incomplete result');if(q.includes('AS ?n) (COUNT'))return [{n:lit(0),ns:lit(2),np:lit(1),no:lit(3)}];return [];},'GRAPH <urn:g> { ?s ?p ?o }',{count:99,subjects:30,predicates:3,objects:40},signal);
 assert.deepEqual(result.statistics,{count:0,subjects:2,predicates:1,objects:3});assert.equal(result.incomplete,true);
 const ui=read('src/canvas/tab/view/personal-graph-manager.tsx');assert.match(ui,/IncompleteWidgetIndicator source="GraphManager"[^\n]*\/>Graph/);assert.doesNotMatch(ui,/~\$\{countText/);
});


test('personal graph index reads are deferred to the approved Graph Manager perspective mount',()=>{
 const bridge=read('src/lib/maestro-provider-dom.ts');
 const manager=read('src/canvas/tab/view/personal-graph-manager.tsx');
 const inventory=read('src/lib/client-graph-server-inventory.ts');
 assert.match(bridge,/scope\.tab!=="view"\|\|scope\.ribbon!=="perspectives:gttp:\/\/ggg\.maestro\.ui\/provider\/graph-manager"/);
 assert.match(bridge,/import\("@\/canvas\/tab\/view\/personal-graph-manager"\)/);
 assert.match(manager,/useEffect\(\(\)=>\{void refresh\(\);\},\[signal\]\)/);
 assert.match(inventory,/if\(c\.personal\)return readPersonalGraphs\(c\.personal,signal,scope,onIncomplete\)/);
});

test('personal Tensor registry is read by Resemblance, not Analyze property synset',()=>{
 const analyze=read('src/canvas/tab/analyze/property-synset.tsx');
 const registry=read('src/lib/tensor/provider-registry.ts');
 const resemblance=read('src/canvas/tab/view/resemblance-provider.tsx');
 assert.doesNotMatch(analyze,/loadTensorRegistry|providerTensorRegistry/);
 assert.match(registry,/loadTensorRegistry\(signal/);
 assert.match(resemblance,/providerTensorRegistry\(api,signal/);
});
