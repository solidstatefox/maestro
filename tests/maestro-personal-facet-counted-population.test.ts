import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";
import { computeClientCacheKey } from "../src/lib/client-query-cache";
import { dependentFctNodeReferences, describeDeletionReference } from "../src/lib/fct-value-references";
import type { ReferenceNode } from "../src/lib/fct-value-references";

// Reproduce the user's bookmark label facet: the Results and counted LIST
// differ only in projection, aggregation and final pagination.
const bookmarkXml = (view: string, order = "", offset = 0) => `<query xmlns="http://openlinksw.com/services/facets/1.0" inference="" same-as="" timeout="20000" addr="http://demo.openlinksw.com/ods/home/acme/query#bookmarks@http://demo.openlinksw.com/sparql" id="a" ctr="18" uctr="a" rctr="c"${order ? ` order="${order}"` : ""}>
  <class iri="http://www.w3.org/2002/01/bookmark#Bookmark" id="d"/>
  <property iri="http://www.w3.org/2004/02/skos/core#prefLabel" rid="a" id="f">
    <view ${view} limit="30" offset="${offset}" id="e"/>
  </property>
  <property iri="http://purl.org/dc/terms/created" rid="b" id="g">
    <value rangeStart="2026-11-25T00:00:00Z" rangeEnd="2026-11-25T23:59:59Z" uiResolution="weeks" uiCell="day:2026-11-25" datatype="dateTime" id="h"/>
  </property>
</query>`;
const compile = (xml: string) => compileFctXmlToSparql(xml, undefined, false, false, false, false, undefined, "en");
const stripLeadingPrefixes = (s: string) => s.replace(/^(?:(?:DEFINE\s+[^\n]+\n)|(?:PREFIX\s+[^\n]+\n))+/i, "");
const normalize = (s: string) => stripLeadingPrefixes(s).replace(/\s+/g, " ").trim();

test("bookmark counted LIST wraps the exact Results population and preserves the c1/ct contract", () => {
  const results = compile(bookmarkXml('type="text"'));
  const facet = compile(bookmarkXml('type="list" sort-desc="COUNT(DISTINCT ?a)"'));
  assert.match(normalize(facet.query), /^SELECT \?a_out_c1 \(COUNT\(\*\) AS \?a_out_ct\) WHERE/);
  assert.match(facet.query, /SELECT DISTINCT \(\?f AS \?a_out_c1\)\s+\?a/);
  assert.doesNotMatch(facet.query, /WHERE \{\s*\{\s*PREFIX\s/i, "PREFIX declarations must remain in the outer query prologue.");
  assert.match(facet.query, /GROUP BY \(\?a_out_c1\)/);
  assert.match(facet.query, /ORDER BY DESC \(\?a_out_ct\)/);
  assert.match(facet.query, /LIMIT 30\s+OFFSET 0/);
  assert.doesNotMatch(facet.query, /SELECT \(\?f AS \?a_out_c1\) \(COUNT\(DISTINCT \?a\)/);
  assert.equal(facet.target, results.target);
  assert.equal(facet.timeoutMs, 20000);
  assert.equal(facet.view, "list");
  assert.doesNotMatch(facet.query, /GROUP BY \?f|COUNT\(DISTINCT \?a\) AS \?a_out_ct/);
});

test("legacy root ordering is ignored; explicit counted LIST ordering and pagination stay server-side", () => {
  const { query } = compile(bookmarkXml('type="list" sort-desc="COUNT(DISTINCT ?a)"', "yes", 30));
  const body = stripLeadingPrefixes(query);
  assert.match(body, /GROUP BY \(\?a_out_c1\)\nORDER BY DESC \(\?a_out_ct\)\nLIMIT 30\nOFFSET 30$/);
  assert.equal((body.match(/\bLIMIT\b/g) ?? []).length, 1);
  assert.equal((body.match(/\bOFFSET\b/g) ?? []).length, 1);
});

test("the removed view sort attribute is rejected rather than silently stripped", () => {
  assert.throws(() => compile(bookmarkXml('type="list" sort="count"')), /<view sort> is not supported/);
});

test("ordinary LIST owns a distinct carrier count while TEXT and legacy LIST_COUNT retain their own projections", () => {
  const list = compile(bookmarkXml('type="list"')).query;
  const results = compile(bookmarkXml('type="text"')).query;
  const values = compile(bookmarkXml('type="list-values"')).query;
  assert.match(list, /COUNT\(\*\) AS \?a_out_ct/);
  assert.doesNotMatch(results, /a_out_ct/);
  assert.doesNotMatch(values, /a_out_ct/);
  assert.notEqual(list, results);
  const count = compile(bookmarkXml('type="list-count"')).query;
  assert.match(stripLeadingPrefixes(count), /^SELECT \(\?f AS \?a_out_c1\)\s+\(COUNT\(\*\) AS \?a_ct\)/);
  assert.match(count, /GROUP BY \(\?f\)/);
  assert.doesNotMatch(count, /SELECT DISTINCT/);
});

test("federated status conditions belong to the unpaginated distinct population exactly once", () => {
  const xml = bookmarkXml('type="list" sort-desc="COUNT(DISTINCT ?a)"').replace("</query>", '<status type="uri" addr="urn:test:status@https://example.org/sparql">gttp://ggg.maestro.ecosys/ns/ui#Approved</status></query>');
  const { query } = compileFctXmlToSparql(xml, undefined, false, false, false, false, {
    liveEndpoint: "http://demo.openlinksw.com/sparql",
    executionEndpoint: "https://example.org/sparql",
    defaultStatusAddr: "urn:test:status@https://example.org/sparql",
  }, "en");
  const body = stripLeadingPrefixes(query);
  assert.match(body, /^SELECT \?a_out_c1\s+\(COUNT\(\*\) AS \?a_out_ct\)\nWHERE/);
  assert.match(body, /SELECT DISTINCT \(\?f AS \?a_out_c1\)\s+\?a/);
  assert.match(body, /GROUP BY \(\?a_out_c1\)/);
  assert.match(body, /ORDER BY DESC \(\?a_out_ct\)/);
  assert.match(query, /PREFIX ns\d+: <http:\/\/demo\.openlinksw\.com\/>/);
  assert.match(query, /SERVICE ns\d+:sparql/);
  assert.match(query, /PREFIX ns\d+: <urn:test:>/);
  assert.match(body, /GRAPH ns\d+:status/);
  assert.match(body, /ns\d+:Approved/);
  assert.equal((body.match(/GRAPH ns\d+:status/g) ?? []).length, 1);
});

test("the corrected FCT result namespace cannot replay pre-fix grouped responses", () => {
  const body = bookmarkXml('type="list" sort-desc="COUNT(DISTINCT ?a)"').replace(/http:\/\/demo\.openlinksw\.com\/ods\/home\/acme\/query#bookmarks/g, "urn:test:bookmarks");
  const key = computeClientCacheKey("/proxy/api/fct", { method: "POST", body });
  assert.match(key ?? "", /fct-labels-v5::anytime-v1::counted-population-v2::/);
  assert.match(readFileSync("src/app/proxy/api/fct/route.ts", "utf8"), /fct-response-page-labels-v3-anytime-v1-counted-population-v2-datatype-term-kind-v2/);
  assert.doesNotMatch(computeClientCacheKey("/proxy/api/sparql", { method: "POST", body: '{"query":"SELECT * WHERE {}"}' }) ?? "", /counted-population/);
});


test("existing LIST datatype evidence remains attached to the selected relationship value", () => {
  const xml = `<query xmlns="http://openlinksw.com/services/facets/1.0" inference="" same-as="" addr="@https://example.org/sparql" id="a">
    <property iri="http://example.org/name" rid="a" id="f"><view type="list" limit="30" offset="0" id="e"/></property>
  </query>`;
  const compiled = compileFctXmlToSparql(xml);
  const evidence = compiled.datatypeEvidenceQuery ?? "";
  assert.ok(evidence);
  assert.match(evidence, /"literal"/);
  assert.match(evidence, /"iri"/);
  assert.doesNotMatch(evidence, /XMLSchema#anyURI/);
  assert.match(evidence, /PREFIX ns\d+: <http:\/\/example\.org\/>/);
  assert.match(evidence, /SELECT \(ns\d+:name AS \?a_out_predicate\)/);
  assert.match(evidence, /DATATYPE\(\?f\)/);
  assert.equal(compiled.datatypeEvidenceViewId, "e");
  assert.equal(compiled.datatypeEvidencePredicate, "http://example.org/name");
  assert.doesNotMatch(evidence, /facet_predicate/);
});


test("the client supplies IndexedDB evidence existence and /fct returns one view-scoped evidence element", () => {
  const client = readFileSync("src/lib/fct-client.ts", "utf8");
  const storage = readFileSync("src/lib/maestro-storage.ts", "utf8");
  const route = readFileSync("src/app/proxy/api/fct/route.ts", "utf8");
  const parser = readFileSync("src/canvas/utils/fct-response.ts", "utf8");
  assert.match(client, /hasPredicateDatatypeEvidence\(predicateIri\)/);
  assert.match(client, /datatypeEvidence:\s*\{\s*\[viewId\]: exists\s*\}/);
  assert.match(storage, /export async function hasPredicateDatatypeEvidence\(predicateIri: string\)/);
  assert.match(route, /evidenceRequestedForView === false/);
  assert.match(route, /<fct:evidence view-id=/);
  assert.doesNotMatch(route, /<fct:datatypeEvidence>/);
  assert.match(parser, /byLocalName\(root, "evidence"\)/);
  assert.match(parser, /evidenceStatus === "complete"/);
  assert.match(parser, /term-kind/);
  assert.match(storage, /iriCount/);
  const compiler = readFileSync("src/lib/fct-sparql-translator.ts", "utf8");
  assert.doesNotMatch(compiler, /Predicate discovery also needs range evidence/);
  assert.match(compiler, /datatypeEvidenceViewId = viewNode\?\.attributes\.id/);
});


test("Properties and Properties In do not compile datatype evidence queries", () => {
  for (const type of ["properties", "properties-in"]) {
    const xml = `<query xmlns="http://openlinksw.com/services/facets/1.0" inference="" same-as="" addr="@https://example.org/sparql" id="a"><class iri="http://example.org/Thing" id="d"/><view type="${type}" limit="30" offset="0" id="e"/></query>`;
    assert.equal(compileFctXmlToSparql(xml).datatypeEvidenceQuery, undefined);
  }
});


test("LIST views reject view-level Kind filters; Properties views own that contract", () => {
  const listXml = `<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:ex="http://example.org/" inference="" same-as="" addr="@https://example.org/sparql" id="a"><property iri="ex:name" rid="a" id="f"><view type="list" kind="text" kindFilter="isLiteral(?value)" limit="30" offset="0" id="e"/></property></query>`;
  assert.throws(() => compileFctXmlToSparql(listXml), /view kind and kindFilter are valid only for properties and properties-in views/);
  const propertiesXml = `<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:ex="http://example.org/" inference="" same-as="" addr="@https://example.org/sparql" id="a"><class iri="ex:Thing" id="d"/><view type="properties" kind="text" kindFilter="isLiteral(?value)" limit="30" offset="0" id="e"/></query>`;
  assert.doesNotThrow(() => compileFctXmlToSparql(propertiesXml));
});

test("LIST datatype evidence exposes the namespace-expanded predicate IRI", () => {
  const xml = `<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:ex="http://example.org/" inference="" same-as="" addr="@https://example.org/sparql" id="a"><property iri="ex:name" rid="a" id="f"><view type="list" limit="30" offset="0" id="e"/></property></query>`;
  const compiled = compileFctXmlToSparql(xml);
  assert.equal(compiled.datatypeEvidenceViewId, "e");
  assert.equal(compiled.datatypeEvidencePredicate, "http://example.org/name");
});


test("node deletion dependency inspection detects sort-asc and sort-desc node references", () => {
  const makeTree = (attribute: "sort-asc" | "sort-desc", expression: string): ReferenceNode => ({
    name: "query", attributes: {}, text: "", children: [
      { name: "property", id: "d", attributes: { iri: "http://example.org/name" }, text: "", children: [
        { name: "value", id: "e", attributes: {}, text: "", children: [] },
      ] },
      { name: "view", id: "c", attributes: { type: "list", [attribute]: expression }, text: "", children: [] },
    ],
  });
  for (const attribute of ["sort-asc", "sort-desc"] as const) {
    const tree = makeTree(attribute, "STR(?e)");
    const references = dependentFctNodeReferences(tree, "e");
    assert.equal(references.length, 1);
    assert.equal(references[0].kind, attribute);
    assert.equal(references[0].targetId, "e");
    assert.equal(references[0].valueId, "c");
    assert.match(describeDeletionReference(references[0]), new RegExp(attribute));
  }
});

test("sort dependency inspection handles nested expressions and ignores literal/IRI text", () => {
  const tree: ReferenceNode = {
    name: "query", attributes: {}, text: "", children: [
      { name: "property", id: "d", attributes: { iri: "http://example.org/name" }, text: "", children: [
        { name: "value", id: "e", attributes: {}, text: "", children: [] },
      ] },
      { name: "view", id: "c", attributes: {
        type: "list", "sort-asc": 'CONCAT(STR(?e), "?not-a-node", <urn:test:?also-not-a-node>)',
      }, text: "", children: [] },
    ],
  };
  const references = dependentFctNodeReferences(tree, "e");
  assert.equal(references.length, 1);
  assert.equal(references[0].kind, "sort-asc");
  assert.equal(references[0].targetId, "e");
});


test("ordinary lexical strings retain xsd:string evidence rather than being inferred as numeric", () => {
  const xml = `<query xmlns="http://openlinksw.com/services/facets/1.0" inference="" same-as="" addr="@https://example.org/sparql" id="a">
    <property iri="http://example.org/name" rid="a" id="f"><view type="list" limit="30" offset="0" id="e"/></property>
  </query>`;
  const evidence = compileFctXmlToSparql(xml).datatypeEvidenceQuery ?? "";
  assert.match(evidence, /DATATYPE\(\?f\)/);
  assert.doesNotMatch(evidence, /XMLSchema#double/);
});




test("Calendar performs strict date-format and whole-population checks in its provider stylesheet", () => {
  const compiler = readFileSync("src/lib/fct-sparql-translator.ts", "utf8");
  const calendar = readFileSync("graph/shacl-policies/maestro-personal-perspectives.ttl", "utf8");
  const evidence = compileFctXmlToSparql(`<query xmlns="http://openlinksw.com/services/facets/1.0" inference="" same-as="" addr="@https://example.org/sparql" id="a">
    <property iri="http://example.org/created" rid="a" id="f"><view type="list" limit="30" offset="0" id="e"/></property>
  </query>`).datatypeEvidenceQuery ?? "";
  assert.match(evidence, /DATATYPE\\(\\?f\\)/);
  assert.doesNotMatch(evidence, /REGEX|XMLSchema#double|urn:maestro:date-format/);
  assert.doesNotMatch(compiler, /CALENDAR_DATE_FORMATS|dateFormat|nativeFinite|numericLexical/);
  assert.match(calendar, /AS \\?__maestro_date_valid/);
  assert.match(calendar, /COUNT\\(\\*\\) AS \\?__maestro_total/);
  assert.match(calendar, /SUM\\(IF\\(\\?__maestro_date_valid, 1, 0\\)\\) AS \\?__maestro_eligible/);
});

test("CopyButton factory leaves native tooltip presentation to its caller", () => {
  const source = readFileSync("src/components/ui/copy-button.tsx", "utf8");
  assert.match(source, /aria-label=\{accessibleLabel\}/);
  assert.doesNotMatch(source, /title=\{accessibleLabel\}/);
});

test("query inspectors name the source owner and explain the code purpose", () => {
  const inspector = readFileSync("src/canvas/utils/query-inspector.tsx", "utf8");
  const facets = readFileSync("src/canvas/left/filter-pane.tsx", "utf8");
  const analysis = readFileSync("src/canvas/tab/analyze/predicate-query-inspector.tsx", "utf8");
  assert.match(inspector, /<h2 className="text-sm font-semibold">\{codeOwner\}<\/h2>/);
  assert.match(inspector, /<p className="text-xs text-muted-foreground">\{codeDescription\}<\/p>/);
  assert.doesNotMatch(inspector, /Query inspector|Inspect the request used to populate this widget/);
  assert.match(facets, /codeOwner="Categories"/);
  assert.match(facets, /codeOwner="Personal roles"/);
  assert.match(facets, /codeOwner="Named graphs"/);
  assert.match(analysis, /<DialogTitle>\{selected\?\.label/);
});

test("Configure Kinds setters only write direction-scoped view attributes", () => {
  const source = readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const start = source.indexOf("const setConfigureKind=");
  const end = source.indexOf("const setConfigurePropertyKind=", start);
  assert.ok(start >= 0 && end > start);
  const setter = source.slice(start, end);
  assert.ok(setter.includes("`kind-${direction}`"));
  assert.match(setter, /kindFilter-\$\{direction\}/);
  assert.doesNotMatch(setter, /setNodeAttribute\([^\n]*"kind"/);
  assert.doesNotMatch(setter, /setNodeAttribute\([^\n]*"kindFilter"/);
});

test("Analyze Table sort changes preserve the current FCT offset and visible page", () => {
  const source = readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  const start = source.indexOf("const setAnalysisSort =");
  const end = source.indexOf("// Server batches and visible UI pages", start);
  assert.ok(start >= 0 && end > start);
  const setter = source.slice(start, end);
  assert.doesNotMatch(setter, /setNodeAttribute\([^\n]*"offset"/);
  assert.doesNotMatch(setter, /setResultsUiPage\(0\)/);
});

test("LIST_COUNT rejects view-level Kind filters instead of applying them to a value view", () => {
  const xml = `<query xmlns="http://openlinksw.com/services/facets/1.0" inference="" same-as="" addr="@https://example.org/sparql" id="a"><property iri="http://example.org/name" rid="a" id="f"><view type="list-count" kind="text" kindFilter="isLiteral(?value)" limit="30" offset="0" id="e"/></property></query>`;
  assert.throws(() => compileFctXmlToSparql(xml), /view kind and kindFilter are valid only for properties and properties-in views/);
});

test("Browse view normalization changes its view type without rewriting unrelated attributes", async () => {
  const { setMainBrowseViewType } = await import("../src/canvas/utils/query-controller");
  const view = {
    id: "query-view", name: "view",
    attributes: { type: "list", offset: "12", custom: "preserve" },
    children: [],
  };
  const normalized = setMainBrowseViewType(view, "text");
  assert.equal(normalized.attributes.type, "text");
  assert.equal(normalized.attributes.offset, "0");
  assert.equal(normalized.attributes.custom, "preserve");
});

test("Browse live-query Code Block edits and executes the authored FCT XML on Update", () => {
  const center = readFileSync("src/canvas/center/pane.tsx", "utf8");
  const workspace = readFileSync("src/canvas/utils/workspace-controller.tsx", "utf8");
  assert.match(center, /onClick=\{\(event\) => \{/);
  assert.match(center, /closest\("button, a"\)/);
  assert.match(center, /editable=\{isLiveBrowseQueryXml && liveQueryXmlEditing\}/);
  assert.match(center, /onChange=\{isLiveBrowseQueryXml && liveQueryXmlEditing \? setLiveQueryXmlDraft : undefined\}/);
  assert.match(center, /workspace\.applyLiveQueryXml\(liveQueryXmlDraft\)/);
  assert.match(center, />Update<\/button>/);
  assert.match(workspace, /function applyLiveQueryXml\(xml: string\)/);
  assert.match(workspace, /parseFctQueryXml\(xml\)/);
  assert.match(workspace, /replaceQueryTree\(nextTree\)/);
  assert.match(workspace, /setSearchPipelineRun\(\(current\) => current \+ 1\)/);
});
