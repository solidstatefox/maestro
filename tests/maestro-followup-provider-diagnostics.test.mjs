/** Add-on regression tests for the root-breadcrumb accepted patch. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Lucide SHACL diagnostic icons use HTML tooltip wrapper, not invalid SVG title prop', () => {
  const jsx = read('src/canvas/top/view-diagnostics-hover.tsx');
  assert.match(jsx, /<span[^>]+title=\{entry\.validation/);
  assert.match(jsx, /<Indicator className=\{`size-3\.5 \$\{color\}`\} aria-label=/);
  assert.doesNotMatch(jsx, /<Indicator[^>]*\stitle=/);
});

test('Calendar provider accepts datatype-only input through the shared sibling-branch discovery contract', () => {
  const rdf = read('graph/shacl-policies/calendar/provider.ttl');
  const curator = read('graph/shacl-policies/maestro-curation-providers.ttl');
  const registry = read('graph/manifest.json');
  const source = read('src/lib/client-facet-providers.ts');
  assert.match(rdf, /shacl\/provider\/calendar> a mui:FacetProvider/);
  assert.match(rdf, /mui:accepts <gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/calendar-input>/);
  assert.match(rdf, /sh:datatype xsd:dateTime/);
  assert.match(rdf, /sh:datatype mui:dateFormat/);
  assert.doesNotMatch(rdf, /sh:path|mui:inferredDatatype|mui:inferredDateFormat|mui:inferredDatePredicate/);
  assert.match(curator, /rdf:first <gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/calendar>/);
  assert.match(registry, /shacl-policies\/calendar\/provider\.ttl/);
  assert.match(source, /\?provider mui:accepts \?shape/);
  assert.match(source, /\?propertyShape sh:path /);
  assert.match(source, /\|\| EXISTS \{/);
  assert.match(source, /OPTIONAL \{ \?propertyShape sh:path \?propertyPath \}/);
  assert.doesNotMatch(source, /\?propertyShape sh:path \+iri\(property\)/);
  assert.doesNotMatch(source, /mui:datatype|mui:inferredDatatype|mui:inferredDateFormat|mui:inferredDatePredicate/);
});

test('facet provider discovery is driven by mui:accepts and observed population evidence, without direction flags or generic class evidence', () => {
  const source = read('src/lib/client-facet-providers.ts');
  assert.match(source, /mui:accepts \\?shape/);
  assert.match(source, /populationAcceptanceGroups\\(occurrence\\)/);
  assert.match(source, /matchesAcceptedEvidence\\(rows, property, acceptanceGroups/);
  assert.match(source, /FILTER \\(!BOUND\\(\\?shapePath\\) \\|\\| \\?shapePath = \\?property\\)/);
  assert.doesNotMatch(source, /direction|classEvidenceDiscoveryQuery|rdfs:Class|RDFS\\+"Class"/i);
  assert.match(source, /readClientPolicyApprovals\\(uris, signal/);
});

test('diagnostic catalog includes curators and OTC providers with scoped SHACL evidence', () => {
  const source = read('src/lib/client-provider-diagnostics.ts');
  assert.match(source, /otcGraph = `\$\{resolveGraph\(GRAPH\.OTC_TRANSCODERS, ctx\.base\)\}`/);
  assert.match(source, /\?uri a mui:CurationProvider/);
  assert.match(source, /\?report sh:result\/sh:focusNode \?uri/);
  assert.match(source, /\?report a sh:ValidationReport/);
  assert.match(source, /mui:lastRequestComponent/);
  assert.match(source, /"unknown"/);
});

test('appbar navigation uses shadcn outlined joined buttons with no bespoke dark wrapper', () => {
  const appbar = read('src/canvas/top/appbar-pane.tsx');
  const group = appbar.split('<ButtonGroup aria-label="Graph navigation"')[1]?.split('</ButtonGroup>')[0] ?? '';
  assert.ok(group);
  assert.equal((group.match(/variant="outline"/g) ?? []).length, 5);
  assert.doesNotMatch(group, /variant="ghost"|rounded-none|bg-slate-900/);
  assert.match(appbar, /data-slot="button-group"|<ButtonGroup aria-label="Current query bookmark"/);
});

test('all changed TSX and TS files parse cleanly', () => {
  for (const p of [
    'src/canvas/top/appbar-pane.tsx', 'src/canvas/top/view-diagnostics-hover.tsx',
    'src/lib/client-provider-diagnostics.ts', 'src/lib/client-facet-providers.ts',
  ]) {
    const ast = ts.createSourceFile(p, read(p), ts.ScriptTarget.Latest, true, p.endsWith('tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    assert.deepEqual(ast.parseDiagnostics.map(d=>String(d.messageText)), [], p);
  }
});
