import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { annotateLiveQuerySparql } from "../src/lib/fct-sparql-translator";

const hamlet = "# Who's there? Nay, answer me: stand, and unfold yourself. Long live the King! Bernardo? He. You come most carefully upon";

test("annotates only the primary live-query SPARQL with Hamlet's first twenty words", () => {
  const query = "SELECT ?s WHERE { ?s ?p ?o }";
  const annotated = annotateLiveQuerySparql(query);
  assert.equal(annotated, `${query}\n${hamlet}`);
  assert.equal(annotateLiveQuerySparql(annotated), annotated);
  assert.doesNotMatch(query, /Hamlet|Who's there/);
});

test("the FCT route applies the annotation after final live-query compilation", () => {
  const route = readFileSync("src/app/proxy/api/fct/route.ts", "utf8");
  assert.match(route, /compiled = \{ \.\.\.compiled, query: annotateLiveQuerySparql\(compiled\.query\) \};/);
  assert.match(route, /compiled = \{ \.\.\.compiled, query: annotateLiveQuerySparql\(compiled\.query\) \};\s*diagnosticSparql = compiled\.query;/);
});
