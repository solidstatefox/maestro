import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isCoercibleNumericLexical } from "../src/lib/virtuoso-numeric-coercion";

const read = (path: string) => readFileSync(path, "utf8");

test("Numeric XSLT owns numeric range presentation and complete finite-population eligibility", () => {
  const provider = read("graph/shacl-policies/numeric/provider.ttl");
  assert.match(provider, /Intl\.NumberFormat/);
  assert.match(provider, /maximumSignificantDigits: 5/);
  assert.match(provider, /STRLEN\(bif:trim\(STR\(/);
  assert.match(provider, /\?__maestro_eligible/);
  assert.match(provider, /Every value in this facet population must be a finite native number or a valid finite numeric lexical value/);
  assert.doesNotMatch(read("src/canvas/left/personal-widget-cards.tsx"), /numericProvider|formatNumericFacetLabels|numericLabelByLexical/);
  assert.doesNotMatch(read("src/lib/fct-sparql-translator.ts"), /NUMERIC_FACET_PROJECTION|numericFacetBinding/);
});

test("generic FCT finite numeric coercion retains its bounded lexical contract", () => {
  const valid = ["-12.5", "+.5", "1.5e-3", "0", "2."];
  for (const lexical of valid) assert.ok(isCoercibleNumericLexical(lexical), lexical);
  const invalid = ["1e10000", "NaN", "INF", "+05:30", "100 USD", "9".repeat(81)];
  for (const lexical of invalid) assert.ok(!isCoercibleNumericLexical(lexical), lexical);
});
