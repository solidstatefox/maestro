# Graph Server Brand Identification and Introspection Reference

**Status:** Research reference for Maestro Graph Server Profiling  
**Last researched:** 2026-12-17

## 1. Purpose and governing rules

This document inventories graph-server products and documented ways to establish product identity, version/build, protocol behavior, and selected capabilities. It is an evidence catalog, not a list of guessed endpoint paths.

A probe that is absent, blocked, unauthorized, times out, or returns an unrecognized payload yields **unknown/inconclusive**, not an unsupported capability.

### Evidence levels

- **Authoritative identity:** documented vendor-specific response that names the product and/or version, structurally validated.
- **Strong product evidence:** documented product-specific administrative API or protocol response.
- **Suggestive only:** namespace families, URL shapes, MIME types, cookies, HTML branding, HTTP headers, or error text.
- **No identity evidence:** generic SPARQL success, SRX, SPARQL Results JSON, RDF serializations, or HTTP 200 alone.

Never identify a server from Cloudflare/nginx headers, Azure affinity cookies, a path such as /sparql, or SRX output. A reverse proxy can conceal the engine.

## 2. Universal probes (not vendor identification)

1. Record the configured query endpoint and any explicitly configured service-description URL. Do not invent sibling paths.
2. Perform bounded OPTIONS/HEAD checks where appropriate. Record Allow, redirects, authentication challenges and content types; these are transport clues only.
3. Run a minimal read-only SPARQL query. Negotiate application/sparql-results+json and application/sparql-results+xml separately, validating the body against the negotiated format. HTTP 200 with a text/HTML error is not query success.
4. Request a SPARQL Service Description only where the service exposes or documents one. W3C Service Description can describe languages, entailment regimes, result formats and datasets, but it is not a vendor/version identification protocol.
5. Run documented vendor probes through a bounded, read-only bootstrap transport. Persist request, response status, content type, digest, parser version and timestamp.

## 3. Known products and introspection

### 3.1 Ontotext GraphDB

**Documented identity probe:** run the following against the configured SPARQL endpoint and request RDF (for example Turtle):

    DESCRIBE <http://www.ontotext.com/SYSINFO>
    FROM <http://www.ontotext.com/SYSINFO>

Parse the Ontotext vocabulary, especially:

- http://www.ontotext.com/SI_has_Revision — version/build string (example: 11.5.2+sha.8d4951b7).
- http://www.ontotext.com/SI_fingerprint — GraphDB fingerprint and plugin/feature indicators.
- Other SI_* predicates — storage, commits, triple counts and server state.

The Workbench version display and graphdb -v startup command are documented alternatives, but require UI or host access.

**Capability use:** parse fingerprint/plugin indicators as installation-specific evidence. Do not infer features from product/version alone. A zero indicator such as rdfrank=0 is evidence that the feature is not enabled in that installation.

**Evidence strength:** authoritative when the expected SYSINFO vocabulary and recognizable values are returned and parsed. RDF4J namespaces alone do not prove GraphDB.

**Verified Maestro fixture:** UK Parliament https://api.parliament.uk/sparql returned GraphDB SYSINFO with revision 11.5.2+sha.8d4951b7 and fingerprint containing [rdfrank=0] on 2026-12-12. This positively identifies it as GraphDB 11.5.2, not Virtuoso.

### 3.2 OpenLink Virtuoso

**Documented introspection:**

- SQL-level sys_stat('st_dbms_name') and sys_stat('st_dbms_ver') return server name and version.
- sys_stat also documents build/platform and operational statistics.
- SQL access may not be exposed to a public SPARQL-only endpoint. Do not assume remote SPARQL clients can call SQL procedures.
- BIF introspection is documented through bif_list_names() and bif_metadata(name, name_is_raw). These expose function names, aliases, argument counts, aggregate status, vector implementation and SPARQL optimizer implementation.
- Correct public BIF namespace: PREFIX bif: <http://www.openlinksw.com/schemas/bif#>. Do not use the historical/incorrect <bif:> namespace.

**Version limitation:** sys_stat is authoritative when callable through an authorized SQL/admin channel. If no documented remote identity surface is available, retain brand/version as unknown until corroborated.

**Capability use:** verify each function independently. In particular, test bif:contains, bif:vector, bif:search_excerpt and <LONG::IRI_RANK> separately. IRI_RANK is not guaranteed merely by Virtuoso product identity.

### 3.3 Eclipse RDF4J Server / Sesame lineage

RDF4J documents a server protocol information resource conventionally exposed as /protocol. Its ProtocolController returns the protocol version as plain text. Repository-management resources can expose repository identifiers/configuration where authorized.

**Important:** the protocol version establishes RDF4J protocol behavior, not necessarily the exact server product or version. GraphDB is built on RDF4J components and can expose RDF4J protocol behavior. RDF4J/Sesame namespace declarations are suggestive only.

Classify a successful response as rdf4j-protocol-compatible unless a separate authoritative source establishes standalone RDF4J.

### 3.4 Apache Jena Fuseki

When administrative endpoints are enabled and authorized:

- GET /$/server — JSON server information, including version, uptime and datasets.
- GET /$/ping — liveness only, not identity by itself.
- GET /$/datasets — dataset/service listing.
- GET /$/stats and GET /$/metrics — statistics/metrics where enabled.

The admin interface may be disabled or protected. A 404/401 does not prove Fuseki is absent.

A valid /$/server response with expected Fuseki fields is strong/authoritative product evidence. Dataset path conventions alone are not.

### 3.5 Stardog

- GET /admin/status/ — authenticated server monitoring JSON.
- Documentation identifies dbms.version as the server release version.
- Access may be limited by dbms-admin:metrics permission; version may still be present for less privileged users.
- /{database}/status/ is database-level status.
- stardog-admin server status is a host/CLI alternative.

A valid authenticated /admin/status/ response with Stardog-specific fields is strong evidence. 401/403 is inconclusive.

### 3.6 Franz AllegroGraph

Documented HTTP resources:

- /version — server version string.
- /version/date — build date.
- /version/info — detailed server information.
- /version/revision — source revision identifier.

Probe only when the base URL/catalog context is known and access is permitted. Do not blindly append these paths to an arbitrary SPARQL endpoint. A valid response from the documented version resource is strong/authoritative evidence.

### 3.7 Amazon Neptune

- The instance /status endpoint returns JSON including status, startTime and dbEngineVersion.
- AWS CLI neptunedata get-engine-status is an authenticated alternative.
- The status endpoint is on the Neptune instance endpoint/port, not necessarily the SPARQL URL Maestro has been given.
- AWS endpoint naming and TLS/deployment clues are suggestive, not proof.

A valid Neptune status payload with dbEngineVersion is authoritative. If unreachable, retain unknown unless trusted AWS-managed metadata is supplied.

### 3.8 Blazegraph / Bigdata

Documented NanoSparqlServer surfaces include:

- `/status` — endpoint status and running-query information.
- `/bigdata/namespace` — VoID descriptions of known datasets/namespaces.
- `/bigdata/namespace/{namespace}/properties` — effective namespace properties where enabled.
- Common SPARQL paths include `/bigdata/sparql` and `/bigdata/namespace/{namespace}/sparql`; path shape is not proof.
- `?explain` is query diagnostics, not product/version identification.

**Maestro status (2026-12-17): not implemented.** The documented REST reference does not establish a stable unauthenticated response field that supplies both Blazegraph identity and server version. `/status`, namespace/VoID metadata, route conventions and generic HTTP responses do not meet the conservative identity bar. No request is issued and Blazegraph is not marked complete.

### 3.9 QLever

**Documented minimal probe:** one unauthenticated POST to the configured `/sparql` endpoint with the bounded query `SELECT * WHERE { ?s ?p ?o } LIMIT 1`, `Content-Type: application/sparql-query`, and `Accept: application/qlever-results+json`. The QLever-specific response includes the echoed query, `status`, `selected`, `res`, `runtimeInformation`, and `time`. Maestro requires that documented extended result envelope; ordinary SPARQL JSON is not sufficient.

- `application/qlever-results+json` is the vendor-specific discriminator; it is an HTTP response media type, not a URL parameter.
- The WDQS v2 proxy does not expose the standalone QLever `cmd=stats` command at its public `/sparql` route. The public root is the web UI, so Maestro does not use `cmd=stats`.
- The documented WDQS API has one configurable URL parameter, `timeout`, with default/backend maximum `60s`; accepted units are `ns`, `us`, `ms`, `s`, `min`, and `h`.
- The extended result envelope does not establish a server version. Maestro records version unknown and stops probing.

**Maestro status:** implemented as one bounded, read-only POST to the configured endpoint. No sibling paths, credentials, or optional capability requests are used.

### 3.10 Additional product families requiring further probe research

| Product/family | Candidate evidence to investigate | Current policy |
|---|---|---|
| Oxigraph | HTTP server/API metadata or version exposed by deployed binary/packaging | Unknown until a stable remote route is documented |
| AnzoGraph DB | Authenticated vendor administration/monitoring APIs | Unknown until verified |
| MarkLogic (RDF/SPARQL) | Authenticated MarkLogic management REST API and server version | Identify only through trusted management metadata |
| Oracle Database RDF/Graph | Authorized database version and semantic configuration metadata | Do not infer from SPARQL behavior |
| IBM Db2 RDF support | Authorized Db2 product/version metadata | Do not infer from endpoint behavior |
| Hosted/forked/custom SPARQL services | Provider documentation or operator-supplied profile | Unknown by default |

Add a probe only after obtaining an authoritative source, defining failure semantics, implementing a parser, and adding fixtures.

## 4. Standards are not vendor identification

### SPARQL Service Description

The W3C vocabulary http://www.w3.org/ns/sparql-service-description# describes service datasets, supported languages, entailment regimes and result formats. It does not define a universal vendor or version field. A service may expose a description at a documented URL or convention; absence does not prove SPARQL is unsupported.

### Result formats

- application/sparql-results+xml (SRX) is SPARQL Results XML serialization.
- application/sparql-results+json is SPARQL Results JSON serialization.
- Turtle/RDF/XML/N-Triples are RDF graph serializations.

Negotiating SRX or JSON proves only that the endpoint can return that serialization for the tested request. It does not identify the engine.

## 5. Profile evidence model

Identity and capabilities must be persisted separately. Conceptual TypeScript shape:

    type ProfileEvidenceStatus =
      | "verified" | "unsupported" | "unknown" | "inconclusive" | "error";

    interface GraphServerIdentity {
      brand: string | null;
      product: string | null;
      version: string | null;
      build: string | null;
      evidenceStatus: ProfileEvidenceStatus;
      probeId: string | null;
      observedAt: string;
    }

    interface GraphServerCapability {
      id: string;
      status: ProfileEvidenceStatus;
      evidenceProbeId: string;
      details?: Record<string, unknown>;
      observedAt: string;
    }

The actual persisted schema must follow Maestro's existing Sheet graphmetadata contract; this example is conceptual, not a competing store.

For each probe, persist stable probe/parser version, exact request method/URL/headers/body (redacting credentials), status, relevant response headers, duration, bounded response body or digest, parsed result, diagnostics and timestamp. Never persist authorization headers, cookies, passwords or secrets.

## 6. Safe probe policy

1. Profiling probes are read-only and explicitly allowlisted.
2. Bound response sizes, timeouts, concurrency and rate.
3. Never issue SPARQL Update, arbitrary SQL, administrative mutations or expensive full-dataset scans.
4. Only query admin endpoints when their base URL and access policy are configured/documented. Do not blindly append /admin, /status, /$/server or /version.
5. 401/403, 404, 405, proxy-generated responses, timeouts, malformed bodies and parser mismatches are inconclusive, not negative capability assertions.
6. Do not forward credentials across cross-origin redirects. Record redirect chains.
7. Treat response bodies as untrusted. Parse only expected RDF/JSON/XML/text structures; never execute returned content.
8. If identity is unavailable but baseline SPARQL 1.1 validation succeeds, create an explicit portable-only profile. It remains unidentified.
9. Product/version never enables an optional feature by itself. Compiler fragments require evidence for that exact capability.
10. Re-profile after endpoint/configuration changes, explicit operator request, or freshness expiry.

## 7. Probe priority and stopping order

The priority follows the supplied endpoint-frequency table:

| Rank | Product | Count | Percentage |
|---:|---|---:|---:|
| 1 | Virtuoso | 221 | 68.21% |
| 2 | 3-Store | 39 | 12.04% |
| 3 | Sesame/OpenRDF | 28 | 8.64% |
| 4 | Fuseki | 7 | 2.16% |
| 5 | Cliopatria | 6 | 1.85% |
| 6 | Stardog | 5 | 1.54% |
| 7 | RDB2RDF | 4 | 1.23% |
| 8 | Jena | 4 | 1.23% |
| 9 | QLever | 3 | 0.93% |
| 10 | Talis | 3 | 0.93% |
| 11 | Blazegraph | — | — |
| 12 | GraphDB | — | — |

Blazegraph and GraphDB are deliberately placed at the bottom; no frequency is fabricated for either.

**Implemented coverage:** Maestro currently implements Virtuoso, QLever and GraphDB recognizers. The ranked products without recognizers (3-Store, Sesame/OpenRDF, Fuseki, Cliopatria, Stardog, RDB2RDF, Jena and Talis) remain implementation gaps and are not represented by speculative requests. Blazegraph remains unimplemented because the documented endpoints do not establish version. Consequently, the current effective probe order is Virtuoso, QLever, then GraphDB; as the missing ranked recognizers are added, they must be inserted at their listed positions.

**Stop rule:** after the first structurally validated vendor identity response, stop all other brand probes. Take version/build only from that response. If identity is positive but version is unavailable, preserve the product with version unknown; do not continue probing other products to fill the version. Authentication challenges, redirects, timeouts, malformed responses and schema mismatches are inconclusive.


## 8. Confirmed endpoint

| Endpoint | Confirmed identity | Evidence |
|---|---|---|
| https://api.parliament.uk/sparql | Ontotext GraphDB 11.5.2, build 8d4951b7 | GraphDB SYSINFO DESCRIBE response observed 2026-12-12; SI_has_Revision and SI_fingerprint returned |

This endpoint must not be labelled Virtuoso. Earlier generic SPARQL responses and SRX serialization did not identify its product. Its fingerprint reported rdfrank=0; optional capabilities still require individual evaluation.

## 9. Primary references

- [Ontotext GraphDB FAQ — exact version and SYSINFO query](https://graphdb.ontotext.com/documentation/11.5/faq.html)
- [OpenLink Virtuoso — sys_stat](https://docs.openlinksw.com/virtuoso/fn_sys_stat/)
- [OpenLink Virtuoso — BIF introspection](https://docs.openlinksw.com/virtuoso/fn_bif_introspection/)
- [Apache Jena Fuseki — HTTP Administration Protocol](https://jena.apache.org/documentation/fuseki2/fuseki-server-protocol.html)
- [Apache Jena Fuseki — server information and statistics](https://jena.apache.org/documentation/fuseki2/fuseki-server-info.html)
- [Eclipse RDF4J — ProtocolController API](https://rdf4j.org/javadoc/latest/org/eclipse/rdf4j/http/server/protocol/ProtocolController.html)
- [Stardog — Server Monitoring](https://docs.stardog.com/operating-stardog/server-administration/server-monitoring)
- [Franz AllegroGraph — HTTP Reference](https://franz.com/agraph/support/documentation/6.0/http-reference.html)
- [Amazon Neptune — instance health and engine version](https://docs.aws.amazon.com/neptune/latest/userguide/access-graph-status.html)
- [Amazon Neptune — engine updates and version identification](https://docs.aws.amazon.com/neptune/latest/userguide/features-engine-updates.html)
- [Blazegraph — REST API wiki](https://github.com/blazegraph/database/wiki/REST_API)
- [Wikidata Query Service v2 API parameters and response formats](https://www.wikidata.org/wiki/Wikidata:SPARQL_query_service/API)
- [QLever API documentation — qlever-results+json](https://github.com/ad-freiburg/qlever/wiki/QLever-API-documentation)
- [W3C SPARQL 1.1 Service Description](https://www.w3.org/TR/sparql11-service-description/)

## 10. Research gaps

- Verify Virtuoso version introspection available with SPARQL-only credentials, separately from SQL/admin access.
- Verify stable official remote introspection APIs for QLever and Oxigraph.
- Research AnzoGraph and other enterprise RDF engines' authenticated admin APIs.
- Test Service Description discovery conventions against real endpoints.
- Build sanitized real-response fixtures for every supported identity parser.
