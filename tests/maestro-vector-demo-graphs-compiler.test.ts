import test from "node:test";
import assert from "node:assert/strict";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";

test("vector-demo graph discovery emits Virtuoso-parseable RDF-term language filtering", () => {
  const xml = '<query xmlns="http://openlinksw.com/services/facets/1.0" addr="$ALL$@https://vec.demo.openlinksw.com/sparql" id="a" version="0.8"><view type="list" limit="30" offset="0" id="b"/></query>';
  const compiled = compileFctXmlToSparql(xml, undefined, false, false, true, false, undefined, "en");
  assert.match(compiled.query, /GRAPH\s+\?[^\s{]+\s*\{/);
  assert.match(compiled.query, /isIRI\(\?a\)/);
  assert.match(compiled.query, /isBlank\(\?a\)/);
  assert.doesNotMatch(compiled.query, /!isLiteral\(/);
  assert.match(compiled.query, /LANGMATCHES\(LANG\(\?a\),\s*"en"\)/);
});

test("Graphs widget projects named-graph membership without the root display-language filter", () => {
  const xml = '<query xmlns="http://openlinksw.com/services/facets/1.0" addr="$ALL$@https://vec.demo.openlinksw.com/sparql" id="a" version="0.8"><property iri="http://www.w3.org/2000/01/rdf-schema#label" id="i"/><text>mars</text><view type="list" limit="30" offset="0" id="b"/></query>';
  const values = compileFctXmlToSparql(xml);
  const graphs = compileFctXmlToSparql(xml, undefined, true);
  assert.match(values.query, /LANG\(\?i\)/);
  assert.match(graphs.query, /GRAPH\s+\?[^\s{]+\s*\{/);
  assert.match(graphs.query, /rdfs:label|<http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#label>/);
  assert.doesNotMatch(graphs.query, /LANG\(\?i\)|LANGMATCHES\(LANG\(\?i\)/);
});
