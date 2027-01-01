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

test("History query is generated through the Static Query API with the requested projection", () => {
  const builder = read("src/lib/personal-history-query.ts");
  const controller = read("src/canvas/utils/workspace-controller.tsx");
  assert.ok(builder.includes("fctQueryTreeApi.getTree"));
  assert.ok(builder.includes("fctQueryTreeApi.insertNode"));
  assert.ok(builder.includes("fctQueryTreeApi.setValue"));
  assert.ok(builder.includes("ensureFctQueryIds"));
  assert.ok(builder.includes("vfct:QueryHistoryVisit"));
  assert.ok(builder.includes("vfct:historyCreated"));
  assert.ok(builder.includes("bookmark:recalls"));
  assert.ok(builder.includes(String.raw`pattern: "^([^:]+):\\s*@https?://([^/:\\s]+).*$"`));
  assert.ok(builder.includes(`setValue(tree, "history-label-prefix", [{ text: "addr", datatype: "string" }]`));
  assert.ok(builder.includes(`insertNode(tree, null, node("history-view", "view", { type: "text", limit: "30", offset: "0" }))`));
  assert.ok(builder.includes(`node("history-domain-link", "a", { href: domainNode.id })`));
  assert.ok(builder.includes(`isOptional: "true", isVisible: "false"`));
  assert.doesNotMatch(builder, /history-attribute-view/);
  assert.ok(builder.includes("label prefix"));
  assert.ok(builder.includes("capture: " + '"1"'));
  assert.ok(builder.includes("capture: " + '"2"'));
  assert.ok(controller.includes("createPersonalHistoryQuery(graphIri, personalEndpoint.url)"));
  assert.ok(controller.includes("createPersonalBookmarksQuery(graphIri, personalEndpoint.url)"));
  assert.doesNotMatch(builder, /id: "(?:a|bk|bm|bo|bq|bs|bt|bv|by|bz|c1|c2|bl|bw)"/);
});
