import assert from "node:assert/strict";
import test from "node:test";
import { iri, renderPattern, values, variable, filter, isIn } from "../src/lib/sparql-patterns";

const a = iri("https://example.test/a"), b = iri("https://example.test/b");

test("VALUES terms are space-separated and IN options are comma-separated", () => {
  assert.equal(renderPattern(values(variable("p"), [a, b])), "VALUES ?p { <https://example.test/a> <https://example.test/b> }");
  assert.equal(renderPattern(filter(isIn(variable("p"), [a, b]))), "FILTER(?p IN (<https://example.test/a>, <https://example.test/b>))");
});

test("terms that could break out of their position are rejected", () => {
  assert.throws(() => iri("https://example.test/a> } INSERT {"));
  assert.throws(() => variable("?x . ?y"));
});
