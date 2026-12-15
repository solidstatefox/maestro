import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = path => fs.readFileSync(path, 'utf8');

test('Record context menu resolves RDFa and offers standard URI, RDF, and formatter actions', () => {
  const source = read('src/canvas/right/record-context-menu.tsx');
  for (const value of ['resolveRecordContext', 'record.open-uri', 'record.copy-link-address',
    'record.copy-rdf-term', 'record.copy-rdfa', 'data-maestro-context-menu-hide',
    'data-maestro-context-menu-labels', 'maestro:record-context-action']) assert.ok(source.includes(value), value);
  assert.match(source, /window\.open\(navigable,"_blank","noopener,noreferrer"\)/);
  assert.ok(source.includes('const propertyLabel=target.closest("[data-maestro-property-label]'));
  assert.ok(source.includes('context.target==="subject"||context.termType==="uri"'));
  assert.ok(source.includes('event.preventDefault();setDetails'));
});

test('Record property click adds a filter without replacing the live query and reflects active facets', () => {
  const controller = read('src/canvas/utils/workspace-controller.tsx');
  const pane = read('src/canvas/right/pane.tsx');
  assert.match(controller, /const addRecordPropertyFacet = \(uri: string\) => \{[\s\S]*?addProperty\(normalized, "filter"\)/);
  assert.equal((pane.match(/addRecordPropertyFacet\(item\.property\)/g) || []).length, 2);
  assert.ok(pane.includes('<RecordContextMenu subject={selectedUri}'));
  assert.match(pane, /activeRecordFacetUris\.has\(item\.property\)[\s\S]*?<Funnel/);
});

test('XSLT Record output inherits RDFa and active-facet decoration', () => {
  assert.match(read('src/lib/maestro-xslt.ts'), /collectFacets\(queryDocument\.documentElement\)/);
  assert.match(read('src/lib/maestro-record-rdfa.ts'), /activeFacetUris: ReadonlySet<string>/);
  assert.match(read('src/lib/maestro-record-rdfa.ts'), /data-maestro-active-facet/);
});

test('Derived Facet graph identification failures use the standard error popover', () => {
  const source = read('src/canvas/left/derived-facet-button.tsx');
  assert.match(source, /ErrorDetails prefix="Graph server identification" error=\{serverSoftwareError\}/);
  assert.doesNotMatch(source, /Identification unavailable/);
});
