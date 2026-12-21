const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root,relative), 'utf8');
function loadTs(relative, mocks={}) {
 const js = ts.transpileModule(read(relative), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJS}}).outputText;
 const mod={exports:{}};
 new Function('require','module','exports',js)(name => {
  if (Object.hasOwn(mocks,name)) return mocks[name];
  if (relative === 'src/lib/fct-query.ts' && name === '../constants') return loadTs('src/constants.ts');
  if (relative === 'src/lib/fct-query-serialize.ts' && name === './rdf-prefixes') return loadTs('src/lib/rdf-prefixes.ts');
  if ((relative === 'src/lib/fct-query.ts' || relative === 'src/lib/fct-query-serialize.ts') && name === './fct-query-dependencies') {
   return {applyFctQueryDependencyRequirements:tree=>tree};
  }
  throw Error(`Unmocked ${name} from ${relative}`);
 },mod,mod.exports);
 return mod.exports;
}
const refs = loadTs('src/lib/fct-value-references.ts');
const identity = loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
const inlineExpressions = loadTs('src/lib/fct-inline-expressions.ts',{'./fct-node-identity':identity});
const node = (id,name,attrs={},children=[],text='') => ({id,name,attributes:attrs,children,text});
const tree = (children) => ({name:'query',attributes:{id:'a',addr:'@https://example.org/sparql'},children});
const rel = (id,iri,children=[]) => node(id,'property',{iri},children);
const value = (id,attrs={},text='') => node(id,'value',attrs,[],text);
function asParsed(item){
 const out={...Object.fromEntries(Object.entries(item.attributes).map(([k,v])=>[`@_${k}`,v]))};
 if (item.id) out['@_id']=item.id;
 if(item.text)out['#text']=item.text;
 for(const child of item.children){ const v=asParsed(child); out[child.name]=out[child.name] ? [...(Array.isArray(out[child.name])?out[child.name]:[out[child.name]]),v] : v; }
 return out;
}
function compileResult(sample,countOnly=false,tensorEvidence,preferredLanguage='en'){
 const mocks={
  './fct-inline-expressions':inlineExpressions,
  './fct-view-types':loadTs('src/lib/fct-view-types.ts'),
  './sankey-evidence':loadTs('src/lib/sankey-evidence.ts',{'./sankey-query-tree':loadTs('src/lib/sankey-query-tree.ts')}),
  './bnode':{isBlankNodeTerm:()=>false,bnodeDescribeBounds:()=>null,RDF_REST_IRI:'http://www.w3.org/1999/02/22-rdf-syntax-ns#rest'},
  'fast-xml-parser':{XMLValidator:{validate:()=>true},XMLParser:class{parse(){return {query:asParsed(sample)}}}},
  './fct-value-policy':{normalizeFctValue:s=>s.trim()},
  './virtuoso-numeric-coercion':{NUMERIC_LEXICAL_PATTERN:'^[-+]?\\d+

test('isOptional wraps the relationship and its value filters in one OPTIONAL group',()=>{
 const optional=rel('b','urn:test:optional',[value('c',{datatype:'string'},'Mars')]);
 optional.attributes.isOptional='true';
 const query=compile(tree([optional,node('f','view',{type:'list'})]));
 assert.match(query,/OPTIONAL\s*\{[^}]*<urn:test:optional>[^}]*FILTER[^}]*Mars[^}]*\}/s);
});

test('exclude remains the existing FCT exclusion attribute and compiles as NOT EXISTS',()=>{
 const excluded=rel('b','urn:test:excluded');
 excluded.attributes.exclude='yes';
 const query=compile(tree([excluded,node('f','view',{type:'list'})]));
 assert.match(query,/FILTER NOT EXISTS\s*\{[^}]*<urn:test:excluded>/);
});

test('isVisible=false hides projection columns but retains relationship triples',()=>{
 const visible=rel('b','urn:test:visible');
 const hidden=rel('c','urn:test:hidden');
 hidden.attributes.isVisible='false';
 const sample=tree([visible,hidden,node('f','view',{type:'list',badges:'yes'})]);
 const result=compileResult(sample);
 assert.deepEqual((result.badgeColumns??[]).map(column=>column.property),['urn:test:visible']);
 assert.match(result.query,/<urn:test:hidden>/);
 assert.match(result.query,/<urn:test:visible>/);
});

test('the first isLabel property is the sole language source and accepts untagged literals',()=>{
 const custom=rel('b','urn:test:preferred-label',[value('c',{datatype:'string'},'Mars')]);
 custom.attributes.isLabel='true';
 const standard=rel('d','http://www.w3.org/2000/01/rdf-schema#label',[value('e',{datatype:'string'},'Mars')]);
 const result=compileResult(tree([custom,standard,node('f','view',{type:'list'})]));
 const trace=JSON.parse(result.languageFilterTrace);
 assert.equal(trace.anchor,'isLabel-property');
 assert.equal(trace.predicate,'urn:test:preferred-label');
 assert.match(result.query,/LANG\\(\\?b\\) = ""/);
 assert.match(result.query,/LANGMATCHES\\(LANG\\(\\?b\\), "en"\\)/);
 assert.doesNotMatch(result.query,/FILTER EXISTS|FILTER NOT EXISTS|UNION/);
});

test('active text match outranks isLabel and rdfs:label language sources',()=>{
 const custom=rel('b','urn:test:preferred-label');
 custom.attributes.isLabel='true';
 const standard=rel('d','http://www.w3.org/2000/01/rdf-schema#label');
 const result=compileResult(tree([custom,standard,node('t','text',{},[],'Mars'),node('f','view',{type:'list'})]));
 const trace=JSON.parse(result.languageFilterTrace);
 assert.equal(trace.anchor,'text-match');
 assert.match(result.query,/LANG\\(\\?a_text_value\\) = ""/);
 assert.doesNotMatch(result.query,/LANG\\(\\?b\\)|urn:test:preferred-label/);
 assert.doesNotMatch(result.query,/FILTER EXISTS|FILTER NOT EXISTS/);
});

test('existing rdfs:label is selected when no isLabel property exists',()=>{
 const standard=rel('b','http://www.w3.org/2000/01/rdf-schema#label');
 const result=compileResult(tree([standard,node('f','view',{type:'list'})]));
 const trace=JSON.parse(result.languageFilterTrace);
 assert.equal(trace.anchor,'existing-rdfs-label');
 assert.equal(trace.predicate,'http://www.w3.org/2000/01/rdf-schema#label');
 assert.match(result.query,/LANG\\(\\?b\\) = ""/);
 assert.doesNotMatch(result.query,/FILTER EXISTS|FILTER NOT EXISTS/);
});

test('synthetic rdfs:label is one compile-time-selected source with no runtime fallback branches',()=>{
 const result=compileResult(tree([node('f','view',{type:'list'})]));
 const trace=JSON.parse(result.languageFilterTrace);
 assert.equal(trace.anchor,'synthetic-root-rdfs-label');
 assert.equal(trace.predicate,'http://www.w3.org/2000/01/rdf-schema#label');
 assert.match(result.query,/LANG\\(\\?a_language_anchor\\) = ""/);
 assert.match(result.query,/LANGMATCHES\\(LANG\\(\\?a_language_anchor\\), "en"\\)/);
 assert.doesNotMatch(result.query,/FILTER EXISTS|FILTER NOT EXISTS|UNION/);
});

test('All languages bypasses every language anchor and generated language filter',()=>{
 const result=compileResult(tree([node('f','view',{type:'list'})]),false,undefined,'all');
 const trace=JSON.parse(result.languageFilterTrace);
 assert.equal(trace.anchor,null);
 assert.equal(trace.filterEmitted,false);
 assert.doesNotMatch(result.query,/language_anchor|LANG\(/);
});

test('from compiles same-solution subject comparison with a stable node ID',()=>{
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{from:'d'})]),
  rel('d','https://example.org/knows'),
  node('f','view',{type:'list'}),
 ]);
 const query=compile(sample);
 assert.match(query,/BIND\(\?a AS \?maestroRefSubject1\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroRefSubject1\)/);
 assert.ok(!query.includes('fromView'));
});
test('a reverse-path from reference binds the incoming RDF subject, not the parent object',()=>{
 const sample=tree([rel('b','urn:test:p',[value('e',{from:'d'})]),node('d','property-of',{iri:'urn:test:reverse'}),node('f','view',{type:'list'})]);
 const sparql=compile(sample);
 assert.match(sparql,/\?d <urn:test:reverse> \?a \./);
 assert.match(sparql,/BIND\(\?d AS \?maestroRefSubject1\)/);
 assert.ok(!sparql.includes('BIND(?a AS ?maestroRefSubject1)'));
});
test('fromView compiles an independently scoped DISTINCT population without changing the live query',()=>{
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{fromView:'d'})]),
  rel('d','https://example.org/knows'),
  node('f','view',{type:'list'}),
 ]);
 const before=JSON.stringify(sample);
 const query=compile(sample);
 assert.match(query,/SELECT DISTINCT \(\?d AS \?maestroPopulation\d+\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroPopulation\d+\)/);
 assert.equal(JSON.stringify(sample),before,'live view remains unchanged');
});
test('native scalar counts and numeric domain honor from/fromView and selected graph',()=>{
 const mocks={
  './maestro-language':{effectiveMaestroLanguage:()=> 'en',validMaestroLanguage:value=>value},
  './maestro-kinds':{MAESTRO_KIND_IDS:[],normalizeMaestroKind:()=>null,maestroKindSparql:()=>''},
  './graph-address-mode':{ALL_GRAPHS:'$ALL$'},
  './fct-value-policy':{normalizeFctValue:s=>s.trim()},
  './virtuoso-full-text':{buildVirtuosoFullTextExpression:()=>null},
  './virtuoso-numeric-coercion':{guardedNumericRangeFilter:()=>'',numericFacetBinding:()=>'',NUMERIC_FACET_PROJECTION:''},
  './fct-value-references':refs,
  './fct-inline-expressions':inlineExpressions,
 };
 mocks['./fct-query-clone'] = loadTs('src/lib/fct-query-clone.ts',{'./population-source':loadTs('src/lib/population-source.ts'),'fast-xml-parser':{},'./fct-execution-address':loadTs('src/lib/fct-execution-address.ts')});
 const count=loadTs('src/lib/fct-count-sparql.ts',mocks).buildFctCountSparql;
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{fromView:'d'})]),
  rel('d','https://example.org/knows'),node('f','view',{type:'list'}),
 ]);
 sample.attributes.addr='https://example.org/graph@https://example.org/sparql';
 const query=count(sample);
 assert.ok(query, 'scalar query returned null');
 assert.match(query,/SELECT DISTINCT \(\?d AS \?maestroPopulation\d+\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroPopulation\d+\)/);
 assert.match(query,/GRAPH <https:\/\/example.org\/graph>/);
 const fromTree=tree([rel('b','urn:test:p',[value('c',{from:'d'})]),rel('d','urn:test:q'),node('f','view',{type:'list'})]);
 const native=count(fromTree);
 assert.match(native,/BIND\(\?a AS \?maestroRefSubject1\)/);
 assert.match(native,/sameTerm\(\?b, \?maestroRefSubject1\)/);
});
test('reference validation rejects dangling IDs, self-dependencies, cycles and mixed sources',()=>{
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{from:'missing'})])])),/missing or unsupported/);
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{from:'a',fromView:'d'})]),rel('d','urn:test:q')])),/cannot use both/);
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{fromView:'d'})]),rel('d','urn:test:q',[value('e',{fromView:'b'})])])),/cyclic fromView/);
});
test('deleting a referenced node is blocked; deleting a self-contained subtree is allowed',()=>{
 const withDependent=tree([rel('b','urn:test:p',[value('c',{from:'d'})]),rel('d','urn:test:q')]);
 assert.equal(refs.dependentFctNodeReferences(withDependent,'d').length,1);
 assert.equal(refs.dependentFctNodeReferences(withDependent,'b').length,0);
});
test('the shared FCT query API retains stable binding IDs and rejects deleting referenced paths',()=>{
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,
  './fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':{serializeFctQuery:()=>'<query/>'},
  './fct-value-references':refs,
 });
 const base=tree([rel('b','urn:test:p'),rel('d','urn:test:q'),node('f','view',{type:'list'})]);
 base.attributes.ctr='30';base.attributes.uctr='a';base.attributes.rctr='a';
 const first=store.fctQueryTreeApi.upsertValueBinding(base,'b',null,{text:'',attributes:{from:'d'}});
 const bound=first.children.find(n=>n.id==='b').children.find(n=>n.name==='value');
 assert.ok(bound?.id);
 assert.equal(bound.attributes.from,'d');
 const revised=store.fctQueryTreeApi.upsertValueBinding(first,'b',bound.id,{text:'',attributes:{fromView:'d'}});
 const edited=revised.children.find(n=>n.id==='b').children.find(n=>n.name==='value');
 assert.equal(edited.id,bound.id,'editing a value must not allocate a new ID');
 assert.equal(edited.attributes.fromView,'d');
 assert.throws(()=>store.fctQueryTreeApi.deleteNode(revised,'d'),/Cannot delete node/);
 const removed=store.fctQueryTreeApi.deleteNode(revised,edited.id);
 assert.equal(removed.children.find(n=>n.id==='b').children.some(n=>n.name==='value'),false);
});
test('Record XSLT numeric batch captures its document context beforehand and embedded templates stay synchronized',()=>{
 const xsl=read('graph/eu-data/record.xsl');
 const ttl=read('graph/eu-data/provider.ttl');
 const block=xsl.match(/<xsl:template name="eurio-runtime-label-queries">([\s\S]*?)<\/xsl:template>/)?.[1]??'';
 const batchStart=block.indexOf('<xsl:for-each select="1 to');
 assert.ok(batchStart>0, 'numeric batch loop must exist');
 const before=block.slice(0,batchStart), batch=block.slice(batchStart);
 assert.match(before,/name="runtimeQuery" select="\/mctx:context\/mctx:query\/\*\[local-name\(\)='query'\]"/);
 assert.match(before,/name="runtimeAddr" select="string\(\$runtimeQuery\/@addr\)"/);
 assert.match(before,/name="runtimeGraph"[^\n]+select="[^"\n]*\$runtimeAddr[^"\n]*\$runtimeQuery\/@graph/);
 assert.ok(before.indexOf('name="runtimeQuery"')<before.indexOf('name="runtimeAddr"') && before.indexOf('name="runtimeAddr"')<before.indexOf('name="runtimeGraph"'));
 assert.match(batch,/name="graph" select="\$runtimeGraph"/);
 assert.doesNotMatch(batch,/\/mctx:context/, 'numeric loop cannot access the input document through its integer context');
 const copies=[...ttl.matchAll(/mui:templateContent """([\s\S]*?)"""/g)];
 assert.equal(copies.length,3);
 for(const item of copies.slice(1,2))assert.equal(item[1].replace(/\\\\/g,'\\'),xsl);
});
test('Show Bookmarks cannot mount old transported facet listener or inspector against a new query',()=>{
 assert.match(read('src/canvas/workspace.tsx'),/personalWidgets\.filter\(\(widget\) =>/);
 assert.match(read('src/canvas/workspace.tsx'),/activeTransportedFacets\(queryTree\)/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/\.flatMap\(widget =>/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/current \? \[\{\.\.\.widget, anchor: current\}\] : \[\]/);
});
test('bootstrap forms q and fills only missing addr before the canonical restore and URL sync', () => {
  const source = read('src/canvas/utils/workspace-controller.tsx');
  const start = source.indexOf('const initialUrlRestoredRef = ');
  const end = source.indexOf('// One authoritative serializer for the address bar', start);
  assert.ok(start >= 0 && end > start);
  const boot = source.slice(start, end);
  const sync = source.slice(source.indexOf('// Phase C navigation actor', end), source.indexOf('// Avoid writing the same restored History URL', end));
  assert.match(boot, /const parsed = supplied\?\.trim\(\) \? parseFctQueryXml\(supplied\) : createBlankStartupQuery\(\)/);
  assert.match(boot, /const explicitServer =/);
  assert.match(boot, /if \(!explicitServer\)/);
  assert.match(boot, /chooseStartupGraphServer\(\{/);
  assert.match(boot, /prepared = prepareInitialFctQuery\(parsed, selected\.url\)/);
  assert.match(boot, /const initialXml = serializeFctQuery\(prepared\)/);
  assert.match(boot, /restoreQueryAndUiState\(initialXml, initialUiState, params\.get\("history"\), true\)/);
  assert.match(boot, /workbenchQueryTreeApi\.getTree\(\)\.attributes\.addr !== prepared\.attributes\.addr/);
  assert.match(boot, /setUrlStateInitialized\(true\)/);
  assert.doesNotMatch(boot, /await\s|authRestoreComplete|initializeMaestroStorage\(|window\.history\.replaceState|replaceQueryTree\(addressed\)|setSelectedEndpointId\(/);
  assert.match(sync, /useLayoutEffect\(\(\) => \{/);
  assert.match(sync, /window\.history\.replaceState/);
});
test('Query Tree offers Link only to unbound relationships, Pencil on bound value; XML store enforces referential integrity',()=>{
 const ui=read('src/canvas/utils/workspace-controller.tsx');
 assert.match(ui,/!node\.children\.some\(child=>child\.name==="value"\)/);
 assert.match(ui,/<Pencil className="size-4"\/>/);
 assert.match(ui,/error instanceof FctNodeInUseError/);
 assert.match(read('src/lib/fct-query.ts'),/function assertFctNodeCanBeDeleted/);
});


test('Query Tree buttons are joined outline controls and transported anchors share the widget icon',()=>{
 const ui=read('src/canvas/utils/workspace-controller.tsx');
 const controls=ui.slice(ui.indexOf('<ButtonGroup className="ml-auto shrink-0 self-start" aria-label={`Query node controls'),ui.indexOf('</ButtonGroup>',ui.indexOf('<ButtonGroup className="ml-auto shrink-0 self-start" aria-label={`Query node controls')));
 assert.equal((controls.match(/<Button\s+variant="outline" size="icon-sm"/g)||[]).length,5);
 assert.match(controls,/\{providerAxisEditorEnabled&&[^\n]*<Button variant="outline" size="icon-sm"[^\n]*setProviderAxisNodeId[^\n]*Edit Axis/);
 assert.match(ui,/const providerAxisEditorEnabled = foregroundCapabilities.axis;/);
 assert.match(ui,/queryViewController\.isAxisAuthorized\(/);
 assert.match(controls,/<Button\s+variant="outline" size="icon-sm"[\s\S]*?−\s*<\/Button>/);
 assert.doesNotMatch(controls,/<button\b/);
 assert.match(ui,/node\.name === "a"\s*\? ExternalLink/);
 assert.match(ui,/node\.name === "a"\s*\? queryTreeRelationshipIconColor\(queryTreePathIndex\.byId\.get\(node\.attributes\.href/);
 assert.match(ui,/queryTreeRelationshipIconColor = [\s\S]*?child\.name === "view"[\s\S]*?"text-emerald-600 dark:text-emerald-400"[\s\S]*?"text-red-600 dark:text-red-400"/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/<ExternalLink className="inline size-4/);
 assert.match(ui,/deleteNode: guardedDeleteQueryNode,/);
 assert.match(ui,/blockedReferenceDeletion\?\.dependents\.map/);
 assert.match(ui,/const resolved = getTransportedQueryTreePath\(ref\.anchorId, ref\.targetId\)/);
 assert.match(ui,/resolved \? pathLabel\(resolved\.path\)/);
 assert.match(ui,/blockedReferenceDeletion\?\.hrefLabels\[ref\.anchorId\]/);
 assert.match(ui,/return owner \? getPath\(queryTreePathIndex, owner, href\) : null/);
});

test('EURIO transported href blocks deleting its target and each ancestor; removing the facet unlocks the path',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,
  './fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':{serializeFctQuery:()=>'<query/>'},
  './fct-value-references':refs,
 });
 const query=tree([
  node('a3','property',{iri:'http://data.europa.eu/s66#hasEuroSciVocClassification',rid:'i'},[
   value('a4',{datatype:'uri'},'http://data.europa.eu/8mn/euroscivoc/61bab820-648f-4f84-9f2d-71b5f80c5835'),
   node('a6','property',{iri:'http://www.w3.org/2008/05/skos-xl#altLabel',rid:'k'},[
    node('a8','property',{iri:'http://www.w3.org/2008/05/skos-xl#literalForm',rid:'m'},[value('aa',{'xml:lang':'en'},'linguistic')])])]),
  node('a9','a',{href:'a8'}),node('a2','view',{type:'list',limit:'30',offset:'0'})]);
 Object.assign(query.attributes,{ctr:'371',uctr:'a',rctr:'n',addr:'$ALL$@https://cordis.europa.eu/datalab/sparql'});
 const before=JSON.stringify(query);
 const api=store.fctQueryTreeApi;
 for (const target of ['a3','a6','a8']) {
  for (const operation of [api.deleteNode,api.removeNode]) {
   assert.throws(()=>operation(query,target),error=>{
    assert.ok(error instanceof refs.FctNodeInUseError);
    assert.equal(error.nodeId,target);
    assert.deepEqual(error.dependents,[{kind:'href',anchorId:'a9',sourceId:'a',targetId:'a8'}]);
    assert.ok(error.message.includes('<a id="a9" href="a8"/>'));
    return true;
   });
  }
  assert.equal(JSON.stringify(query),before);
 }
 // Clearing only the bound value is allowed; the relationship remains.
 assert.equal(api.deleteNode(query,'aa').children[0].children[1].children[0].id,'a8');
 const unlinked=api.deleteNode(query,'a9');
 assert.ok(unlinked.children.some(n=>n.id==='a3'));
 const removed=api.deleteNode(unlinked,'a3');
 assert.ok(!removed.children.some(n=>n.id==='a3'||n.name==='a'));
 assert.equal(removed.children.find(n=>n.name==='view').id,'a2');
});

test('dependency results list all external href, from and fromView links, excluding internal references',()=>{
 const sample=tree([
  rel('b','urn:test:path',[rel('d','urn:test:target'),node('e','a',{href:'d'})]),
  rel('f','urn:test:from',[value('g',{from:'d'})]),
  rel('h','urn:test:fromView',[value('i',{fromView:'b'})]),
  node('j','a',{href:'d'}),node('k','a',{href:'b'}),node('l','view',{type:'list'})]);
 const deps=refs.dependentFctNodeReferences(sample,'b');
 assert.deepEqual(deps.map(refs.describeDeletionReference),[
  '<value id="g" from="d"/>','<value id="i" fromView="b"/>','<a id="j" href="d"/>','<a id="k" href="b"/>']);
 assert.equal(refs.dependentFctNodeReferences(sample,'j').length,0);
 assert.deepEqual(refs.dependentFctNodeReferences(tree([sample.children[0]]),'b'),[]);
});


test('Kind-filtered Properties carries a self-contained filter in the named graph',()=>{
 const browser=loadTs('src/lib/maestro-kinds.ts');
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https?://'}]);
 const graph='http://dbpedia.org/resource/Daniel_Day-Lewis';
 const filter=browser.maestroKindFilter('web-url');
 const sample=tree([node('s','view',{type:'properties',limit:'400',offset:'0',kind:'web-url','kind-property':'web-url',kindFilter:filter})]);
 sample.attributes.addr=graph+'@https://linkeddata.uriburner.com/sparql';
 const browserQuery=compile(sample);
 assert.match(browserQuery,/REGEX\(STR\(\?a_facet_object\), "\(\?:\^https\?:\/\/\)", "i"\)/);
 assert.match(browserQuery,/GRAPH <http:\/\/dbpedia.org\/resource\/Daniel_Day-Lewis>/);
 assert.match(browserQuery,/GROUP BY \?a_facet_predicate/);
 browser.clearMaestroKinds();
 assert.equal(compile(sample),browserQuery);
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https://'}]);
 assert.notEqual(browser.maestroKindFilter('web-url'),filter);
 assert.equal(compile(sample),browserQuery,'saved XML retains original semantics');
 sample.children[0].attributes.kind='unknown-metadata';
 assert.equal(compile(sample),browserQuery,'compiler does not interpret Kind identity');
 delete sample.children[0].attributes.kindFilter;
 assert.throws(()=>compile(sample),/requires kindFilter/);
});

test('Text materializes native numeric, all temporal and five lexical exclusions',()=>{
 const browser=loadTs('src/lib/maestro-kinds.ts');
 const patterns=[['web-url','^https?://'],['numeric','^[0-9]+$'],['date','^[0-9]{4}-'],['email','@'],['phone','^tel:']];
 browser.hydrateMaestroKinds(patterns.map(([id,pattern])=>({id,pattern})));
 const filter=browser.maestroKindFilter('text');
 assert.match(filter,/isLiteral\(\?value\) && !\(\(isNumeric\(\?value\) && DATATYPE\(\?value\) != <http:\/\/www.w3.org\/2001\/XMLSchema#boolean>/);
 for(const dt of ['date','dateTime','time','gYear','gYearMonth'])assert.ok(filter.includes(`http://www.w3.org/2001/XMLSchema#${dt}>`));
 assert.equal((filter.match(/REGEX\(/g)||[]).length,5);
 const sample=tree([node('s','view',{type:'properties',kind:'text',kindFilter:filter})]);
 const query=compile(sample);
 assert.match(query,/isNumeric\(\?a_facet_object\)/);
 assert.doesNotMatch(query,/\?value\b/);
 assert.equal((query.match(/REGEX\(/g)||[]).length,5);
 browser.clearMaestroKinds();assert.equal(compile(sample),query);
 assert.equal(browser.maestroKindFilter('text'),'');
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https?://'}]);
 assert.equal(browser.maestroKindFilter('text'),'','incomplete providers cannot silently broaden Text');
});

test('incoming Roles filter and count bind the actual related subject',()=>{
 const sample=tree([node('s','view',{type:'properties-in',kind:'web-url',kindFilter:'isIRI(?value)'})]);
 for(const countOnly of [false,true]){
  const query=compile(sample,countOnly);
  assert.match(query,/FILTER \(isIRI\(\?a_related\)\)/);
  assert.doesNotMatch(query,/FILTER \(isIRI\(\?s1\)\)/);
 }
});

test('generic FCT filter validation rejects injection and substitutes only the operand token',()=>{
 const sample=tree([node('s','view',{type:'properties',kind:'web-url',kindFilter:'REGEX(STR(?value), "[?]value", "i")'})]);
 assert.match(compile(sample),/REGEX\(STR\(\?a_facet_object\), "\[\?\]value", "i"\)/);
 for(const raw of ['isIRI(?value)) } SERVICE <https://bad.example/> { ?s ?p ?o . } #','isIRI(?other)','bif:exec(?value)','EXISTS { ?value ?p ?o }','REGEX(STR(?value), "a", "i") # comment','isIRI(?value) ||']){
  sample.children[0].attributes.kindFilter=raw;assert.throws(()=>compile(sample),/invalid kindFilter/);
 }
});

test('Remove All deletes every dependent href and value link before the target, without modifying the supplied query',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const serialize=loadTs('src/lib/fct-query-serialize.ts',{'./fct-node-identity':identity});
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,'./fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':serialize,'./fct-value-references':refs,
 });
 const query=identity.ensureFctQueryIds(tree([
  rel('b','urn:test:path',[rel('d','urn:test:target')]),
  rel('f','urn:test:from',[value('g',{from:'d'})]),
  rel('h','urn:test:fromView',[value('i',{fromView:'b'})]),
  node('j','a',{href:'d'}),node('k','a',{href:'b'}),node('l','view',{type:'list'})]));
 const before=serialize.serializeFctQuery(query), api=store.fctQueryTreeApi;
 assert.throws(()=>api.deleteNode(query,'b'),refs.FctNodeInUseError);
 assert.throws(()=>api.deleteNode(query,'b',{removeDependents:true,expectedQueryXml:before+'changed'}),/query changed/);
 const result=api.deleteNode(query,'b',{removeDependents:true,expectedQueryXml:before});
 assert.deepEqual(result.children.map(n=>n.id),['f','h','l']);
 assert.equal(result.children[0].children.length,0);
 assert.equal(result.children[1].children.length,0);
 assert.equal(serialize.serializeFctQuery(query),before);
 assert.equal(refs.inspectFctValueReferences(result).references.length,0);
});

test('ordinary XML translator ignores complete Axis subtrees, but rejects unknown constraints',()=>{
 const baseline=tree([rel('b','urn:test:p',[value('c',{datatype:'uri'},'urn:object')]),node('v','view',{type:'list'})]);
 const decorated=structuredClone(baseline);
 decorated.children.unshift(node('axis-root','axis',{},[node('v','view',{type:'text'}),node('a','value',{from:'missing'}),node('z','unknown-tensor-child')]));
 decorated.children[1].children[0].children.push(node('axis-value','axis',{},[node('metric','metric',{iri:'urn:metric'})]));
 const before=JSON.stringify(decorated);
 assert.equal(compile(decorated),compile(baseline));
 assert.equal(JSON.stringify(decorated),before);
 decorated.children.unshift(node('bad','unknown-population-constraint'));
 assert.throws(()=>compile(decorated),/not supported/);
});

test('feature weight is a shared destructive dependency; deleting the last setting removes empty axis metadata',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const serialize=loadTs('src/lib/fct-query-serialize.ts',{'./fct-node-identity':identity});
 const store=loadTs('src/lib/fct-query.ts',{react:{useMemo:x=>x,useSyncExternalStore:()=>({})},'./fct-node-identity':identity,'./tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),'./fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},'./fct-query-serialize':serialize,'./fct-value-references':refs});
 const q=identity.ensureFctQueryIds(tree([rel('b','urn:test:p',[value('c',{},'prototype'),value('d',{},'hard'),node('e','axis',{},[node('f','weight',{feature:'c'},[],'5')])]),node('g','view',{type:'list'})]));
 const api=store.fctQueryTreeApi;assert.throws(()=>api.deleteNode(q,'c'),refs.FctNodeInUseError);
 const next=api.deleteNode(q,'c',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(q)});
 assert.deepEqual(next.children[0].children.map(n=>n.id),['d']);
 const hard=api.deleteNode(q,'f');assert.deepEqual(hard.children[0].children.map(n=>n.id),['c','d']);
 // A remaining prototypical feature has its own importance setting. Its
 // metadata and canonical ID survive removal of the prototypical feature.
 const weighted=structuredClone(q);weighted.children[0].children.find(n=>n.name==='axis').children.push(node('h','weight',{feature:'d'},[],'8'));
 const retained=api.deleteNode(weighted,'c',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(weighted)});
 const axis=retained.children[0].children.find(n=>n.name==='axis');assert.equal(axis.id,'e');
 assert.deepEqual(axis.children.map(n=>[n.id,n.attributes.feature,n.text]),[['h','d','8']]);
 const empty=api.deleteNode(retained,'d',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(retained)});
 assert.equal(empty.children[0].children.some(n=>n.name==='axis'),false);
});

 test('Tensor candidate compilation projects mandatory correlated paths with nested view, not optional population edges',()=>{
 const school={...rel('b','urn:school',[{...rel('c','urn:enrollment'),attributes:{iri:'urn:enrollment',rid:'c'}},{...rel('d','urn:endowment'),attributes:{iri:'urn:endowment',rid:'d'}},node('e','view',{type:'text',limit:'30',offset:'70'})]),attributes:{iri:'urn:school',rid:'b'}};
 const sample=tree([node('f','class',{iri:'urn:University'}),school]);
 const branches=[{id:'b',iri:'urn:school',direction:'forward',hardRid:'b',children:[{id:'c',iri:'urn:enrollment',direction:'forward',hardRid:'c',children:[]},{id:'d',iri:'urn:endowment',direction:'forward',hardRid:'d',children:[]}]}];
 const query=compile(sample,false,{branches});
 assert.match(query,/\?a <urn:school> \?b/);assert.match(query,/\?b <urn:enrollment> \?c/);assert.match(query,/\?b <urn:endowment> \?d/);
 assert.match(query,/\?b AS \?tensorV1/);assert.equal((query.match(/OPTIONAL/g)??[]).length,1);assert.doesNotMatch(query,/\bLIMIT\s+\d+/i);assert.doesNotMatch(query,/OFFSET 70/);
 });
},
  './virtuoso-full-text':{buildVirtuosoFullTextExpression:()=>null},
  './graph-server-compiler-profile-cache':{getCachedGraphServerCompilerProfile:()=>null},
  './sparql-fragment-factories':loadTs('src/lib/sparql-fragment-factories.ts'),
  './virtuoso-query-pragmas':{buildVirtuosoPragmas:()=>[]},
  './graph-address-mode':{ALL_GRAPHS:'$ALL
test('from compiles same-solution subject comparison with a stable node ID',()=>{
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{from:'d'})]),
  rel('d','https://example.org/knows'),
  node('f','view',{type:'list'}),
 ]);
 const query=compile(sample);
 assert.match(query,/BIND\(\?a AS \?maestroRefSubject1\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroRefSubject1\)/);
 assert.ok(!query.includes('fromView'));
});
test('a reverse-path from reference binds the incoming RDF subject, not the parent object',()=>{
 const sample=tree([rel('b','urn:test:p',[value('e',{from:'d'})]),node('d','property-of',{iri:'urn:test:reverse'}),node('f','view',{type:'list'})]);
 const sparql=compile(sample);
 assert.match(sparql,/\?d <urn:test:reverse> \?a \./);
 assert.match(sparql,/BIND\(\?d AS \?maestroRefSubject1\)/);
 assert.ok(!sparql.includes('BIND(?a AS ?maestroRefSubject1)'));
});
test('fromView compiles an independently scoped DISTINCT population without changing the live query',()=>{
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{fromView:'d'})]),
  rel('d','https://example.org/knows'),
  node('f','view',{type:'list'}),
 ]);
 const before=JSON.stringify(sample);
 const query=compile(sample);
 assert.match(query,/SELECT DISTINCT \(\?d AS \?maestroPopulation\d+\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroPopulation\d+\)/);
 assert.equal(JSON.stringify(sample),before,'live view remains unchanged');
});
test('native scalar counts and numeric domain honor from/fromView and selected graph',()=>{
 const mocks={
  './maestro-language':{effectiveMaestroLanguage:()=> 'en',validMaestroLanguage:value=>value},
  './maestro-kinds':{MAESTRO_KIND_IDS:[],normalizeMaestroKind:()=>null,maestroKindSparql:()=>''},
  './graph-address-mode':{ALL_GRAPHS:'$ALL$'},
  './fct-value-policy':{normalizeFctValue:s=>s.trim()},
  './virtuoso-full-text':{buildVirtuosoFullTextExpression:()=>null},
  './virtuoso-numeric-coercion':{guardedNumericRangeFilter:()=>'',numericFacetBinding:()=>'',NUMERIC_FACET_PROJECTION:''},
  './fct-value-references':refs,
  './fct-inline-expressions':inlineExpressions,
 };
 mocks['./fct-query-clone'] = loadTs('src/lib/fct-query-clone.ts',{'./population-source':loadTs('src/lib/population-source.ts'),'fast-xml-parser':{},'./fct-execution-address':loadTs('src/lib/fct-execution-address.ts')});
 const count=loadTs('src/lib/fct-count-sparql.ts',mocks).buildFctCountSparql;
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{fromView:'d'})]),
  rel('d','https://example.org/knows'),node('f','view',{type:'list'}),
 ]);
 sample.attributes.addr='https://example.org/graph@https://example.org/sparql';
 const query=count(sample);
 assert.ok(query, 'scalar query returned null');
 assert.match(query,/SELECT DISTINCT \(\?d AS \?maestroPopulation\d+\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroPopulation\d+\)/);
 assert.match(query,/GRAPH <https:\/\/example.org\/graph>/);
 const fromTree=tree([rel('b','urn:test:p',[value('c',{from:'d'})]),rel('d','urn:test:q'),node('f','view',{type:'list'})]);
 const native=count(fromTree);
 assert.match(native,/BIND\(\?a AS \?maestroRefSubject1\)/);
 assert.match(native,/sameTerm\(\?b, \?maestroRefSubject1\)/);
});
test('reference validation rejects dangling IDs, self-dependencies, cycles and mixed sources',()=>{
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{from:'missing'})])])),/missing or unsupported/);
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{from:'a',fromView:'d'})]),rel('d','urn:test:q')])),/cannot use both/);
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{fromView:'d'})]),rel('d','urn:test:q',[value('e',{fromView:'b'})])])),/cyclic fromView/);
});
test('deleting a referenced node is blocked; deleting a self-contained subtree is allowed',()=>{
 const withDependent=tree([rel('b','urn:test:p',[value('c',{from:'d'})]),rel('d','urn:test:q')]);
 assert.equal(refs.dependentFctNodeReferences(withDependent,'d').length,1);
 assert.equal(refs.dependentFctNodeReferences(withDependent,'b').length,0);
});
test('the shared FCT query API retains stable binding IDs and rejects deleting referenced paths',()=>{
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,
  './fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':{serializeFctQuery:()=>'<query/>'},
  './fct-value-references':refs,
 });
 const base=tree([rel('b','urn:test:p'),rel('d','urn:test:q'),node('f','view',{type:'list'})]);
 base.attributes.ctr='30';base.attributes.uctr='a';base.attributes.rctr='a';
 const first=store.fctQueryTreeApi.upsertValueBinding(base,'b',null,{text:'',attributes:{from:'d'}});
 const bound=first.children.find(n=>n.id==='b').children.find(n=>n.name==='value');
 assert.ok(bound?.id);
 assert.equal(bound.attributes.from,'d');
 const revised=store.fctQueryTreeApi.upsertValueBinding(first,'b',bound.id,{text:'',attributes:{fromView:'d'}});
 const edited=revised.children.find(n=>n.id==='b').children.find(n=>n.name==='value');
 assert.equal(edited.id,bound.id,'editing a value must not allocate a new ID');
 assert.equal(edited.attributes.fromView,'d');
 assert.throws(()=>store.fctQueryTreeApi.deleteNode(revised,'d'),/Cannot delete node/);
 const removed=store.fctQueryTreeApi.deleteNode(revised,edited.id);
 assert.equal(removed.children.find(n=>n.id==='b').children.some(n=>n.name==='value'),false);
});
test('Record XSLT numeric batch captures its document context beforehand and embedded templates stay synchronized',()=>{
 const xsl=read('graph/eu-data/record.xsl');
 const ttl=read('graph/eu-data/provider.ttl');
 const block=xsl.match(/<xsl:template name="eurio-runtime-label-queries">([\s\S]*?)<\/xsl:template>/)?.[1]??'';
 const batchStart=block.indexOf('<xsl:for-each select="1 to');
 assert.ok(batchStart>0, 'numeric batch loop must exist');
 const before=block.slice(0,batchStart), batch=block.slice(batchStart);
 assert.match(before,/name="runtimeQuery" select="\/mctx:context\/mctx:query\/\*\[local-name\(\)='query'\]"/);
 assert.match(before,/name="runtimeAddr" select="string\(\$runtimeQuery\/@addr\)"/);
 assert.match(before,/name="runtimeGraph"[^\n]+select="[^"\n]*\$runtimeAddr[^"\n]*\$runtimeQuery\/@graph/);
 assert.ok(before.indexOf('name="runtimeQuery"')<before.indexOf('name="runtimeAddr"') && before.indexOf('name="runtimeAddr"')<before.indexOf('name="runtimeGraph"'));
 assert.match(batch,/name="graph" select="\$runtimeGraph"/);
 assert.doesNotMatch(batch,/\/mctx:context/, 'numeric loop cannot access the input document through its integer context');
 const copies=[...ttl.matchAll(/mui:templateContent """([\s\S]*?)"""/g)];
 assert.equal(copies.length,3);
 for(const item of copies.slice(1,2))assert.equal(item[1].replace(/\\\\/g,'\\'),xsl);
});
test('Show Bookmarks cannot mount old transported facet listener or inspector against a new query',()=>{
 assert.match(read('src/canvas/workspace.tsx'),/personalWidgets\.filter\(\(widget\) =>/);
 assert.match(read('src/canvas/workspace.tsx'),/activeTransportedFacets\(queryTree\)/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/\.flatMap\(widget =>/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/current \? \[\{\.\.\.widget, anchor: current\}\] : \[\]/);
});
test('bootstrap forms q and fills only missing addr before the canonical restore and URL sync', () => {
  const source = read('src/canvas/utils/workspace-controller.tsx');
  const start = source.indexOf('const initialUrlRestoredRef = ');
  const end = source.indexOf('// One authoritative serializer for the address bar', start);
  assert.ok(start >= 0 && end > start);
  const boot = source.slice(start, end);
  const sync = source.slice(source.indexOf('// Phase C navigation actor', end), source.indexOf('// Avoid writing the same restored History URL', end));
  assert.match(boot, /const parsed = supplied\?\.trim\(\) \? parseFctQueryXml\(supplied\) : createBlankStartupQuery\(\)/);
  assert.match(boot, /const explicitServer =/);
  assert.match(boot, /if \(!explicitServer\)/);
  assert.match(boot, /chooseStartupGraphServer\(\{/);
  assert.match(boot, /prepared = prepareInitialFctQuery\(parsed, selected\.url\)/);
  assert.match(boot, /const initialXml = serializeFctQuery\(prepared\)/);
  assert.match(boot, /restoreQueryAndUiState\(initialXml, initialUiState, params\.get\("history"\), true\)/);
  assert.match(boot, /workbenchQueryTreeApi\.getTree\(\)\.attributes\.addr !== prepared\.attributes\.addr/);
  assert.match(boot, /setUrlStateInitialized\(true\)/);
  assert.doesNotMatch(boot, /await\s|authRestoreComplete|initializeMaestroStorage\(|window\.history\.replaceState|replaceQueryTree\(addressed\)|setSelectedEndpointId\(/);
  assert.match(sync, /useLayoutEffect\(\(\) => \{/);
  assert.match(sync, /window\.history\.replaceState/);
});
test('Query Tree offers Link only to unbound relationships, Pencil on bound value; XML store enforces referential integrity',()=>{
 const ui=read('src/canvas/utils/workspace-controller.tsx');
 assert.match(ui,/!node\.children\.some\(child=>child\.name==="value"\)/);
 assert.match(ui,/<Pencil className="size-4"\/>/);
 assert.match(ui,/error instanceof FctNodeInUseError/);
 assert.match(read('src/lib/fct-query.ts'),/function assertFctNodeCanBeDeleted/);
});


test('Query Tree buttons are joined outline controls and transported anchors share the widget icon',()=>{
 const ui=read('src/canvas/utils/workspace-controller.tsx');
 const controls=ui.slice(ui.indexOf('<ButtonGroup className="ml-auto shrink-0 self-start" aria-label={`Query node controls'),ui.indexOf('</ButtonGroup>',ui.indexOf('<ButtonGroup className="ml-auto shrink-0 self-start" aria-label={`Query node controls')));
 assert.equal((controls.match(/<Button\s+variant="outline" size="icon-sm"/g)||[]).length,5);
 assert.match(controls,/\{providerAxisEditorEnabled&&[^\n]*<Button variant="outline" size="icon-sm"[^\n]*setProviderAxisNodeId[^\n]*Edit Axis/);
 assert.match(ui,/const providerAxisEditorEnabled = foregroundCapabilities.axis;/);
 assert.match(ui,/queryViewController\.isAxisAuthorized\(/);
 assert.match(controls,/<Button\s+variant="outline" size="icon-sm"[\s\S]*?−\s*<\/Button>/);
 assert.doesNotMatch(controls,/<button\b/);
 assert.match(ui,/node\.name === "a"\s*\? ExternalLink/);
 assert.match(ui,/node\.name === "a"\s*\? queryTreeRelationshipIconColor\(queryTreePathIndex\.byId\.get\(node\.attributes\.href/);
 assert.match(ui,/queryTreeRelationshipIconColor = [\s\S]*?child\.name === "view"[\s\S]*?"text-emerald-600 dark:text-emerald-400"[\s\S]*?"text-red-600 dark:text-red-400"/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/<ExternalLink className="inline size-4/);
 assert.match(ui,/deleteNode: guardedDeleteQueryNode,/);
 assert.match(ui,/blockedReferenceDeletion\?\.dependents\.map/);
 assert.match(ui,/const resolved = getTransportedQueryTreePath\(ref\.anchorId, ref\.targetId\)/);
 assert.match(ui,/resolved \? pathLabel\(resolved\.path\)/);
 assert.match(ui,/blockedReferenceDeletion\?\.hrefLabels\[ref\.anchorId\]/);
 assert.match(ui,/return owner \? getPath\(queryTreePathIndex, owner, href\) : null/);
});

test('EURIO transported href blocks deleting its target and each ancestor; removing the facet unlocks the path',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,
  './fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':{serializeFctQuery:()=>'<query/>'},
  './fct-value-references':refs,
 });
 const query=tree([
  node('a3','property',{iri:'http://data.europa.eu/s66#hasEuroSciVocClassification',rid:'i'},[
   value('a4',{datatype:'uri'},'http://data.europa.eu/8mn/euroscivoc/61bab820-648f-4f84-9f2d-71b5f80c5835'),
   node('a6','property',{iri:'http://www.w3.org/2008/05/skos-xl#altLabel',rid:'k'},[
    node('a8','property',{iri:'http://www.w3.org/2008/05/skos-xl#literalForm',rid:'m'},[value('aa',{'xml:lang':'en'},'linguistic')])])]),
  node('a9','a',{href:'a8'}),node('a2','view',{type:'list',limit:'30',offset:'0'})]);
 Object.assign(query.attributes,{ctr:'371',uctr:'a',rctr:'n',addr:'$ALL$@https://cordis.europa.eu/datalab/sparql'});
 const before=JSON.stringify(query);
 const api=store.fctQueryTreeApi;
 for (const target of ['a3','a6','a8']) {
  for (const operation of [api.deleteNode,api.removeNode]) {
   assert.throws(()=>operation(query,target),error=>{
    assert.ok(error instanceof refs.FctNodeInUseError);
    assert.equal(error.nodeId,target);
    assert.deepEqual(error.dependents,[{kind:'href',anchorId:'a9',sourceId:'a',targetId:'a8'}]);
    assert.ok(error.message.includes('<a id="a9" href="a8"/>'));
    return true;
   });
  }
  assert.equal(JSON.stringify(query),before);
 }
 // Clearing only the bound value is allowed; the relationship remains.
 assert.equal(api.deleteNode(query,'aa').children[0].children[1].children[0].id,'a8');
 const unlinked=api.deleteNode(query,'a9');
 assert.ok(unlinked.children.some(n=>n.id==='a3'));
 const removed=api.deleteNode(unlinked,'a3');
 assert.ok(!removed.children.some(n=>n.id==='a3'||n.name==='a'));
 assert.equal(removed.children.find(n=>n.name==='view').id,'a2');
});

test('dependency results list all external href, from and fromView links, excluding internal references',()=>{
 const sample=tree([
  rel('b','urn:test:path',[rel('d','urn:test:target'),node('e','a',{href:'d'})]),
  rel('f','urn:test:from',[value('g',{from:'d'})]),
  rel('h','urn:test:fromView',[value('i',{fromView:'b'})]),
  node('j','a',{href:'d'}),node('k','a',{href:'b'}),node('l','view',{type:'list'})]);
 const deps=refs.dependentFctNodeReferences(sample,'b');
 assert.deepEqual(deps.map(refs.describeDeletionReference),[
  '<value id="g" from="d"/>','<value id="i" fromView="b"/>','<a id="j" href="d"/>','<a id="k" href="b"/>']);
 assert.equal(refs.dependentFctNodeReferences(sample,'j').length,0);
 assert.deepEqual(refs.dependentFctNodeReferences(tree([sample.children[0]]),'b'),[]);
});


test('Kind-filtered Properties carries a self-contained filter in the named graph',()=>{
 const browser=loadTs('src/lib/maestro-kinds.ts');
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https?://'}]);
 const graph='http://dbpedia.org/resource/Daniel_Day-Lewis';
 const filter=browser.maestroKindFilter('web-url');
 const sample=tree([node('s','view',{type:'properties',limit:'400',offset:'0',kind:'web-url','kind-property':'web-url',kindFilter:filter})]);
 sample.attributes.addr=graph+'@https://linkeddata.uriburner.com/sparql';
 const browserQuery=compile(sample);
 assert.match(browserQuery,/REGEX\(STR\(\?a_facet_object\), "\(\?:\^https\?:\/\/\)", "i"\)/);
 assert.match(browserQuery,/GRAPH <http:\/\/dbpedia.org\/resource\/Daniel_Day-Lewis>/);
 assert.match(browserQuery,/GROUP BY \?a_facet_predicate/);
 browser.clearMaestroKinds();
 assert.equal(compile(sample),browserQuery);
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https://'}]);
 assert.notEqual(browser.maestroKindFilter('web-url'),filter);
 assert.equal(compile(sample),browserQuery,'saved XML retains original semantics');
 sample.children[0].attributes.kind='unknown-metadata';
 assert.equal(compile(sample),browserQuery,'compiler does not interpret Kind identity');
 delete sample.children[0].attributes.kindFilter;
 assert.throws(()=>compile(sample),/requires kindFilter/);
});

test('Text materializes native numeric, all temporal and five lexical exclusions',()=>{
 const browser=loadTs('src/lib/maestro-kinds.ts');
 const patterns=[['web-url','^https?://'],['numeric','^[0-9]+$'],['date','^[0-9]{4}-'],['email','@'],['phone','^tel:']];
 browser.hydrateMaestroKinds(patterns.map(([id,pattern])=>({id,pattern})));
 const filter=browser.maestroKindFilter('text');
 assert.match(filter,/isLiteral\(\?value\) && !\(\(isNumeric\(\?value\) && DATATYPE\(\?value\) != <http:\/\/www.w3.org\/2001\/XMLSchema#boolean>/);
 for(const dt of ['date','dateTime','time','gYear','gYearMonth'])assert.ok(filter.includes(`http://www.w3.org/2001/XMLSchema#${dt}>`));
 assert.equal((filter.match(/REGEX\(/g)||[]).length,5);
 const sample=tree([node('s','view',{type:'properties',kind:'text',kindFilter:filter})]);
 const query=compile(sample);
 assert.match(query,/isNumeric\(\?a_facet_object\)/);
 assert.doesNotMatch(query,/\?value\b/);
 assert.equal((query.match(/REGEX\(/g)||[]).length,5);
 browser.clearMaestroKinds();assert.equal(compile(sample),query);
 assert.equal(browser.maestroKindFilter('text'),'');
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https?://'}]);
 assert.equal(browser.maestroKindFilter('text'),'','incomplete providers cannot silently broaden Text');
});

test('incoming Roles filter and count bind the actual related subject',()=>{
 const sample=tree([node('s','view',{type:'properties-in',kind:'web-url',kindFilter:'isIRI(?value)'})]);
 for(const countOnly of [false,true]){
  const query=compile(sample,countOnly);
  assert.match(query,/FILTER \(isIRI\(\?a_related\)\)/);
  assert.doesNotMatch(query,/FILTER \(isIRI\(\?s1\)\)/);
 }
});

test('generic FCT filter validation rejects injection and substitutes only the operand token',()=>{
 const sample=tree([node('s','view',{type:'properties',kind:'web-url',kindFilter:'REGEX(STR(?value), "[?]value", "i")'})]);
 assert.match(compile(sample),/REGEX\(STR\(\?a_facet_object\), "\[\?\]value", "i"\)/);
 for(const raw of ['isIRI(?value)) } SERVICE <https://bad.example/> { ?s ?p ?o . } #','isIRI(?other)','bif:exec(?value)','EXISTS { ?value ?p ?o }','REGEX(STR(?value), "a", "i") # comment','isIRI(?value) ||']){
  sample.children[0].attributes.kindFilter=raw;assert.throws(()=>compile(sample),/invalid kindFilter/);
 }
});

test('Remove All deletes every dependent href and value link before the target, without modifying the supplied query',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const serialize=loadTs('src/lib/fct-query-serialize.ts',{'./fct-node-identity':identity});
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,'./fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':serialize,'./fct-value-references':refs,
 });
 const query=identity.ensureFctQueryIds(tree([
  rel('b','urn:test:path',[rel('d','urn:test:target')]),
  rel('f','urn:test:from',[value('g',{from:'d'})]),
  rel('h','urn:test:fromView',[value('i',{fromView:'b'})]),
  node('j','a',{href:'d'}),node('k','a',{href:'b'}),node('l','view',{type:'list'})]));
 const before=serialize.serializeFctQuery(query), api=store.fctQueryTreeApi;
 assert.throws(()=>api.deleteNode(query,'b'),refs.FctNodeInUseError);
 assert.throws(()=>api.deleteNode(query,'b',{removeDependents:true,expectedQueryXml:before+'changed'}),/query changed/);
 const result=api.deleteNode(query,'b',{removeDependents:true,expectedQueryXml:before});
 assert.deepEqual(result.children.map(n=>n.id),['f','h','l']);
 assert.equal(result.children[0].children.length,0);
 assert.equal(result.children[1].children.length,0);
 assert.equal(serialize.serializeFctQuery(query),before);
 assert.equal(refs.inspectFctValueReferences(result).references.length,0);
});

test('ordinary XML translator ignores complete Axis subtrees, but rejects unknown constraints',()=>{
 const baseline=tree([rel('b','urn:test:p',[value('c',{datatype:'uri'},'urn:object')]),node('v','view',{type:'list'})]);
 const decorated=structuredClone(baseline);
 decorated.children.unshift(node('axis-root','axis',{},[node('v','view',{type:'text'}),node('a','value',{from:'missing'}),node('z','unknown-tensor-child')]));
 decorated.children[1].children[0].children.push(node('axis-value','axis',{},[node('metric','metric',{iri:'urn:metric'})]));
 const before=JSON.stringify(decorated);
 assert.equal(compile(decorated),compile(baseline));
 assert.equal(JSON.stringify(decorated),before);
 decorated.children.unshift(node('bad','unknown-population-constraint'));
 assert.throws(()=>compile(decorated),/not supported/);
});

test('feature weight is a shared destructive dependency; deleting the last setting removes empty axis metadata',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const serialize=loadTs('src/lib/fct-query-serialize.ts',{'./fct-node-identity':identity});
 const store=loadTs('src/lib/fct-query.ts',{react:{useMemo:x=>x,useSyncExternalStore:()=>({})},'./fct-node-identity':identity,'./tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),'./fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},'./fct-query-serialize':serialize,'./fct-value-references':refs});
 const q=identity.ensureFctQueryIds(tree([rel('b','urn:test:p',[value('c',{},'prototype'),value('d',{},'hard'),node('e','axis',{},[node('f','weight',{feature:'c'},[],'5')])]),node('g','view',{type:'list'})]));
 const api=store.fctQueryTreeApi;assert.throws(()=>api.deleteNode(q,'c'),refs.FctNodeInUseError);
 const next=api.deleteNode(q,'c',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(q)});
 assert.deepEqual(next.children[0].children.map(n=>n.id),['d']);
 const hard=api.deleteNode(q,'f');assert.deepEqual(hard.children[0].children.map(n=>n.id),['c','d']);
 // A remaining prototypical feature has its own importance setting. Its
 // metadata and canonical ID survive removal of the prototypical feature.
 const weighted=structuredClone(q);weighted.children[0].children.find(n=>n.name==='axis').children.push(node('h','weight',{feature:'d'},[],'8'));
 const retained=api.deleteNode(weighted,'c',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(weighted)});
 const axis=retained.children[0].children.find(n=>n.name==='axis');assert.equal(axis.id,'e');
 assert.deepEqual(axis.children.map(n=>[n.id,n.attributes.feature,n.text]),[['h','d','8']]);
 const empty=api.deleteNode(retained,'d',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(retained)});
 assert.equal(empty.children[0].children.some(n=>n.name==='axis'),false);
});

 test('Tensor candidate compilation projects mandatory correlated paths with nested view, not optional population edges',()=>{
 const school={...rel('b','urn:school',[{...rel('c','urn:enrollment'),attributes:{iri:'urn:enrollment',rid:'c'}},{...rel('d','urn:endowment'),attributes:{iri:'urn:endowment',rid:'d'}},node('e','view',{type:'text',limit:'30',offset:'70'})]),attributes:{iri:'urn:school',rid:'b'}};
 const sample=tree([node('f','class',{iri:'urn:University'}),school]);
 const branches=[{id:'b',iri:'urn:school',direction:'forward',hardRid:'b',children:[{id:'c',iri:'urn:enrollment',direction:'forward',hardRid:'c',children:[]},{id:'d',iri:'urn:endowment',direction:'forward',hardRid:'d',children:[]}]}];
 const query=compile(sample,false,{branches});
 assert.match(query,/\?a <urn:school> \?b/);assert.match(query,/\?b <urn:enrollment> \?c/);assert.match(query,/\?b <urn:endowment> \?d/);
 assert.match(query,/\?b AS \?tensorV1/);assert.equal((query.match(/OPTIONAL/g)??[]).length,1);assert.doesNotMatch(query,/\bLIMIT\s+\d+/i);assert.doesNotMatch(query,/OFFSET 70/);
 });
},
  './fct-get-path':loadTs('src/lib/fct-get-path.ts'),
  './fct-value-references':refs,
  './maestro-language':{effectiveMaestroLanguage:()=> 'en',validMaestroLanguage:value=>value},
 };
 return loadTs('src/lib/fct-sparql-translator.ts',mocks).compileFctXmlToSparql('<query/>',tensorEvidence?'list':sample.children.find(n=>n.name==='view')?.attributes.type ?? 'list',false,countOnly,false,false,undefined,preferredLanguage,undefined,undefined,tensorEvidence);
}
function compile(sample,countOnly=false,tensorEvidence,preferredLanguage='en'){ return compileResult(sample,countOnly,tensorEvidence,preferredLanguage).query; }
test('from compiles same-solution subject comparison with a stable node ID',()=>{
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{from:'d'})]),
  rel('d','https://example.org/knows'),
  node('f','view',{type:'list'}),
 ]);
 const query=compile(sample);
 assert.match(query,/BIND\(\?a AS \?maestroRefSubject1\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroRefSubject1\)/);
 assert.ok(!query.includes('fromView'));
});
test('a reverse-path from reference binds the incoming RDF subject, not the parent object',()=>{
 const sample=tree([rel('b','urn:test:p',[value('e',{from:'d'})]),node('d','property-of',{iri:'urn:test:reverse'}),node('f','view',{type:'list'})]);
 const sparql=compile(sample);
 assert.match(sparql,/\?d <urn:test:reverse> \?a \./);
 assert.match(sparql,/BIND\(\?d AS \?maestroRefSubject1\)/);
 assert.ok(!sparql.includes('BIND(?a AS ?maestroRefSubject1)'));
});
test('fromView compiles an independently scoped DISTINCT population without changing the live query',()=>{
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{fromView:'d'})]),
  rel('d','https://example.org/knows'),
  node('f','view',{type:'list'}),
 ]);
 const before=JSON.stringify(sample);
 const query=compile(sample);
 assert.match(query,/SELECT DISTINCT \(\?d AS \?maestroPopulation\d+\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroPopulation\d+\)/);
 assert.equal(JSON.stringify(sample),before,'live view remains unchanged');
});
test('native scalar counts and numeric domain honor from/fromView and selected graph',()=>{
 const mocks={
  './maestro-language':{effectiveMaestroLanguage:()=> 'en',validMaestroLanguage:value=>value},
  './maestro-kinds':{MAESTRO_KIND_IDS:[],normalizeMaestroKind:()=>null,maestroKindSparql:()=>''},
  './graph-address-mode':{ALL_GRAPHS:'$ALL$'},
  './fct-value-policy':{normalizeFctValue:s=>s.trim()},
  './virtuoso-full-text':{buildVirtuosoFullTextExpression:()=>null},
  './virtuoso-numeric-coercion':{guardedNumericRangeFilter:()=>'',numericFacetBinding:()=>'',NUMERIC_FACET_PROJECTION:''},
  './fct-value-references':refs,
  './fct-inline-expressions':inlineExpressions,
 };
 mocks['./fct-query-clone'] = loadTs('src/lib/fct-query-clone.ts',{'./population-source':loadTs('src/lib/population-source.ts'),'fast-xml-parser':{},'./fct-execution-address':loadTs('src/lib/fct-execution-address.ts')});
 const count=loadTs('src/lib/fct-count-sparql.ts',mocks).buildFctCountSparql;
 const sample=tree([
  rel('b','https://example.org/friend',[value('e',{fromView:'d'})]),
  rel('d','https://example.org/knows'),node('f','view',{type:'list'}),
 ]);
 sample.attributes.addr='https://example.org/graph@https://example.org/sparql';
 const query=count(sample);
 assert.ok(query, 'scalar query returned null');
 assert.match(query,/SELECT DISTINCT \(\?d AS \?maestroPopulation\d+\)/);
 assert.match(query,/sameTerm\(\?b, \?maestroPopulation\d+\)/);
 assert.match(query,/GRAPH <https:\/\/example.org\/graph>/);
 const fromTree=tree([rel('b','urn:test:p',[value('c',{from:'d'})]),rel('d','urn:test:q'),node('f','view',{type:'list'})]);
 const native=count(fromTree);
 assert.match(native,/BIND\(\?a AS \?maestroRefSubject1\)/);
 assert.match(native,/sameTerm\(\?b, \?maestroRefSubject1\)/);
});
test('reference validation rejects dangling IDs, self-dependencies, cycles and mixed sources',()=>{
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{from:'missing'})])])),/missing or unsupported/);
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{from:'a',fromView:'d'})]),rel('d','urn:test:q')])),/cannot use both/);
 assert.throws(()=>refs.inspectFctValueReferences(tree([rel('b','urn:test:p',[value('c',{fromView:'d'})]),rel('d','urn:test:q',[value('e',{fromView:'b'})])])),/cyclic fromView/);
});
test('deleting a referenced node is blocked; deleting a self-contained subtree is allowed',()=>{
 const withDependent=tree([rel('b','urn:test:p',[value('c',{from:'d'})]),rel('d','urn:test:q')]);
 assert.equal(refs.dependentFctNodeReferences(withDependent,'d').length,1);
 assert.equal(refs.dependentFctNodeReferences(withDependent,'b').length,0);
});
test('the shared FCT query API retains stable binding IDs and rejects deleting referenced paths',()=>{
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,
  './fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':{serializeFctQuery:()=>'<query/>'},
  './fct-value-references':refs,
 });
 const base=tree([rel('b','urn:test:p'),rel('d','urn:test:q'),node('f','view',{type:'list'})]);
 base.attributes.ctr='30';base.attributes.uctr='a';base.attributes.rctr='a';
 const first=store.fctQueryTreeApi.upsertValueBinding(base,'b',null,{text:'',attributes:{from:'d'}});
 const bound=first.children.find(n=>n.id==='b').children.find(n=>n.name==='value');
 assert.ok(bound?.id);
 assert.equal(bound.attributes.from,'d');
 const revised=store.fctQueryTreeApi.upsertValueBinding(first,'b',bound.id,{text:'',attributes:{fromView:'d'}});
 const edited=revised.children.find(n=>n.id==='b').children.find(n=>n.name==='value');
 assert.equal(edited.id,bound.id,'editing a value must not allocate a new ID');
 assert.equal(edited.attributes.fromView,'d');
 assert.throws(()=>store.fctQueryTreeApi.deleteNode(revised,'d'),/Cannot delete node/);
 const removed=store.fctQueryTreeApi.deleteNode(revised,edited.id);
 assert.equal(removed.children.find(n=>n.id==='b').children.some(n=>n.name==='value'),false);
});
test('Record XSLT numeric batch captures its document context beforehand and embedded templates stay synchronized',()=>{
 const xsl=read('graph/eu-data/record.xsl');
 const ttl=read('graph/eu-data/provider.ttl');
 const block=xsl.match(/<xsl:template name="eurio-runtime-label-queries">([\s\S]*?)<\/xsl:template>/)?.[1]??'';
 const batchStart=block.indexOf('<xsl:for-each select="1 to');
 assert.ok(batchStart>0, 'numeric batch loop must exist');
 const before=block.slice(0,batchStart), batch=block.slice(batchStart);
 assert.match(before,/name="runtimeQuery" select="\/mctx:context\/mctx:query\/\*\[local-name\(\)='query'\]"/);
 assert.match(before,/name="runtimeAddr" select="string\(\$runtimeQuery\/@addr\)"/);
 assert.match(before,/name="runtimeGraph"[^\n]+select="[^"\n]*\$runtimeAddr[^"\n]*\$runtimeQuery\/@graph/);
 assert.ok(before.indexOf('name="runtimeQuery"')<before.indexOf('name="runtimeAddr"') && before.indexOf('name="runtimeAddr"')<before.indexOf('name="runtimeGraph"'));
 assert.match(batch,/name="graph" select="\$runtimeGraph"/);
 assert.doesNotMatch(batch,/\/mctx:context/, 'numeric loop cannot access the input document through its integer context');
 const copies=[...ttl.matchAll(/mui:templateContent """([\s\S]*?)"""/g)];
 assert.equal(copies.length,3);
 for(const item of copies.slice(1,2))assert.equal(item[1].replace(/\\\\/g,'\\'),xsl);
});
test('Show Bookmarks cannot mount old transported facet listener or inspector against a new query',()=>{
 assert.match(read('src/canvas/workspace.tsx'),/personalWidgets\.filter\(\(widget\) =>/);
 assert.match(read('src/canvas/workspace.tsx'),/activeTransportedFacets\(queryTree\)/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/\.flatMap\(widget =>/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/current \? \[\{\.\.\.widget, anchor: current\}\] : \[\]/);
});
test('bootstrap forms q and fills only missing addr before the canonical restore and URL sync', () => {
  const source = read('src/canvas/utils/workspace-controller.tsx');
  const start = source.indexOf('const initialUrlRestoredRef = ');
  const end = source.indexOf('// One authoritative serializer for the address bar', start);
  assert.ok(start >= 0 && end > start);
  const boot = source.slice(start, end);
  const sync = source.slice(source.indexOf('// Phase C navigation actor', end), source.indexOf('// Avoid writing the same restored History URL', end));
  assert.match(boot, /const parsed = supplied\?\.trim\(\) \? parseFctQueryXml\(supplied\) : createBlankStartupQuery\(\)/);
  assert.match(boot, /const explicitServer =/);
  assert.match(boot, /if \(!explicitServer\)/);
  assert.match(boot, /chooseStartupGraphServer\(\{/);
  assert.match(boot, /prepared = prepareInitialFctQuery\(parsed, selected\.url\)/);
  assert.match(boot, /const initialXml = serializeFctQuery\(prepared\)/);
  assert.match(boot, /restoreQueryAndUiState\(initialXml, initialUiState, params\.get\("history"\), true\)/);
  assert.match(boot, /workbenchQueryTreeApi\.getTree\(\)\.attributes\.addr !== prepared\.attributes\.addr/);
  assert.match(boot, /setUrlStateInitialized\(true\)/);
  assert.doesNotMatch(boot, /await\s|authRestoreComplete|initializeMaestroStorage\(|window\.history\.replaceState|replaceQueryTree\(addressed\)|setSelectedEndpointId\(/);
  assert.match(sync, /useLayoutEffect\(\(\) => \{/);
  assert.match(sync, /window\.history\.replaceState/);
});
test('Query Tree offers Link only to unbound relationships, Pencil on bound value; XML store enforces referential integrity',()=>{
 const ui=read('src/canvas/utils/workspace-controller.tsx');
 assert.match(ui,/!node\.children\.some\(child=>child\.name==="value"\)/);
 assert.match(ui,/<Pencil className="size-4"\/>/);
 assert.match(ui,/error instanceof FctNodeInUseError/);
 assert.match(read('src/lib/fct-query.ts'),/function assertFctNodeCanBeDeleted/);
});


test('Query Tree buttons are joined outline controls and transported anchors share the widget icon',()=>{
 const ui=read('src/canvas/utils/workspace-controller.tsx');
 const controls=ui.slice(ui.indexOf('<ButtonGroup className="ml-auto shrink-0 self-start" aria-label={`Query node controls'),ui.indexOf('</ButtonGroup>',ui.indexOf('<ButtonGroup className="ml-auto shrink-0 self-start" aria-label={`Query node controls')));
 assert.equal((controls.match(/<Button\s+variant="outline" size="icon-sm"/g)||[]).length,5);
 assert.match(controls,/\{providerAxisEditorEnabled&&[^\n]*<Button variant="outline" size="icon-sm"[^\n]*setProviderAxisNodeId[^\n]*Edit Axis/);
 assert.match(ui,/const providerAxisEditorEnabled = foregroundCapabilities.axis;/);
 assert.match(ui,/queryViewController\.isAxisAuthorized\(/);
 assert.match(controls,/<Button\s+variant="outline" size="icon-sm"[\s\S]*?−\s*<\/Button>/);
 assert.doesNotMatch(controls,/<button\b/);
 assert.match(ui,/node\.name === "a"\s*\? ExternalLink/);
 assert.match(ui,/node\.name === "a"\s*\? queryTreeRelationshipIconColor\(queryTreePathIndex\.byId\.get\(node\.attributes\.href/);
 assert.match(ui,/queryTreeRelationshipIconColor = [\s\S]*?child\.name === "view"[\s\S]*?"text-emerald-600 dark:text-emerald-400"[\s\S]*?"text-red-600 dark:text-red-400"/);
 assert.match(read('src/canvas/left/personal-widget-cards.tsx'),/<ExternalLink className="inline size-4/);
 assert.match(ui,/deleteNode: guardedDeleteQueryNode,/);
 assert.match(ui,/blockedReferenceDeletion\?\.dependents\.map/);
 assert.match(ui,/const resolved = getTransportedQueryTreePath\(ref\.anchorId, ref\.targetId\)/);
 assert.match(ui,/resolved \? pathLabel\(resolved\.path\)/);
 assert.match(ui,/blockedReferenceDeletion\?\.hrefLabels\[ref\.anchorId\]/);
 assert.match(ui,/return owner \? getPath\(queryTreePathIndex, owner, href\) : null/);
});

test('EURIO transported href blocks deleting its target and each ancestor; removing the facet unlocks the path',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,
  './fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':{serializeFctQuery:()=>'<query/>'},
  './fct-value-references':refs,
 });
 const query=tree([
  node('a3','property',{iri:'http://data.europa.eu/s66#hasEuroSciVocClassification',rid:'i'},[
   value('a4',{datatype:'uri'},'http://data.europa.eu/8mn/euroscivoc/61bab820-648f-4f84-9f2d-71b5f80c5835'),
   node('a6','property',{iri:'http://www.w3.org/2008/05/skos-xl#altLabel',rid:'k'},[
    node('a8','property',{iri:'http://www.w3.org/2008/05/skos-xl#literalForm',rid:'m'},[value('aa',{'xml:lang':'en'},'linguistic')])])]),
  node('a9','a',{href:'a8'}),node('a2','view',{type:'list',limit:'30',offset:'0'})]);
 Object.assign(query.attributes,{ctr:'371',uctr:'a',rctr:'n',addr:'$ALL$@https://cordis.europa.eu/datalab/sparql'});
 const before=JSON.stringify(query);
 const api=store.fctQueryTreeApi;
 for (const target of ['a3','a6','a8']) {
  for (const operation of [api.deleteNode,api.removeNode]) {
   assert.throws(()=>operation(query,target),error=>{
    assert.ok(error instanceof refs.FctNodeInUseError);
    assert.equal(error.nodeId,target);
    assert.deepEqual(error.dependents,[{kind:'href',anchorId:'a9',sourceId:'a',targetId:'a8'}]);
    assert.ok(error.message.includes('<a id="a9" href="a8"/>'));
    return true;
   });
  }
  assert.equal(JSON.stringify(query),before);
 }
 // Clearing only the bound value is allowed; the relationship remains.
 assert.equal(api.deleteNode(query,'aa').children[0].children[1].children[0].id,'a8');
 const unlinked=api.deleteNode(query,'a9');
 assert.ok(unlinked.children.some(n=>n.id==='a3'));
 const removed=api.deleteNode(unlinked,'a3');
 assert.ok(!removed.children.some(n=>n.id==='a3'||n.name==='a'));
 assert.equal(removed.children.find(n=>n.name==='view').id,'a2');
});

test('dependency results list all external href, from and fromView links, excluding internal references',()=>{
 const sample=tree([
  rel('b','urn:test:path',[rel('d','urn:test:target'),node('e','a',{href:'d'})]),
  rel('f','urn:test:from',[value('g',{from:'d'})]),
  rel('h','urn:test:fromView',[value('i',{fromView:'b'})]),
  node('j','a',{href:'d'}),node('k','a',{href:'b'}),node('l','view',{type:'list'})]);
 const deps=refs.dependentFctNodeReferences(sample,'b');
 assert.deepEqual(deps.map(refs.describeDeletionReference),[
  '<value id="g" from="d"/>','<value id="i" fromView="b"/>','<a id="j" href="d"/>','<a id="k" href="b"/>']);
 assert.equal(refs.dependentFctNodeReferences(sample,'j').length,0);
 assert.deepEqual(refs.dependentFctNodeReferences(tree([sample.children[0]]),'b'),[]);
});


test('Kind-filtered Properties carries a self-contained filter in the named graph',()=>{
 const browser=loadTs('src/lib/maestro-kinds.ts');
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https?://'}]);
 const graph='http://dbpedia.org/resource/Daniel_Day-Lewis';
 const filter=browser.maestroKindFilter('web-url');
 const sample=tree([node('s','view',{type:'properties',limit:'400',offset:'0',kind:'web-url','kind-property':'web-url',kindFilter:filter})]);
 sample.attributes.addr=graph+'@https://linkeddata.uriburner.com/sparql';
 const browserQuery=compile(sample);
 assert.match(browserQuery,/REGEX\(STR\(\?a_facet_object\), "\(\?:\^https\?:\/\/\)", "i"\)/);
 assert.match(browserQuery,/GRAPH <http:\/\/dbpedia.org\/resource\/Daniel_Day-Lewis>/);
 assert.match(browserQuery,/GROUP BY \?a_facet_predicate/);
 browser.clearMaestroKinds();
 assert.equal(compile(sample),browserQuery);
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https://'}]);
 assert.notEqual(browser.maestroKindFilter('web-url'),filter);
 assert.equal(compile(sample),browserQuery,'saved XML retains original semantics');
 sample.children[0].attributes.kind='unknown-metadata';
 assert.equal(compile(sample),browserQuery,'compiler does not interpret Kind identity');
 delete sample.children[0].attributes.kindFilter;
 assert.throws(()=>compile(sample),/requires kindFilter/);
});

test('Text materializes native numeric, all temporal and five lexical exclusions',()=>{
 const browser=loadTs('src/lib/maestro-kinds.ts');
 const patterns=[['web-url','^https?://'],['numeric','^[0-9]+$'],['date','^[0-9]{4}-'],['email','@'],['phone','^tel:']];
 browser.hydrateMaestroKinds(patterns.map(([id,pattern])=>({id,pattern})));
 const filter=browser.maestroKindFilter('text');
 assert.match(filter,/isLiteral\(\?value\) && !\(\(isNumeric\(\?value\) && DATATYPE\(\?value\) != <http:\/\/www.w3.org\/2001\/XMLSchema#boolean>/);
 for(const dt of ['date','dateTime','time','gYear','gYearMonth'])assert.ok(filter.includes(`http://www.w3.org/2001/XMLSchema#${dt}>`));
 assert.equal((filter.match(/REGEX\(/g)||[]).length,5);
 const sample=tree([node('s','view',{type:'properties',kind:'text',kindFilter:filter})]);
 const query=compile(sample);
 assert.match(query,/isNumeric\(\?a_facet_object\)/);
 assert.doesNotMatch(query,/\?value\b/);
 assert.equal((query.match(/REGEX\(/g)||[]).length,5);
 browser.clearMaestroKinds();assert.equal(compile(sample),query);
 assert.equal(browser.maestroKindFilter('text'),'');
 browser.hydrateMaestroKinds([{id:'web-url',pattern:'^https?://'}]);
 assert.equal(browser.maestroKindFilter('text'),'','incomplete providers cannot silently broaden Text');
});

test('incoming Roles filter and count bind the actual related subject',()=>{
 const sample=tree([node('s','view',{type:'properties-in',kind:'web-url',kindFilter:'isIRI(?value)'})]);
 for(const countOnly of [false,true]){
  const query=compile(sample,countOnly);
  assert.match(query,/FILTER \(isIRI\(\?a_related\)\)/);
  assert.doesNotMatch(query,/FILTER \(isIRI\(\?s1\)\)/);
 }
});

test('generic FCT filter validation rejects injection and substitutes only the operand token',()=>{
 const sample=tree([node('s','view',{type:'properties',kind:'web-url',kindFilter:'REGEX(STR(?value), "[?]value", "i")'})]);
 assert.match(compile(sample),/REGEX\(STR\(\?a_facet_object\), "\[\?\]value", "i"\)/);
 for(const raw of ['isIRI(?value)) } SERVICE <https://bad.example/> { ?s ?p ?o . } #','isIRI(?other)','bif:exec(?value)','EXISTS { ?value ?p ?o }','REGEX(STR(?value), "a", "i") # comment','isIRI(?value) ||']){
  sample.children[0].attributes.kindFilter=raw;assert.throws(()=>compile(sample),/invalid kindFilter/);
 }
});

test('Remove All deletes every dependent href and value link before the target, without modifying the supplied query',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const serialize=loadTs('src/lib/fct-query-serialize.ts',{'./fct-node-identity':identity});
 const store=loadTs('src/lib/fct-query.ts',{
  react:{useMemo:x=>x,useSyncExternalStore:()=>({})},
  './tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),
  './fct-node-identity':identity,'./fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},
  './fct-query-serialize':serialize,'./fct-value-references':refs,
 });
 const query=identity.ensureFctQueryIds(tree([
  rel('b','urn:test:path',[rel('d','urn:test:target')]),
  rel('f','urn:test:from',[value('g',{from:'d'})]),
  rel('h','urn:test:fromView',[value('i',{fromView:'b'})]),
  node('j','a',{href:'d'}),node('k','a',{href:'b'}),node('l','view',{type:'list'})]));
 const before=serialize.serializeFctQuery(query), api=store.fctQueryTreeApi;
 assert.throws(()=>api.deleteNode(query,'b'),refs.FctNodeInUseError);
 assert.throws(()=>api.deleteNode(query,'b',{removeDependents:true,expectedQueryXml:before+'changed'}),/query changed/);
 const result=api.deleteNode(query,'b',{removeDependents:true,expectedQueryXml:before});
 assert.deepEqual(result.children.map(n=>n.id),['f','h','l']);
 assert.equal(result.children[0].children.length,0);
 assert.equal(result.children[1].children.length,0);
 assert.equal(serialize.serializeFctQuery(query),before);
 assert.equal(refs.inspectFctValueReferences(result).references.length,0);
});

test('ordinary XML translator ignores complete Axis subtrees, but rejects unknown constraints',()=>{
 const baseline=tree([rel('b','urn:test:p',[value('c',{datatype:'uri'},'urn:object')]),node('v','view',{type:'list'})]);
 const decorated=structuredClone(baseline);
 decorated.children.unshift(node('axis-root','axis',{},[node('v','view',{type:'text'}),node('a','value',{from:'missing'}),node('z','unknown-tensor-child')]));
 decorated.children[1].children[0].children.push(node('axis-value','axis',{},[node('metric','metric',{iri:'urn:metric'})]));
 const before=JSON.stringify(decorated);
 assert.equal(compile(decorated),compile(baseline));
 assert.equal(JSON.stringify(decorated),before);
 decorated.children.unshift(node('bad','unknown-population-constraint'));
 assert.throws(()=>compile(decorated),/not supported/);
});

test('feature weight is a shared destructive dependency; deleting the last setting removes empty axis metadata',()=>{
 const identity=loadTs('src/lib/fct-node-identity.ts',{'../constants':loadTs('src/constants.ts')});
 const serialize=loadTs('src/lib/fct-query-serialize.ts',{'./fct-node-identity':identity});
 const store=loadTs('src/lib/fct-query.ts',{react:{useMemo:x=>x,useSyncExternalStore:()=>({})},'./fct-node-identity':identity,'./tensor/axis-authoring':loadTs('src/lib/tensor/axis-authoring.ts',{'../fct-node-identity':identity}),'./fct-query-clone':{cloneFctQueryTree:source=>structuredClone(source)},'./fct-query-serialize':serialize,'./fct-value-references':refs});
 const q=identity.ensureFctQueryIds(tree([rel('b','urn:test:p',[value('c',{},'prototype'),value('d',{},'hard'),node('e','axis',{},[node('f','weight',{feature:'c'},[],'5')])]),node('g','view',{type:'list'})]));
 const api=store.fctQueryTreeApi;assert.throws(()=>api.deleteNode(q,'c'),refs.FctNodeInUseError);
 const next=api.deleteNode(q,'c',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(q)});
 assert.deepEqual(next.children[0].children.map(n=>n.id),['d']);
 const hard=api.deleteNode(q,'f');assert.deepEqual(hard.children[0].children.map(n=>n.id),['c','d']);
 // A remaining prototypical feature has its own importance setting. Its
 // metadata and canonical ID survive removal of the prototypical feature.
 const weighted=structuredClone(q);weighted.children[0].children.find(n=>n.name==='axis').children.push(node('h','weight',{feature:'d'},[],'8'));
 const retained=api.deleteNode(weighted,'c',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(weighted)});
 const axis=retained.children[0].children.find(n=>n.name==='axis');assert.equal(axis.id,'e');
 assert.deepEqual(axis.children.map(n=>[n.id,n.attributes.feature,n.text]),[['h','d','8']]);
 const empty=api.deleteNode(retained,'d',{removeDependents:true,expectedQueryXml:serialize.serializeFctQuery(retained)});
 assert.equal(empty.children[0].children.some(n=>n.name==='axis'),false);
});

 test('Tensor candidate compilation projects mandatory correlated paths with nested view, not optional population edges',()=>{
 const school={...rel('b','urn:school',[{...rel('c','urn:enrollment'),attributes:{iri:'urn:enrollment',rid:'c'}},{...rel('d','urn:endowment'),attributes:{iri:'urn:endowment',rid:'d'}},node('e','view',{type:'text',limit:'30',offset:'70'})]),attributes:{iri:'urn:school',rid:'b'}};
 const sample=tree([node('f','class',{iri:'urn:University'}),school]);
 const branches=[{id:'b',iri:'urn:school',direction:'forward',hardRid:'b',children:[{id:'c',iri:'urn:enrollment',direction:'forward',hardRid:'c',children:[]},{id:'d',iri:'urn:endowment',direction:'forward',hardRid:'d',children:[]}]}];
 const query=compile(sample,false,{branches});
 assert.match(query,/\?a <urn:school> \?b/);assert.match(query,/\?b <urn:enrollment> \?c/);assert.match(query,/\?b <urn:endowment> \?d/);
 assert.match(query,/\?b AS \?tensorV1/);assert.equal((query.match(/OPTIONAL/g)??[]).length,1);assert.doesNotMatch(query,/\bLIMIT\s+\d+/i);assert.doesNotMatch(query,/OFFSET 70/);
 });
