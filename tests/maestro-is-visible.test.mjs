import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");

test("isVisible is shared by Analyze, Query Tree, and facet selectors", () => {
  const workspace = read("../src/canvas/utils/workspace-controller.tsx");
  const analyze = read("../src/canvas/tab/analyze/page.tsx");
  const table = read("../src/components/maestro-analysis-data-table.tsx");
  const filters = read("../src/canvas/left/filter.tsx");
  const aliases = read("../src/lib/fct-facet-alias.ts");

  assert.match(workspace, /setNodeAttribute\(node\.id, "isVisible", visible \? "false" : null\)/);
  assert.match(workspace, /EyeClosed/);
  assert.match(analyze, /workspace\.setNodeAttribute\(header\.id, "isVisible", visible \? "false" : null\)/);
  assert.match(table, /onToggleVisibility\?\./);
  assert.match(filters, /node\.attributes\.isVisible/);
  assert.match(aliases, /alias\.target\.attributes\.isVisible/);
});
