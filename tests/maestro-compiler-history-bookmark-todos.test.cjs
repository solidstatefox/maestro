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
 const child={axes:[]};const pair=(name,closeness,extra={})=>({candidate:term(`urn:${name}`),candidateKey:name,state:'scored',closeness,...extra});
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
 const {bookmarkSaveUpdate}=load('src/lib/bookmark-save-update.ts');const guard=load('src/lib/personal-update-graph-guard.ts',{'../constants':load('src/constants.ts')});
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

const paged=load('src/lib/paged-rdf-archive.ts');
const batches=load('src/lib/rdf-archive-batches.ts',{'./history-archive':load('src/lib/history-archive.ts'),'./paged-rdf-archive':paged});
const zip=load('src/lib/rdf-archive-zip.ts');
test('RDF export reads complete 20k pages and preserves all distinct rows in ZIP entries',async()=>{
 const triples=Array.from({length:40001},(_,i)=>triple('urn:s:'+String(i).padStart(5,'0'),'urn:p','urn:o'));
 const queries=[];const got=await paged.readRdfArchive('urn:graph',async q=>{queries.push(q);if(q.includes('COUNT'))return [{ct:lit(String(triples.length))}];const off=Number(/OFFSET (\d+)/.exec(q)[1]);assert.match(q,/LIMIT 20000/);return triples.slice(off,off+20000);},new AbortController().signal);
 assert.deepEqual(got,triples);assert.equal(queries.length,5);
 const hs=batches.historyBatchEntries(got),bs=batches.bookmarkBatchEntries(got);
 assert.deepEqual(hs.map(e=>e.content.trim().split('\n').length),[20000,20000,1]);assert.deepEqual(bs.map(e=>JSON.parse(e.content).triples.length),[20000,20000,1]);
 const blob=zip.archiveZip(bs);assert.equal(blob.type,'application/zip');const data=Buffer.from(await blob.arrayBuffer());assert.equal(data.readUInt32LE(0),0x04034b50);assert.equal(data.readUInt32LE(data.length-22),0x06054b50);assert.equal(data.readUInt16LE(data.length-12),3);
});
test('archive rejects duplicate, truncated, changed and cancelled reads',async()=>{
 const row=triple('urn:s','urn:p','urn:o');const signal=new AbortController().signal;
 await assert.rejects(paged.readRdfArchive('urn:g',async q=>q.includes('COUNT')?[{ct:lit('2')}]:[row,row],signal),/Duplicate/);
 await assert.rejects(paged.readRdfArchive('urn:g',async q=>q.includes('COUNT')?[{ct:lit('2')}]:[],signal),/Incomplete/);
 await assert.rejects(paged.readRdfArchive('urn:g',async q=>q.includes('COUNT')?[{ct:lit(q.includes('verify')?'2':'1')}]:[row],signal),/changed/);
 const c=new AbortController();c.abort();await assert.rejects(paged.readRdfArchive('urn:g',async()=>{throw Error('unexpected request');},c.signal),/abort/i);
});
test('Scale suggestion and editable reference range preserve positive authored scales',()=>{
 const {suggestedDistanceScale,distanceScaleRange,scaleFromExponent}=load('src/lib/tensor/scale-suggestion.ts');
 assert.equal(suggestedDistanceScale([83571]),10000);assert.equal(suggestedDistanceScale([38]),10);assert.equal(suggestedDistanceScale([-420]),100);assert.equal(suggestedDistanceScale([.035]),.01);assert.equal(suggestedDistanceScale([0,NaN]),undefined);
 for(const base of [2,Math.E,10]){
  const range=distanceScaleRange([420],67.906,base);assert.ok(Math.abs(scaleFromExponent(range.value,base)-67.906)<1e-8);assert.ok(scaleFromExponent(range.max,base)>420);
  const larger=distanceScaleRange([420],1e12,base);assert.ok(larger.max>=larger.value);assert.ok(Math.abs(scaleFromExponent(larger.value,base)/1e12-1)<1e-10);
 }
 assert.equal(distanceScaleRange([420],100,1),undefined);assert.ok(distanceScaleRange([0],0));
});
test('Axis Penalties label and root matrix retain registry semantics and shadcn controls',()=>{
 const s=read('src/components/ui/tensor-axis-editor.tsx');assert.match(s,/>Penalties<\/TabsTrigger>/);assert.match(s,/penaltyMatrix=\{root\}/);assert.match(s,/dimension\+direction/);assert.match(s,/specification\?<Tooltip>/);assert.match(s,/stretchy="true"/);assert.match(s,/<Label htmlFor=\{id\}/);
});

test('native browser confirmations are absent and shared confirmation exposes both actions',()=>{
 const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(`${dir}/${e.name}`):[`${dir}/${e.name}`]);
 for(const f of [...walk('src'),...walk('graph')].filter(f=>/\.(tsx?|jsx?|ttl|xsl)$/.test(f)))assert.doesNotMatch(read(f),/\b(?:window|globalThis|self)\s*\.\s*(?:confirm|alert|prompt)\s*\(/,f);
 const shared=read('src/components/ui/confirm-action.tsx');assert.match(shared,/<AlertDialogFooter>/);assert.match(shared,/<AlertDialogCancel>Cancel/);assert.match(shared,/<AlertDialogAction variant="destructive"/);
});
test('shared Browse Record click capture routes Shift+property through existing Go To path',()=>{
 const pane=read('src/canvas/right/pane.tsx'),workspace=read('src/canvas/utils/workspace-controller.tsx');assert.match(pane,/event.shiftKey && sessionIndex===0/);assert.match(pane,/navigateResultBadge\(picked.statement.predicate,undefined,picked.statement.direction/);assert.match(workspace,/else if \(!term\) \{/);assert.match(workspace,/setRoleFilter\(nextTree, predicate, true\)/);
});
test('Organisation policy covers FOAF and both Schema.org namespaces and shares one mixed-vocabulary formatter',()=>{
 const ttl=read('graph/dbpedia/maestro-dbpedia-policies.ttl');const policy=ttl.split('shacl/policy/dbpedia-organisation>')[1].split(' .')[0];assert.match(policy,/dbo:Organisation, foaf:Organization, schema1:Organization, schemahttps:Organization/);
 const shape=ttl.split('shape#DbpediaOrganisationRecordShape> a sh:NodeShape')[1].split(' .')[0];assert.match(shape,/sh:or/);for(const n of ['rdfs:label','foaf:name','schema1:name','schemahttps:name'])assert.ok(shape.includes(n));
 const xsl=ttl.split('template#DbpediaOrganisationRecordTemplate> rdfs:label')[1].split('rdf:value """')[1].split('"""')[0];assert.match(xsl,/name="m:organisation-field"/);assert.match(xsl,/xsl:for-each-group select="\$matches"/);assert.match(xsl,/data-maestro-predicate="\{\$predicate\}"/);for(const n of ['http://xmlns.com/foaf/0.1/member','http://schema.org/employee','https://schema.org/parentOrganization'])assert.ok(xsl.includes(n));
});

const sourceRegistry=load('src/lib/population-source.ts');
const sourceNs='gttp://ggg.maestro.ecosys/ns/ui#';
const offer={uri:'urn:approved-provider',populationSource:sourceNs+'TensorPopulationSource',nodeTogglePlacement:sourceNs+'RootNode',nodeToggleIcon:'mirror-round'};
test('registered Population Source toggle is provider contributed, rejects unknown and conflicting actions',()=>{
 const {populationSourceToggles,populationSourceEnabled,populationSourceToggleMutation}=sourceRegistry;
 const [toggle]=populationSourceToggles([offer]);assert.equal(toggle.source.attribute,'tensor');assert.equal(toggle.icon,'mirror-round');
 assert.equal(populationSourceEnabled({},toggle.source),false);assert.equal(populationSourceEnabled({tensor:'false'},toggle.source),false);assert.equal(populationSourceEnabled({tensor:'1'},toggle.source),true);
 assert.deepEqual(populationSourceToggleMutation([offer],offer.uri,offer.populationSource,{}),{attribute:'tensor',value:'true'});
 assert.deepEqual(populationSourceToggleMutation([offer],offer.uri,offer.populationSource,{tensor:'true'}),{attribute:'tensor',value:'false'});
 assert.equal(populationSourceToggleMutation([],offer.uri,offer.populationSource,{}),undefined);
 assert.equal(populationSourceToggleMutation([offer],'urn:stale',offer.populationSource,{}),undefined);
 assert.equal(populationSourceToggles([{...offer,populationSource:'urn:unknown'}]).length,0);
 assert.equal(populationSourceToggles([{...offer,nodeTogglePlacement:'urn:unknown'}]).length,0);
 assert.equal(populationSourceToggles([offer,{...offer,uri:'urn:other'}]).length,0);
});
test('Population Source actor commits only approved live-query changes, supports stop/start and restoration',()=>{
 const {createPopulationSourceController}=load('src/lib/app-lifecycle/population-source.ts',{'xstate':require('xstate'),'../population-source':sourceRegistry});
 let attrs={addr:'$ALL$@https://example.org/sparql'},offers=[offer],writes=0;
 const controller=createPopulationSourceController({offers:()=>offers,attributes:()=>attrs,commit:(key,value)=>{attrs={...attrs,[key]:value};writes++;}});
 const event={type:'TOGGLE_SOURCE',provider:offer.uri,source:offer.populationSource};
 controller.start();controller.send(event);assert.equal(attrs.tensor,'true');controller.send(event);assert.equal(attrs.tensor,'false');
 attrs={...attrs,tensor:'true'};controller.send(event);assert.equal(attrs.tensor,'false');
 offers=[];controller.send(event);assert.equal(writes,3);controller.stop();offers=[offer];controller.send(event);assert.equal(writes,3);controller.start();controller.send(event);assert.equal(attrs.tensor,'true');controller.stop();
});
test('root controls and Resemblance ribbon use the declared mirror-round icon, with no evaluation redirection',()=>{
 const rdf=read('graph/tensor/provider.ttl'),controller=read('src/canvas/utils/workspace-controller.tsx'),breadcrumb=read('src/canvas/top/breadcrumb-renderers.tsx');
 assert.match(rdf,/mui:icon "mirror-round"/);assert.match(rdf,/mui:populationSource mui:TensorPopulationSource ; mui:nodeTogglePlacement mui:RootNode ; mui:nodeToggleIcon "mirror-round"/);
 assert.match(controller,/isRootCarrierRow&&<PopulationSourceToggles/);assert.match(breadcrumb,/<PopulationSourceToggles[^>]+placement="breadcrumb"[^>]*>\s*<span data-maestro-root-label-region/);
 assert.match(controller,/const populationExecutionXml = serializeFctQuery\(queryPopulationTree\)/);
 assert.doesNotMatch(read('src/lib/app-lifecycle/population-source.ts'),/fetch\(|invoke:|executeQuery/);
 assert.match(read('src/canvas/tab/view/provider-workspace-panes.tsx'),/<BrowseQueryTreeCanvas workspace=\{workspace\}/);
});
test('Axis removes shadowed exponential strength inputs and renders nowrap parameter cells and distinct delimiters',()=>{
 const s=read('src/components/ui/tensor-axis-editor.tsx');assert.match(s,/specification && !penaltyMatrix && current.entryPoint==="specification.exponential"/);assert.match(s,/matrixNames.includes\(param.name\)/);
 assert.equal((s.match(/<td className="w-px whitespace-nowrap/g)||[]).length,2);assert.match(s,/<mo stretchy="false">\(<\/mo><mi>δ<\/mi><mo stretchy="false">\)<\/mo>/);assert.match(s,/<mi>max<\/mi><mo fence="true" stretchy="true">/);assert.match(s,/setScaleBase\(v\)/);assert.match(s,/scaleFromExponent\(v\[0\],base\)/);
});
