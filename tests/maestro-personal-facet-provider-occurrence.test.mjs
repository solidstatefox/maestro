import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Personal provider applicability remains bound to the exact FCT property occurrence", () => {
  const compiler = read("src/lib/fct-sparql-translator.ts");
  const route = read("src/app/proxy/api/fct/route.ts");
  const response = read("src/canvas/utils/fct-response.ts");
  const filter = read("src/canvas/left/filter.tsx");
  const pane = read("src/canvas/left/filter-pane.tsx");
  const cards = read("src/canvas/left/personal-widget-cards.tsx");
  const context = read("src/lib/maestro-provider-xslt.ts");

  assert.match(compiler, /datatypeEvidenceNodeId = viewParent\\?\\.attributes\\.id/);
  assert.match(route, /evidenceNodeId: compiled\\.datatypeEvidenceNodeId/);
  assert.match(route, /node-id=\\\"\\$\\{xmlText\\(args\\.evidenceNodeId\\)\\}\\\"/);
  assert.match(response, /getAttribute\\(\\\"node-id\\\"\\)/);
  assert.match(filter, /nodeId: data\\.evidenceNodeId/);
  assert.match(pane, /nodeId: widget\\.populationEvidence\\.nodeId/);
  assert.doesNotMatch(pane, /nodeId: widget\\.key/);
  assert.match(cards, /item\\.nodeId === widget\\.populationEvidence\\?\\.nodeId/);
  assert.match(context, /population\\.setAttribute\\(\\\"node-id\\\", options\\.populationEvidence\\.nodeId\\)/);
});
