import assert from "node:assert/strict";
import test from "node:test";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";
import { readFileSync } from "node:fs";

const query = (sort = "") => `<query id="a" addr="@https://example.org/sparql">
  <property id="b" iri="urn:example:displayName" isLabel="true"/>
  <property id="d" iri="urn:example:alternateName" isLabel="yes"/>
  <view id="v" type="list" limit="25" offset="0" ${sort}/>
</query>`;

test("Browse label sort adds optional rdfs:label and every isLabel predicate only when enabled", () => {
  const compiled = compileFctXmlToSparql(query('sort-asc="ROOT_LABEL(?a,?b)"'));
  const sparql = compiled.query;
  assert.match(sparql, /OPTIONAL\s*\{[\s\S]*?(?:rdfs:label|<http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#label>)/);
  assert.match(sparql, /OPTIONAL\s*\{[\s\S]*?<urn:example:displayName>/);
  assert.match(sparql, /OPTIONAL\s*\{[\s\S]*?<urn:example:alternateName>/);
  assert.doesNotMatch(sparql, /\?a <urn:example:displayName> \?b \./);
  assert.doesNotMatch(sparql, /\?a <urn:example:alternateName> \?d \./);
  assert.match(sparql, /BIND\s*\(\s*COALESCE\s*\(/);
  assert.match(sparql, /AS \?a_browse_sort_label/);
  const projection = sparql.match(/SELECT DISTINCT([\s\S]*?)WHERE\s*\{/i)?.[1] ?? "";
  assert.match(projection, /\?a_out_c1/);
  assert.doesNotMatch(projection, /browse_sort_label|out_c2|out_c3/);
  assert.match(sparql, /ORDER BY ASC \(\?a_browse_sort_label\)/);
});

test("Browse without the text-sort toggle adds no label OPTIONALs or BIND", () => {
  const sparql = compileFctXmlToSparql(query()).query;
  assert.doesNotMatch(sparql, /browse_sort_label|OPTIONAL\s*\{[^}]*rdf-schema#label|BIND\s*\(\s*COALESCE/i);
});

test("the label metadata contract is isLabel throughout Browse and Personal facet wiring", () => {
  const workspace = readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const personal = readFileSync("src/canvas/left/personal-widget-cards.tsx", "utf8");
  const translator = readFileSync("src/lib/fct-sparql-translator.ts", "utf8");
  const browse = readFileSync("src/canvas/tab/browse/page.tsx", "utf8");
  assert.doesNotMatch(workspace + personal + translator, /useAsLabel/);
  assert.match(workspace, /attributes\.isLabel/);
  assert.match(personal, /attributes\.isLabel/);
  assert.match(translator, /attributes\.isLabel/);
  assert.match(browse, /FctBrowseSortToolbar/);
  assert.match(browse, /workspace\.setBrowseSort\(labelSortExpression,desc\)/);
  const toolbar = readFileSync("src/components/ui/fct-sort-control.tsx", "utf8");
  assert.match(toolbar, /CableCar/);
  assert.match(toolbar, /ArrowDownAZ/);
  assert.match(toolbar, /ArrowDownZA/);
  assert.match(toolbar, /LoaderCircle/);
});
