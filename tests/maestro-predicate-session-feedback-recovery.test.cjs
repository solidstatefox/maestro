const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const source = path => fs.readFileSync(path, 'utf8');
const checkSyntax = (file) => {
  const tree = ts.createSourceFile(file, source(file), ts.ScriptTarget.Latest, true, file.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  assert.equal(tree.parseDiagnostics.length, 0, `${file}: ${tree.parseDiagnostics.map(d => d.messageText).join(', ')}`);
};

test('operations observation is post-commit, with controller start still synchronous for gating', () => {
  const hook = source('src/canvas/diagnostics/use-maestro-operations.ts');
  assert.match(hook, /useLayoutEffect\(\(\) => \{\s*controller\.start\(\)/);
  assert.match(hook, /useEffect\(\(\) => \{\s*controller\.send\(\{ type: "GRAPH_OBSERVED"/);
  assert.match(hook, /controller\.send\(\{ type: "QUERY_OBSERVED"/);
  assert.match(hook, /controller\.send\(\{ type: "NAVIGATION_OBSERVED"/);
  assert.match(hook, /useSyncExternalStore\(controller\.subscribe, controller\.getSnapshot, controller\.getSnapshot\)/);
});

test('user card exposes actual failed initialization error and preserves retry', () => {
  const appbar = source('src/canvas/top/appbar-pane.tsx');
  assert.match(appbar, /workspace\.accessCapabilities\.policyStage === "failed" && <div/);
  assert.match(appbar, /workspace\.accessCapabilities\.policyError \|\| "No initialization error details available\."/);
  assert.match(appbar, /onClick=\{\(\) => void handleRetryPersonalInitialization\(\)\}/);
});

test('browser RDF assets remain readable while SPARQL-based personal graph seeding is absent',()=>{
  const assets=source('src/lib/client-graph-seed.ts');
  const sinks=source('src/lib/ods-briefcase-client.ts');
  assert.ok(assets.includes('initializeBrowserGraphAssets'));
  assert.ok(assets.includes('readBrowserSeedTriples'));
  for(const old of ['seedPersonalGraphs','preparePersonalSeed','ensurePersonalTensorSeed','updatePersonal(','INSERT DATA','DELETE DATA'])
    assert.ok(!assets.includes(old),old);
  assert.ok(sinks.includes('provisionGraphSeedSinks'));
  assert.ok(sinks.includes('briefcase.collection.create'));
  assert.ok(sinks.includes('briefcase.resource.store'));
  assert.ok(sinks.includes('RdfSink:VerifyIngestion'));
});

test('modified TypeScript and TSX sources parse',()=>{
  for(const file of [
    'src/canvas/diagnostics/use-maestro-operations.ts',
    'src/lib/client-graph-seed.ts',
    'src/canvas/top/appbar-pane.tsx',
    'src/lib/fct-sparql-translator.ts',
    'src/lib/predicate-clusters-provider.ts',
  ])checkSyntax(file);
});
