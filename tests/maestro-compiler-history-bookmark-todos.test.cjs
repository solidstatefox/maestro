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
const presentation=load('src/lib/tensor/resemblance-presentation.ts',{'../provider-workspace-furniture':{},'../sankey-query-tree':load('src/lib/sankey-query-tree.ts')});
const term=value=>({type:'uri',value});
function geometry(){
 const axes=['a','b','c','d'].map(id=>({branch:{id,iri:`urn:${id}`},features:[{id:`f${id}`,term:term(`urn:prototype:${id}`),children:[]}]}));
 const child={score:.9};const pair=(name,closeness,extra={})=>({candidate:term(`urn:${name}`),candidateKey:name,state:'scored',closeness,...extra});
 const trace={axes:axes.map(({branch,features})=>({branchId:branch.id,features:[{featureId:features[0].id,state:'scored',closeness:.9,winner:'winner',winners:['winner'],pairs:branch.id==='a'?[pair('winner',.9,{child}),pair('loser',.2),pair('unknown',null,{state:'unknown'})]:[pair('winner',.9)]}]}))};
 return {child,trace,geom:presentation.makeSpiderGeometry(axes,[{key:'urn:r',label:'R',color:'#123456',trace}],x=>x)};
}
test('interpolation off shows only the max-pooled primary vertices; all pair values and identities survive',()=>{
 const {geom,trace,child}=geometry(),before=JSON.stringify({geom,trace});
 const off=presentation.projectSpiderInterpolation(geom,'off');
 assert.equal(off.series[1].vertices.length,4);
 const v=off.series[1].vertices[0];assert.equal(v.radius,.9);assert.equal(v.child,child);assert.equal(v.term.value,'urn:winner');
 assert.deepEqual(v.values.map(x=>[x.label,x.closeness,x.state,x.winner]),[['urn:winner',.9,'scored',true],['urn:loser',.2,'scored',false],['urn:unknown',null,'unknown',false]]);
 assert.equal(JSON.stringify({geom,trace}),before);
 assert.equal(presentation.projectSpiderInterpolation(geom,'concave'),geom);
});
test('convex display reflects inward radial samples outside the anchor chord, without changing measured scores or prototype',()=>{
 const {geom,trace}=geometry(),before=JSON.stringify({geom,trace});
 const convex=presentation.projectSpiderInterpolation(geom,'convex');
 assert.equal(convex.series[0],geom.series[0]);
 assert.equal(convex.series[1].vertices[0],geom.series[1].vertices[0]);
 const alternative=convex.series[1].vertices[1];assert.equal(alternative.angle,45);assert.equal(alternative.radius,.2);
 assert.ok(alternative.displayRadius>.9/Math.sqrt(2)&&alternative.displayRadius<=1);
 assert.equal(alternative.term.value,'urn:loser');assert.equal(JSON.stringify({geom,trace}),before);
 assert.equal(presentation.projectSpiderInterpolation({anchors:[geom.anchors[0]],series:[]},'convex').anchors.length,1);
});
test('display controls share one setting across focus and child geometry; chart uses Shadcn tooltips without native title',()=>{
 const provider=read('src/canvas/tab/view/resemblance-provider.tsx'),radar=read('src/components/ui/radar-presentation.tsx');
 assert.match(provider,/<Switch checked=\{interpolation.enabled\}/);assert.match(provider,/Show interpolation/);
 assert.match(provider,/interpolation.enabled&&<ToggleGroup type="single"/);assert.match(provider,/value="concave">Concave/);assert.match(provider,/value="convex">Convex/);
 assert.match(provider,/useSpiderProjection\(worker,baseGeometry,interpolationMode,signal/);assert.match(provider,/useSpiderProjection\(worker,child&&child.ref===childRef\?child.geometry:undefined,interpolationMode,signal/);assert.match(provider,/worker.call\("project",\{geometry:/);assert.match(read("src/lib/tensor/resemblance.worker.ts"),/prepareSpiderGeometry\(projectSpiderInterpolation/);assert.match(read("src/lib/tensor/resemblance.worker.ts"),/focusedPageGeometry\(population!/);
 assert.match(provider,/memories.values\(\).next\(\).value\?\.interpolation/);
 assert.match(radar,/pointerHit&&<Tooltip open>/);assert.match(radar,/onFocus=\{inspect\}/);assert.match(radar,/onMouseEnter=\{inspect\}/);assert.match(radar,/v.values!\.slice\(offset,offset\+size\)\.map/);assert.match(radar,/v.displayRadius\?\?v.radius/);assert.doesNotMatch(radar,/<title\b|\btitle\s*=/);
 assert.match(radar,/v.radius\*100/);
});
const {historyArchiveText,historyMergeStatements,validateHistoryArchive}=load('src/lib/history-archive.ts');
const vfct='https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#',rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#',b='http://www.w3.org/2002/01/bookmark#';
const triple=(s,p,o)=>({s:term(s),p:term(p),o:typeof o==='string'?term(o):o});
const lit=(value,datatype)=>({type:'literal',value,datatype});
const visit=(id='urn:visit')=>[triple(id,rdf+'type',vfct+'QueryHistoryVisit'),triple(id,vfct+'historyQueryXML',lit('<query><axis/></query>')),triple(id,vfct+'historyCreated',lit('2026-11-28T00:00:00Z','http://www.w3.org/2001/XMLSchema#dateTime')),triple(id,b+'recalls',id+'/query'),triple(id+'/query',rdf+'type',vfct+'query'),triple(id+'/query',rdf+'value',lit('<query><axis/></query>')),triple(id,'gttp://ggg.maestro.ecosys/ns/ui#head','urn:bookmark')];
test('Turtle History archive preserves axis XML, language, datatype, graph-independent visit and bookmark links; merge idempotent',()=>{
 const v=visit();v.push(triple('urn:visit','urn:label',{type:'literal',value:'Bonjour','xml:lang':'fr'}));
 validateHistoryArchive(v);const text=historyArchiveText(v);assert.match(text,/<query><axis\/><\/query>/);assert.match(text,/"Bonjour"@fr/);assert.match(text,/\^\^<http:\/\/www.w3.org\/2001\/XMLSchema#dateTime>/);assert.match(text,/<urn:bookmark>/);
 assert.deepEqual(historyMergeStatements(v,v),[]);assert.equal(historyMergeStatements(visit('urn:other'),v).length,7);
 assert.throws(()=>historyMergeStatements([...v,triple('urn:visit','urn:new',lit('conflict'))],v),/conflicts/);
 assert.throws(()=>validateHistoryArchive([...v,triple('urn:unrelated','urn:p','urn:o')]),/outside History/);
 assert.throws(()=>validateHistoryArchive(v.filter(t=>t.s.value!=='urn:visit/query')),/Incomplete History projection/);
 assert.throws(()=>validateHistoryArchive(v.filter(t=>t.p.value!==vfct+'historyCreated')),/Invalid History visit/);
});
test('Bookmark metadata and projection are one authorized bounded update, while unrelated graph edits retain the old limit',()=>{
 const {bookmarkSaveUpdate}=load('src/lib/bookmark-save-update.ts');const guard=load('src/lib/personal-update-graph-guard.ts');
 const g='urn:personal:bookmarks',update=bookmarkSaveUpdate(`<${g}>`,'<urn:visit>',`<${b}recalls>`,`<${vfct}child>`,`<${vfct}attribute>`,['<urn:old>'],['<urn:visit> <urn:p> "new"'],['<urn:visit> <urn:projection> "'+ 'x'.repeat(130_000)+'"']);
 const inspect=guard.inspectPersonalUpdateGraphs(update);assert.equal(inspect.hasImplicitGraph,false);assert.ok(inspect.graphs.every(x=>x===g));assert.equal(guard.hasExplicitPersonalUpdateTemplates(inspect.structure),true);
 assert.ok(update.length>100_000);assert.equal(guard.personalUpdateLengthLimit(update,g),2_000_000);assert.equal(guard.personalUpdateLengthLimit(update,'urn:other'),100_000);
 assert.equal(guard.personalUpdateLengthLimit('DELETE { GRAPH <urn:other> { ?s ?p ?o } } WHERE { GRAPH <urn:other> {?s ?p ?o} }',g),100_000);
 const favorites=read('src/lib/client-query-favorites.ts');const section=favorites.slice(favorites.indexOf('if (action === "update")'),favorites.indexOf('if (action === "visit")'));
 assert.equal((section.match(/await writePersonal\(/g)||[]).length,1);assert.match(section,/bookmarkSaveUpdate/);
});
test('Axis metadata is explicitly ignored in ordinary compilers; Tensor authoring remains exact',()=>{
 const count=read('src/lib/fct-count-sparql.ts'),translator=read('src/lib/fct-sparql-translator.ts'),numeric=read('src/canvas/left/personal-numeric-facet.tsx');
 assert.match(count,/tree = cloneFctQueryTree\(tree, "data"\)/);assert.match(count,/case "axis":[^\n]*\n\s*break;/);assert.match(translator,/if \(childName === "axis"\) continue/);assert.match(translator,/node.name === "a" \|\| node.name === "axis"/);
 assert.match(numeric,/cloneFctQueryTree\(tree, "data"\)/);assert.match(numeric,/No finite numeric values/);
 const xml=read('src/lib/tensor/compiler.ts');assert.match(xml,/axis/);
});
test('deferred presentation changes keep Axis color and scope and use existing SHACL parameter label',()=>{
 const controller=read('src/canvas/utils/workspace-controller.tsx'),editor=read('src/components/ui/tensor-axis-editor.tsx'),panes=read('src/canvas/tab/view/provider-workspace-panes.tsx'),sheet=read('src/canvas/sheet/settings-pane.tsx');
 assert.match(controller,/node.children.some\(child => child.name === "axis"\)/);assert.match(controller,/<ChartRadar className="mt-0.5 size-4 shrink-0"/);
 assert.match(editor,/Scale is a reference magnitude for the distance function's output/);assert.match(editor,/10¹/);assert.match(editor,/10⁵/);
 assert.match(panes,/editorTab === "axis"/);assert.match(panes,/prototype blank node \(bnode\)/);assert.match(sheet,/<HistoryTransferControls/);
});
