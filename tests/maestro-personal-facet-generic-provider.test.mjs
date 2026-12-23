import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Personal facets use one mui:accepts discovery query driven by occurrence datatype evidence", () => {
  const discovery = read("src/lib/client-facet-providers.ts");
  assert.match(discovery, /function acceptedEvidenceDiscoveryQuery/);
  assert.match(discovery, /mui:accepts \?accepted/);
  assert.match(discovery, /VALUES \?acceptedType/);
  assert.match(discovery, /evidence\.datatypes/);
  assert.match(discovery, /occurrence\.evidence\.scope/);
  assert.match(discovery, /matchesAcceptedEvidence/);
  assert.match(discovery, /readClientPolicyApprovals/);
  assert.doesNotMatch(discovery, /calendarDiscoveryQuery|numericDiscoveryQuery|tagDiscoveryQuery|calendarContractMatches|numericContractMatches/);
  assert.doesNotMatch(discovery, /DateRangeFacetWidget|NumericRangeFacetWidget|TagCloudFacetWidget|calendar-path|calendar-datatype/);
  assert.doesNotMatch(discovery, /facetDirection/);
});

test("Categories uses the same accepted-evidence query with rdfs:Class", () => {
  const discovery = read("src/lib/client-facet-providers.ts");
  assert.match(discovery, /function classEvidenceDiscoveryQuery/);
  assert.match(discovery, /acceptedEvidenceDiscoveryQuery\(property, \[RDFS\+"Class"\], graph\)/);
  assert.match(discovery, /sh:datatype \?acceptedType/);
  assert.match(discovery, /sh:class \?acceptedType/);
});

test("Provider lifecycle and hook expose only generic provider matches", () => {
  const lifecycle = read("src/lib/app-lifecycle/providers.ts");
  const hook = read("src/canvas/left/personal-facet-providers.tsx");
  assert.match(lifecycle, /export type FacetProviderMatch/);
  assert.match(lifecycle, /DISCOVERY_PROVIDERS_RESOLVED/);
  assert.doesNotMatch(lifecycle, /DateProviderMatch|NumericProviderMatch|TagProviderMatch|temporal|numeric/);
  assert.match(hook, /discoverClientFacetProviders/);
  assert.match(hook, /selected\.providers/);
  assert.match(hook, /providersResolved/);
  assert.doesNotMatch(hook, /datatypeEvidence|dateFormatEvidence|numericFiniteEvidence/);
});

test("Personal facets no longer mount Date or Numeric provider renderers", () => {
  const cards = read("src/canvas/left/personal-widget-cards.tsx");
  const pane = read("src/canvas/left/filter-pane.tsx");
  assert.match(cards, /Map<string, FacetProviderMatch\[\]>/);
  assert.match(cards, /facetDiscovery\?\.providers/);
  assert.match(cards, /PersonalTagCloud/);
  assert.doesNotMatch(cards, /TemporalFacetContent|NumericFacetContent|NumericFacetProvider|TemporalFacetProvider|numericDomain|onNumericRangeChange|onRangeChange/);
  assert.match(pane, /usePersonalFacetProviders\(facetProperties, liveFacetQueryXml/);
  assert.match(pane, /providers: personalFacetProviders\.providers/);
  assert.doesNotMatch(pane, /dateFormatEvidence|numericFiniteEvidence|setPersonalDateRange|setPersonalNumericRange/);
  assert.equal(fs.existsSync(new URL("../src/canvas/left/personal-numeric-facet.tsx", import.meta.url)), false);
});

test("Tag Cloud policy participates through mui:accepts and its declared input shape", () => {
  const ttl = read("graph/shacl-policies/tag-cloud/provider.ttl");
  assert.match(ttl, /a mui:Provider, mui:FacetProvider/);
  assert.match(ttl, /mui:accepts xsd:string, rdf:langString/);
  assert.match(ttl, /mui:inputShape/);
  assert.match(ttl, /a mui:InputShape/);
  assert.match(ttl, /sh:path mui:tagPopulation/);
  assert.doesNotMatch(ttl, /mui:tagProperty|TagCloudFacetWidget/);
  assert.equal(fs.existsSync(new URL("../graph/numeric/provider.ttl", import.meta.url)), false);
  const ontology = read("graph/ontology-cache/rdfs/maestro-ui-ontology.ttl");
  const curation = read("graph/shacl-policies/maestro-curation-providers.ttl");
  assert.doesNotMatch(ontology, /DateRangeFacetWidget|NumericRangeFacetWidget|TagCloudFacetWidget|mui:tagProperty/);
  assert.doesNotMatch(curation, /provider\/numeric-range|provider\/temporal-inferred/);
});

test("Personal facet header follows the Categories one-row header anatomy", () => {
  const categories = read("src/canvas/left/filter-pane.tsx");
  const personal = read("src/canvas/left/personal-widget-cards.tsx");
  const factory = read("src/canvas/left/widget-factory.tsx");
  assert.match(factory, /group\/header flex items-start justify-between gap-2 border-b px-2 py-2/);
  assert.match(categories, /WidgetHeader/);
  assert.match(personal, /WidgetHeader/);
  assert.match(personal, /<FacetWidgetSelected>/);
  assert.match(personal, /<FacetWidgetPagination/);
  assert.match(personal, /<FacetWidgetResults>/);
  assert.doesNotMatch(personal, /mt-1 w-full truncate text-xs text-muted-foreground/);
});

test("Personal provider and metadata probe debug messages do not write to the browser Console", () => {
  for (const path of [
    "src/lib/client-facet-providers.ts",
    "src/canvas/left/personal-facet-providers.tsx",
    "src/canvas/left/personal-widget-cards.tsx",
  ]) {
    const source = read(path);
    assert.doesNotMatch(source, /console\.(?:debug|info|log|warn|error)\s*\(/, path);
    assert.doesNotMatch(source, /MAESTRO-FACET-PROVIDER|MAESTRO-GRAPH-METADATA-PROBE/, path);
  }
  assert.equal(fs.existsSync(new URL("../src/canvas/left/personal-date-facet.tsx", import.meta.url)), false);
  const metadata = read("src/lib/server-metadata.ts");
  assert.doesNotMatch(metadata, /MAESTRO-GRAPH-METADATA-PROBE/);
});
