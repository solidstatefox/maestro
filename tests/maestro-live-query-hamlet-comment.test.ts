import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { annotateLiveQuerySparql, compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";

const hamlet = "# Who's there? Nay, answer me: stand, and unfold yourself. Long live the King! Bernardo? He. You come most carefully upon";
const queryXml = `<?xml version="1.0" encoding="UTF-8"?>
<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" version="0.8" addr="@https://query-next.wikidata.org/sparql" id="a" ctr="k" uctr="a" rctr="f" inference="" same-as="SAME_AS_OFF" ifp="IFP_OFF" sponger="off" sponger-on="describe">
  <property iri="rdfs:label" rid="e" id="i"></property>
  <view type="list" limit="10" offset="0" id="h"/>
</query>`;

test("target ?a root LIST binds the preferred-language filter to the rdfs:label value", () => {
  // The root ID is deliberately hardcoded to "a" to match the live failure.
  const compiled = compileFctXmlToSparql(queryXml, undefined, false, false, false, false, undefined, "en");
  assert.equal(compiled.target, "?a");
  assert.match(compiled.query, /LANG\(\?i\)/);
  assert.doesNotMatch(compiled.query, /LANG\(\?a\)/);
  assert.ok(compiled.languageFilterTrace, "target-a compiler trace must be populated");
  const trace = JSON.parse(compiled.languageFilterTrace) as Record<string, unknown>;
  assert.equal(trace.target, "?a");
  assert.equal(trace.rootId, "a");
  assert.equal(trace.view, "list");
  assert.equal(trace.viewParentIsRoot, true);
  assert.equal(trace.selectedLanguageValue, "?i");
  assert.equal((trace.languageFilterExpressions as string[]).length, 1);
  assert.match((trace.languageFilterExpressions as string[])[0], /LANG\\(\\?i\\)/);
  assert.doesNotMatch((trace.languageFilterExpressions as string[])[0], /LANG\\(\\?a\\)/);
  const annotated = annotateLiveQuerySparql(compiled.query, compiled.target, compiled.languageFilterTrace);
  assert.ok(annotated.endsWith(`${hamlet} | FCT-LANG-TRACE ${compiled.languageFilterTrace}`));
  assert.equal(annotateLiveQuerySparql(compiled.query, "?other", compiled.languageFilterTrace), compiled.query);
});

test("the FCT route applies the target-conditioned annotation after final live-query compilation", () => {
  const route = readFileSync("src/app/proxy/api/fct/route.ts", "utf8");
  assert.match(route, /compiled = \{ \.\.\.compiled, query: annotateLiveQuerySparql\(compiled\.query, compiled\.target, compiled\.languageFilterTrace\) \};/);
  assert.match(route, /compiled = \{ \.\.\.compiled, query: annotateLiveQuerySparql\(compiled\.query, compiled\.target, compiled\.languageFilterTrace\) \};\s*diagnosticSparql = compiled\.query;/);
});
