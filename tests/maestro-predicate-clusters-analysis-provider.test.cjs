const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(root,rel),'utf8');
const lib = (()=>{
  const js = ts.transpileModule(read('src/lib/predicate-clusters-provider.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const module={exports:{}};
  new Function('require','module','exports',js)(()=>{throw Error('Unexpected module dependency')},module,module.exports);
  return module.exports;
})();
const column = (name,value,label='')=>({value,label,termType:name==='c1'?'uri':'literal',attributes:{var:name}});
const page=(viewType,rows)=>({viewType,rows,complete:'yes',incomplete:false});
const sample=()=>[
  page('properties-rank',[[column('c1','urn:p:a','A'),column('rank','1')],[column('c1','urn:p:b','B'),column('rank','2')],[column('c1','urn:p:c','C'),column('rank','3')]]),
  page('properties-cluster',[[column('c1','urn:p:a'),column('cluster','C1')],[column('c1','urn:p:b'),column('cluster','C1')],[column('c1','urn:p:c'),column('cluster','C2')]]),
  page('clusters',[[column('c1','C1'),column('n','2'),column('sample','urn:p:a'),column('sampleLabel','A')],[column('c1','C2'),column('n','1'),column('sample','urn:p:c'),column('sampleLabel','C')]]),
];
test('three complete flat FCT views join into global ranking and self-documenting tabs',()=>{
  const result=lib.joinPredicateClusterViews(...sample());
  assert.deepEqual(result.ranks.map(row=>[row.uri,row.rank,row.cluster]),[['urn:p:a',1,'C1'],['urn:p:b',2,'C1'],['urn:p:c',3,'C2']]);
  assert.deepEqual(result.clusters.map(item=>[item.id,item.count,item.sampleUri,item.sampleLabel]),[['C1',2,'urn:p:a','A'],['C2',1,'urn:p:c','C']]);
});
test('joins legitimate RDF URI identities that are not bare SPARQL IRIREFs',()=>{
  const pages=sample();
  const unusual='http://example.org/property/part|serial';
  for(const view of pages){
    for(const row of view.rows){
      for(const cell of row)if(cell.value==='urn:p:a')cell.value=unusual;
    }
  }
  const result=lib.joinPredicateClusterViews(...pages);
  assert.equal(result.ranks[0].uri,unusual);
  assert.equal(result.clusters[0].sampleUri,unusual);
});
test('incomplete or missing data never publishes a plausible fictitious cluster',()=>{
  for(const index of [0,1,2]){
    const pages=sample();pages[index].complete='no';assert.throws(()=>lib.joinPredicateClusterViews(...pages),/Incomplete/);
  }
  const pages=sample();pages[1].rows.pop();assert.throws(()=>lib.joinPredicateClusterViews(...pages),/disagrees|incomplete/);
});
test('duplicate ranks, incorrect cardinality, or mismatched sample URI fail closed',()=>{
  let pages=sample();pages[0].rows[1][1].value='1';assert.throws(()=>lib.joinPredicateClusterViews(...pages),/disagrees/);
  pages=sample();pages[2].rows[0][1].value='3';assert.throws(()=>lib.joinPredicateClusterViews(...pages),/cardinality/);
  pages=sample();pages[2].rows[0][2].value='urn:p:c';assert.throws(()=>lib.joinPredicateClusterViews(...pages),/sample/);
});
test('provider is seeded as approved contextual Analysis without a page validator',()=>{
  const manifest=JSON.parse(read('graph/manifest.json'));
  assert.equal(manifest['predicate-clusters/provider.ttl'],'shacl-policies');
  const rdf=read('graph/predicate-clusters/provider.ttl');
  assert.match(rdf,/a mui:Provider, ma:Analysis, sh:NodeShape/);
  assert.doesNotMatch(rdf,/ma:pageValidationShape/);
  for(const kind of lib.PREDICATE_CLUSTER_VIEW_NAMES)assert.ok(rdf.includes(`'${kind}'`));
  assert.match(rdf,/ma:stylesheet/);
});
test('the dedicated Analysis bypasses generic per-page projections and leaves live query intact',()=>{
  const workspace=read('src/canvas/utils/workspace-controller.tsx');
  assert.match(workspace,/selectedAnalysisUri === PREDICATE_CLUSTERS_ANALYSIS_URI \|\| selectedAnalysisUri === FUNCTION_ANALYSIS_URI \|\| !analysisDefinitions\.some/);
  const page=read('src/canvas/tab/analyze/page.tsx');
  assert.match(page,/AnalyzePredicateClusters workspace=\{workspace\}/);
  const component=read('src/canvas/tab/analyze/predicate-clusters.tsx');
  assert.match(component,/snapshotFctQueryXml\(liveQuery, "data"\)/);
  assert.match(component,/createMaestroViewDiscoveryController/);
  assert.match(component,/cachedFetchFct/);
  assert.match(component,/views\[0\]\.setAttribute\("cutoff", settings\.cutoff\.toFixed\(2\)\)/);
  assert.match(component,/Similarity cutoff/);
  assert.match(component,/maxIncidenceRows/);
  assert.match(component,/views\[0\]\.setAttribute\("max-incidence-rows", String\(settings\.maxIncidenceRows\)\)/);
  assert.doesNotMatch(component,/setQueryXml|setQueryTree|replaceHistory/);
});

test('switching rank changes representative and ordering but not cluster identity, membership or cardinality',()=>{
  const structural=lib.joinPredicateClusterViews(...sample());
  const pages=sample();
  pages[0].rows[0][1].value='3';
  pages[0].rows[1][1].value='1';
  pages[0].rows[2][1].value='2';
  const fur=lib.joinPredicateClusterViews(...pages,'fur');
  const shape=result=>result.clusters.map(c=>[c.id,c.count,c.members.map(m=>m.uri).sort()]);
  assert.deepEqual(shape(fur),shape(structural));
  assert.equal(fur.clusters[0].sampleUri,'urn:p:b');
  assert.equal(fur.clusters[0].sampleLabel,'B');
  assert.deepEqual(fur.ranks.map(r=>r.uri),['urn:p:b','urn:p:c','urn:p:a']);
});
test('rank selection uses InputGroup and separate cancellable XState invocation, never changes cluster request keys',()=>{
  const component=read('src/canvas/tab/analyze/predicate-clusters.tsx');
  assert.match(component,/useState<PredicateRankAlgorithm>\(DEFAULT_PREDICATE_RANK_ALGORITHM\)/);
  assert.match(component,/<InputGroup[\s\S]*?<Select value=\{algorithm\}/);
  assert.match(component,/if \(kind === "properties-rank"\) views\[0\]\.setAttribute\("algorithm", algorithm\)/);
  assert.match(component,/else views\[0\]\.removeAttribute\("algorithm"\)/);
  assert.match(component,/const rankKey = JSON.stringify\(\[key, algorithm\]\)/);
  assert.match(component,/controller.discover\(key,[\s\S]*?"structural",\["properties-cluster", "clusters"\]/);
  assert.match(component,/rankController.discover\(rankKey,[\s\S]*?algorithm,\["properties-rank"\]/);
  assert.match(component,/rankController.stop\(\)/);
  assert.match(component,/rankController.cancel\(\)/);
  assert.match(component,/snapshot.context.key === key && rankSnapshot.context.key === rankKey/);
  const route=read('src/app/proxy/api/fct/route.ts');
  assert.match(route,/fur \? "fct-predicate-fur-v1" : "fct-predicate-analytics-v2"/);
  assert.match(route,/delete normalized\["@_algorithm"\]/);
  assert.match(route,/await collectFacetUtilityRanking/);
  assert.match(route,/upstream.response.status !== 200/);
  assert.match(route,/accum.result\(cutoff, structuralRankOnly\)/);
});


test('Property synonyms belongs exclusively to the approved Analyze provider and uses its selected ranked predicate',()=>{
 const component=read('src/canvas/tab/analyze/predicate-clusters.tsx');
 const synset=read('src/canvas/tab/analyze/property-synset.tsx');
 assert.doesNotMatch(read('src/canvas/left/filter-pane.tsx'),/PropertySynsetButton/);
 assert.ok(!fs.existsSync(path.join(root,'src/canvas/left/property-synset.tsx')));
 assert.match(component,/<PropertySynsetButton tree=\{workspace.queryTree\} predicate=\{result\?\.ranks.some/);
 assert.match(synset,/synsetTreeForRankedProperty\(props.tree,props.predicate\)/);
 // Capability and ranked search must retain
 // the existing approved Analyze provider's request ownership.
 assert.equal((synset.match(/"x-maestro-view-tab":"analyze","x-maestro-view-ribbon":PREDICATE_CLUSTERS_ANALYSIS_URI/g)||[]).length,2);
 for (const operation of ['Capability','Search']) {
   const request=synset.split('\n').find(line=>line.includes(`headers("PropertySynset:${operation}")`));
   assert.ok(request,`Missing ${operation} request`);
   assert.match(request,/"x-maestro-view-tab":"analyze","x-maestro-view-ribbon":PREDICATE_CLUSTERS_ANALYSIS_URI/);
   assert.match(request,/\bsignal(?::requestSignal)?[,}]/);
 }
 assert.match(synset,/foregroundCoordinator.execute\(foregroundScope,signal=>search/);
 assert.match(synset,/searchController.stop\(\)/);
 assert.match(synset,/searchController.cancel\(\)/);
});
test('analysis inspector uses actual traced reads and the existing hover tray and CodeBlock',()=>{
 const ui=read('src/canvas/tab/analyze/predicate-clusters.tsx');
 const syn=read('src/canvas/tab/analyze/property-synset.tsx');
 const inspector=read('src/canvas/tab/analyze/predicate-query-inspector.tsx');
 const route=read('src/app/proxy/api/fct/route.ts');
 assert.match(ui,/group\/header/);assert.match(ui,/<PredicateQueryTray entries=\{analyzerTrace\}/);
 assert.match(syn,/analyticalFctError\(response.status,raw/);
 assert.match(inspector,/<LeftWidgetButtonTray/);assert.match(inspector,/<CodeBlock/);
 for(const phase of ['synset-version','synset-bi-probe','synset-candidate-budget','synset-rule-budget','synset-scoring'])assert.ok(route.includes(phase));
 assert.match(route,/deadline expired during/);assert.match(route,/predicateAnalyticsUpstreamFailure\(\{phase,response:upstream.response,body:upstream.text/);
});
