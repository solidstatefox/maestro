# RDF seed sink provisioning

**Entry point:** provisionGraphSeedSinks() in src/lib/ods-briefcase-client.ts.

~~~mermaid
sequenceDiagram
    autonumber
    participant Init as Session initializer
    participant Client as RDF Sink provisioner
    participant Manifest as /graph/manifest.json
    participant DAV as ODS Briefcase / WebDAV
    participant Archive as /graph/<archive>
    participant SPARQL as Personal Graph SPARQL

    Init->>Client: provisionGraphSeedSinks(session, signal)
    Client->>Manifest: GET manifest (no-cache)
    Manifest-->>Client: Manifest, ETag, archive digests
    Client->>Client: Validate manifest and expected sink entries
    loop Each configured RDF Sink
        Client->>DAV: briefcase.collection.info(folder)
        alt Collection does not exist (recognized missing response)
            Client->>DAV: briefcase.collection.create(folder)
            DAV-->>Client: Collection created
        else Collection exists
            DAV-->>Client: Collection metadata
        end
        Client->>DAV: Set RDF graph property
        Client->>DAV: Set RDF sponger off
        Client->>DAV: Read both properties
        DAV-->>Client: Property values
        Client->>Client: Verify graph mapping and sponger setting
    end
    loop Each configured RDF Sink
        Client->>DAV: Read maestro:sha256 marker
        DAV-->>Client: Current digest or missing marker
        alt Digest matches manifest
            par Verify existing sink
                Client->>DAV: List resources
                DAV-->>Client: Existing resource paths
            and
                Client->>SPARQL: Count triples in target graph
                SPARQL-->>Client: Triple count
            end
            alt Resources and graph both populated
                Client->>Client: Skip archive download and upload
            else Existing sink is incomplete
                Client->>Archive: GET digest-versioned archive
                Archive-->>Client: Archive bytes and digest header
                Client->>Client: Verify digest; extract archive
                Client->>DAV: Delete existing direct resources until empty
                Client->>SPARQL: Verify target graph is empty
                SPARQL-->>Client: Empty confirmation
                loop Each extracted RDF file
                    Client->>DAV: briefcase.resource.store(path, content, type)
                    DAV-->>Client: Store result
                end
                Client->>DAV: List uploaded resources
                DAV-->>Client: Uploaded paths
                Client->>SPARQL: Verify target graph populated
                SPARQL-->>Client: Triple count
                Client->>DAV: Set maestro:sha256 to verified digest
                Client->>DAV: Read maestro:sha256
                DAV-->>Client: Recorded digest
                Client->>Client: Verify marker
            end
        else Digest missing or differs
            Client->>Archive: GET digest-versioned archive
            Archive-->>Client: Archive bytes and digest header
            Client->>Client: Verify digest; extract archive
            Client->>DAV: Delete existing direct resources until empty
            Client->>SPARQL: Verify target graph is empty
            SPARQL-->>Client: Empty confirmation
            loop Each extracted RDF file
                Client->>DAV: briefcase.resource.store(path, content, type)
                DAV-->>Client: Store result
            end
            Client->>DAV: List uploaded resources
            DAV-->>Client: Uploaded paths
            Client->>SPARQL: Verify target graph populated
            SPARQL-->>Client: Triple count
            Client->>DAV: Set maestro:sha256 to verified digest
            Client->>DAV: Read maestro:sha256
            DAV-->>Client: Recorded digest
            Client->>Client: Verify marker
        end
    end
    alt All sinks verified
        Client-->>Init: changedGraphs, manifest ETag, graph revisions
    else Any operation fails or is cancelled
        Client-->>Init: Reject provisioning; initialization cannot pass join
    end
~~~

## Important semantics

- Folder creation is conditional on a positively recognized missing-collection response; unrelated WebDAV errors are not treated as absence.
- The folder's RDF graph mapping and sponger-off property are written and read back before ingestion.
- A matching digest marker alone is insufficient: the DAV resource listing and graph triple count must also prove the sink is populated.
- A changed or incomplete sink is cleared, verified empty, repopulated, checked at both the DAV and RDF layers, and only then marked with the new digest.
- A provisioning error rejects the operation. Callers must not treat a failed or partial sink as ready.
