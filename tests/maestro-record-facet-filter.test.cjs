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

test("Record facet-only mode filters complete property and role rows by active query predicates", () => {
  const source = fs.readFileSync("src/canvas/right/pane.tsx", "utf8");
  assert.match(source, /node\.name === "property" \|\| node\.name === "property-of"/);
    assert.match(source, /const facetVisibleProperties = visibleProperties\.filter\(item => activeRecordFacetUris\.has\(\`\$\{item\.direction\}\\\\u0000\$\{item\.property\}\`\)\)/);
    assert.match(source, /const facetVisibleRoles = visibleRoles\.filter\(item => activeRecordFacetUris\.has\(\`\$\{item\.direction\}\\\\u0000\$\{item\.property\}\`\)\)/);
  assert.match(source, /const activeRecordFacetValues = useMemo/);
  assert.match(source, /node\.children\.filter\(child => child\.name === "value"/);
  assert.match(source, /const values = item\.values\.filter\(value => selected\.some\(node =>/);
  assert.match(source, /return values\.length \? \[\{ \.\.\.item, values \}\] : \[\]/);
  assert.match(source, /displayedProperties\.map\(\(item\)/);
  assert.match(source, /displayedRoles\.map\(\(item\)/);
});
