import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";

const RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const root = (children: string) => `<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.org/sparql">${children}</query>`;
const compile = (xml: string, language = "en") =>
  compileFctXmlToSparql(xml, undefined, false, false, false, false, undefined, language);

test("active text search is the single language anchor, ahead of an explicit label facet", () => {
  const xml = root(`<text id="m" property="${RDFS_LABEL}">mars</text>
    <property iri="${RDFS_LABEL}" id="i"/>
    <view type="list" limit="10"/>`);
  const result = compile(xml);
  assert.match(result.query, /isLiteral\(\?a_text_value\)/);
  assert.match(result.query, /isLiteral\(\?a_text_value\)/);
  assert.match(result.query, /LANG\(\?a_text_value\)\s*=\s*"en"/);
  assert.doesNotMatch(result.query, /LANG\(\?i\)/);
  assert.equal(JSON.parse(result.languageFilterTrace ?? "{}").anchor, "text-match");
  assert.equal((result.query.match(/LANG\(/g) ?? []).length, 1);
});

test("an existing rdfs:label property anywhere in the tree supplies the anchor", () => {
  const xml = root(`<property iri="urn:example:outer" id="b">
      <property iri="${RDFS_LABEL}" id="i"><view type="list" limit="10"/></property>
    </property>`);
  const result = compile(xml);
  assert.match(result.query, /\?b\s+<http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#label>\s+\?i/);
  assert.match(result.query, /isLiteral\(\?i\)/);
  assert.match(result.query, /isLiteral\(\?i\)/);
  assert.match(result.query, /LANG\(\?i\)\s*=\s*"en"/);
  assert.equal(JSON.parse(result.languageFilterTrace ?? "{}").anchor, "existing-rdfs-label");
  assert.equal((result.query.match(/LANG\(/g) ?? []).length, 1);
});

test("missing label creates one private OPTIONAL root anchor without changing source XML", () => {
  const xml = root(`<class iri="urn:example:Thing"/><view type="list" limit="10"/>`);
  const result = compile(xml);
  assert.match(result.query, /OPTIONAL\s*\{/);
  assert.match(result.query, /\?a\s+<http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#label>\s+\?a_language_anchor/);
  assert.match(result.query, /isLiteral\(\?a_language_anchor\)/);
  assert.match(result.query, /isLiteral\(\?a_language_anchor\)/);
  assert.match(result.query, /LANG\(\?a_language_anchor\)\s*=\s*"en"/);
  assert.equal(JSON.parse(result.languageFilterTrace ?? "{}").anchor, "synthetic-root-rdfs-label");
  assert.equal(xml.includes("language_anchor"), false);
});

test("Sheet language All emits no anchor, language filter, or synthetic label pattern", () => {
  const xml = root(`<class iri="urn:example:Thing"/><view type="list" limit="10"/>`);
  const result = compile(xml, "all");
  assert.doesNotMatch(result.query, /LANG\s*\(|language_anchor|rdf-schema#label/);
  assert.equal(JSON.parse(result.languageFilterTrace ?? "{}").filterEmitted, false);
});

test("language filtering is compiler-standard logic, not a vendor builder operation", () => {
  const builder = readFileSync("src/lib/sparql-builder.ts", "utf8");
  const catalogue = readFileSync("graph/builder/sparql/builders.ttl", "utf8");
  const catalogueStore = readFileSync("src/lib/sparql-builder-catalogue-store.ts", "utf8");
  const catalogueParser = readFileSync("src/lib/client-sparql-builder-catalogue.ts", "utf8");
  assert.doesNotMatch(builder, /SparqlLanguageFilter|buildLanguageFilter|LanguageFilterCoalesce|LanguageFilterIf/);
  assert.doesNotMatch(catalogue, /LanguageFilterCoalesce|LanguageFilterIf|buildLanguageFilter/);
  assert.doesNotMatch(catalogueStore, /buildLanguageFilter/);
  assert.doesNotMatch(catalogueParser, /buildLanguageFilter|LanguageFilterCoalesce|LanguageFilterIf/);
  assert.match(catalogueParser, /version!=="7"/);
});
