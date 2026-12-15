import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createFctIriContext } from "../src/lib/fct-iri";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";

test("SPARQL PN_LOCAL serialization escapes punctuation and expands it losslessly", () => {
  const iris = [
    "http://dbpedia.org/resource/St_John's,_Worcester",
    "http://dbpedia.org/resource/Republican_Party_(United_States)",
    "https://example.org/resource/name.with.trailing.dot.",
    "https://example.org/resource/!leading-punctuation",
    "https://example.org/resource/1starts-with-digit",
    "https://例子.example/भारत#नाम",
  ];
  for (const iri of iris) {
    const context = createFctIriContext();
    const curie = context.compact(iri);
    assert.ok(curie, "Expected a SPARQL QName for " + iri);
    assert.equal(context.expand(curie), iri);
  }
  const context = createFctIriContext();
  const apostrophe = context.compact(iris[0]) ?? "";
  const parentheses = context.compact(iris[1]) ?? "";
  assert.ok(apostrophe.includes("\\'") && apostrophe.includes("\\,"));
  assert.ok(parentheses.includes("\\(") && parentheses.includes("\\)"));
  assert.deepEqual(context.collectExpressionPrefixes("FILTER(?x = ns1:\\(United_States\\))"), ["ns1"]);
});

test("invalid PN_LOCAL characters do not mint a QName", () => {
  const context = createFctIriContext();
  assert.equal(context.compact("https://example.org/resource/name[bracketed]"), undefined);
  assert.equal(context.compact("https://example.org/resource/name\\\\backslash"), undefined);
});

test("Analyze Table has only header-fit and cell-fit column sizing modes", () => {
  const table = readFileSync("src/components/maestro-analysis-data-table.tsx", "utf8");
  const page = readFileSync("src/canvas/tab/analyze/page.tsx", "utf8");
  assert.ok(table.includes("breadcrumbActionWidth=column.heading?28:0"));
  assert.ok(table.includes("Expand mode fits the longest displayed cell value"));
  assert.ok(table.includes("measuredColumnWidths"));
  assert.ok(page.includes("Expand columns to fit cell values"));
  assert.ok(page.includes("Compact columns to fit header labels"));
});

test("Analyze Table buttons are borderless and square while retaining hover styling", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.ok(css.includes("[data-maestro-analysis-table] button"));
  assert.ok(css.includes("border: 0 !important;"));
  assert.ok(css.includes("border-radius: 0 !important;"));
  const table = readFileSync("src/components/maestro-analysis-data-table.tsx", "utf8");
  assert.ok(table.includes('data-maestro-analysis-table="true"'));
  const page = readFileSync("src/canvas/tab/analyze/page.tsx", "utf8");
  assert.ok(page.includes('data-maestro-analysis-table-actions="true"'));
  assert.ok(page.includes("hover:bg-accent"));
});

test("theme restoration does not reapply already-bootstrapped theme values", () => {
  const provider = readFileSync("src/components/theme-provider.tsx", "utf8");
  const css = readFileSync("src/app/globals.css", "utf8");
  assert.ok(provider.includes("root.dataset.maestroTheme !== visualTheme"));
  assert.ok(provider.includes("colorMode !== undefined && colorMode !== storedColorMode"));
  assert.ok(!css.includes("--maestro-configure-list-background:var(--card);--maestro-configure-list-background:"));
});

test("Analyze header compact sizing includes the breadcrumb and sort controls", () => {
  const table = readFileSync("src/components/maestro-analysis-data-table.tsx", "utf8");
  const breadcrumb = readFileSync("src/canvas/top/breadcrumb.tsx", "utf8");
  const factory = readFileSync("src/components/ui/facet-button-factory.tsx", "utf8");
  assert.ok(table.includes("analysisHeaderButtonFactory"));
  assert.ok(breadcrumb.includes("analysisHeaderButtonFactory"));
  assert.ok(factory.includes("rounded-none border-0"));
  assert.ok(table.includes('whitespace-nowrap">{column.label}</div>'));
});

test("Personal facet button tray has no inter-button gap", () => {
  const tray = readFileSync("src/components/ui/left-widget-button-tray.tsx", "utf8");
  assert.ok(tray.includes('alwaysVisible ? "gap-0" : "gap-1"'));
});

test("Calendar provider discovery follows SHACL property shapes for named date predicates", () => {
  const providers = readFileSync("src/lib/client-facet-providers.ts", "utf8");
  assert.ok(providers.includes("?shape sh:property ?propertyShape ."));
  assert.ok(providers.includes("?propertyShape sh:path ?property ."));
  assert.ok(providers.includes("?propertyShape sh:datatype ?acceptedDatatype"));
});

test("Derived Facet uses the shared framework BIF catalog loader", () => {
  const metadata = readFileSync("src/lib/server-metadata.ts", "utf8");
  const dialog = readFileSync("src/canvas/left/derived-facet-button.tsx", "utf8");
  assert.ok(metadata.includes("export async function loadGraphServerBifCatalog"));
  assert.ok(metadata.includes("loadGraphServerMetadata(endpoint, options.signal"));
  assert.ok(dialog.includes("loadGraphServerBifCatalog(graphServerUrl"));
});


test("FCT full-text Categories and Graphs queries declare Virtuoso bif prefix", () => {
  const query = (type: "classes" | "graphs") => `<query xmlns="http://openlinksw.com/services/facets/1.0" addr="$ALL$@https://api.parliament.uk/sparql" id="a"><text id="d">ELIZABETH</text><view type="${type}" limit="400" offset="0" id="c"/></query>`;
  const categories = compileFctXmlToSparql(query("classes")).query;
  const graphs = compileFctXmlToSparql(query("graphs"), undefined, true).query;
  for (const sparql of [categories, graphs]) {
    assert.match(sparql, /^PREFIX bif: <bif:>$/m, sparql);
    assert.match(sparql, /\?a_text_value bif:contains/, sparql);
  }
});

test("Graph-server BIF canonical identity uses the enumerated registry name", () => {
  const metadata = readFileSync("src/lib/server-metadata.ts", "utf8");
  assert.match(metadata, /const canonicalName = row\.listedName\?\.value \?\? ""/);
  assert.doesNotMatch(metadata, /const canonicalName = \(raw\.name as BifMetadataTerm/);
});


test("Kinds discovery errors retain the complete upstream SPARQL response document", () => {
  const route = readFileSync("src/app/proxy/api/sparql/route.ts", "utf8");
  const pane = readFileSync("src/canvas/left/pane-navigation.tsx", "utf8");
  assert.ok(route.includes("function upstreamResultDocument"));
  assert.ok(route.includes("bodyBase64: Buffer.from(safeBody"));
  assert.ok(route.includes("upstreamResponse:"));
  assert.ok(pane.includes("Upstream response document:"));
  assert.ok(pane.includes("Outbound request diagnostics:"));
  assert.ok(pane.includes("SPARQL:\\n"));
});

test("View diagnostics are limited to activated resources and retain SHACL status", () => {
  const diagnostics = readFileSync("src/lib/client-provider-diagnostics.ts", "utf8");
  const hover = readFileSync("src/canvas/top/view-diagnostics-hover.tsx", "utf8");
  assert.ok(diagnostics.includes("VALUES ?uri"));
  assert.ok(diagnostics.includes("row.component?.value ?? existing?.component ?? \"Current query\""));
  assert.ok(hover.includes("entry.component"));
  assert.ok(hover.includes("entry.validation"));
  assert.ok(!hover.includes("readClientProviderDiagnostics"));
});


test("Graph Servers provider label is not shadowed by SHACL policy metadata", () => {
  const policies = readFileSync("graph/maestro-resource-metadata-shacl-policies.ttl", "utf8");
  const providers = readFileSync("graph/maestro-widget-providers.ttl", "utf8");
  assert.doesNotMatch(policies, /<gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/entrypoint>\s+rdfs:label/);
  assert.match(providers, /<gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/entrypoint>[\s\S]{0,240}?rdfs:label "Graph Servers"/);
});


 
test("Graph Server BIF vector capability probe serializes a scalar result", () => {
  const metadata = readFileSync("src/lib/server-metadata.ts", "utf8");
  assert.ok(metadata.includes("bif:length(bif:vector('MAESTRO_PROBE')) AS ?value"));
  assert.ok(!metadata.includes("SELECT (bif:vector('MAESTRO_PROBE') AS ?value)"));
});
