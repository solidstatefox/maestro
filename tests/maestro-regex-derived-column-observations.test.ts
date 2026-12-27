import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFctDerivedColumnObservation, compileFctReferenceColumnObservation } from "../src/lib/fct-sparql-translator";
import { POST as fctPost } from "../src/app/proxy/api/fct/route";
import { cloneFctQueryTree, parseFctAuthoringTree, snapshotFctQueryXml } from "../src/lib/fct-query-clone";

const ADDRESS = "$ALL$@https://example.org/sparql";
const PAGE = [
  { type: "uri", value: "https://example.org/one" },
  { type: "uri", value: "https://example.org/two" },
] as const;
const xmlAttribute = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const regexNode = (options: { iri: string; id: string; rid: string; capture: string; pid?: string; pattern?: string; name?: "property" | "property-of" }) => {
  const pattern = options.pattern ?? "^(.+?)\\s*:\\s*(.+?)(?:\\s+(a)(b)(c)(d)(e)(f)(g))?$";
  return "<" + (options.name ?? "property") +
    ' iri="' + options.iri + '" label="Capture ' + options.capture +
    '" derive="regex" pattern="' + xmlAttribute(pattern) + '" capture="' + options.capture +
    '" pid="' + (options.pid ?? "g") + '" rid="' + options.rid + '" id="' + options.id + '"/>';
};
const splitNode = (iri: string, id: string, rid: string, pid = "g") =>
  '<property iri="' + iri + '" label="Split" derive="split" splitPattern="," pid="' +
  pid + '" rid="' + rid + '" id="' + id + '"/>';
const queryXml = (derived: string, sourceChildren = "", sourceName: "property" | "property-of" = "property", viewType: "text" | "merge-values" = "text") =>
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<query xmlns="http://openlinksw.com/services/facets/1.0/" inference="" same-as="" timeout="20000" addr="' +
  ADDRESS + '" id="a" ctr="z" uctr="a" rctr="z" version="0.8">\n' +
  '  <text id="o">christmas</text>\n' +
  '  <' + sourceName + ' iri="https://example.org/source" rid="g" id="r">' + sourceChildren +
  '</' + sourceName + '>\n' + derived + '\n' +
  '  <view type="' + viewType + '" limit="100" offset="0" id="m"/>\n</query>';
const compile = (xml: string, iri: string) =>
  compileFctDerivedColumnObservation(xml, iri, PAGE, ADDRESS, "all");


test("Reference-column VALUES serialize resource IRIs as full IRIREF terms", () => {
  const resources = [
    "http://kaiko.getalp.org/dbnary/eng/__ws_1_Command_key__Noun__1",
    "http://kaiko.getalp.org/dbnary/eng/__ws_1_St._Hubert's_Key__Proper_noun__1",
  ];
  const page = resources.map(value => ({ type: "uri", value }));
  const xml = queryXml("", "", "property", "merge-values");
  const query = compileFctReferenceColumnObservation(xml, "r", page, ADDRESS, "en");
  for (const iri of resources) {
    assert.ok(query.includes(`<${iri}>`), `Expected full IRIREF for ${iri}`);
  }
  assert.doesNotMatch(query, /VALUES \\?[^\\s]+ \\{[^}]*\\bns[0-9]+:/s,
    "Resource VALUES must not use escaped generated CURIE local names");
});

test("Regex capture observations resolve provider virtual IRIs to canonical FCT node IDs", () => {
  const ids = ["s", "t", "u", "v", "w", "x", "y", "z", "aa"];
  const rids = ["h", "i", "j", "k", "l", "m", "n", "o", "p"];
  const nodes = ids.map((id, index) => regexNode({
    iri: "urn:maestro:derived:user-regex:field-" + (index + 1),
    id, rid: rids[index], capture: String(index + 1),
  }));
  const xml = queryXml(nodes.join(""));
  for (let index = 0; index < ids.length; index++) {
    const iri = "urn:maestro:derived:user-regex:field-" + (index + 1);
    const query = compile(xml, iri);
    assert.ok(query.includes('"$' + (index + 1) + '"'), "Missing capture " + (index + 1));
    assert.ok(query.includes("AS ?" + ids[index]), "Missing canonical node variable ?" + ids[index]);
    assert.ok(query.includes("<https://example.org/one>"));
    assert.ok(query.includes("<https://example.org/two>"));
    assert.doesNotMatch(query, /<urn:maestro:derived:/, "Virtual derived IRIs must never be emitted as RDF predicates");
  }
});

test("Regex observations reject capture ten and preserve Regex Match enablement", () => {
  const ten = regexNode({ iri: "urn:maestro:derived:user-regex:ten", id: "s", rid: "h", capture: "10" });
  assert.throws(() => compile(queryXml(ten), "urn:maestro:derived:user-regex:ten"), /capture group|valid capture/i);

  const enabledNode = regexNode({ iri: "urn:maestro:derived:user-regex:one", id: "s", rid: "h", capture: "1" });
  const disabledMatch = compile(queryXml(enabledNode, '<value op="regex" enabled="false" id="q">NEVER_MATCH_ME</value>'), "urn:maestro:derived:user-regex:one");
  const enabledMatch = compile(queryXml(enabledNode, '<value op="regex" enabled="true" id="q">MATCH_ME</value>'), "urn:maestro:derived:user-regex:one");
  assert.doesNotMatch(disabledMatch, /NEVER_MATCH_ME/);
  assert.match(enabledMatch, /MATCH_ME/);
});

test("Split observations use the same original FCT compiler and do not become physical predicates", () => {
  const iri = "urn:maestro:derived:user-split:publication";
  const query = compile(queryXml(splitNode(iri, "s", "h")), iri);
  assert.match(query, /REPLACE\(STR\(\?r\)/);
  assert.match(query, /AS \?s\)/);
  assert.doesNotMatch(query, /<urn:maestro:derived:/);
});

test("Chained Regex captures and reverse relationships retain their source bindings", () => {
  const first = regexNode({ iri: "urn:maestro:derived:user-regex:first", id: "s", rid: "h", capture: "1" });
  const second = regexNode({ iri: "urn:maestro:derived:user-regex:second", id: "t", rid: "i", capture: "2", pid: "h" });
  const chained = compile(queryXml(first + second), "urn:maestro:derived:user-regex:second");
  assert.match(chained, /REPLACE\(STR\(\?s\)/);
  assert.match(chained, /AS \?t\)/);

  const reverse = regexNode({ iri: "urn:maestro:derived:user-regex:reverse", id: "s", rid: "h", capture: "1", name: "property-of" });
  const reverseQuery = compile(queryXml(reverse, "", "property-of"), "urn:maestro:derived:user-regex:reverse");
  assert.match(reverseQuery, /REPLACE\(STR\(\?r\)/);
  assert.match(reverseQuery, /AS \?s\)/);
});

test("Regex pattern serialization preserves Unicode and safely escapes quotes and backslashes", () => {
  const iri = "urn:maestro:derived:user-regex:special";
  const pattern = '^(é.+?)\\s*:\\s*(".*\\\\.*")$';
  const query = compile(queryXml(regexNode({ iri, id: "s", rid: "h", capture: "1", pattern })), iri);
  assert.ok(query.includes("é"));
  assert.ok(query.includes("\\\\s"));
  assert.ok(query.includes("\\\\"));
});

test("FCT snapshots and clones preserve derived Regex metadata and disabled Match definitions", () => {
  const iri = "urn:maestro:derived:user-regex:restore";
  const xml = queryXml(
    regexNode({ iri, id: "s", rid: "h", capture: "1" }),
    '<value op="regex" enabled="false" id="q">saved-match</value>',
  );
  const snapshot = snapshotFctQueryXml(xml, "exact");
  const restored = parseFctAuthoringTree(snapshot);
  const cloned = cloneFctQueryTree(restored, "data");
  const source = cloned.children.find(node => node.id === "r");
  const match = source?.children.find(node => node.id === "q");
  const derived = cloned.children.find(node => node.id === "s");
  assert.equal(match?.attributes.op, "regex");
  assert.equal(match?.attributes.enabled, "false");
  assert.equal(derived?.attributes.iri, iri);
  assert.equal(derived?.attributes.derive, "regex");
  assert.equal(derived?.attributes.pattern, "^(.+?)\\s*:\\s*(.+?)(?:\\s+(a)(b)(c)(d)(e)(f)(g))?$");
  assert.equal(derived?.attributes.capture, "1");
  assert.equal(derived?.attributes.pid, "g");
  assert.equal(derived?.attributes.rid, "h");
});

test("count compiler and merge-values route retain derived observation and result mapping parity", () => {
  const count = readFileSync(new URL("../src/lib/fct-count-sparql.ts", import.meta.url), "utf8");
  const route = readFileSync(new URL("../src/app/proxy/api/fct/route.ts", import.meta.url), "utf8");
  const main = readFileSync(new URL("../src/lib/fct-sparql-translator.ts", import.meta.url), "utf8");
  assert.match(main, /derive === "regex"/);
  assert.match(main, /derive === "split"/);
  assert.match(count, /derive === "regex"/);
  assert.match(count, /derive === "split"/);
  assert.match(route, /compileFctDerivedColumnObservation\(args\.projectionScope/);
  assert.match(route, /const resource=row\.obsItem\?\.value,value=row\.obsValue/);
  assert.match(route, /rows\[key\]/);
});


test("merge-values Regex captures execute through the real FCT route and map results to their resource columns", async () => {
  const resource = "https://example.org/merge-values-item";
  const firstIri = "urn:maestro:derived:user-regex:route-location";
  const secondIri = "urn:maestro:derived:user-regex:route-publisher";
  const first = regexNode({ iri: firstIri, id: "s", rid: "h", capture: "1" });
  const second = regexNode({ iri: secondIri, id: "t", rid: "i", capture: "2" });
  const xml = queryXml(first + second, "", "property", "merge-values")
    .replace('addr="' + ADDRESS + '"', 'addr="$ALL$@https://8.8.8.8/maestro-regex-route-test/sparql"')
    .replace('<property iri="https://example.org/source" rid="g" id="r">', '<property iri="https://example.org/source" rid="g" id="r"/>')
    .replace('</property>', '');
  const originalFetch = globalThis.fetch;
  const queries: string[] = [];
  globalThis.fetch = async (_input, init) => {
    const query = new URLSearchParams(String(init?.body ?? "")).get("query") ?? "";
    queries.push(query);
    let payload: unknown;
    if (query.includes("obsValue")) {
      const value = query.includes("?t AS ?obsValue") ? "Oxford University Press" : "London";
      payload = { head: { vars: ["obsItem", "obsValue"] }, results: { bindings: [{
        obsItem: { type: "uri", value: resource }, obsValue: { type: "literal", value },
      }] } };
    } else if (query.includes("?resource ?column ?value")) {
      payload = { head: { vars: ["resource", "column", "value"] }, results: { bindings: [{
        resource: { type: "uri", value: resource },
        column: { type: "literal", value: "r" },
        value: { type: "literal", value: "London : Oxford University Press" },
      }] } };
    } else {
      payload = { head: { vars: ["c1"] }, results: { bindings: [{
        c1: { type: "uri", value: resource },
      }] } };
    }
    return new Response(JSON.stringify(payload), { status: 200, headers: { "Content-Type": "application/sparql-results+json" } });
  };
  try {
    const response = await fctPost(new Request("http://localhost/proxy/api/fct", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ queryXml: xml }),
    }));
    const body = await response.text();
    assert.equal(response.status, 200, body);
    const observationQueries = queries.filter(query => query.includes("obsValue"));
    assert.equal(observationQueries.length, 2, "The FCT route must dispatch each virtual derived column through the observation compiler");
    assert.ok(observationQueries.some(query => query.includes('"$1"') && query.includes("AS ?s")));
    assert.ok(observationQueries.some(query => query.includes('"$2"') && query.includes("AS ?t")));
    assert.ok(body.includes('property="' + firstIri + '"'));
    assert.ok(body.includes('property="' + secondIri + '"'));
    assert.ok(body.includes("<fct:value>London</fct:value>"));
    assert.ok(body.includes("<fct:value>Oxford University Press</fct:value>"));
    assert.ok(body.includes("<fct:value>London : Oxford University Press</fct:value>"));
    assert.ok(body.includes(resource), "Derived observations must remain associated with the requested page resource");
    assert.ok(queries.some(query => query.includes("?resource ?column ?value")), "The physical source column must still use RDF triple projection");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
