import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("Bookmarks query is generated through the Static Query API and keeps the supplied projection structure", () => {
  const builder = read("src/lib/personal-bookmarks-query.ts");
  const controller = read("src/canvas/utils/workspace-controller.tsx");
  assert.match(builder, /fctQueryTreeApi\.getTree/);
  assert.match(builder, /fctQueryTreeApi\.insertNode/);
  assert.match(builder, /fctQueryTreeApi\.setValue/);
  assert.ok(builder.includes('pattern: "^([^:]+):[\\\\s\\\\S]*$"'));
  assert.ok(builder.includes('pattern: "^.*@https?://([^/:]+).*$"'));
  assert.match(controller, /includeFavorites\s*\?\s*createPersonalBookmarksQuery\(graphIri, personalEndpoint\.url\)/);
});

test("merge-values projection nodes are inserted through the Static Query API", () => {
  const response = read("src/canvas/utils/fct-response.ts");
  const body = response.slice(response.indexOf("export function mergeValuesQueryClone"), response.indexOf("export function parseListValuesXml"));
  assert.match(body, /fctQueryTreeApi\.insertNode/);
  assert.match(body, /fctQueryTreeApi\.setQueryAttribute/);
  assert.match(body, /parseFctAuthoringTree/);
  assert.match(body, /serializeFctQuery\(apiTree\)/);
  assert.doesNotMatch(body, /createElementNS\(FCT_XML_NS, "(?:property|property-of|a)"\)/);
});
