
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const {webcrypto,createHash} = require('node:crypto');
const read = file => fs.readFileSync(file, 'utf8');
const work = read('src/canvas/utils/workspace-controller.tsx');
const seedSource = read('src/lib/client-graph-seed.ts');

function instantiateBrowserSeed(fetchImpl, personalContext = async () => { throw Error('personalContext must not be used'); }) {
  const code = ts.transpileModule(seedSource, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const module = {exports:{}};
  const constants = {exports:{}};
  new Function("module","exports",ts.transpileModule(fs.readFileSync("src/constants.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(constants,constants.exports);
  const imports = {
    "../constants":constants.exports,
    '@/constants':constants.exports,
    '@/lib/graph-seed-tar': {extractGraphTarGzip:()=>[{name:'seed.ttl',path:'seed.ttl',bytes:new Uint8Array([1]),type:'text/turtle'}]},
    '@/lib/client-rdf-ingest': {parseClientRdf:async()=>[]},
    '@/lib/constants/graphs': {GRAPH:{}, resolveGraph:()=>''},
    '@/lib/client-personal-sparql': {personalContext, selectPersonal:async()=>[], updatePersonal:async()=>{}},
    '@/lib/status-machine-client': {invalidateClientStatusMachines:()=>{}},
    '@/lib/bnode': {createBlankNodeLabelAllocator:()=>()=> 'x'},
    '@/lib/personal-status-vocabulary': {MUI_NS:'urn:maestro:ui#'},
    '@/lib/personal-auth': {graphForPrefix:()=>{throw Error('graphForPrefix must not be used during anonymous asset loading');}},
    '@/lib/graph-seed-content-digest': {destinationSeedDigest:async()=>''},
  };
  vm.runInNewContext(code, { module, exports:module.exports, TextEncoder, AbortSignal, Promise, Set, Map,
    fetch: fetchImpl, crypto:webcrypto, Uint8Array, TextDecoder, require:id=>{if(!(id in imports))throw Error('unexpected '+id);return imports[id];}},
  {filename:'src/lib/client-graph-seed.ts'});
  return module.exports;
}

test('[01] startup preloads non-Tensor archives; Resemblance loads Tensor on demand', async () => {
  const calls=[];
  const bytes=new Uint8Array([1,2,3]);
  const digest='sha256:'+createHash('sha256').update(bytes).digest('hex');
  const constants={exports:{}};
  new Function("module","exports",ts.transpileModule(read("src/constants.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(constants,constants.exports);
  const manifest={version:1,archives:Object.fromEntries(constants.exports.GRAPH_SEED_SINKS.map(sink=>[sink.archive,{graph:sink.graph,file:sink.archive,digest}]))};
  const browser=instantiateBrowserSeed(async url=>{
    calls.push(url);
    if(url==='/graph/manifest.json')return {ok:true,json:async()=>manifest};
    return {ok:true,arrayBuffer:async()=>bytes.buffer,headers:{get:name=>name==='X-Maestro-Graph-Digest'?digest:null}};
  });
  await browser.initializeBrowserGraphAssets();
  await browser.initializeBrowserGraphAssets();
  const expected=['/graph/builder.tar.gz','/graph/graphs.tar.gz','/graph/ontology/cache.tar.gz',
    '/graph/otc/transcoders.tar.gz','/graph/shacl/policies.tar.gz','/graph/state-machines.tar.gz'];
  assert.deepEqual(calls.filter(url=>url!=='/graph/manifest.json').sort(),expected.sort());
  assert.ok(!calls.includes('/graph/tensor.tar.gz'),'startup does not fetch Tensor');
  await browser.readBrowserSeedTriples('tensor');
  await browser.readBrowserSeedTriples('tensor');
  assert.equal(calls.filter(url=>url==='/graph/tensor.tar.gz').length,1,'Tensor archive fetched once on demand');
  assert.match(seedSource,/GRAPH_SEED_SINKS\.filter\(sink=>sink\.graph!==GRAPH\.TENSOR\)/);
  assert.match(seedSource,/browserGraphAssets\(sink\)/);
  assert.match(seedSource,/GRAPH_SEED_DIGEST_HEADER/);
  assert.match(work,/void initializeBrowserGraphAssets\(\)\.catch/);
});

test('[01] graph archive startup failure can retry without poisoning authenticated seed lifecycle', async () => {
  let tries=0;
  const bytes=new Uint8Array([1,2,3]);
  const digest='sha256:'+createHash('sha256').update(bytes).digest('hex');
  const constants={exports:{}};
  new Function("module","exports",ts.transpileModule(read("src/constants.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(constants,constants.exports);
  const manifest={version:1,archives:Object.fromEntries(constants.exports.GRAPH_SEED_SINKS.map(sink=>[sink.archive,{graph:sink.graph,file:sink.archive,digest}]))};
  const browser=instantiateBrowserSeed(async url=>{
    tries++;
    if(tries===1)throw Error('offline');
    if(url==='/graph/manifest.json')return {ok:true,json:async()=>manifest};
    return {ok:true,arrayBuffer:async()=>bytes.buffer,headers:{get:name=>name==='X-Maestro-Graph-Digest'?digest:null}};
  });
  await assert.rejects(browser.initializeBrowserGraphAssets(),/offline/);
  await browser.initializeBrowserGraphAssets();
  assert.equal(tries,8,'a failed manifest request is retried, then only the six non-Tensor archives load');
});

test('[02] fresh courtesy server registry fetches list without requiring digest handshake or login',()=>{
  assert.match(work,/const hasCourtesy=Object\.entries\(stored\.groups\)/);
  assert.match(work,/if\(stored\.courtesyDigest && hasCourtesy\)/);
  assert.match(work,/data=await service\("list"\)/);
  assert.match(work,/replaceCourtesyGraphServers\(data\.digest,data\.endpoints\)/);
  assert.match(work,/for\(let attempt=0;attempt<2&&!cancelled;attempt\+\+\)/);
});

test('[06] protected anonymous graph discovery preserves Record and falls back to the live explicit graph scope',()=>{
  assert.match(work,/SR186|OAI\\.DBA\\.ASSISTANT_ID_TO_URI_INVERSE/);
  assert.match(work,/Virtuoso may prohibit anonymous GRAPH/);
  assert.match(work,/setRecordGraphs\(explicitGraph \? \[scope\] : \[\]\)/);
  assert.match(work,/setRecordGraphError\(""/);
  assert.match(work,/record\.graph-discovery\.restricted/);
});
test('[07] Record IRI labels use Browse shared source and cache',()=>{
  const record = read('src/canvas/right/record.tsx');
  const pane = read('src/canvas/right/pane.tsx');
  const controller = read('src/canvas/controllers/record-session-controller.tsx');
  const labels = read('src/lib/uri-labels.ts');
  const results = read('src/canvas/utils/fct-response.ts');
  const resultView = read('src/canvas/tab/browse/results-view.tsx');
  assert.doesNotMatch(record,/recordUriLabelCacheRef|recordLabelRevision/);
  assert.match(pane,/toLabel\(value\.value\)/);
  assert.match(pane,/subscribeUriLabels/);
  assert.match(controller,/loadSharedUriLabels/);
  assert.match(work,/loadSharedUriLabels/);
  assert.match(work,/results\.labels\.unavailable/);
  assert.match(work,/visibleResultsPage\.filter\(item => item\.termType === \"uri\"\)/);
  assert.match(resultView,/knownUriLabel\(item\.uri\)/);
  assert.match(resultView,/item\.title && item\.title !== item\.uri/);
  assert.doesNotMatch(work,/recordUriLabelCacheRef|recordLabelRevision/);
  assert.match(labels,/export async function loadSharedUriLabels/);
  assert.match(results,/rememberShortforms\(\[\{ uri: first\.value, label: title \}\]\)/);
});
test('[08] selected visual Theme uses the swatch-book icon',()=>{
  const theme = read('src/components/theme-toggle.tsx');
  assert.match(theme,/<SwatchBook className="size-3\.5 text-muted-foreground"/);
  assert.match(theme,/aria-label="Selected theme"/);
});
test('[12] Sheet history and bookmarks use distinct busy labels, without cross-contamination',()=>{
  const sheet=read('src/canvas/sheet/settings-pane.tsx');
  const state=read('src/canvas/controllers/history.ts');
  assert.match(state,/historyLoadingTarget/);
  assert.match(sheet,/historyLoadingTarget === "history"/);
  assert.match(sheet,/historyLoadingTarget === "bookmarks"/);
  assert.match(work,/setHistoryLoadingTarget\(includeFavorites \? "bookmarks" : "history"\)/);
});

test('[13] calendar heatmaps use compact green, orange weekday and blue date scales; date pagination preserved',()=>{
  const source=read('src/canvas/tab/view/perspective-calendar-heatmap.tsx');
  assert.match(source,/<CalendarHeatmap data=\{calendar\} blockSize=\{9\} blockMargin=\{2\}/);
  assert.match(source,/yearClassName="text-base font-semibold"/);
  assert.match(source,/oklch\(0\.55 0\.15 145\)/);
  assert.match(source,/oklch\(0\.65 0\.18 45\)/);
  assert.match(source,/oklch\(0\.56 0\.19 255\)/);
  assert.match(source,/dayShift\(period, delta \* 28\)/);
  assert.match(source,/shownCount\.toLocaleString\(\)/);
});

test('[14-16] selected categories are excluded from available lists; counts and renderer controls compacted',()=>{

  const lanes = require('node:fs').readFileSync("src/lib/app-lifecycle/facet-requests.ts", 'utf8');
  assert.ok(lanes.includes('FACET_STARTED'));
  assert.ok(lanes.includes('FACET_SETTLED'));
  assert.ok(lanes.includes('FACET_CANCELLED'));
  assert.ok(lanes.includes('settleCategoriesError'));
  assert.ok(lanes.includes('settlePropertiesError'));
  assert.ok(lanes.includes('failed: {}'));
 
      const categories = require('node:fs').readFileSync("src/canvas/left/filter-pane.tsx", 'utf8');
      const renderer = require('node:fs').readFileSync("src/canvas/left/facet-presentation.tsx", 'utf8');
      assert.ok(categories.includes('selectedClasses'));
      assert.ok(categories.includes('font-normal tabular-nums'));
      assert.ok(renderer.includes('inline-flex h-7 min-w-0 max-w-40'));
      assert.ok(renderer.includes('inline-flex h-7 min-w-10'));
    
  });

test('[33] reference editing validates the complete candidate query before committing and guards dependent deletion',()=>{
  assert.match(work,/inspectFctValueReferences\(next\);\s*replaceQueryTree\(next\)/);
  assert.match(work,/error instanceof FctNodeInUseError/);
  assert.match(work,/setBlockedReferenceDeletion\(\{nodeId:error.nodeId,dependents:error.dependents,hrefLabels,expectedQueryXml:queryXml\}\)/);
  assert.match(work, /const resolved = getTransportedQueryTreePath\(ref\.anchorId, ref\.targetId\)/);
  assert.match(work, /blockedReferenceDeletion\?\.hrefLabels\[ref\.anchorId\]/);
});


test('[19] Perspective discovery does not trigger Query-context conformance validation',()=>{
  const pane=read('src/canvas/center/pane.tsx');
  const metadata=read('src/lib/server-metadata.ts');
  assert.match(work,/const queryContextActive = workspaceTab === "analyze" \|\| \(workspaceTab === "view" && centralTab === "view-query"\)/);
  assert.match(pane,/workspace\.workspaceTab === "analyze" \|\|\s*\(workspace\.workspaceTab === "view" && workspace\.centralTab === "view-query"\)/);
  const store=metadata.slice(metadata.indexOf('export async function storeGraphServerMetadata'),metadata.indexOf('/** Load endpoint metadata'));
  assert.ok(store.indexOf('maestroStorageSetPersistent') < store.indexOf('persistGraphServerMetadata'),
    'IndexedDB must commit before remote Personal Graph persistence');
});

test('selected TS/TSX files parse without syntax errors',()=>{
  const files=['src/lib/client-auth-bootstrap.ts',
    'src/lib/client-graph-seed.ts','src/canvas/controllers/authentication.ts',
    'src/canvas/controllers/history.ts','src/canvas/controllers/workspace-interfaces.ts',
    'src/canvas/left/filter-pane.tsx','src/canvas/left/facet-presentation.tsx',
    'src/canvas/sheet/settings-pane.tsx','src/canvas/tab/view/perspective-calendar-heatmap.tsx',
    'src/canvas/utils/workspace-controller.tsx','src/canvas/center/pane.tsx','src/lib/server-metadata.ts'];
  for(const file of files){
    const source=ts.createSourceFile(file,read(file),ts.ScriptTarget.Latest,true,file.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
    assert.equal(source.parseDiagnostics.length,0,`${file}: ${source.parseDiagnostics.map(x=>x.messageText).join('; ')}`);
  }
});

test('[07] contextual SHACL validation uses a proxy-dispatch clock, not a synthetic component timer',()=>{
  const shacl=read('src/lib/client-query-shacl.ts');
  const clock=read('src/lib/maestro-query-execution-clock.ts');
  const pane=read('src/canvas/center/pane.tsx');
  for(const source of ['History','Data','Targets','Shapes','Providers'])
    assert.match(shacl,new RegExp(`QueryContextValidation:${source}`));
  assert.match(clock,/label\.includes\("querycontextvalidation"\)/);
  assert.match(pane,/label="Validating query context"[^>]*clockScope="component:query-context"/);
});

test('[18] History and Bookmarks page size uses the center Results page-size control style',()=>{

      const source = require('node:fs').readFileSync("src/canvas/tab/view/personal-perspectives.tsx", 'utf8');
      const machine = require('node:fs').readFileSync("src/lib/app-lifecycle/perspective-selection.ts", 'utf8');
      assert.ok(machine.includes('maestroPerspectiveSelectionMachine'));
      assert.ok(machine.includes('QUERY_CHANGED'));
      const page = require('node:fs').readFileSync('src/canvas/tab/view/page.tsx','utf8');
      assert.ok(page.includes('viewPagination'));
      assert.ok(page.includes('foregroundCapabilities.perspective'));
      assert.ok(source.includes('pageRows'));
      assert.ok(!source.includes('setPageSize'));

  });

test('[42] transported <a> anchors share the facet ExternalLink icon and inherit the href target color',()=>{
  assert.match(work,/node\.name === "a"\s*\? ExternalLink/);
  assert.match(work,/node\.name === "a"\s*\? queryTreeRelationshipIconColor\(queryTreePathIndex\.byId\.get\(node\.attributes\.href \?\? ""\)\)/);
  assert.match(work, /queryTreeRelationshipIconColor = [\s\S]*?child\.name === "view"[\s\S]*?"text-emerald-600 dark:text-emerald-400"[\s\S]*?"text-red-600 dark:text-red-400"/);
  assert.match(work,/Transported \$\{transportedDirection === "reverse" \? "role" : "property"\}/);
});

test('[01] graph seed provisioning skips unchanged archive digests before fetching or clearing',()=>{
  const provisioning=read('src/lib/ods-briefcase-client.ts');
  const auth=read('src/canvas/controllers/authentication.ts');
  assert.ok(provisioning.includes('previousGraphRevisions?:Record<string,string>'));
  assert.ok(provisioning.includes('if(!options.force&&options.previousGraphRevisions?.[sink.graph]===revision){'));
  const skip=provisioning.indexOf('if(!options.force&&options.previousGraphRevisions?.[sink.graph]===revision){');
  const fetch=provisioning.indexOf('const response=await observeProxyFetch(archiveUrl');
  const clear=provisioning.indexOf('CLEAR SILENT GRAPH <${targetGraph}>');
  assert.ok(skip>=0&&skip<fetch&&skip<clear,'digest skip precedes archive fetch and destructive graph update');
  assert.ok(auth.includes('previousGraphRevisions:saved.snapshot?.seedGraphRevisions??{}'));
  assert.ok(provisioning.includes('graphRevisions[sink.graph]=revision;'));
});
