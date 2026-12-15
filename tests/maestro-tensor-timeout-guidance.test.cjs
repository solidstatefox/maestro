"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");

test("Tensor truncation guidance reuses the Sheet timeout label constant", () => {
  const timeout = fs.readFileSync("src/lib/maestro-query-timeouts.ts", "utf8");
  const evidence = fs.readFileSync("src/lib/tensor/evidence.ts", "utf8");
  const settings = fs.readFileSync("src/canvas/sheet/settings-pane.tsx", "utf8");
  assert.match(timeout, /export const MAESTRO_OTHER_TIMEOUT_LABEL = "Breadcrumb previews and other queries"/);
  assert.match(timeout, /\{ key: "other", label: MAESTRO_OTHER_TIMEOUT_LABEL \}/);
  assert.match(evidence, /import \{ MAESTRO_OTHER_TIMEOUT_LABEL \} from "\.\.\/maestro-query-timeouts"/);
  assert.match(evidence, /response is truncated\. If the upstream query timed out, try increasing the "\$\{MAESTRO_OTHER_TIMEOUT_LABEL\}" timeout in Maestro controls > Query timeouts\./);
  assert.match(settings, /MAESTRO_TIMEOUT_CATEGORIES\.map\(\(\{ key, label \}\)/);
});
