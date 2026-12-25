# Authenticated session restoration and reconciliation

**Entry point:** restoreUserSession() / initializeUserSession() in src/canvas/controllers/authentication.ts.

~~~mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Authentication lifecycle
    participant Lock as Session initialization lock
    participant Digest as Digest session store
    participant Cache as Local session snapshot / IndexedDB
    participant Seed as RDF Sink provisioner
    participant Auth as Auth bootstrap
    participant Kinds as Maestro kinds
    participant Directory as Personal graph directory
    participant Catalogue as SPARQL builder catalogue
    participant Snapshot as Session snapshot store

    User->>UI: Restore / Connect / Retry
    UI->>Lock: Run one initialization attempt
    Lock->>Digest: restoreDigestSession(signal)
    Digest-->>Lock: Session or no session
    alt No authenticated session
        Lock-->>UI: No session
        UI-->>User: Remain disconnected
    else Session restored
        Lock-->>UI: Authenticated session
        UI->>Cache: readSessionHydration(session)
        Cache-->>UI: Cached projections and graph revisions
        opt Snapshot digest checks pass
            UI->>UI: Restore provisional bindings, kinds, servers
        end
        opt Cached builder catalogue available
            UI->>Catalogue: restore cached catalogue
            Catalogue-->>UI: Cached catalogue or cache miss
        end
        UI->>UI: Mark cache as provisional; begin reconciliation
        par Independent reconciliation operations
            UI->>Seed: provisionGraphSeedSinks(session, signal)
            Seed-->>UI: Manifest ETag, graph revisions, changed graphs
        and
            UI->>Auth: refreshAuthBootstrap(..., apply=false)
            Auth-->>UI: Complete bindings
        and
            UI->>Kinds: loadMaestroKinds(..., apply=false)
            Kinds-->>UI: Refreshed kinds
        and
            UI->>Directory: listPersonalGraphServers(...)
            Directory-->>UI: Server entries
        end
        Note over UI,Catalogue: Promise.all join is a dependency barrier.
        alt Any parallel reconciliation operation fails
            UI->>UI: Catch failure and record initialization error
            UI-->>User: Keep readiness false; expose retry
        else Parallel reconciliation group succeeds
            alt Initialization was cancelled after the join
                UI->>UI: Abort before catalogue hydration
                UI-->>User: Do not publish readiness
            else Initialization remains active
                UI->>Catalogue: hydrateSparqlBuilderCatalogue(signal)
                Catalogue-->>UI: Validated authoritative catalogue
                UI->>UI: Compare list digests and seed graph revisions
                opt Lists or seed revisions changed
                    UI->>Snapshot: commitSessionSnapshot(...)
                    Snapshot-->>UI: Snapshot persisted
                end
                UI->>UI: Apply verified bindings and kinds
                UI->>UI: markAuthBootstrapVerified()
                UI-->>User: Personal policies ready
            end
        end
    end
~~~

## Ordering contract

- The Digest session must be restored before authenticated Personal Graph operations.
- Cached state is provisional; it does not replace server reconciliation.
- RDF seed provisioning and the three independent refreshes start together.
- Catalogue hydration is dependent on the builder RDF being present, so it starts only after the parallel group joins successfully.
- A cancelled attempt must not continue into catalogue hydration or publish readiness.
- Readiness is published only after reconciliation, snapshot persistence when needed, and verified projection application.
