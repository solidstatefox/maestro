const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("Record header exposes a funnel toggle beside Linked Data dereference", () => {
  const source = fs.readFileSync("src/canvas/right/pane.tsx", "utf8");
  const dereference = source.indexOf("Import Linked Data into your Personal Graph Server");
  const funnel = source.indexOf("Show only active query facets");
  assert.ok(dereference >= 0 && funnel > dereference,
    "The facet-only funnel toggle must follow the Linked Data dereference control");
  assert.match(source, /aria-pressed=\{recordFacetsOnly\}/);
  assert.match(source, /onClick=\{\(\) => setRecordFacetsOnly\(value => !value\)\}/);
  assert.match(source, /const displayedProperties = recordFacetsOnly \? facetVisibleProperties : visibleProperties/);
  assert.match(source, /const displayedRoles = recordFacetsOnly \? facetVisibleRoles : visibleRoles/);
});

test("Record facet-only mode filters properties by predicate direction without filtering their values", () => {
  const source = fs.readFileSync("src/canvas/right/pane.tsx", "utf8");
  assert.match(source, /node\.name === "property" \|\| node\.name === "property-of"/);
  assert.match(source, /active\.add\(/);
  assert.match(source, /activeRecordFacetUris\.has\(/);
  assert.match(source, /const facetVisibleProperties = visibleProperties\.filter/);
  assert.match(source, /const facetVisibleRoles = visibleRoles\.filter/);
  assert.doesNotMatch(source, /activeRecordFacetValues/);
  assert.doesNotMatch(source, /filterRecordFacetRows/);
  assert.doesNotMatch(source, /const values = item\.values\.filter\(value => selected/);
  assert.match(source, /displayedProperties\.map\(\(item\)/);
  assert.match(source, /displayedRoles\.map\(\(item\)/);
});
