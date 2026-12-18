import test from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";
import { cloneFctQueryTree, snapshotFctQueryXml, parseFctAuthoringTree } from "../src/lib/fct-query-clone";
import { serializeFctQuery } from "../src/lib/fct-query-serialize";
import { createGroupValuesQuery, createPersonalFacetValuesQuery } from "../src/lib/fct-query-derived";
import { normalizeCompiledFctBindings } from "../src/lib/fct-protocol-bindings";
import { buildFctCountSparql } from "../src/lib/fct-count-sparql";
import type { FctQueryTree } from "../src/lib/fct-query";
import { clearFctSortAttributes } from "../src/lib/fct-sort-state";

const BASE = 'http://openlinksw.com/services/facets/1.0';
const xml = (type: string, rootId: string, nodeId: string) =>
  `<query xmlns="${BASE}" id="${rootId}" addr="$ALL$@https://example.org/sparql">`+
  `<property iri="urn:governor" id="${nodeId}"><view type="${type}" limit="20" offset="0"/></property></query>`;

function checkBindingMap(compiled: ReturnType<typeof compileFctXmlToSparql>, key: string, external: string) {
  const alias = Object.entries(compiled.bindingAliases ?? {}).find(([, value]) => value === external)?.[0];
  assert.ok(alias, `missing protocol alias ${external}`);
  assert.notEqual(alias, key, 'compiler alias must not shadow the canonical RDF binding');
  const term = { type: 'uri', value: 'urn:unchanged' };
  const normalized = normalizeCompiledFctBindings({head:{vars:[alias!]},results:{bindings:[{[alias!]:term}]}},compiled.bindingAliases);
  assert.deepEqual(normalized.head?.vars,[external]);
  assert.deepEqual(normalized.results?.bindings,[{[external]:term}]);
}

test('node IDs n, p, o and c1 remain RDF bindings without shadowing FCT output columns', () => {
  for(const nodeId of ['n','p','o','c1']) for(const view of ['properties','properties-in','classes','list-count']) {
    const compiled=compileFctXmlToSparql(xml(view,'a',nodeId));
    assert.match(compiled.query,new RegExp(`\\?a <urn:governor> \\?${nodeId} \\.`));
    assert.doesNotMatch(compiled.query,/\(COUNT\([^\n]*\) AS \?n\)/);
    checkBindingMap(compiled, nodeId, view==='list-count'?'n':'c1');
    if(view==='list-count')assert.match(compiled.query,/COUNT\(\*\) AS \?a_ct/);
  }
});

test('namespace-prefixed FCT view nodes compile like default-namespace views', () => {
  const prefixed = `<query xmlns="${BASE}" id="a" addr="@https://example.org/sparql">
    <property iri="urn:governor" id="p"><value datatype="uri" id="f">urn:record</value></property>
    <property iri="urn:label" id="l"><value id="g">Example</value></property>
    <property id="projection" iri="urn:label"><fct:view xmlns:fct="${BASE}" id="v" type="list-count" limit="300" offset="0"/></property>
  </query>`;
  const compiled = compileFctXmlToSparql(prefixed);
  assert.match(compiled.query, /COUNT\(\*\) AS \?a_ct/);
  assert.match(compiled.query, /<urn:label>/);
});

test('root IDs that look like old protocol columns remain canonical', () => {
  for(const rootId of ['n','p','o','c1']) {
    const compiled=compileFctXmlToSparql(xml('list-count',rootId,'f'));
    assert.match(compiled.query,new RegExp(`\\?${rootId} <urn:governor> \\?f \\.`));
    assert.match(compiled.query,new RegExp(`COUNT\\(\\*\\) AS \\?${rootId}_ct`));
    checkBindingMap(compiled,rootId,'n');
  }
});

test('protocol normalization rejects two internal aliases mapping to one external column', () => {
  assert.throws(()=>normalizeCompiledFctBindings({head:{vars:['a_ct','a_out_ct']},results:{bindings:[]}},
    {a_ct:'n',a_out_ct:'n'}),/duplicate external/i);
  assert.throws(()=>normalizeCompiledFctBindings({head:{vars:['a_ct']},results:{bindings:[{a_ct:{type:'literal',value:'1'},n:{type:'literal',value:'2'}}]}},
    {a_ct:'n'}),/Duplicate external/i);
});

test('scalar numeric domain uses root-owned output aliases, not ?ct, ?min, or ?max',()=>{
 const tree: FctQueryTree = {name:'query',attributes:{id:'a',addr:'urn:g@https://example.org/sparql'},children:[
   {name:'class' as const,id:'n',attributes:{iri:'urn:Record'},children:[]},
   {name:'view' as const,id:'v',uiKey:'query-view',attributes:{type:'list'},children:[]},
 ]};
 const query=buildFctCountSparql(tree,{predicate:'urn:population',projections:[
   {aggregate:'MIN',expression:'xsd:decimal(?facetValue)',alias:'min'},
   {aggregate:'MAX',expression:'xsd:decimal(?facetValue)',alias:'max'}
 ]});
 assert.ok(query);
 assert.match(query,/COUNT\(DISTINCT \?a\) AS \?a_out_ct/);
 assert.match(query,/AS \?a_out_min/);
 assert.match(query,/AS \?a_out_max/);
 assert.doesNotMatch(query,/AS \?(?:ct|min|max)\b/);
});

test('synset scoring also restores private c1, including when the population root itself is c1',async()=>{
  const xml=`<query xmlns="${BASE}" id="c1" addr="$ALL$@https://example.org/sparql">`+
   `<class id="b" iri="urn:Record"/><property id="n" iri="urn:carrier">`+
   `<view type="properties-synset" algorithm="relation-agreement"/></property></query>`;
  const compiled=compileFctXmlToSparql(xml);
  assert.match(compiled.query,/\?c1 <urn:carrier> \?synObject/);
  assert.match(compiled.query,/\(\?synHead AS \?c1_out_c1\)/);
  assert.equal(compiled.bindingAliases?.c1_out_c1,'c1');
  const {executePredicateSynset}=await import('../src/lib/predicate-synset-execution');
  const lit=(n:number)=>({type:'literal',value:String(n)});
  const signal=new AbortController().signal;
  const rows=await executePredicateSynset(compiled,async q=>q===compiled.predicateSynset!.budgetQuery?
    {head:{vars:['candidates','pairs']},results:{bindings:[{candidates:lit(1),pairs:lit(3)}]}}:
    {head:{vars:['c1_out_c1','reference','candidate','common','subjectsUnion','agreeingSubjects']},results:{bindings:[{
      c1_out_c1:{type:'uri',value:'urn:match'},reference:lit(3),candidate:lit(3),common:lit(3),subjectsUnion:lit(3),agreeingSubjects:lit(3),
    }]}}
  ,signal);
  assert.equal(rows[0].c1.value,'urn:match');
});


const sortedListCountXml = (attributes: string, offset = 0) =>
  `<query xmlns="${BASE}" id="a" addr="$ALL$@https://example.org/sparql">`+
  `<property iri="urn:governor" id="p"><view type="list-count" limit="20" offset="${offset}" ${attributes}/></property></query>`;

test("producer sort expressions are serialized mechanically for LIST_COUNT", () => {
  const ascending = compileFctXmlToSparql(sortedListCountXml('sort-asc="?p"'));
  assert.match(ascending.query, /ORDER BY ASC\s*\(\?p\)/);
  const descending = compileFctXmlToSparql(sortedListCountXml('sort-desc="COUNT(*)"'));
  assert.match(descending.query, /ORDER BY DESC\s*\(COUNT\(\*\)\)/);
  const compound = compileFctXmlToSparql(sortedListCountXml('sort-asc="STR(?p), COUNT(*)"'));
  assert.match(compound.query, /ORDER BY ASC\s*\(STR\(\?p\)\) ASC\s*\(COUNT\(\*\)\)/);
});

test("GraphDB builder omits descending producer ORDER BY but retains ascending order", () => {
  const graphDbProfile = {
    endpoint: "https://example.org/sparql",
    software: { product: "GraphDB", version: "8.8.0" },
    capabilities: {
      iriRank: false, bifContains: false, bifVector: false, bifSearchExcerpt: false,
      inferenceRuleSets: [], sameAsValues: [], ifpValues: [], spongerModes: [],
      spongerOnModes: [], customInferenceRuleSets: false,
    },
  };
  const compileForGraphDb = (xml: string) => compileFctXmlToSparql(
    xml, undefined, false, false, false, false,
    undefined, undefined, undefined, undefined, undefined, false, false, undefined,
    false, graphDbProfile,
  );
  const descending = compileForGraphDb(sortedListCountXml('sort-desc="?p"'));
  assert.doesNotMatch(descending.query, /ORDER BY/i);
  const ascending = compileForGraphDb(sortedListCountXml('sort-asc="?p"'));
  assert.match(ascending.query, /ORDER BY ASC\\s*\\(\\?p\\)/);
  const defaultResourceOrderXml = `<query xmlns="${BASE}" id="a" addr="$ALL$@https://example.org/sparql"><view type="list" limit="30" offset="0" sort-desc="STR(?a)"/></query>`;
  const graphDbList = compileForGraphDb(defaultResourceOrderXml);
  assert.doesNotMatch(graphDbList.query, /ORDER BY DESC\\s*\\(STR\\(\\?a\\)\\)/i);
  const portable = compileFctXmlToSparql(sortedListCountXml('sort-desc="?p"'));
  assert.match(portable.query, /ORDER BY DESC\\s*\\(\\?p\\)/);
});

test("migrated LIST_COUNT views have no implicit compiler ordering", () => {
  const compiled = compileFctXmlToSparql(sortedListCountXml(""));
  const withLegacySheetFlag = compileFctXmlToSparql(sortedListCountXml(""),
    undefined, false, false, false, false, undefined, undefined, undefined, undefined, undefined,
    false, false, undefined, true);
  assert.doesNotMatch(compiled.query, /ORDER BY/i);
  assert.doesNotMatch(withLegacySheetFlag.query, /ORDER BY/i);
  assert.match(compiled.query, /GROUP BY \?p/);
  assert.match(compiled.query, /COUNT\(\*\)/);
});

test("producer sort expressions are opaque SPARQL expressions, not FCT node references", () => {
  const unknownButValid = compileFctXmlToSparql(sortedListCountXml('sort-asc="?missing"'));
  assert.match(unknownButValid.query, /ORDER BY ASC\s*\(\?missing\)/);
  const privateAlias = compileFctXmlToSparql(sortedListCountXml('sort-asc="?maestroUsageSubject"'));
  assert.match(privateAlias.query, /ORDER BY ASC\s*\(\?maestroUsageSubject\)/);
  assert.throws(() => compileFctXmlToSparql(sortedListCountXml('sort-asc="?p" sort-desc="?a"')), /either sort-asc or sort-desc/i);
});

test("producer sort identity survives query clone, serialization, and data snapshots", () => {
  const source = sortedListCountXml('sort-desc="COUNT(DISTINCT ?p)"');
  const tree = parseFctAuthoringTree(source);
  const exactClone = cloneFctQueryTree(tree, "exact");
  const dataClone = cloneFctQueryTree(tree, "data");
  assert.match(serializeFctQuery(exactClone), /sort-desc="COUNT\(DISTINCT \?p\)"/);
  assert.match(serializeFctQuery(dataClone), /sort-desc="COUNT\(DISTINCT \?p\)"/);
  assert.match(snapshotFctQueryXml(source, "data"), /sort-desc="COUNT\(DISTINCT \?p\)"/);
});

test("producer ordering is identical across paginated FCT requests", () => {
  const first = compileFctXmlToSparql(sortedListCountXml('sort-desc="COUNT(*)"', 0)).query;
  const second = compileFctXmlToSparql(sortedListCountXml('sort-desc="COUNT(*)"', 20)).query;
  const order = /ORDER BY DESC\s*\(COUNT\(\*\)\)/;
  assert.match(first, order);
  assert.match(second, order);
  assert.match(second, /OFFSET 20/);
});


test("Calendar producers sort by their canonical carrier bucket expressions", () => {
  const xml = `<query xmlns="${BASE}" id="a" addr="$ALL$@https://example.org/sparql">`+
    `<property id="p" iri="urn:date"><view type="years" limit="20" offset="0" bucket-expr="SUBSTR(STR(?p), 1, 4)" sort-asc="SUBSTR(STR(?p), 1, 4)"/></property></query>`;
  const compiled = compileFctXmlToSparql(xml);
  assert.match(compiled.query, /GROUP BY SUBSTR\(STR\(\?p\), 1, 4\)/);
  assert.match(compiled.query, /ORDER BY ASC\s*\(SUBSTR\(STR\(\?p\), 1, 4\)\)/);
  const weeksXml = xml.replace('type="years"', 'type="weeks"')
    .replaceAll('SUBSTR(STR(?p), 1, 4)', 'sql:round_week(?p)');
  const weeks = compileFctXmlToSparql(weeksXml);
  assert.match(weeks.query, /GROUP BY sql:round_week\(\?p\)/);
  assert.match(weeks.query, /ORDER BY ASC\s*\(sql:round_week\(\?p\)\)/);
  assert.throws(() => compileFctXmlToSparql(xml.replace(/ bucket-expr="[^"]+"/, "")), /bucket-expr/i);
  const producer = readFileSync(resolve(process.cwd(), "src/canvas/left/personal-date-facet.tsx"), "utf8");
  assert.match(producer, /setAttribute\("bucket-expr", bucketExpression\)/);
  assert.match(producer, /setAttribute\("sort-asc", bucketExpression\)/);
});

test("grouped time-series expressions use canonical grouping and focus node IDs", () => {
  const xml = `<query xmlns="${BASE}" id="a" addr="$ALL$@https://example.org/sparql">`+
    `<property id="p" iri="urn:date" group="true"/>`+
    `<view type="list" bucket="weekday-hour" group-by="bif:dayname(?p), bif:hour(?p)" group-count="COUNT(DISTINCT ?a)" limit="20" offset="0" sort-asc="bif:dayname(?p), bif:hour(?p), COUNT(DISTINCT ?a)"/></query>`;
  const compiled = compileFctXmlToSparql(xml);
  assert.match(compiled.query, /bif:dayname\(\?p\)/);
  assert.match(compiled.query, /bif:hour\(\?p\)/);
  assert.match(compiled.query, /GROUP BY bif:dayname\(\?p\) bif:hour\(\?p\)/);
  assert.match(compiled.query, /ORDER BY ASC\s*\(bif:dayname\(\?p\)\) ASC\s*\(bif:hour\(\?p\)\) ASC\s*\(COUNT\(DISTINCT \?a\)\)/);
  assert.doesNotMatch(compiled.query, /ORDER BY[^\n]*\?groupValue/);
  assert.doesNotMatch(compiled.query, /AS \?a_(?:weekday|hour)\b/);
  assert.throws(() => compileFctXmlToSparql(xml.replace(/ group-count="[^"]+"/, "")), /group-count/i);
});

test("Categories hierarchy retains its deprecated parent-and-child ordering", () => {
  const xml = `<query xmlns="${BASE}" id="a" addr="$ALL$@https://example.org/sparql">`+
    `<class id="c" iri="urn:Class"/><view type="classes" tree="yes" limit="20" offset="0" sort-asc="?a"/></query>`;
  const compiled = compileFctXmlToSparql(xml);
  assert.match(compiled.query, /ORDER BY ASC\s*\(\?[a-z][a-z0-9_]*parent\) ASC\s*\(\?[a-z][a-z0-9_]*facet_class\)/);
  assert.doesNotMatch(compiled.query, /ORDER BY ASC\s*\(\?a\)/);
});

test("producer sort expressions are not reinterpreted as view or FCT node IDs", () => {
  const xml = sortedListCountXml('sort-asc="?v1"').replace('<view type="list-count"', '<view id="v1" type="list-count"');
  const compiled = compileFctXmlToSparql(xml);
  assert.match(compiled.query, /ORDER BY ASC\s*\(\?v1\)/);
});


test("Categories Group By producer supplies its distinct-focus count expression", () => {
  const tree: FctQueryTree = {
    name: "query",
    attributes: { id: "a", addr: "$ALL$@https://example.org/sparql" },
    children: [{ name: "view", id: "v", attributes: { type: "text" }, children: [] }],
  };
  const categories = createGroupValuesQuery(tree, {
    uri: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type",
    direction: "forward", key: "class", label: "Categories", nodeId: "a",
  }, { limit: 20, offset: 0 });
  const xml = serializeFctQuery(categories);
  assert.match(xml, /sort-desc="COUNT\(DISTINCT \?a\)"/);
  const compiled = compileFctXmlToSparql(xml);
  assert.match(compiled.query, /ORDER BY DESC\s*\(COUNT\(DISTINCT \?a\)\)/);
});

test("Personal Properties and Roles producers publish explicit focus-count expressions", () => {
  const makeTree = (name: "property" | "property-of", id: string): FctQueryTree => ({
    name: "query", attributes: { id: "a", addr: "$ALL$@https://example.org/sparql" },
    children: [
      { name, id, attributes: { iri: "urn:facet" }, children: [] },
      { name: "view", id: "v", attributes: { type: "list" }, children: [] },
    ],
  });
  for (const [name, id] of [["property", "p"], ["property-of", "r"]] as const) {
    const tree = makeTree(name, id);
    const personal = createPersonalFacetValuesQuery(tree, "urn:facet",
      name === "property" ? "forward" : "reverse", { limit: 20, offset: 0 }, name === "property-of" ? id : undefined);
    const xml = serializeFctQuery(personal);
    assert.match(xml, /count-expr="COUNT\(DISTINCT \?a\)"/);
    assert.match(xml, /sort-desc="COUNT\(DISTINCT \?a\)"/);
    assert.doesNotMatch(xml, /sort="count"|countAncestor=/);
    const compiled = compileFctXmlToSparql(xml);
    assert.match(compiled.query, /COUNT\(DISTINCT \?a\) AS \?a_out_ct/);
    assert.match(compiled.query, /ORDER BY DESC\s*\(COUNT\(DISTINCT \?a\)\)/);
    assert.match(compiled.query, /GROUP BY \?[pr]/);
  }
});

test("Analyze Table header sorting updates FCT state and never reorders loaded rows locally", () => {
  const table = readFileSync(resolve(process.cwd(), "src/components/maestro-analysis-data-table.tsx"), "utf8");
  const page = readFileSync(resolve(process.cwd(), "src/canvas/tab/analyze/page.tsx"), "utf8");
  const workspace = readFileSync(resolve(process.cwd(), "src/canvas/utils/workspace-controller.tsx"), "utf8");
  assert.doesNotMatch(table, /sortedRows|sortValues/);
  assert.match(table, /onSortChange\(nodeId/);
  assert.match(page, /onSortChange=\{setAnalysisSort\}/);
  assert.match(workspace, /setNodeAttribute\(next, activeView\.id, "sort-asc"/);
  assert.match(workspace, /replaceQueryTree\(next\)/);
  assert.match(workspace, /"offset", "0"/);
});

test("root/Home navigation clears producer sorts that reference the previous query tree", () => {
  const view = { id: "m", name: "view", attributes: { type: "list", "sort-asc": "?ac", "sort-desc": "COUNT(*)", limit: "30" }, children: [] };
  const reset = clearFctSortAttributes(view);
  assert.equal(reset.attributes["sort-asc"], undefined);
  assert.equal(reset.attributes["sort-desc"], undefined);
  assert.equal(reset.attributes.limit, "30");
  const workspace = readFileSync(resolve(process.cwd(), "src/canvas/utils/workspace-controller.tsx"), "utf8");
  assert.match(workspace, /clearFctSortAttributes\(setMainBrowseViewType\(currentView, FCT_VIEW_TYPES\.LIST\)\)/);
  assert.match(workspace, /clearFctSortAttributes\(setMainBrowseViewType\(oldView, FCT_VIEW_TYPES\.LIST\)\)/);
  assert.match(workspace, /clearFctSortAttributes\(setMainBrowseViewType\(existingView, FCT_VIEW_TYPES\.TEXT\)\)/);
});

test("Home root LIST regression: a producer expression is accepted even when its former facet node is absent", () => {
  const xml = `<query xmlns="${BASE}" id="a" addr="@https://dbpedia.org/sparql" ctr="af" uctr="a" rctr="t" version="0.8" classTree="true"><view type="list" limit="100" offset="0" indexLabels="http://www.w3.org/2000/01/rdf-schema#label" index="" sort-asc="?ac" id="m"/></query>`;
  const compiled = compileFctXmlToSparql(xml);
  assert.match(compiled.query, /ORDER BY ASC\s*\(\?ac\)/);
});


test("FCT QName values remain prefixed names and carry only used XML namespaces into SPARQL", () => {
  const makeXml = (type: "classes" | "list") =>
    `<?xml version="1.0" encoding="UTF-8"?>
    <query xmlns="${BASE}" xmlns:skos="http://www.w3.org/2004/02/skos/core#" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" addr="$ALL$@https://vec.demo.openlinksw.com/sparql" id="a">
      <value datatype="uri" id="g">skos:broader</value>
      <view type="${type}" limit="30" offset="0" index="" id="c"/>
    </query>`;
  for (const type of ["classes", "list"] as const) {
    const compiled = compileFctXmlToSparql(makeXml(type));
    assert.match(compiled.query, /PREFIX skos: <http:\/\/www\.w3\.org\/2004\/02\/skos\/core#>/);
    assert.match(compiled.query, /skos:broader/);
    assert.doesNotMatch(compiled.query, /<http:\/\/www\.w3\.org\/2004\/02\/skos\/core#broader>/);
    assert.doesNotMatch(compiled.query, /PREFIX rdf:/);
  }
});

test("FCT XML serialization preserves QName text and omits unused namespace declarations", () => {
  const source = `<query xmlns="${BASE}" xmlns:skos="http://www.w3.org/2004/02/skos/core#" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" id="a" addr="urn:g@https://example.org/sparql"><value datatype="uri" id="g">skos:broader</value><view type="list" limit="30" offset="0"/></query>`;
  const serialized = serializeFctQuery(parseFctAuthoringTree(source));
  assert.match(serialized, /xmlns:skos="http:\/\/www\.w3\.org\/2004\/02\/skos\/core#"/);
  assert.match(serialized, />skos:broader<\/value>/);
  assert.doesNotMatch(serialized, /xmlns:rdf=/);
});


test("FCT namespace bindings are validated before they enter a SPARQL PREFIX prologue", () => {
  const unsafe = `<?xml version="1.0" encoding="UTF-8"?>
  <query xmlns="${BASE}" xmlns:skos="http://example.org/&gt; PREFIX evil: &lt;http://evil.example/" addr="$ALL$@https://vec.demo.openlinksw.com/sparql" id="a">
    <value datatype="uri" id="g">skos:broader</value>
    <view type="list" limit="30" offset="0" id="c"/>
  </query>`;
  assert.throws(() => compileFctXmlToSparql(unsafe), /cannot be represented safely as a SPARQL term/);
});
