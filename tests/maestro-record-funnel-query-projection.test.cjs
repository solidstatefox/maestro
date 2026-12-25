const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("Record funnel state is session-owned and triggers a new Record SELECT", () => {
  const core = read("src/canvas/right/record.tsx");
  const pane = read("src/canvas/right/pane.tsx");
  const controller = read("src/canvas/utils/workspace-controller.tsx");
  assert.match(core, /recordFacetsOnly, setRecordFacetsOnly/);
  assert.match(pane, /const \{ recordFacetsOnly, setRecordFacetsOnly \} = workspace/);
  assert.doesNotMatch(pane, /recordFacetsOnly \? facetVisibleProperties/);
  assert.match(controller, /selectedRecordCategory, recordFacetsOnly, includeLinkedData/);
  assert.match(controller, /facetProjection: recordFacetsOnly && selectedRecordTermType === "uri"/);
});

test("Record funnel projection comes from live view-carrier siblings and resolves transported a paths", () => {
  const projection = read("src/lib/record-query-projection.ts");
  assert.match(projection, /parseFctAuthoringTree\(queryXml\)/);
  assert.match(projection, /node\.name === "view"/);
  assert.match(projection, /node\.name === "property" \|\| node\.name === "property-of"/);
  assert.match(projection, /activeTransportedFacets\(tree\)/);
  assert.match(projection, /alias\.path\.map/);
  assert.match(projection, /step\.direction/);
});

test("Record SELECT validates and applies projection paths before returning rows", () => {
  const loader = read("src/canvas/controllers/record-description-loader.ts");
  const route = read("src/app/proxy/api/sparql/route.ts");
  assert.match(loader, /facetProjection\?: Array/);
  assert.match(loader, /request\.facetProjection !== undefined/);
  assert.match(route, /facetProjection: rawFacetProjection/);
  assert.match(route, /validFacetProjection/);
  assert.match(route, /projectionPatterns/);
  assert.match(route, /FILTER\(false\)/);
  assert.match(route, /BIND\(\$\{subject\} AS \?subject\)/);
  assert.match(route, /FCT-projected Record SELECT/);
});
