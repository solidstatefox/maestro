# Writing Maestro XSLT providers

This guide documents the executable provider pipeline in Maestro, not XSLT in the abstract. It is organized around the two UI surfaces where providers run: **Personal facets** and **Perspectives**. It explains the XML contracts, client runtime, discovery/approval path, query cloning/execution bridge, and live-query actions needed to write a provider from scratch.

## 1. The end-to-end pipeline

A provider stylesheet is RDF data stored as a literal in a Turtle file under `graph/`. It is not loaded by the Next.js server as a filesystem template.

1. **Declare the provider in Turtle.** The provider points to an input SHACL shape with `mui:accepts`, and to a widget/template with `mui:widget`. The widget contains the XSLT in `mui:templateContent` (or, for supported resources, `rdf:value`).
2. **Include the RDF file in `graph/manifest.json`.** Map it to the appropriate managed destination. The archive build packages each destination into a deterministic `.tar.gz` beneath `graph/`; the public URLs mirror those archive paths, for example `/graph/shacl/policies.tar.gz` and `/graph/ontology/cache.tar.gz`.
3. **The browser fetches the archives.** `src/lib/client-graph-seed.ts` requests the public `/graph/...` files with `cache: "no-cache"`. The browser HTTP cache revalidates each archive using its SHA-256 ETag, so unchanged archives return `304 Not Modified` without transferring the gzip body. The browser verifies the archive digest, extracts and parses the RDF, then performs the authenticated graph import at login. The Next.js host serves only the build-generated archive bytes; it does not seed user graphs.
4. **Discovery reads provider declarations from the SHACL/policies graph.** It matches the provider's SHACL input shape to the current facet or FCT population, then applies the independent provider-approval gate.
5. **The UI mounts an approved provider.** `MaestroProviderHost` registers a foreground/XState-owned mount and installs `window.MaestroProvider`.
6. **The browser constructs the XML context and runs SaxonJS.** `transformProviderXslt` builds the common `mctx:context`; `transformWithMaestroSaxon` validates and executes the stylesheet in the browser.
7. **The result is mounted as provider HTML.** `mountMaestroProviderHtml` inserts the generated markup and activates provider-authored scripts. The mount's AbortSignal is the lifetime/authority for bridge calls, derived queries, and subscriptions.

The main implementation files are:

- [`src/lib/client-graph-seed.ts`](../src/lib/client-graph-seed.ts) and [`graph/manifest.json`](manifest.json) — graph archive packaging and browser graph import.
- [`src/lib/client-facet-providers.ts`](../src/lib/client-facet-providers.ts) — Personal facet SHACL discovery and approval.
- [`src/lib/personal-sparql-reads.ts`](../src/lib/personal-sparql-reads.ts) — Perspective candidate discovery.
- [`src/lib/maestro-provider-xslt.ts`](../src/lib/maestro-provider-xslt.ts) — common XSLT input envelope.
- [`src/components/ui/maestro-provider-host.tsx`](../src/components/ui/maestro-provider-host.tsx) — provider mount and lifecycle.
- [`src/lib/maestro-browser-xslt.ts`](../src/lib/maestro-browser-xslt.ts) — browser XSLT execution.
- [`src/lib/maestro-provider-dom.ts`](../src/lib/maestro-provider-dom.ts) — browser bridge and HTML mounting.
- [`src/lib/maestro-provider-query-executor.ts`](../src/lib/maestro-provider-query-executor.ts) — FCT and SPARQL execution.
- [`src/lib/fct-query-clone.ts`](../src/lib/fct-query-clone.ts) — detached FCT query snapshots.
- [`src/lib/fct-query.ts`](../src/lib/fct-query.ts) — authoritative live query store and `fctQueryTreeApi`.

## 2. XSLT runtime: browser-side SaxonJS

Maestro uses **SaxonJS 2.7**, Saxonica's browser distribution.

- The unmodified browser runtime is [`public/vendor/saxon-js/SaxonJS2.js`](../public/vendor/saxon-js/SaxonJS2.js).
- [`src/app/layout.tsx`](../src/app/layout.tsx) loads it with Next.js `Script` using `strategy="beforeInteractive"`, before the SPA hydrates.
- [`src/lib/maestro-browser-xslt.ts`](../src/lib/maestro-browser-xslt.ts) is the one application module that calls the SaxonJS API.
- [`scripts/install-saxon-browser.mjs`](../scripts/install-saxon-browser.mjs) installs the official 2.7 browser archive; [`scripts/README-saxon-build.txt`](../scripts/README-saxon-build.txt) explains the browser/Node packaging distinction.

**Provider XSLT runs in the user's browser.** It is not sent to a server-side XSLT endpoint. The FCT/SPARQL requests made by a provider go through Maestro's existing authenticated proxy/execution pipeline; the XSLT transformation itself is client-side.

The runtime validates stylesheet and source XML before execution. Provider stylesheets are bounded in size, external document/resource access and extension functions are prohibited, and imports/includes/packages and other unsafe XSLT instructions are rejected. Dynamic provider stylesheets are compiled from source by SaxonJS. Verified first-party compiled SEFs can use the build-artifact optimization; dynamic provider source continues through the source-XSLT path.

The provider host activates provider-authored scripts directly after the provider has passed discovery and the independent provider-approval gate. There is no separate script-permission lookup or approval round trip. `mountMaestroProviderHtml` replaces parsed script nodes with connected executable script elements. Provider scripts must still use the documented bridge and mount signal; they must not create their own query queue or lifecycle.

## 3. The XML contract: FCT query and FCT results

The provider's data contract is XML. Work with the XML tree, not with an imagined JavaScript object representation of the query.

### FCT query XML

The FCT query namespace used by Maestro is:

```text
http://openlinksw.com/services/facets/1.0
```

The document root is `query`. A typical query contains root execution attributes and FCT nodes such as `text`, `class`, `property`, `property-of`, `value`, and `view`. Maestro assigns stable IDs to query nodes; use those IDs to identify the exact relationship occurrence being transformed. Do not locate a node only by predicate IRI when the same predicate can occur more than once in a path.

A simplified example:

```xml
<query xmlns="http://openlinksw.com/services/facets/1.0"
       version="0.8" addr="https://example.org/sparql">
  <class id="a1" iri="https://example.org/Person"/>
  <property id="b2" iri="http://xmlns.com/foaf/0.1/name">
    <value id="c3" datatype="string">Ada</value>
  </property>
  <view id="d4" type="list" limit="30" offset="0"/>
</query>
```

The query's `property` and `property-of` elements express forward/reverse paths. A `value` preserves RDF term identity through attributes such as `datatype`, `xml:lang`, and `op`. Preserve those distinctions when building filters or action bindings.

### FCT results XML

FCT responses contain a `result` element, with `row` children and `column` values. The `result/@type` and `result/@columns` describe the projection. Columns carry attributes such as `var`, `datatype`, `xml:lang`, `label`, and other projection metadata.

The common list/facet shape looks like:

```xml
<response xmlns="http://openlinksw.com/services/facets/1.0">
  <result type="list-count" columns="c1 ct c2">
    <row>
      <column var="c1" datatype="uri">https://example.org/alice</column>
      <column var="ct" datatype="integer">12</column>
      <column var="c2">Ada Lovelace</column>
    </row>
  </result>
</response>
```

In the common facet/list-count projection:

- `c1` is the RDF term being listed.
- `ct` is the server-computed membership count when that projection supplies one.
- `c2` is commonly a projected display label, but inspect its `var` and datatype rather than assuming every second column is a label.
- A URI, literal, and language-tagged literal are different RDF terms even when their lexical strings look alike.

The canonical parser is [`src/canvas/utils/fct-response.ts`](../src/canvas/utils/fct-response.ts). It reads XML by local element names, normalizes RDF terms, and exposes the parsed `FctResult` convenience model to React. Provider stylesheets should consume the XML response, not depend on that TypeScript model.

### The standard `mctx:context` envelope

The context namespace is the literal namespace declared by Maestro:

```text
gttp://ggg.maestro.ui/context
```

Every normal View/Analyze provider receives `mctx:context`. Its main children are:

| Element | Meaning |
| --- | --- |
| `mctx:query` | Detached **data-plane FCT query XML**. This is the normal query tree to inspect or clone. |
| `mctx:query-text` | The serialized detached query as text. |
| `mctx:query-specification` | Exact authoring query XML when the provider is not using the Record DESCRIBE path. |
| `mctx:results` | Optional supplied result XML. Present when the host is given `resultXml`. |
| `mctx:describe` | Optional Record DESCRIBE XML. Present for Record providers. |
| `mctx:component` | Provider component identity in its `uri` attribute. |
| `mctx:metadata` | Host metadata as `mctx:entry name="..."` elements. |
| `mctx:facet-values` | Host-published facet value snapshots, grouped by key. |
| `mctx:transported-facets` | Scope-qualified transported-facet descriptors, including their relationship hops. |
| `mctx:datatype-evidence` | Predicate datatype evidence gathered by the host. |

Important distinction: `mctx:query` is a detached data-plane snapshot, not a byte-for-byte copy of the full authoring tree. The data snapshot removes viewer-only `<a>` transported-facet references, `<axis>` declarations, grouping markers, and other authoring/presentation-only attributes. That prevents a provider's derived data query from accidentally changing the population. Use `mctx:query-specification` when you explicitly need the exact authoring XML and it is present.

The context builder is [`createProviderXsltContext`](../src/lib/maestro-provider-xslt.ts). It imports the query and optional results as XML nodes; it does not flatten them into ad-hoc JavaScript objects.

## 4. Personal facets

Personal facet providers render inside the left-pane Personal facet cards. They are discovered against the configured facet properties.

### SHACL declaration and discovery

The generic Personal facet discovery query in [`client-facet-providers.ts`](../src/lib/client-facet-providers.ts) looks for:

- a resource typed `mui:Provider`;
- `mui:icon`, `mui:accepts`, and `mui:widget`;
- a widget typed `mui:FacetWidget` with `mui:templateContent`;
- an accepted resource typed both `mui:InputShape` and the SHACL Core class `sh:NodeShape`;
- a SHACL path matching one of the current Personal facet properties.

The accepted input is a SHACL Core `sh:NodeShape` referenced by `mui:accepts`. Its property shapes are found through `sh:property` and the supported `sh:or`, `sh:and`, or `sh:xone` alternatives. For Categories, the shape path is `rdf:type` and its accepted class evidence is `rdfs:Class`. For ordinary Personal facets, the shape uses the shared `mui:facetValue` path and declares accepted RDF datatypes with `sh:datatype` (including datatype alternatives); FCT extrinsic datatype evidence for each exact population occurrence is matched against those declarations. The provider's `mui:accepts` link is the discovery entry point. Nested value shapes such as `sh:node`, `sh:not`, and `sh:qualifiedValueShape` are not mistaken for the facet's own property path. It then calls the normal policy-approval reader. A matching accepted shape makes a provider a candidate; it does **not** approve the provider.

Categories discovery starts from `mui:accepts`: each Sunburst provider points to an input `sh:NodeShape`, and Maestro matches its `rdf:type` property shape against the Categories evidence `rdfs:Class` using `sh:class rdfs:Class`. `mui:requestsClassTree` remains a presentation request consumed after the provider is discovered; it is not a discovery condition. A provider can declare multiple SHACL alternatives with `sh:or`.

### Personal facet provider input and host

The provider host supplies:

- the current detached FCT query under `mctx:query`;
- the current facet's FCT result rows under `mctx:results`;
- provider metadata such as the facet property IRI and exact query-node ID;
- a mount-scoped `window.MaestroProvider` bridge.

For the Tag Cloud, [`personal-tag-cloud.tsx`](../src/canvas/left/personal-tag-cloud.tsx) is now a thin adapter: it carries the existing parsed FCT facet columns back into an FCT response XML envelope and mounts `MaestroProviderHost`. It no longer builds the co-occurrence query, chooses labels, computes selection/visibility/weights, runs SaxonJS itself, or handles tag clicks. Those provider rules are in [`graph/tag-cloud/provider.ttl`](tag-cloud/provider.ttl).

### Tag Cloud: the full XSLT flow

The Tag Cloud demonstrates the intended division of work:

1. The stylesheet reads the FCT query and FCT result rows from `mctx:context`.
2. It derives selected RDF values from the exact property node ID supplied in metadata.
3. It renders the initial values, retaining selected values even when they are absent from the current result page.
4. The stylesheet serializes the detached data-plane query and current FCT results into hidden transport fields. The script does not parse, clone, or serialize FCT XML.
5. When selected values exist, the script passes the query XML inside a small wrapper to `MaestroProvider.transformXml`. The `/tag-cloud-query` template clones and rewrites the query in XSLT, removing the original view and adding the co-occurrence projection. Untouched query constraints are copied through.
6. The script sends the XSLT-produced FCT query to `MaestroProvider.executeQuery({kind:"fct", queryXml, requireComplete:true}, signal)`. This is the only data operation performed outside XSLT; execution remains owned by Maestro's existing query service.
7. The script passes the original query, original results, and derived results as opaque XML to the stylesheet. XSLT deduplicates RDF terms, preserves term identity, calculates weights, chooses labels, and renders the final buttons.
8. JavaScript is retained only for the provider mount lifecycle (cancellation, readiness/error notification), the required derived-query service call, and mounting the returned HTML. It does not inspect or transform FCT XML. Each button carries a `mui:action` declaration, dispatched by the generic provider host to the live FCT query store.

This is the target porting pattern: the adapter transports query/result XML and mounts the provider; the stylesheet owns query projection, result transformation, and presentation; the shared host supplies lifecycle, execution, and action dispatch.

## 5. Perspectives

Perspectives are discovered from the same SHACL/policies graph, but use the `mui:PerspectiveWidget` class and the active FCT population rather than matching only a Personal facet property.

### Candidate discovery and applicability

[buildViewDiscoverySparql](../src/lib/personal-sparql-reads.ts) reads declarations that connect:

- `mui:Provider`;
- `mui:widget` to a `mui:PerspectiveWidget`;
- `mui:accepts` to an input shape;
- the widget's XSLT from `rdf:value` or `mui:templateContent`.

The query also retrieves optional `sh:class`, `sh:targetClass`, `sh:or` runtime predicates, endpoint discovery recipes, query/result/palette stylesheets, and workspace layout metadata.

[discoverViews](../src/lib/personal-sparql-reads.ts) then applies the runtime eligibility rules:

1. It compares declared SHACL classes to the actual classes in the active FCT population (including the supported contextual query cases).
2. It reads provider approvals separately. A SHACL shape is not an approval record.
3. When a provider declares a query stylesheet, result stylesheet, and runtime predicate, it runs the generic SHACL population probe before making the provider available (unless its declared empty-state policy permits an empty match).
4. It rejects conflicting or malformed provider/template definitions rather than choosing an arbitrary stylesheet.

A Perspective's input shape can use `sh:class` or `sh:targetClass` for class applicability. Use SHACL property paths and `sh:or` when the provider's applicability depends on a structural alternative. Do not hard-code a provider's RDF predicate into Maestro TypeScript; declare the input shape.

### Perspective runtime

The Perspective panel mounts [`MaestroProviderHost`](../src/components/ui/maestro-provider-host.tsx). The host:

- registers the provider URI and component URI against the active foreground/XState signal;
- creates the common `mctx:context` from the live FCT query and any supplied results/describe XML;
- loads predicate datatype evidence;
- runs the discovered stylesheet in browser SaxonJS;
- mounts the resulting HTML and keeps the invoked operation alive for the mounted provider's scripts/subscriptions;
- unregisters the mount and aborts outstanding work when the foreground owner changes or the component unmounts.

Provider scripts should obtain their signal with `window.MaestroProvider.getMountSignal(componentUrn)`. Use that signal for every bridge call. Do not create a second owner, watchdog, query queue, or retry loop.

## 6. The `window.MaestroProvider` bridge

The bridge is installed by [`maestro-provider-dom.ts`](../src/lib/maestro-provider-dom.ts). It is a client-side capability boundary. Its operations require the current mount's AbortSignal wherever noted.

### Clone the live FCT query

```js
const api = window.MaestroProvider;
const signal = api.getMountSignal(componentUrn);
signal.throwIfAborted();

const dataQueryXml = api.cloneQuery(queryXml, signal, "data");
const exactQueryXml = api.cloneQuery(queryXml, signal, "exact");
```

- `cloneQuery(xml, signal, "data")` returns a detached data-plane query for derived reads. It removes viewer-only `<a>` and `<axis>` nodes, grouping markers, and other data-irrelevant presentation state.
- `cloneQuery(xml, signal, "exact")` returns an exact detached authoring snapshot, preserving authoring structure.
- The default plane is `"data"`.
- The source live query is never mutated by cloning. The provider owns the returned XML string and may transform it.

The underlying implementation is `snapshotFctQueryXml` in [`fct-query-clone.ts`](../src/lib/fct-query-clone.ts).

### Execute an FCT query

```js
const responseXml = await api.executeQuery({
  kind: "fct",
  queryXml: derivedFctQueryXml,
  requireComplete: true
}, signal);
```

The FCT path uses the existing `/proxy/api/fct` request pipeline, request scope headers, caching/cancellation behavior, and FCT response XML. `requireComplete: true` rejects incomplete/Anytime responses instead of letting a provider silently treat partial rows as complete.

### Execute provider-generated SPARQL

If a provider needs a query that is not naturally represented as an FCT query, generate SPARQL in the stylesheet and execute it through the same bridge:

```js
const resultsXml = await api.executeQuery({
  kind: "sparql",
  addr: "https://example.org/sparql",
  sparql: `SELECT ?resource ?label WHERE {
    ?resource <http://www.w3.org/2000/01/rdf-schema#label> ?label
  } LIMIT 100`
}, signal);
```

The SPARQL path uses the existing `/proxy/api/sparql` pipeline and converts W3C SPARQL Results bindings to XML before returning them to the provider. The endpoint address must be an explicit, valid address from the provider's context/configuration; do not invent a fallback endpoint or bypass the proxy.

### Other useful bridge methods

| Method | Purpose |
| --- | --- |
| `transformXml(stylesheet, xml, signal)` | Run another XSLT transformation in the browser using the same SaxonJS runtime. |
| `compileQuery(queryXml, shapeUri, stylesheet, signal)` | Run the SHACL-backed provider query compiler. It returns a validated SPARQL query request and structured prefix/WHERE/target information; it is not a general-purpose FCT-to-SPARQL shortcut. |
| `getFacetValues(signal)` / `subscribeFacetValues(listener, signal)` | Read or subscribe to host-published facet values. |
| `projectValues(queryXml, resources, projections, mountSignal, requestSignal?)` | Execute the shared FCT merge-values projection for RDF resources and property paths. |
| `projectPage(xml, resources, columns, signal, ...)` | Use the shared page projection implementation. |
| `executeEvidenceQuery(query, signal)` | Run the request-scoped SPARQL evidence path when complete evidence/byte limits/timeout controls are required. |
| `getWorkspaceContext(signal)` | Read the authoring query XML and scope for a provider that has registered workspace furniture. |

All requests remain owned by the active provider mount. Check `signal.aborted` or call `signal.throwIfAborted()` before/after asynchronous work.

## 7. `mui:action`: update the live query from XSLT

`mui:action` is an RDF annotation property defined in [`graph/maestro-ui-ontology.ttl`](maestro-ui-ontology.ttl). It declares a constrained live-query operation on an XSLT-produced control. The provider does not evaluate arbitrary JavaScript from the attribute.

The generic provider HTML mount installs a delegated click handler. [`src/lib/maestro-query-action.ts`](../src/lib/maestro-query-action.ts) accepts only a direct call to an allowlisted `fctQueryTreeApi` method with literal arguments or approved `event.currentTarget.dataset.*` bindings. It does not use `eval`, `Function`, or arbitrary expression evaluation.

**The first argument must be `undefined`.** The FCT query-tree API has two modes:

- With an explicit tree as the first argument, an operation edits an isolated copy and returns the new tree.
- With `undefined` as the first argument, it operates on the authoritative live query store and returns the updated snapshot.

That is how an XSLT action changes the live query and lets the normal query-store notification/execution lifecycle take over.

### Tag Cloud action example

The Tag Cloud stylesheet emits buttons with RDF term metadata in data attributes:

```xml
<button
  data-property="https://example.org/tag"
  data-node-id="b2"
  data-json-term='{"text":"https://example.org/value","datatype":"uri"}'
  data-checked="true"
  mui:action="fctQueryTreeApi.setPropertyValue(undefined,null,event.currentTarget.dataset.property,event.currentTarget.dataset.jsonTerm,event.currentTarget.dataset.checked,event.currentTarget.dataset.nodeId)">
  Example tag
</button>
```

The action means:

```js
fctQueryTreeApi.setPropertyValue(
  undefined,                          // live query, not an isolated clone
  null,                               // parent scope; nodeId identifies the exact node
  event.currentTarget.dataset.property,
  event.currentTarget.dataset.jsonTerm,
  event.currentTarget.dataset.checked,
  event.currentTarget.dataset.nodeId
);
```

The `data-json-term` binding must be a JSON object with a `text` string and optional `datatype` and `lang` strings. The `data-checked` binding must be the literal string `"true"` or `"false"`; the dispatcher converts it to a boolean. HTML `data-json-term` is available as `dataset.jsonTerm`, and `data-node-id` as `dataset.nodeId`.

The method is allowlisted in the action interpreter. Other supported methods include `setPropertyValues`, `setRoleValue`, `setNodeAttribute`, `setNodeText`, `setValue`, `insertNode`, `replaceNode`, `removeNode`, `addProperty`, `removeProperty`, `addClass`, `removeClass`, `setRoleFilter`, `setResultsPage`, `setSearchText`, `setView`, and the other methods listed in `ALLOWED_ACTIONS` in `src/lib/maestro-query-action.ts`.

Use the exact query-node ID, not a global IRI lookup, when a facet is bound to a particular relationship occurrence. Preserve RDF term metadata in the JSON binding. A click action is a live-query update, not a provider-local checkbox state change.

## 8. Hello World: the smallest Perspective provider

This is the basic structure for a new Perspective. Replace the example IRIs with the provider's own stable identifiers and class.

```turtle
@prefix mui: <gttp://ggg.maestro.ecosys/ns/ui#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .

<gttp://example.org/maestro/provider/hello>
  a mui:Provider ;
  rdfs:label "Hello World"@en ;
  mui:icon "sparkles" ;
  mui:accepts <gttp://example.org/maestro/provider/hello-input> ;
  mui:widget <gttp://example.org/maestro/widget/hello> .

<gttp://example.org/maestro/provider/hello-input>
  a mui:InputShape, sh:NodeShape ;
  sh:targetClass <https://example.org/Person> .

<gttp://example.org/maestro/widget/hello>
  a mui:PerspectiveWidget ;
  rdfs:label "Hello World perspective"@en ;
  mui:templateContent """<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="3.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:mctx="gttp://ggg.maestro.ui/context"
  xmlns:fct="http://openlinksw.com/services/facets/1.0">
  <xsl:output method="html" omit-xml-declaration="yes"/>
  <xsl:template match="/mctx:context">
    <section class="flex flex-col gap-2 p-3">
      <h2 class="text-lg font-semibold">Hello from XSLT</h2>
      <p class="text-sm text-muted-foreground">
        FCT query root:
        <xsl:value-of select="local-name(mctx:query/fct:query)"/>
      </p>
      <p class="text-xs">
        Query text length:
        <xsl:value-of select="string-length(mctx:query-text)"/>
      </p>
    </section>
  </xsl:template>
</xsl:stylesheet>""" .
```

Then:

1. Add `hello/provider.ttl` to `graph/manifest.json` with destination `"shacl-policies"`.
2. Run the repository's normal graph archive build so the generated `/graph/...` gzip includes it.
3. Import the updated graph seed to the user's graph using the normal browser graph-seed flow.
4. Ensure the provider is approved in the policy-approval graph.
5. Run a query whose actual population contains `https://example.org/Person`; discovery will not offer the Perspective merely because its Turtle file exists.

### Hello World Personal facet variant

For a Personal facet provider, type it as `mui:FacetProvider`; its `rdfs:subClassOf mui:Provider` declaration supplies the superclass relationship. Make the widget `a mui:FacetWidget`, and define the input shape with a SHACL path:

```turtle
<gttp://example.org/maestro/provider/hello-facet>
  a mui:FacetProvider ;
  rdfs:label "Hello facet"@en ;
  mui:icon "tags" ;
  mui:accepts <gttp://example.org/maestro/provider/hello-facet-input> ;
  mui:widget <gttp://example.org/maestro/widget/hello-facet> .

<gttp://example.org/maestro/provider/hello-facet-input>
  a mui:InputShape, sh:NodeShape ;
  sh:property [ sh:path <https://example.org/tag> ] .

<gttp://example.org/maestro/widget/hello-facet>
  a mui:FacetWidget ;
  mui:templateContent """<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="3.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:mctx="gttp://ggg.maestro.ui/context">
  <xsl:output method="html" omit-xml-declaration="yes"/>
  <xsl:template match="/mctx:context">
    <p class="text-sm">Hello from a Personal facet provider.</p>
  </xsl:template>
</xsl:stylesheet>""" .
```

The shape path must match a configured Personal facet property, and the provider must independently pass approval.

## 9. XSLT/XPath learning references

Maestro provider stylesheets use ordinary standards-based XSLT and XPath. Read these when you need language-level details:

- [W3C XSLT 3.0 Recommendation](https://www.w3.org/TR/xslt-30/) — templates, modes, functions, maps, grouping, serialization, and stylesheet structure.
- [W3C XPath 3.1 Recommendation](https://www.w3.org/TR/xpath-31/) — path expressions, predicates, sequences, maps, arrays, and function calls.
- [W3C SHACL Recommendation](https://www.w3.org/TR/shacl/) — `sh:NodeShape`, `sh:PropertyShape`, `sh:class`, `sh:targetClass`, `sh:property`, `sh:path`, and `sh:or`.
- [Saxonica SaxonJS documentation](https://www.saxonica.com/saxonjs/documentation/index.html) — browser SaxonJS API and supported XSLT/XPath behavior.
- [Saxonica SaxonJS downloads and licensing](https://www.saxonica.com/html/download/javascript.html) — browser runtime distribution and license.

For Maestro-specific behavior, use the source references in this document as the contract. In particular, do not assume that server-side SaxonJS, native browser `XSLTProcessor`, arbitrary JavaScript evaluation, or an undocumented FCT action vocabulary is available.
