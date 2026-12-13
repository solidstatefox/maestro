const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = file => fs.readFileSync(path.join(process.cwd(), file), "utf8");

test("Bookmarks and History compare the selected graph against its actual personal base", () => {
  const source = read("src/lib/personal-perspective-ids.ts");
  assert.ok(source.includes('addressGraph.lastIndexOf("#")'));
  assert.ok(source.includes("const personalBase = addressGraph.slice(0, graphFragment)"));
  assert.ok(source.includes("GRAPH.HISTORY, personalBase"));
});

test("query-local CURIE declarations are expanded before Perspective and facet SPARQL", () => {
  const iri = read("src/lib/fct-iri.ts");
  assert.ok(iri.includes("export function fctQueryIriContext(queryXml: string)"));
  const reads = read("src/lib/personal-sparql-reads.ts");
  assert.ok(reads.includes("iriContext.expand(value.trim())"));
  assert.ok(reads.includes("classes.map(value => iriContext.expand(value.trim()))"));
  const providers = read("src/lib/client-facet-providers.ts");
  assert.ok(providers.includes("fctQueryIriContext(namespaceQueryXml)"));
  assert.ok(providers.includes("const values=properties.map"));
  assert.ok(providers.includes("datatypeEvidence[property]"));
  assert.ok(read("src/lib/app-lifecycle/providers.ts").includes("iriContext.expand((node.getAttribute(\"iri\") ?? \"\").trim())"));
});

test("Numeric provider keeps the guarded lexical projection contract", () => {
  assert.ok(read("graph/numeric/provider.ttl").includes('mui:numericCoercion "finite-lexical-v1"'));
  assert.ok(read("graph/numeric/provider.ttl").includes('mui:expression "?facetNumber"'));
  assert.ok(read("src/lib/client-facet-providers.ts").includes("expression!==NUMERIC_FACET_PROJECTION"));
});

test("Categories and Personal facets share Selected, pagination, and result layout components", () => {
  const categories = read("src/canvas/left/filter-pane.tsx");
  const personal = read("src/canvas/left/personal-widget-cards.tsx");
  for (const component of ["FacetWidgetSelected", "FacetWidgetPagination", "FacetWidgetResults"]) {
    assert.ok(categories.includes("<" + component));
    assert.ok(personal.includes("<" + component));
  }
  assert.ok(read("src/canvas/left/facet-widget-layout.tsx").includes("rounded border px-2 py-1"));
});

test("CodeBlock decorates the copy factory button with the neighboring toolbar button class", () => {
  assert.ok(read("src/components/ui/copy-button.tsx").includes("className?: string"));
  assert.ok(read("src/components/ui/copy-button.tsx").includes("className={className}"));
  const block = read("src/components/ui/code-block.tsx");
  assert.ok(block.includes('<CopyCodeButton text={displayedCode} className={CODE_TOOL_BUTTON_CLASS} />'));
  assert.ok(!block.includes("[&>button]:"));
});
