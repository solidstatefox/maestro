# Maestro Graph Manager: SD + VoID graph inventories

Graph Manager follows the currently selected graph server. On the authenticated personal server, it reads an RDF catalog rather than searching every named graph in the graph server. This document describes the interoperability contract for applications that want their personal graphs to appear in Graph Manager. No Maestro-specific RDF predicates are required.

## Where to publish metadata

Let `BASE` be the personal Maestro graph URI (the user's authenticated graph prefix followed by `/query`). The catalog is a named graph at `BASE/index`, and its collection resource is `BASE/index#collection`.

Use the actual graph name as the object of `sd:name`, an RDF IRI, not a string. A graph name must equal `BASE` or begin with `BASE/` or `BASE#`. Graph Manager uses these delimiters (and subsequent URI/URN delimiters) to display a tree; this presentation does not assert RDF part-of semantics. Use one `sd:NamedGraph` entry per graph name and one distinct `sd:Graph` description per entry. Stable HTTP(S) IRIs are recommended for both resources; blank-node descriptions are also accepted. The collection, entries and descriptions must be described in the index graph itself.

### Example (TriG)

Replace the example URI with your own authenticated personal graph URI. Publish the index statements with your own authenticated SPARQL Update or RDF ingestion client.

```trig
@prefix sd: <http://www.w3.org/ns/sparql-service-description#> .
@prefix void: <http://rdfs.org/ns/void#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix idx: <https://example.org/user/query/index#> .

<https://example.org/user/query/index> {
  idx:collection a sd:GraphCollection ;
    dcterms:title "Personal Graph Index" ;
    sd:namedGraph idx:example-entry, idx:empty-entry .

  idx:example-entry a sd:NamedGraph ;
    sd:name <https://example.org/user/query/my-data> ;
    sd:graph idx:example-description .

  idx:example-description a sd:Graph ;
    void:triples 125 ;
    void:distinctSubjects 40 ;
    void:properties 12 ;
    void:distinctObjects 85 .

  idx:empty-entry a sd:NamedGraph ;
    sd:name <https://example.org/user/query/empty> ;
    sd:graph idx:empty-description .

  idx:empty-description a sd:Graph ;
    void:triples 0 ; void:distinctSubjects 0 ; void:properties 0 ; void:distinctObjects 0 .
}
```

Each of `void:triples`, `void:distinctSubjects`, `void:properties`, and `void:distinctObjects` is optional. Each present statistic is a single nonnegative integer within the supported safe integer range (0 to 9,007,199,254,740,991). A missing statistic is unknown, not zero. Counts describe the graph's last measured state, not a guaranteed live count. Use FolderSync in Graph Manager or supply accurate statistics after external modifications. The columns Triples, ?s, ?p and ?o are these four VoID terms respectively. Parent counts are sums of the per-graph statistics, not distinct RDF terms over the union of graphs. Terms shared by graphs contribute to each graph’s count. Unknown values propagate independently into ancestor totals. Use `dcterms:created`, `dcterms:modified` and [PROV-O](https://www.w3.org/TR/prov-o/) for optional dates and provenance. Graph Manager does not interpret those optional statements for tree membership.

## Reading and maintaining the index

Initial personal Graph Manager loading performs three lightweight SELECTs restricted to the index graph: a standalone membership count, a standalone index triple count, and the catalog entries with the bootstrap marker. Keeping aggregate witnesses separate avoids inconsistent scalar subquery bindings returned by some Virtuoso execution plans. It does not scan other graphs. Invalid, duplicated, foreign or incomplete entries fail closed; correct the RDF before performing destructive operations. The first visit migrates known nonempty Maestro registry graphs using fixed-graph existence tests, preserves external entries, and records a `prov:Activity` marker at `BASE/index#maestro-bootstrap`. This is not a discovery of arbitrary graphs created outside Maestro or previously created dynamic graphs. Register any such graphs explicitly. The marker is internal migration metadata, not a requirement for external graph entries. The index registers itself and calculates its own current triple count directly rather than recursively persisting a self-count. Its distinct-term statistics are measured on demand after other index writes; they are not stored in the index itself. Header FolderSync reloads the catalog and measures all four counts for every registered graph. Row FolderSync reloads the catalog before determining the graphs in that subtree, then measures those graphs. Graph labels use the same Home reset as the AppBar with the selected server and graph as the destination.

Maestro's normal personal graph mutation transport registers write-target graph identities, invalidates cached counts on insert/delete/load, sets cleared graphs' count to zero, and unlinks dropped graphs from the collection. Metadata-only registration does not require a physical empty graph to be registered by the underlying store. On the authenticated personal server the Plus button appends a single suffix to the selected node's URI, measures the exact target and writes its index metadata. It accepts 1–255 ASCII letters, digits, hyphens, underscores, dots and tildes (excluding `.` and `..`). Existing registered names cannot be added twice. The index is protected from Graph Manager Clear/Drop and the index namespace is reserved for its own metadata.

Graph changes and metadata maintenance are awaited sequentially under the same authenticated execution authority, not claimed to be a distributed transaction. An interrupted or failed metadata update after a graph mutation may require repair. External tools must maintain membership and statistics themselves. When deleting an external graph, remove its collection membership; detached descriptions can remain as RDF metadata and are not displayed. Clear/Drop supports metadata-only entries through a narrowly scoped `SILENT` operation and verifies zero triples before updating the catalog; physical empty-graph registration is store-specific.

The Tensor Results summary includes only indexed names beginning with `BASE/tensor/r/`. Clear All drops those indexed graphs; it does not discover or delete unregistered graphs or the Tensor function registry at `BASE/tensor`. Tensor serialization is not enabled by this change.

## Public graph servers

For another selected server, Graph Manager uses the read-only SPARQL transport. It first queries the server's default dataset for query-visible SPARQL Service Description metadata: a resource with `sd:endpoint` equal to the selected endpoint, linked via `sd:availableGraphs` or `sd:defaultDataset` to a collection with `sd:namedGraph` entries. Each entry must provide `sd:name`; `sd:graph` links to the description holding VoID statistics (the named graph IRI itself is used as the statistics subject if there is no description link). A VoID dataset identifier or `void:uriSpace` alone does not prove the identity of a named graph. The named graph metadata might be incomplete or inaccessible through SPARQL even if an endpoint publishes an RDF service description separately via HTTP GET. Direct HTTP service-description retrieval is not implemented here.

For example, publish RDF such as the following in a graph visible to the endpoint's default dataset:

```turtle
@prefix sd: <http://www.w3.org/ns/sparql-service-description#> .
@prefix void: <http://rdfs.org/ns/void#> .
@prefix ex: <https://example.org/metadata#> .
ex:service a sd:Service ; sd:endpoint <https://example.org/sparql> ;
  sd:availableGraphs ex:collection .
ex:collection a sd:GraphCollection ; sd:namedGraph ex:entry .
ex:entry a sd:NamedGraph ; sd:name <https://example.org/data> ; sd:graph ex:description .
ex:description a sd:Graph ; void:triples 125 ; void:distinctSubjects 40 ;
  void:properties 12 ; void:distinctObjects 85 .
```

Public inventory uses ordered pages of 1,000 distinct graph IRIs (`ORDER BY ?g LIMIT 1000 OFFSET ...`). Published descriptions are hydrated in smaller VALUES batches without paginating their joined metadata rows. When no published named graphs are found, an explicit FolderSync refresh can attempt paginated nonempty named-graph discovery. This can still be costly and uses the existing timeout/cancellation policy. Pages progressively populate a read-only preview while acquisition is in progress; incomplete, duplicate or inconsistent pages are rejected rather than shown as a complete inventory. Pagination is not a transactional snapshot of a changing remote catalog. A public server may not permit graph enumeration or may not expose empty graph registrations. Public counts are not written to that server.

Write controls are present only after an authenticated ASK against the user's existing personal-server RDF registry confirms the selected endpoint as a personal server **and** the endpoint matches the current authenticated session. Registry membership alone is not a credential. The existing personal namespace, Status, index and foreground execution guards remain enforced. Inapplicable controls are omitted, not disabled; a busy applicable control can be temporarily disabled. A registered additional personal server without a matching authenticated session is read-only until a supported session is established. Graph Manager retains the usual approved Perspective and foreground readiness requirements.

## Public vocabulary references

- [W3C SPARQL 1.1 Service Description](https://www.w3.org/TR/sparql11-service-description/) (`sd:GraphCollection`, `sd:namedGraph`, `sd:NamedGraph`, `sd:name`, `sd:graph`, `sd:Graph`)
- [Vocabulary of Interlinked Datasets (VoID)](https://www.w3.org/TR/void/) (`void:triples`, `void:distinctSubjects`, `void:properties`, `void:distinctObjects`)
- [DCMI Metadata Terms](https://www.dublincore.org/specifications/dublin-core/dcmi-terms/)
- [W3C PROV-O](https://www.w3.org/TR/prov-o/)

Following Linked Data practices does not require public access to private personal graph data. Keep the catalog under the user's authenticated namespace.

When a combined aggregate returns an explicitly incomplete response, FolderSync attempts each of the four counts independently once. Successful statistics are retained; a failed statistic does not become zero. Row-local hazard popovers expose diagnostics. The header and active node indicate progress using FolderSync. Recursive expansion and contraction affect presentation only.
