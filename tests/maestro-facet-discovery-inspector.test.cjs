const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = file => fs.readFileSync(file, 'utf8');

test('Personal provider inspector captures the one generic SHACL discovery query', () => {
  const discovery = read('src/lib/client-facet-providers.ts');
  const hook = read('src/canvas/left/personal-facet-providers.tsx');
  const cards = read('src/canvas/left/personal-widget-cards.tsx');
  assert.match(discovery, /id: "facet-provider"/);
  assert.match(discovery, /\?widget a mui:FacetWidget/);
  assert.match(discovery, /FILTER NOT EXISTS \{ \?shape mui:facetDirection \?facetDirection \}/);
  assert.match(hook, /DISCOVERY_PROVIDERS_RESOLVED/);
  assert.match(cards, /providerDiscoveryQueries = discoveryQueries\.filter\(item => item\.id === "facet-provider"\)/);
  assert.match(cards, /discoveryQueries\.map\(item=>\(\{[^\n]+addr:item\.addr,personalRead:true/);
  assert.doesNotMatch(discovery, /NumericRangeFacetWidget|DateRangeFacetWidget|TagCloudFacetWidget|calendar-path|calendar-datatype/);
});

test('Personal facet inspector keeps provider discovery diagnostics separate from positive widget execution', () => {
  const cards = read('src/canvas/left/personal-widget-cards.tsx');
  const hook = read('src/canvas/left/personal-facet-providers.tsx');
  const inspector = read('src/canvas/utils/query-inspector.tsx');
  assert.match(cards, /query=\{inspectorXml\}/);
  assert.match(cards, /provider-discovery-\$\{item\.id\}/);
  assert.match(hook, /discoveryQueries: requestKey && snapshot\.context\.requestKey === requestKey/);
  assert.match(inspector, /executionScope\.tab === "shared" \? ctx\.addr/);
  assert.match(inspector, /selectPersonal\(displayedCode,ctx,operation\.signal,source,"view",executionScope\)/);
});

test('an empty property list causes no Personal provider discovery read', () => {
  const discovery = read('src/lib/client-facet-providers.ts');
  assert.match(discovery, /if \(!properties\.length\) return empty/);
});
