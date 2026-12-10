import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),'utf8');
test('History visits use the existing Bookmark recalls schema and do not backfill legacy visits',()=>{
  const favorites=read('src/lib/client-query-favorites.ts');
  const history=read('src/lib/history-query-rdf.ts');
  assert.match(favorites,/historyQueryRdf\(id, queryXml\)/);
  assert.match(history,/BOOKMARK\}recalls/);
  assert.doesNotMatch(history,/vfct:queryRdf|backfill|migrateLegacy/);
});
test('Query and population targeting coexist in contextual SHACL discovery',()=>{
  const shacl=read('src/lib/client-query-shacl.ts');
  assert.match(shacl,/sh:targetClass vfct:query/);
  assert.match(shacl,/sh:targetSubjectsOf/);
  assert.match(shacl,/sh:targetObjectsOf/);
  const consumers=read('src/lib/personal-sparql-reads.ts');
  assert.match(consumers,/queryProviders/);
  assert.match(consumers,/classConstraint/);
});
test('one common validation notice used for Record, query context and Spider',()=>{
  assert.ok(existsSync(new URL('../src/components/ui/validation-notice.tsx',import.meta.url)));
  for(const filename of ['src/canvas/center/pane.tsx','src/canvas/right/pane.tsx','src/canvas/tab/analyze/page-provider.tsx'])
    assert.match(read(filename),/import \{[^}]*ValidationNotice[^}]*\} from "@\/components\/ui\/validation-notice"/);
  assert.match(read('src/lib/client-record-shacl.ts'),/validateWithPreparedShaclValidator/);
  assert.match(read('src/lib/shacl-prepared-cache.ts'),/new SHACLValidator\(shapes/);
  assert.match(read('src/lib/client-provider-validation.ts'),/validateClientShaclRows/);
  assert.doesNotMatch(read('src/lib/client-provider-validation.ts'),/spider|numeric-query-validator/i);
  // The shared RDF bnode allocator accepts only alphanumeric/underscore prefixes.
  for (const path of ['src/lib/client-record-shacl.ts', 'src/lib/client-query-shacl.ts']) {
    assert.doesNotMatch(read(path),/createBlankNodeLabelAllocator\("[^"]*-[^"]*"\)/);
  }
});
test('Kind discovery and Analyze discovery have XState request actors',()=>{
  const configure=read('src/canvas/left/configure-pane.tsx');
  assert.match(configure,/selectKinds\(propertyKindSnapshot, propertyKindKey\)/);
  assert.match(configure,/selectKinds\(roleKindSnapshot, roleKindKey\)/);
  // The approved Configure rollback restores the original ready-only selector.
  assert.match(configure,/\(group === "Properties" \|\| group === "Roles"\) && kindState\.ready && !checkingKinds && <MaestroSelect/);
  assert.doesNotMatch(configure,/kindState\.ready\s*\|\|/);
  assert.match(configure,/setKindRetry\(value=>\(\{\.\.\.value,\[direction\]:value\[direction\]\+1\}\)\)/);
  assert.match(read('src/lib/app-lifecycle/analyze-discovery.ts'),/createProviderDiscoverySupervisor/);
  assert.match(read('src/lib/app-lifecycle/provider-discovery-supervisor.ts'),/makeDiscoveryMachine/);
  assert.match(read('src/lib/app-lifecycle/view-discovery.ts'),/fromPromise/);
  assert.match(read('src/canvas/utils/workspace-controller.tsx'),/analyzeDiscoveryController\.observe/);
});
test('URI autocomplete uses high priority bounded proxy transport and invoked cancellation',()=>{
  assert.match(read('src/lib/graph-server-query-scheduler.ts'),/autocomplete: -1/);
  assert.match(read('src/app/proxy/api/sparql/route.ts'),/autocomplete \? Math\.min\(120000/);
  assert.match(read('src/canvas/top/root-uri-autocomplete.tsx'),/createUriAutocompleteController/);
  assert.match(read('src/lib/app-lifecycle/uri-autocomplete.ts'),/fromPromise/);
  assert.match(read('src/lib/uri-autocomplete-query.ts'),/bif:contains/);
  assert.match(read('src/canvas/top/root-uri-autocomplete.tsx'),/requestClass:"autocomplete"/);
});
test('IteraCompute has no server environment key fallback',()=>{
  for(const filename of ['src/lib/client-otc-runner.ts','src/lib/openapi-registry.ts','src/app/proxy/api/service/route.ts'])
    assert.doesNotMatch(read(filename),/ITERACOMPUTE_API_KEY|secretEnv/);
  assert.match(read('src/lib/openapi-registry.ts'),/createChatCompletion/);
});
