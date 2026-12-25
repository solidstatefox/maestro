import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { activeFctIriPrefixMap, fctQueryIriContext, setFctIriPrefixProviders } from '../src/lib/fct-iri.ts';
import { GRAPH, resolveGraph } from '../src/constants.ts';
import { PERSONAL_PERSPECTIVE_URI, personalPerspectiveMatchesQuery } from '../src/lib/personal-perspective-ids.ts';
const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('Generic Personal provider discovery selects SHACL input shapes and direction-aware paths', () => {
  const source = read('src/lib/client-facet-providers.ts');
  assert.match(source, /\?widget a mui:FacetWidget/);
  assert.match(source, /\(mui:accepts\|mui:inputShape\) \?shape/);
  assert.match(source, /\?propertyShape sh:path \?declaredPath/);
  assert.match(source, /\(\(sh:or\|sh:and\|sh:xone\)\/rdf:rest\*\/rdf:first\)\*\/sh:property/);
  assert.match(source, /FILTER \(\(BOUND\(\?declaredPath\) && \?declaredPath = \?property\) \|\| \?applicabilityStage = "xslt"\)/);
  assert.match(source, /facetDirectionFromQuery/);
});

test('Personal facet tray restores its previous inter-button spacing', () => {
  const source = read('src/components/ui/widget-button-factory.tsx');
  assert.match(source, /data-left-widget-button-tray=\{dataLeftWidgetButtonTray \|\| undefined\}/);
  assert.match(source, /className=\{`inline-flex shrink-0 items-center gap-1/);
  assert.doesNotMatch(source, /alwaysVisible \? "gap-0"/);
});

test('Decoration actions are registered only when the provider supplied a control', () => {
  const contract = read('src/lib/facet-decoration-contract.tsx');
  const personal = read('src/canvas/left/personal-widget-cards.tsx');
  const filter = read('src/canvas/left/filter-pane.tsx');
  assert.match(contract, /export function hasFacetDecorationAction/);
  assert.match(personal, /when: hasFacetDecorationAction\(/);
  assert.match(filter, /when: hasFacetDecorationAction\("reverse", uri\)/);
  assert.match(personal, /useFacetDecorationRegistry\(\)/);
});

test('Provider picker is a hover/focus popover with named choices and a plain single-provider toggle', () => {
  const source = read('src/canvas/left/personal-widget-cards.tsx');
  assert.match(source, /providerChoices\.length>1 \? <Popover\.Root/);
  assert.match(source, /onMouseEnter":\(\(\)=>providerChoices\.length>1/);
  assert.match(source, /onFocus":\(\(\)=>providerChoices\.length>1/);
  assert.match(source, /<span className="max-w-32 truncate text-xs">\{selectedProviderChoice\.label\}<\/span>/);
  assert.match(source, /<Popover\.Popup className="z-50 min-w-44 rounded-lg border bg-popover/);
  assert.doesNotMatch(source, /ChevronDown|DropdownMenu/);
});

test('The /fct response parser is the sole append-only datatype registry writer', () => {
  const parser = read('src/canvas/utils/fct-response.ts');
  const client = read('src/lib/fct-client.ts');
  const storage = read('src/lib/maestro-storage.ts');
  assert.match(parser, /if \(evidenceStatus === "complete" && datatypeEvidence\.length\) \{[\s\S]*?updatePredicateDatatypeEvidence\(datatypeEvidence\)/);
  assert.match(parser, /await flushPredicateDatatypeEvidenceWrites\(\)/);
  assert.match(client, /await flushPredicateDatatypeEvidenceWrites\(\)/);
  assert.match(storage, /type PredicateDatatypeEvidence =/);
  assert.doesNotMatch(storage, /dateFormats|nativeFinite|numericLexical/);
  assert.match(storage, /Only \/fct response parsing may write the predicate datatype registry/);
  assert.match(storage, /The predicate datatype registry can only be removed by clearing the entire Maestro IndexedDB/);
  assert.match(storage, /const protectedKeys = keys\.filter\(key => key !== PREDICATE_DATATYPE_REGISTRY_KEY\)/);
  assert.match(storage, /export async function clearMaestroStorage/);
});

test('Personal facet consumers subscribe to and read the canonical predicate registry', () => {
  const personal = read('src/canvas/left/personal-widget-cards.tsx');
  const filter = read('src/canvas/left/filter-pane.tsx');
  assert.match(personal, /const predicateDatatypes = \[\.\.\.predicateDatatypeEvidence\.original, \.\.\.predicateDatatypeEvidence\.discovered\]/);
  assert.match(personal, /predicateDatatypes\.some\(isStringLiteralDatatype\)/);
  assert.doesNotMatch(personal, /widget\.values\.some\(value => value\.termType === "literal"/);
  assert.match(personal, /subscribePredicateDatatypeRegistry/);
  assert.match(filter, /usePersonalFacetProviders\(facetProperties, liveFacetQueryXml/);
  assert.doesNotMatch(filter, /dateFormatEvidence|numericFiniteEvidence/);
  assert.match(filter, /subscribePredicateDatatypeRegistry/);
});

test('Analyze Table predicate datatype headers use only the canonical registry', () => {
  const source = read('src/canvas/tab/analyze/page.tsx');
  assert.match(source, /getPredicateDatatypeEvidenceSync\(header\.uri\)/);
  assert.match(source, /subscribePredicateDatatypeRegistry/);
  assert.doesNotMatch(source, /kinds\.some\(term=>\/dateTime|kinds\.some\(term=>\/time\$|analysisSortKinds\.get\(header\.id\)==="numeric"/);
});

test('Analyze Table sort-kind inference also uses canonical predicate datatype evidence', () => {
  const source = read('src/canvas/tab/analyze/page.tsx');
  assert.match(source, /const evidence = getPredicateDatatypeEvidenceSync\(header\.uri\)/);
  assert.match(source, /inferRdfSortKind\(datatypes\.map\(datatype => \(\{/);
  assert.doesNotMatch(source, /inferRdfSortKind\(terms\.map\(term =>/);
});


test('Datatype evidence requests are per-view booleans and empty evidence remains empty', () => {
  const client = read('src/lib/fct-client.ts');
  const storage = read('src/lib/maestro-storage.ts');
  const parser = read('src/canvas/utils/fct-response.ts');
  assert.match(client, /datatypeEvidence: \{ \[viewId\]: exists \}/);
  assert.match(client, /await hasPredicateDatatypeEvidence\(predicateIri\)/);
  assert.match(storage, /if \(!entries\.length\) return Promise\.resolve\(\)/);
  assert.match(storage, /return evidence\.original\.length > 0 \|\| evidence\.discovered\.length > 0/);
  assert.doesNotMatch(storage, /fetchedEmpty|evidenceFetched|completedEvidence/);
  assert.match(parser, /evidenceStatus === "complete" && datatypeEvidence\.length/);
});

test('Browse CodeMirror edit gutter matches read-only gutter width and alignment', () => {
  const source = read('src/components/ui/code-block.tsx');
  assert.match(source, /\.cm-lineNumbers \.cm-gutterElement/);
  assert.match(source, /width: "3\.5rem"/);
  assert.match(source, /textAlign: "right"/);
  assert.match(source, /highlightActiveLineGutter\(\)/);
});

test('Browse live XML Update and Cancel share the Back to Query toolbar row', () => {
  const source = read('src/canvas/center/pane.tsx');
  assert.match(source, /<ButtonGroup aria-label="Query source format"[\s\S]*?Back to Query[\s\S]*?ml-auto flex shrink-0 items-center gap-2[\s\S]*?Update[\s\S]*?Cancel/);
  assert.doesNotMatch(source, /liveQueryXmlEditing && <div className="mb-2 flex items-center gap-2"/);
});

test('Personal facet Code Block exposes exactly Validation and Discovery query tabs', () => {
  const personal = read('src/canvas/left/personal-widget-cards.tsx');
  const categories = read('src/canvas/left/filter-pane.tsx');
  assert.match(personal, /facetValidationQueries = discoveryQueries\.filter/);
  assert.match(personal, /primaryTabLabel="Validation"/);
  assert.match(personal, /label:"Discovery"/);
  assert.match(personal, /FacetValidationIndicator/);
  assert.match(categories, /categoryValidationQueries = classPresentation\.discoveryQueries\.filter/);
  assert.match(categories, /primaryTabLabel="Validation"/);
  assert.match(categories, /label:"Discovery"/);
  assert.match(categories, /FacetValidationIndicator/);
  assert.doesNotMatch(personal, /provider-scope-xml|personalFacetInspectorQueries/);
});

test('Tensor authoring expands declared CURIEs before registry function lookup', () => {
  const source = read('src/lib/tensor/compiler.ts');
  assert.match(source, /createFctQueryIriApi\(tree\)/);
  assert.match(source, /resolveFunctionIri/);
  assert.doesNotMatch(source, /expandAttributes\(\["metric"/);
  assert.doesNotMatch(source, /resolveTensorFunctionReferences|xmlns:/);
});

test('/fct failures retain sanitized request, compiled SPARQL and upstream response diagnostics', () => {
  const source = read('src/app/proxy/api/fct/route.ts');
  assert.match(source, /FCT request body:/);
  assert.match(source, /Compiled SPARQL:/);
  assert.match(source, /Upstream response body:/);
  assert.match(source, /sanitizeUpstreamDiagnostic\(diagnosticRequestBody/);
});


test('Tag Cloud co-occurrence inspector query is visible only for the active Tag Cloud provider', () => {
  const source = read('src/canvas/left/personal-widget-cards.tsx');
  assert.match(source, /selectedProviderChoice\?\.widget === "gttp:\/\/ggg\.maestro\.ui\/widget\/tag-cloud" && providerEnabled && tagCloudInspectorQueries\[widgetKey\]/);
});


test('all UI copy feedback uses the shared timed CopyButton pattern', () => {
  const button = read('src/components/ui/copy-button.tsx');
  const details = read('src/components/ui/error-details.tsx');
  const code = read('src/components/ui/code-block.tsx');
  assert.match(button, /export function createCopyButton/);
  assert.doesNotMatch(button, /variant\?:/);
  assert.doesNotMatch(button, /title=/);
  assert.match(button, /resetAfterMs = 1800/);
  assert.match(button, /setTimeout\(\(\) => \{ resetTimer\.current = null; setCopied\(false\); \}, resetAfterMs\)/);
  assert.match(button, /aria-live="polite"/);
  assert.match(details, /<CopyDiagnosticButton text=\{fullDiagnostic\} className=\{COPY_DIAGNOSTIC_BUTTON_CLASS\}/);
  const derived = read('src/canvas/left/derived-facet-button.tsx');
  assert.match(derived, /<CopyGraphServerButton text=\{graphServerLine\}/);
  assert.match(derived, /<CopyExpressionButton text=\{expressionText\}/);
  assert.doesNotMatch(derived, /navigator\.clipboard\.writeText/);
  const appbar = read('src/canvas/top/appbar-pane.tsx');
  const workspace = read('src/canvas/utils/workspace-controller.tsx');
  assert.match(appbar, /<CopyShareButton text=\{typeof window === "undefined" \? "" : window\.location\.href\}/);
  assert.match(workspace, /<CopyQueryNodeButton text=\{node\.name === "query"/);
  assert.doesNotMatch(appbar, /navigator\.clipboard\.writeText/);
  assert.doesNotMatch(workspace, /navigator\.clipboard\?\.writeText/);
  assert.doesNotMatch(details, /navigator\.clipboard\.writeText/);
  assert.match(code, /<CopyCodeButton text=\{displayedCode\}/);
});

test('Generic provider discovery is SHACL- and approval-backed, not datatype-inferred', () => {
  const source = read('src/lib/client-facet-providers.ts');
  assert.match(source, /readClientPolicyApprovals/);
  assert.match(source, /writeClientProviderDiscovery/);
  assert.doesNotMatch(source, /datatypeEvidence|dateFormatEvidence|numericFiniteEvidence/);
});

test('Personal provider picker uses a vertical Signal-style button group and recovers from stale selection', () => {
  const source = read('src/canvas/left/personal-widget-cards.tsx');
  assert.match(source, /providerChoices\.find\(item=>item\.key===selectedProviders\[widgetKey \+ "\|provider"\]\) \?\? providerChoices\[0\]/);
  assert.match(source, /<ButtonGroup orientation="vertical" aria-label="Personal facet providers"/);
  assert.match(source, /aria-pressed=\{item\.key===selectedProviderChoice\.key\}/);
});


test('SHACL provider discovery expands query-local CURIEs before SPARQL VALUES and RDF comparisons', () => {
  const iri = read('src/lib/fct-iri.ts');
  const providers = read('src/lib/client-facet-providers.ts');
  const reads = read('src/lib/personal-sparql-reads.ts');
  const scope = read('src/lib/app-lifecycle/providers.ts');
  const perspective = read('src/lib/personal-perspective-ids.ts');
  assert.ok(iri.includes('export function fctQueryIriContext(queryXml: string)'));
  assert.ok(providers.includes('fctQueryIriContext(namespaceQueryXml)'));
  assert.ok(providers.includes('(mui:accepts|mui:inputShape) ?shape'));
  assert.ok(providers.includes('?shape a mui:InputShape, sh:NodeShape'));
  assert.ok(providers.includes('?propertyShape sh:path ?declaredPath'));
  assert.ok(providers.includes('(sh:or|sh:and|sh:xone)'));
  assert.ok(!providers.includes('?shape sh:path ?property'));
  assert.ok(providers.includes('FILTER (!BOUND(?facetDirection))'));
  assert.ok(providers.includes('readFacetShaclEvidence'));
  assert.ok(providers.includes('validateClientShaclRows'));
  assert.ok(!providers.includes('evidenceBased'));
  assert.ok(reads.includes('classes.map(value => iriContext.expand(value.trim()))'));
  assert.ok(scope.includes('iriContext.expand((node.getAttribute("iri") ?? "").trim())'));
  assert.ok(perspective.includes('const personalBase = addressGraph.slice(0, graphFragment)'));
  assert.ok(perspective.includes('createFctIriContext(namespaces, {includeActiveProviders:false})'));
  const hook = read('src/canvas/left/personal-facet-providers.tsx');
  assert.ok(hook.includes('facetProviderDiscoveryProperties'));
  assert.ok(!hook.includes('createFctIriContext().equals'));
});

test('Categories and Personal facets use the same Selected, pagination, and result wrappers', () => {
  const categories = read('src/canvas/left/filter-pane.tsx');
  const personal = read('src/canvas/left/personal-widget-cards.tsx');
  for (const component of ['FacetWidgetSelected', 'FacetWidgetPagination', 'FacetWidgetResults']) {
    assert.ok(categories.includes('<' + component));
    assert.ok(personal.includes('<' + component));
  }
  assert.ok(read('src/canvas/left/facet-widget-layout.tsx').includes('rounded border px-2 py-1'));
  const cards = read('src/canvas/left/personal-widget-cards.tsx');
  assert.ok(cards.includes('fctQueryIriContext(serializeFctQuery(queryTree)).expand(widget.uri)'));
  assert.ok(cards.includes('facetDiscovery?.providers?.get(widgetPropertyIri)'));
  assert.ok(cards.includes('facetDiscovery?.participating?.has(widgetPropertyIri)'));
  assert.doesNotMatch(cards, /TemporalFacetContent|NumericFacetContent/);
});

test('Generic provider discovery keeps the manifest-backed numeric SHACL provider without bespoke renderers', () => {
  assert.equal(fs.existsSync(new URL('../graph/numeric/provider.ttl', import.meta.url)), false);
  assert.equal(fs.existsSync(new URL('../src/canvas/left/personal-numeric-facet.tsx', import.meta.url)), false);
  const manifest = JSON.parse(read('graph/manifest.json'));
  assert.ok(manifest['shacl-policies/numeric/provider.ttl']);
  const numeric = read('graph/shacl-policies/numeric/provider.ttl');
  assert.match(numeric, /mui:inputShape/);
  assert.match(numeric, /mui:applicabilityStage "xslt"/);
  assert.match(numeric, /sh:path mui:finiteNumericPopulation/);
  const discovery = read('src/lib/client-facet-providers.ts');
  assert.match(discovery, /\?widget a mui:FacetWidget/);
  assert.match(discovery, /\(mui:accepts\|mui:inputShape\) \?shape/);
  assert.match(discovery, /applicabilityStage === "xslt"/);
  assert.doesNotMatch(discovery, /NumericRangeFacetWidget|DateRangeFacetWidget/);
});

test('FCT query IRI contexts use only built-in and query-declared prefixes', () => {
  const previous = activeFctIriPrefixMap();
  try {
    setFctIriPrefixProviders({ stale: 'https://stale.example/ns#' });
    const context = fctQueryIriContext('<query xmlns:local="https://query.example/ns#">');
    assert.equal(context.expand('local:Thing'), 'https://query.example/ns#Thing');
    assert.equal(context.expand('stale:Thing'), 'stale:Thing');
    assert.equal(context.expand('bookmark:Bookmark'), 'http://www.w3.org/2002/01/bookmark#Bookmark');
  } finally {
    setFctIriPrefixProviders(previous);
  }
});


test('Bookmarks ribbon scope matches the query-local CURIE and the base graph exactly once', () => {
  const base = 'https://example.test/personal';
  const graph = resolveGraph(GRAPH.BOOKMARKS, base);
  const tree = {
    attributes: {
      addr: graph + '@https://example.test/sparql',
      graph,
      'xmlns:b': 'http://www.w3.org/2002/01/bookmark#',
    },
    children: [{ name: 'class', attributes: { iri: 'b:Bookmark' }, children: [] }],
  };
  assert.equal(personalPerspectiveMatchesQuery(PERSONAL_PERSPECTIVE_URI.bookmarks, tree), true);
});
