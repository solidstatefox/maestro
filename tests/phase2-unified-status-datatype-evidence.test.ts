import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (name: string) => readFileSync(name, 'utf8');

test('Status compilation reads the universal graph with no approval-value split', () => {
  const source = read('src/lib/fct-sparql-translator.ts');
  assert.match(source, /statusScope\(/);
  assert.match(source, /parseStatusAddress\(/);
  assert.doesNotMatch(source, /policyApprovalGraph|policy-approvals/);
});

test('population evidence is provider-neutral; Numeric and Calendar prove eligibility in XSLT', () => {
  const compiler = read('src/lib/fct-sparql-translator.ts');
  const route = read('src/app/proxy/api/fct/route.ts');
  const numeric = read('graph/shacl-policies/numeric/provider.ttl');
  const calendar = read('graph/shacl-policies/calendar/provider.ttl');
  assert.match(compiler, /datatypeEvidenceQuery = buildStatusSelect/);
  assert.match(compiler, /groupBy: \[termExpr\(predicateTerm\), inferred, original, termKind\]/);
  assert.match(compiler, /name: "LANG"/);
  assert.match(compiler, /http:\/\/www\.w3\.org\/1999\/02\/22-rdf-syntax-ns#langString/);
  assert.doesNotMatch(compiler, /nativeFinite|numericLexical|dateFormat|CALENDAR_DATE_FORMATS/);
  assert.match(route, /compiled\.datatypeEvidenceQuery/);
  assert.doesNotMatch(route, /nativeFinite|numericLexical|dateFormat/);
  assert.match(numeric, /bif:isfinitenumeric/);
  assert.match(numeric, /AS \?__maestro_eligible/);
  assert.match(calendar, /AS \?__maestro_date_valid/);
  assert.match(calendar, /AS \?__maestro_eligible/);
});

test('Numeric provider uses generic literal evidence and owns finite-domain eligibility in XSLT', () => {
  const rdf = read('graph/shacl-policies/numeric/provider.ttl');
  assert.match(rdf, /sh:datatype/);
  assert.doesNotMatch(rdf, /mui:inferredDatatype|mui:inferredDateFormat|mui:inferredDatePredicate/);
  assert.match(rdf, /sh:minCount 1/);
  assert.doesNotMatch(rdf, /mui:numericLexical|sh:qualifiedValueShape/);
  assert.match(rdf, /bif:isfinitenumeric/);
  assert.match(rdf, /AS \?__maestro_eligible/);
});

test('Bookmark animation applies to its button and both inspectors have executable SPARQL tabs', () => {
  const bookmark = read('src/canvas/top/appbar-pane.tsx');
  const appbar = bookmark.slice(bookmark.indexOf('id="maestro-bookmark-button"'));
  assert.match(appbar, /bookmarkBounce && policyBookmarkVisible && !isQueryBookmarked \? "animate-bounce/);
  assert.match(appbar, /<Bookmark aria-hidden="true"\s+className=\{`size-4 \$\{isQueryBookmarked \? "fill-current text-amber-500" : bookmarkBounce && policyBookmarkVisible \? "text-amber-500" : ""\}`\}/);
  assert.match(bookmark,/<Button\s+type="button" variant="outline" size="icon"\s+aria-pressed=\{isQueryBookmarked\}\s+id="maestro-bookmark-button"/);
  assert.match(bookmark,/aria-label="Pinned bookmark shortcuts"[\s\S]*?<Button type="button" size="icon" variant="outline"/);
  const inspector = read('src/canvas/left/filter-pane.tsx');
  assert.match(inspector, /facetQueryInspectorTabs/);
  assert.match(inspector, /list-count/);
});


test('one personal status graph is authoritative; no legacy migration or compatibility scan', () => {
  const graph = read('src/lib/personal-status-graph.ts');
  assert.doesNotMatch(graph, /migrateLegacyStatuses|legacyStatusMigrationComplete|oldApprovals|oldHide/);
  assert.match(graph, /getPersonalStatusGraph/);
  assert.match(graph, /\$\{getUserGraph\(request\)\}\/status/);
  const policy = read('src/lib/policy-approval-store.ts');
  assert.match(policy, /statusGraph\(request\)/);
});
