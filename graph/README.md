# XSLT patterns in `/graph`

This document records the XSLT implementation patterns found in the repository's `/graph` tree at the time of this commit. The inventory includes standalone `.xsl` files and XSLT embedded in Turtle literals. It describes observed conventions, not a requirement that every stylesheet use every pattern.

## Scope and storage conventions

XSLT is stored in two forms:

- **Standalone stylesheets**: `.xsl` files, principally under `graph/map/` and `graph/eu-data/`. These are independently addressable and can be referenced by other graph resources.
- **RDF-embedded stylesheets**: Turtle resources whose `rdf:value`, `mui:templateContent`, or equivalent literal contains an `xsl:stylesheet`. Provider definitions commonly keep provider metadata, SHACL input shapes, widget metadata, and executable stylesheet together in one `provider.ttl`.

Embedded stylesheets are not all the same kind of program. Some transform XML into presentation markup; others compile or project FCT queries, convert SPARQL XML, transform JSON XML, or generate validation/projection data for a host renderer.

## Main patterns

### 1. Match the input document root and use explicit namespaces

The common entry point is a template matching the document root or a named root element, for example:

- `match="/"`
- `match="/m:context"`
- `match="/mctx:context"`
- `match="/results"`
- `match="/facet"`
- `match="/s:sparql"`

Prefixes are declared on the stylesheet for the input vocabularies and output context. Common families include:

- `xsl`: XSLT instructions.
- `fct`: OpenLink FCT query vocabulary.
- `m`, `mctx`: Maestro provider/query context XML.
- `s`: SPARQL Results XML.
- `j`: JSON represented as XML.
- `xs`: XML Schema datatypes and casts.
- Provider-local prefixes such as `fmt`, `f`, `p`, and `mui`: helper functions and provider vocabulary.

Use the namespace URI, not the prefix spelling, to identify a vocabulary. Prefix names vary between stylesheets.

### 2. Match XSLT version and output method to the job

The graph contains XSLT 1.0, 2.0, and 3.0 stylesheets.

- XSLT 1.0 appears in compatibility-oriented transformations, including map coordinate/palette utilities and some EU-data transformations.
- XSLT 2.0 is used where sequences, typed functions, and richer XPath expressions are useful.
- XSLT 3.0 appears in newer provider transformations, including query-context and analysis providers. It uses constructs such as typed `xsl:function`, `xsl:sequence`, quantified expressions, `if/then/else`, sequence constructors, and `xsl:mode`.

Output declarations are explicit where serialization matters. XML output is common for intermediate query/projection documents; HTML output is used for browser presentation; text output is appropriate for serialized query text or other textual products. Do not assume that every XSLT result is a DOM fragment.

### 3. Treat XSLT as a query/projection compiler as well as a renderer

Several stylesheets transform FCT query XML rather than render a visual component.

The recurring query-rewrite pattern is:

1. Match the provider context.
2. Select the FCT query subtree.
3. Apply templates in a named mode.
4. Override only the nodes or attributes that need changing.
5. Copy the remaining query structure and attributes through unchanged.

The Sankey and predicate-cluster providers demonstrate this with a query mode that rewrites an FCT `fct:view` to a `list-values` projection while preserving the rest of the query. Similar provider analyses derive axes from the live query's immediate `fct:property` / `fct:property-of` children. This keeps the query structure authoritative and avoids rebuilding unrelated query state.

Use `xsl:copy`, `xsl:copy-of`, and `xsl:apply-templates` deliberately:

- `copy` plus explicit attribute construction is useful when changing a small part of an element.
- `copy-of` preserves a subtree when no rewrite is needed.
- `apply-templates` with a dedicated mode isolates a transformation from the default presentation templates.

### 4. Convert SPARQL Results XML into provider data

The map coordinate transformation and related utilities consume the SPARQL Results XML namespace. They match the SPARQL document/result/binding structure and emit a smaller provider-oriented XML representation.

This is a useful boundary pattern: keep endpoint response parsing in XSLT when the transformation is deterministic and XML-shaped, then pass the compact projection to the renderer. Handle URI, blank-node, and literal bindings explicitly; do not assume every binding has a `uri` child or that every value is a plain string.

### 5. Transform JSON-as-XML with recursive templates

The services transformations use an XML representation of JSON and dispatch on JSON node kinds (map, array, string, number, boolean, and null). Recursive template application converts nested values while retaining their type distinctions.

The general pattern is:

- Match each JSON node kind explicitly.
- Iterate map entries and array members.
- Preserve scalar type information rather than flattening all values to strings.
- Use a small typed helper function where a repeated extraction rule is needed.

This is distinct from parsing raw JSON text: the stylesheet receives JSON already represented as XML.

### 6. Put domain formatting in named templates and typed functions

The EU-data Record and provider stylesheets contain substantial domain presentation logic. Their reusable patterns include:

- Named templates for record sections and repeated structures (projects, organisations, people, grants, results, roles, datasets, distributions, services, catalogues, and related values).
- Functions for month labels, property labels, linked labels, money pairs, value extraction, URI detection, display labels, and other normalization.
- Small helper templates for repeated markup such as property rows, grouped details, status graphics, inline identifiers, and monetary displays.
- Conditional rendering for optional, missing, multi-valued, and differently typed data.
- Separate record-specific templates selected by record kind, rather than one giant conditional block.

DBpedia policy/record stylesheets use a similar function-and-template approach for extracting values, linked values, first values, display labels, URI checks, and single-title selection. Keep domain rules in named functions/templates when they are deterministic transformations of the supplied XML; keep repeated markup in named templates rather than duplicating it.

### 7. Use XPath sequences, grouping, and typed validation for analysis

Newer analysis providers use XPath 2.0/3.0 features to derive analysis data from the live FCT context.

Observed patterns include:

- `xsl:function` helpers returning typed values or sequences.
- `xsl:for-each-group` to deduplicate axes by stable identity.
- Sequence expressions and quantified expressions such as `every ... satisfies ...`.
- Explicit type checks and casts (for example, validating numeric lexical forms before casting).
- Guards for missing, multi-valued, URI, blank-node, and non-finite values.
- Constructing a validation/projection document separately from the visual result.

The Spider provider is a representative example: it derives axes from breadcrumbs, resolves row values by node identity or property/direction, validates exactly-one finite numeric cells, and only then emits radar data. This is safer than silently coercing invalid or absent values to zero.

### 8. Use XSLT to own presentation structure and data attributes

Provider presentation stylesheets emit semantic HTML/XML structure, labels, status text, empty/error states, and stable `data-*` hooks. Examples include Tag Cloud, Sunburst, Map, and the provider workspace shells.

Common techniques:

- Build markup with literal result elements.
- Use `xsl:attribute` or attribute value templates for dynamic values.
- Escape dynamic text by emitting text nodes, not by concatenating raw markup strings.
- Use `xsl:choose` for explicit state branches (loading, empty, error, selected, or populated).
- Keep stable element hooks in `data-*` attributes when a browser-side provider script must locate controls or mount points.
- Keep accessibility attributes and status/error roles in the emitted markup, not only in the script that later enhances it.

The Tag Cloud and Sunburst stylesheets are mostly declarative XSLT renderers: they calculate visibility/weight/labels and emit their visual structure without embedding a provider-specific browser script.

### 9. Browser-enhanced providers use the mounted MaestroProvider bridge

A smaller group of stylesheets emits a `script` element for behavior that requires browser APIs or asynchronous host capabilities. The Map provider is the fullest example; Tensor and Graph Manager use a smaller workspace-mount pattern.

The observed lifecycle pattern is:

1. Locate the provider root from `document.currentScript` and a stable root `data-*` marker.
2. Read the component/provider identity from emitted attributes or hidden provider fields.
3. Obtain `window.MaestroProvider`.
4. Call `getMountSignal(componentUrn)` and stop if the mount is missing or aborted.
5. Use the bridge for supported host operations (for example, facet-value snapshots/subscriptions, query projections, XSLT transforms, page projections, or workspace-library mounting).
6. Attach DOM listeners to provider-owned controls.
7. Check the mount signal before and after asynchronous work; abort or ignore stale work when the mount is superseded.
8. Keep all DOM lookups scoped to the provider root, not the whole document.

The bridge is a host capability boundary. Use the APIs actually exposed by `src/lib/maestro-provider-dom.ts`; do not invent bridge methods or assume that arbitrary browser code has authority to mutate the active query.

#### Facet decorations are not the same as FCT query actions

The Map stylesheet calls `api.decorateFacets(..., callback)` and handles the returned action/key callback in its own provider script. That is an XSLT-provider-to-host decoration callback. It is not evidence of a generic FCT Actions vocabulary or proof that XSLT can directly mutate the live FCT query.

Likewise, DOM `addEventListener` handlers in a provider script are browser-side event handling. Do not describe either mechanism as an FCT action unless the actual FCT action contract is used.

### 10. Separate provider input, transformation, and execution responsibilities

The provider definitions commonly combine:

- SHACL input shapes describing the required context.
- Provider/widget metadata and labels.
- Stylesheet resources or stylesheet literals.
- Optional query/result/palette templates or validation shapes.

The stylesheet should operate on the context it is given and produce a clear output contract. Where a provider needs an additional query, projection, or asynchronous service, use the existing provider host/bridge contract and keep the request scoped to the active mount. Avoid embedding endpoint credentials or bypassing the established FCT execution path.

## Inventory of XSLT-bearing files

### Standalone stylesheets

- `graph/eu-data/perspective.xsl` — EU-data result/perspective presentation.
- `graph/eu-data/project-results-query.xsl` — FCT query projection/rewrite.
- `graph/eu-data/record.xsl` — EU-data Record presentation and domain formatting.
- `graph/map/coordinates.xsl` — SPARQL Results XML to coordinate projection.
- `graph/map/geographic-query.xsl` — geographic query construction/projection.
- `graph/map/palette.xsl` — palette/color transformation.
- `graph/map/perspective-ui.xsl` — Map provider UI and browser-enhanced runtime.

### Turtle files containing embedded XSLT

- `graph/dbpedia/maestro-dbpedia-policies.ttl` — DBpedia policy/record transformations and shared extraction/display helpers.
- `graph/eu-data/provider.ttl` — EU-data provider transformations and Record-related formatting.
- `graph/function-analysis/provider.ttl` — function-analysis query/context projection.
- `graph/graph-manager/provider.ttl` — Graph Manager provider workspace mounting.
- `graph/kanban/provider.ttl` — Kanban result-to-board projection.
- `graph/maestro-analyze.ttl` — Analyze provider query/context transformations.
- `graph/maestro-entrypoint-view.ttl` — entrypoint/view result transformation.
- `graph/maestro-personal-perspectives.ttl` — personal perspective result transformations.
- `graph/maestro-services.ttl` — JSON-as-XML service response transformations.
- `graph/maestro-shacl-policies.ttl` — SHACL policy/value projection helpers.
- `graph/map/provider.ttl` — Map provider metadata and embedded map transformations.
- `graph/predicate-clusters/provider.ttl` — FCT query rewrite for predicate-cluster analysis.
- `graph/sankey-d3/provider.ttl` — FCT query rewrite for Sankey/D3 analysis.
- `graph/sankey/provider.ttl` — FCT query rewrite for Sankey analysis.
- `graph/spider/provider.ttl` — axis derivation, typed numeric validation, and radar-data projection.
- `graph/sunburst/provider.ttl` — facet weighting, label selection, and Sunburst presentation.
- `graph/sunburst-chartkit/provider.ttl` — alternate Sunburst renderer using the same facet data/weighting pattern.
- `graph/tag-cloud/provider.ttl` — selected/visible tag calculation and Tag Cloud presentation.
- `graph/tensor/provider.ttl` — Tensor provider workspace mounting.

Other Turtle resources in `/graph` describe vocabularies, shapes, policies, data, or provider metadata without an embedded `xsl:stylesheet` in the inspected source. Their absence from this list does not mean they are unrelated to XSLT-driven workflows; it means they do not themselves contain an XSLT stylesheet.

## Practical guidance when adding or changing a stylesheet

1. First identify the input XML contract and its namespace URIs. Do not infer element names from local-name alone unless the input is intentionally namespace-agnostic.
2. Choose the XSLT version and output method based on the actual XPath/XSLT features and consumer.
3. Keep query rewrites in a dedicated mode and preserve untouched FCT nodes/attributes.
4. Keep XML-to-XML projection separate from HTML presentation where those are distinct responsibilities.
5. Use typed functions and explicit validation for RDF terms and numeric data; preserve URI/literal/blank-node and datatype/language distinctions.
6. Put repeated domain formatting in named templates/functions.
7. For browser-enhanced providers, scope DOM access and event listeners to the mounted provider root and honor the mount abort signal around asynchronous work.
8. Call only documented `MaestroProvider` bridge methods. A callback or DOM event is not automatically an FCT action.
9. Keep provider input shapes, stylesheet output contracts, and host integration aligned. Document any required output elements or `data-*` hooks next to the provider.
10. Do not treat a successful XSLT transform as proof that a generated interaction is wired to the live query; trace the complete event-to-query execution path separately.
