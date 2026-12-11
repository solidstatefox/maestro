import test from "node:test";
import assert from "node:assert/strict";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";

const query = (view: string, scope = "all") => `<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:ex="urn:example:" addr="@https://example.org/sparql" inference="urn:custom:rules" same-as="SAME_AS_S_O" ifp="IFP_O" sponger="grab-seealso" sponger-on="${scope}">
  <class iri="ex:Thing"/>
  <view type="${view}" limit="10"/>
</query>`;

test("Virtuoso DEFINE pragmas precede PREFIX declarations in compiled FCT SPARQL", () => {
  const sparql = compileFctXmlToSparql(query("list")).query;
  const firstPrefix = sparql.indexOf("PREFIX ");
  const lastDefine = sparql.lastIndexOf("DEFINE ");
  assert.ok(firstPrefix >= 0, sparql);
  assert.ok(lastDefine >= 0 && lastDefine < firstPrefix, sparql);
  assert.match(sparql, /DEFINE input:inference "urn:custom:rules"/);
  assert.match(sparql, /DEFINE input:same-as "SAME_AS_S_O"/);
  assert.match(sparql, /DEFINE input:ifp "IFP_O"/);
  assert.match(sparql, /DEFINE input:grab-all "yes"/);
  assert.match(sparql, /DEFINE input:grab-seealso <http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#seeAlso>/);
});

test("description-only sponging is excluded from list query compilation", () => {
  const sparql = compileFctXmlToSparql(query("list", "describe")).query;
  assert.doesNotMatch(sparql, /DEFINE (?:get:soft|input:grab-)/);
});
