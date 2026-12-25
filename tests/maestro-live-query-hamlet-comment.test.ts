import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { annotateLiveQuerySparql, compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";

const queryXml = `<?xml version="1.0" encoding="UTF-8"?>
<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" version="0.8" addr="@https://query-next.wikidata.org/sparql" id="a" ctr="k" uctr="a" rctr="f" inference="" same-as="SAME_AS_OFF" ifp="IFP_OFF" sponger="off" sponger-on="describe">
  <property iri="rdfs:label" rid="e" id="i"></property>
  <view type="list" limit="10" offset="0" id="h"/>
</query>`;

test("target ?a root LIST filters the label value while projecting the root resource", () => {
  const compiled = compileFctXmlToSparql(queryXml, undefined, false, false, false, false, undefined, "en");
  assert.equal(compiled.target, "?a");
  assert.match(compiled.query, /LANG\(\?i\)/);
  assert.doesNotMatch(compiled.query, /LANG\(\?a\)/);
  assert.ok(compiled.languageFilterTrace);
  const trace = JSON.parse(compiled.languageFilterTrace) as Record<string, unknown>;
  assert.equal(trace.diagnosticSchema, "maestro-fct-root-language-v3");
  assert.equal(trace.sourceXml, queryXml);
  assert.equal(trace.rootId, "a");
  assert.equal(trace.target, "?a");
  const projection = trace.projection as Record<string, unknown>;
  assert.equal(projection.selectedTerm, "?a");
  assert.equal(projection.expectedLanguageValueForThisInput, "?i");
  const decision = trace.languageDecision as Record<string, unknown>;
  assert.equal(decision.selectedLanguageValue, "?i");
  assert.match((decision.languageFilterExpressions as string[])[0], /LANG\(\?i\)/);
  assert.doesNotMatch((decision.languageFilterExpressions as string[])[0], /LANG\(\?a\)/);
  const annotated = annotateLiveQuerySparql(compiled.query, compiled.target, compiled.languageFilterTrace);
  assert.match(annotated, /# MAESTRO-FCT-DIAGNOSTIC /);
  assert.match(annotated, /finalGeneratedSparqlBeforeDiagnostic/);
  assert.doesNotMatch(annotated, /Who's there\?/);
  assert.equal(annotateLiveQuerySparql(compiled.query, "?other", compiled.languageFilterTrace), compiled.query);
});

test("target ?a always explains missing compiler trace rather than emitting an unhelpful marker", () => {
  const annotated = annotateLiveQuerySparql("SELECT * WHERE {}", "?a");
  assert.match(annotated, /MAESTRO-FCT-DIAGNOSTIC-MISSING/);
  assert.match(annotated, /compiler returned no languageFilterTrace/);
});

test("the FCT route bypasses cached responses for the target-a diagnostic query", () => {
  const route = readFileSync("src/app/proxy/api/fct/route.ts", "utf8");
  assert.match(route, /const rootLanguageDiagnostic = compiled\.target === "\?a";/);
  assert.match(route, /rootLanguageDiagnostic \|\|/);
  assert.match(route, /annotateLiveQuerySparql\(compiled\.query, compiled\.target, compiled\.languageFilterTrace\)/);
});
