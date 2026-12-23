import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Personal facets generate the fixed SHACL datatype core with only whitelisted metadata", () => {
  const discovery = read("src/lib/client-facet-providers.ts");
  assert.ok(discovery.includes("function acceptedEvidenceDiscoveryQuery"));
  assert.ok(discovery.includes('"SELECT DISTINCT ?provider ?shape ?datatype ?predicateMatch ?icon ?widget ?label ?stylesheet ?requestsClassTree\\n"'));
  assert.ok(discovery.includes('"  ?shape sh:property ?propertyShape .\\n" +'));
  assert.ok(discovery.includes('"    BIND(true AS ?predicateMatch)\\n" +'));
  assert.ok(discovery.includes('"    BIND(false AS ?predicateMatch)\\n" +'));
  assert.ok(discovery.includes('"  { ?orList rdf:first ?datatypeNode }'));
  assert.ok(discovery.includes('"  { ?orList rdf:rest+ ?orMember . ?orMember rdf:first ?datatypeNode }'));
  assert.ok(discovery.includes('"  ?orMember rdf:first ?datatypeNode .'));
  assert.ok(discovery.includes('"  ?datatypeNode sh:datatype ?datatype .'));
  assert.ok(discovery.includes('"    ?propertyShape sh:path <"+property+"> .\\n" +'));
  assert.ok(discovery.includes('"  UNION\\n" +'));

  assert.ok(discovery.includes('"    { ?propertyShape sh:or/rdf:rest*/rdf:first/sh:datatype ?datatype }\\n" +'));
  assert.ok(discovery.includes('"    { ?propertyShape sh:class ?datatype }\\n" +'));
  assert.ok(discovery.includes('"  VALUES ?datatype {\\n"'));
  assert.ok(discovery.includes('"  ?widget mui:templateContent ?stylesheet .\\n"'));
  assert.ok(discovery.includes('"  OPTIONAL { ?widget rdfs:label ?label }\\n"'));
  assert.ok(discovery.includes('"  OPTIONAL { ?provider mui:requestsClassTree ?requestsClassTree }\\n"'));
  assert.doesNotMatch(discovery, /mui:facetProperty|mui:excludedFacetProperty|FILTER NOT EXISTS|sh:class \\?acceptedType|sh:path \\?shapePath|sh:and|sh:xone/);
  assert.doesNotMatch(discovery, /ontologyGraph|providerClass|shapeClass|rdfs:subClassOf/);
  assert.doesNotMatch(discovery, /mui:facetValue|finiteNumericPopulation|validatedTemporalPopulation|facetDirection/);
  assert.ok(discovery.includes("populationAcceptanceGroups"));
  assert.ok(discovery.includes("acceptedTypes?: string[]"));
  assert.ok(discovery.includes("input.acceptedTypes"));
  assert.ok(discovery.includes("item.annotations?.numericLexical"));
  assert.ok(discovery.includes("item.annotations?.dateFormat"));
  assert.ok(discovery.includes("matchesAcceptedEvidence"));
  assert.ok(discovery.includes("predicateMatches.has(key)"));
  assert.ok(discovery.includes("readClientPolicyApprovals"));
  assert.doesNotMatch(discovery, /calendarDiscoveryQuery|numericDiscoveryQuery|tagDiscoveryQuery|calendarContractMatches|numericContractMatches/);
});

test("Categories uses the same accepted-evidence query with rdfs:Class", () => {
  const discovery = read("src/lib/client-facet-providers.ts");
  const presentation = read("src/canvas/left/facet-presentation.tsx");
  assert.ok(presentation.includes("acceptedTypes: [RDFS_CLASS]"));
  assert.ok(presentation.includes('const RDFS_CLASS = "http://www.w3.org/2000/01/rdf-schema#Class"'));
  assert.doesNotMatch(discovery, /sh:class \\?acceptedType/);
  const sunburst = read("graph/shacl-policies/sunburst/provider.ttl");
  assert.ok(sunburst.includes("mui:accepts <gttp://ggg.maestro.ui/provider/category-sunburst-input>"));
  assert.ok(sunburst.includes("sh:path rdf:type ; sh:class rdfs:Class"));
});

test("FacetProvider subclasses pass the shared provider approval classification", () => {
  const approvals = read("src/lib/client-policy-approvals.ts");
  assert.ok(approvals.includes('[shapes,"FacetProvider","isFacetProvider"]'));
  assert.ok(approvals.includes('present("isProvider") || present("isFacetProvider") || present("isOtcProvider")'));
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

test("Tag Cloud, Numeric and Calendar declare accepted datatype shapes", () => {
  const tag = read("graph/shacl-policies/tag-cloud/provider.ttl");
  assert.match(tag, /a mui:FacetProvider/);
  assert.doesNotMatch(tag, /a mui:Provider,\s*mui:FacetProvider/);
  assert.match(tag, /mui:accepts <gttp:\/\/ggg\.maestro\.ui\/provider\/tag-cloud-input>/);
  assert.match(tag, /a mui:InputShape;/);
  assert.doesNotMatch(tag, /a mui:InputShape, sh:NodeShape/);
  assert.doesNotMatch(tag, /sh:path mui:facetValue|mui:tagPopulation/);
  assert.match(tag, /sh:path <http:\/\/www\.w3\.org\/2004\/02\/skos\/core#prefLabel>/);
  assert.match(tag, /sh:path <http:\/\/www\.w3\.org\/2004\/02\/skos\/core#altLabel>/);
  assert.match(tag, /sh:datatype xsd:string/);
  assert.match(tag, /sh:datatype rdf:langString/);
  assert.doesNotMatch(tag, /mui:tagPopulation|name="tagPopulation"/);
  assert.doesNotMatch(tag, /mui:inputShape|mui:tagProperty|TagCloudFacetWidget/);

  const numeric = read("graph/shacl-policies/numeric/provider.ttl");
  assert.match(numeric, /mui:accepts <gttp:\/\/ggg\.maestro\.ui\/provider\/numeric-range-input>/);
  assert.doesNotMatch(numeric, /sh:path mui:facetValue|mui:finiteNumericPopulation/);
  assert.match(numeric, /sh:datatype mui:numericalLexical/);
  assert.doesNotMatch(numeric, /mui:inputShape/);

  const calendar = read("graph/shacl-policies/maestro-personal-perspectives.ttl");
  assert.match(calendar, /mui:accepts <gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/temporal-inferred-input>/);
  assert.doesNotMatch(calendar, /sh:path mui:facetValue|mui:validatedTemporalPopulation|sh:path mui:dateFormat|mui:facetProperty|mui:excludedFacetProperty/);
  assert.equal((calendar.match(/a mui:FacetProvider/g) ?? []).length, 1);
  assert.match(calendar, /sh:datatype mui:dateFormat/);
  assert.doesNotMatch(calendar, /mui:inputShape/);

  const email = read("graph/shacl-policies/email-regex/provider.ttl");
  assert.doesNotMatch(email, /a mui:Provider,\s*mui:FacetProvider/);
  assert.doesNotMatch(calendar, /a mui:Provider,\s*mui:FacetProvider/);
  assert.match(email, /mui:accepts <gttp:\/\/ggg\.maestro\.ui\/provider\/email-regex-input>/);
  assert.match(email, /sh:datatype xsd:string/);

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
