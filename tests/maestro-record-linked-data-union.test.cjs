const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("Record API returns dereference diagnostics and provenance using the loader contract", () => {
  const route = read("src/app/proxy/api/sparql/route.ts");
  const helper = read("src/lib/linked-data-description.ts");
  const loader = read("src/canvas/controllers/record-description-loader.ts");
  const controller = read("src/canvas/controllers/record-session-controller.tsx");
  const recordPane = read("src/canvas/right/pane.tsx");
  assert.match(route, /fetchLinkedDataDescription\(iri as string, request\.signal\)/);
  assert.match(route, /dereferencedData:\{status:linkedData\.status/);
  assert.match(route, /describeTriples:graphServerTriples/);
  assert.match(route, /dereferencedTriples:linkedDataTriples/);
  assert.match(route, /dereferencedTripleDelta:linkedDataImportTriples/);
  assert.match(route, /categoryDereferencedData:/);
  assert.doesNotMatch(route, /const typeFilterClause/);
  assert.match(route, /if \(!categoryPropertyFilterActive\) return true/);
  assert.match(route, /categoryOutgoing\.has\(predicate\)/);
  assert.match(recordPane, /<ButtonGroup aria-label="Record format and pin"/);
  assert.match(recordPane, /aria-label=\{recordFormatPinned \? "Unpin Format" : "Pin Format"\}/);
  assert.match(loader, /dereferencedData\?: RecordDescriptionResponse\["dereferencedData"\]/);
  assert.match(loader, /describeTriples\?: Array/);
  assert.match(loader, /dereferencedTriples\?: Array/);
  assert.match(loader, /dereferencedTripleDelta\?: Array/);
  assert.match(controller, /data\.dereferencedData\?\.error \|\| "Linked Data dereferencing did not complete/);
  assert.match(helper, /redirect: "manual"/);
  assert.match(helper, /await checkGraphServerDestination\(url\)/);
  assert.match(helper, /MAX_REDIRECTS = 5/);
  assert.match(helper, /MAX_DOCUMENT_BYTES = 1_000_000/);
  assert.doesNotMatch(helper, /dbpedia/i);
  assert.match(helper, /const triples = parsed;/);
  assert.match(helper, /Stage: \$\{stage\}\./);
  assert.match(helper, /Redirects: \$\{redirects\.length/);
  assert.match(helper, /Content-Type: \$\{responseContentType/);
  assert.match(helper, /Accept sent: \$\{ACCEPT\}/);
  assert.match(helper, /describeDereferenceCause\(error\)/);
  assert.match(helper, /HTTP response: \$\{responseStatus/);
  assert.match(helper, /request timed out after \$\{REQUEST_TIMEOUT_MS \/ 1000\} seconds; \$\{cause\}/);
});

test("Linked Data error affordance exposes stage and cause in its summary and full diagnostic", () => {
  const errorDetails = read("src/components/ui/error-details.tsx");
  assert.match(errorDetails, /const stage = value\.match\(\/\^Stage:/);
  assert.match(errorDetails, /const cause = value\.match\(\/\^Cause:/);
  assert.match(errorDetails, /Failed at \$\{stage\}/);
  assert.match(errorDetails, /Copy full error/);
  assert.match(errorDetails, /whitespace-pre-wrap/);
});

test("Record defaults and Personal facet presentation remain consistent", () => {
  const theme = read("src/components/theme-provider.tsx");
  const bootstrap = read("src/app/layout.tsx");
  const personal = read("src/canvas/left/personal-widget-cards.tsx");
  const filters = read("src/canvas/left/filter-pane.tsx");
  const facetLayout = read("src/canvas/left/facet-layout.ts");
  const styles = read("src/app/globals.css");
  assert.match(theme, /storedVisual\) \? storedVisual : "moxie"/);
  assert.match(theme, /storedMode\) \? storedMode : "dark"/);
  assert.match(bootstrap, /storedTheme\) \? storedTheme : "moxie"/);
  assert.match(bootstrap, /storedMode\) \? storedMode : "dark"/);
  assert.match(personal, /const selectedValues = orderedValues\.filter/);
  assert.match(personal, /const unselectedValues = orderedValues\.filter/);
  for (const component of ["FacetWidgetSelected", "FacetWidgetPagination", "FacetWidgetResults"]) {
    assert.match(personal, new RegExp("<" + component + "\\b"));
    assert.match(filters, new RegExp("<" + component + "\\b"));
  }
  assert.match(facetLayout, /FACET_SELECTED_BOX_CLASS/);
  assert.match(facetLayout, /FACET_PAGINATION_CLASS/);
  const sharedLayout = read("src/canvas/left/facet-widget-layout.tsx");
  assert.match(sharedLayout, /rounded border px-2 py-1/);
  const copyButton = read("src/components/ui/code-block.tsx");
  assert.match(copyButton, /CODE_TOOL_BUTTON_CLASS/);
  assert.match(read("src/components/ui/error-details.tsx"), /COPY_DIAGNOSTIC_BUTTON_CLASS/);
  assert.doesNotMatch(styles, /#record_button_bar button/);
});
