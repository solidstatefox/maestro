import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const read = (path: string) => readFileSync(path, "utf8");

test("Map provider RDF and XSLT both omit the legend", () => {
  for (const file of ["graph/map/provider.ttl", "graph/map/perspective-ui.xsl"]) {
    const text = read(file);
    assert.doesNotMatch(text, /data-map-legend|legendRender|const legend =/);
    assert.match(text, /data-map-canvas/);
  }
});

test("Timeout master persists one full update rather than overwriting it row by row", () => {
  const sheet = read("src/canvas/sheet/settings-pane.tsx");
  assert.match(sheet, /writeMaestroWidgetTimeouts\(next\)/);
  const master = sheet.slice(sheet.indexOf("const applyMasterTimeout"),sheet.indexOf("const applyMasterLimit"));
  assert.doesNotMatch(master,/changeWidgetTimeout\(/);
});

test("Personal facet provider catalog excludes retired numeric and date renderers", () => {
  const manifest = JSON.parse(read("graph/manifest.json")) as Record<string, string>;
  assert.equal(manifest["numeric/provider.ttl"], undefined);
  assert.equal(existsSync("graph/numeric/provider.ttl"), false);
  assert.equal(existsSync("src/canvas/left/personal-numeric-facet.tsx"), false);
  const cards = read("src/canvas/left/personal-widget-cards.tsx");
  assert.doesNotMatch(cards, /TemporalFacetContent|NumericFacetContent|NumericFacetProvider|TemporalFacetProvider/);
  const discovery = read("src/lib/client-facet-providers.ts");
  assert.match(discovery, /\?widget a mui:FacetWidget/);
  assert.match(discovery, /FILTER NOT EXISTS \{ \?shape mui:facetDirection \?facetDirection \}/);
});
