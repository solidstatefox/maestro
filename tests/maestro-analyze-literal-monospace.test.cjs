const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("Analyze Table renders RDF literals as plain monospace text, not Glide bubbles", () => {
  const table = read("src/components/maestro-analysis-data-table.tsx");
  const analyze = read("src/canvas/tab/analyze/page.tsx");
  const constants = read("src/constants.ts");
  assert.match(constants, /export const MONOSPACE_FONT_FAMILY\s*=/);
  assert.match(table, /import \{ MAESTRO_DATATYPE_ICONS, MONOSPACE_FONT_FAMILY \} from "@\/constants"/);
  assert.match(table, /source\?\.literal\?\{fontFamily:MONOSPACE_FONT_FAMILY\}:undefined/);
  assert.match(table, /if\(source\?\.bubbles\?\.length && !source\.literal\)/);
  assert.match(analyze, /literal: values\.every\(value => value\.type === "literal"\)/);
  assert.match(analyze, /bubbles: values\.every\(value => value\.type !== "literal"\)/);
});
