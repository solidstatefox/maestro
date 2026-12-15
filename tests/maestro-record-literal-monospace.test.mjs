import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const constants = readFileSync(new URL("../src/constants.ts", import.meta.url), "utf8");
const pane = readFileSync(new URL("../src/canvas/right/pane.tsx", import.meta.url), "utf8");

test("default Record Properties and Roles render every RDF literal in the shared monospaced font", () => {
  assert.match(constants, /export const MONOSPACE_FONT_FAMILY = "ui-monospace,[^"]*monospace"/);
  assert.match(pane, /import \{ MONOSPACE_FONT_FAMILY \} from "@\/constants"/);
  const literalStyles = pane.match(/style=\{value\.termType === "literal" \? \{ fontFamily: MONOSPACE_FONT_FAMILY \} : undefined\}/g) ?? [];
  assert.equal(literalStyles.length, 2, "Both Properties and Roles must style literal values, not URI or blank-node values");
});


test("default Record prepends a favicon only for unlabeled HTTP(S) URI values", () => {
  assert.match(pane, /import \{ knownUriLabel \} from "@\/lib\/uri-labels"/);
  assert.match(pane, /knownUriLabel\(value\.value\) \? toLabel\(value\.value\)/);
  assert.match(pane, /icons\.duckduckgo\.com\/ip3\//);
  assert.match(pane, /url\.protocol === "http:" \|\| url\.protocol === "https:"/);
});
