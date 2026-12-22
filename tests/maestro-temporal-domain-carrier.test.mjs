import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../graph/shacl-policies/maestro-personal-perspectives.ttl", import.meta.url), "utf8");

test("Calendar XSLT targets the exact selected property occurrence", () => {
  assert.match(source, /mui:facet-node-id/);
  assert.match(source, /string\(\$query\/@mui:facet-node-id\)/);
  assert.match(source, /\$query\*\*\[\(@id = \$node-id\) and \(self::fct:property or self::fct:property-of\)\]\[1\]/);
});

test("Calendar domain cloning removes only the selected occurrence's existing range", () => {
  assert.match(source, /match="fct:value\[@rangeStart or @rangeEnd\]"/);
  assert.match(source, /not\(parent::\*\[@id = \$node-id\]\)/);
  assert.match(source, /remove only this property's\\s+existing range/);
  assert.match(source, /fct:query/);
});

test("Temporal discovery and rendering contain no TypeScript-specific provider adapter", () => {
  assert.match(source, /mui:templateContent/);
  assert.match(source, /api\.compileQuery/);
  assert.match(source, /api\.executeEvidenceQuery/);
  assert.doesNotMatch(source, /findTemporalPropertyCarrier|personal-date-facet\.tsx/);
});
