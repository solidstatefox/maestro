# FCT query execution

**Browser entry point:** fctRead() in src/lib/fct-client.ts.

**Server entry point:** POST() / handlePost() in src/app/proxy/api/fct/route.ts.

~~~mermaid
sequenceDiagram
    autonumber
    actor User
    participant UI as Browse / Analyze UI
    participant Client as fctRead()
    participant Cache as FCT client cache
    participant Proxy as POST /proxy/api/fct
    participant Compiler as FCT to SPARQL compiler
    participant Scheduler as Graph-server scheduler
    participant Store as Graph server SPARQL endpoint
    participant Enrichment as URI observation / label enrichment

    User->>UI: Execute current FCT query
    UI->>Client: fctRead(serialized FCT XML, signal, scope)
    Client->>Client: Check cancellation and parse XML
    opt Datatype evidence is needed for selected view
        Client->>Compiler: Compile FCT to identify evidence predicate and view
        Compiler-->>Client: Evidence predicate and view ID
        Client->>Cache: Check local predicate datatype evidence
        Cache-->>Client: Evidence present / absent
    end
    Client->>Cache: POST /proxy/api/fct with FCT XML (or evidence envelope)
    Cache->>Proxy: Forward request
    Proxy->>Proxy: Validate request and resolve execution endpoint
    Proxy->>Compiler: Compile FCT XML into SPARQL and execution metadata
    Compiler-->>Proxy: SPARQL query, view, paging and binding metadata
    Proxy->>Scheduler: Execute query with priority and cancellation context
    Scheduler->>Store: SPARQL request
    Store-->>Scheduler: SPARQL Results JSON / upstream status
    Scheduler-->>Proxy: Upstream response
    alt Successful complete response
        Proxy->>Proxy: Parse and normalize result bindings
        opt URI terms were returned
            Proxy->>Enrichment: Record bounded URI observations
            Enrichment-->>Proxy: Observation attempt completed
            Proxy->>Store: Resolve labels for selected result URIs
            Store-->>Proxy: Label bindings
        end
        Proxy->>Proxy: Serialize native FCT XML response
        Proxy-->>Cache: FCT XML response
        Cache-->>Client: FCT XML response
        Client->>Client: Parse FCT response and flush datatype evidence writes
        Client-->>UI: Parsed FCT result
        UI-->>User: Render results
    else Upstream error, timeout, or incomplete response
        Proxy->>Proxy: Preserve upstream status and diagnostics
        Proxy-->>Cache: Native FCT error / partial-result response
        Cache-->>Client: FCT response
        Client->>Client: Parse response and reject failed execution
        Client-->>UI: Query error or incomplete-result state
        UI-->>User: Show execution status and diagnostics
    end
~~~

## Important semantics

- The browser submits FCT XML; the server-side FCT compiler is authoritative for SPARQL generation.
- The client-side datatype-evidence check is a narrow input to the FCT request; it does not replace server compilation.
- Query execution is routed through the graph-server scheduler and the selected endpoint.
- URI observation is best-effort and must not turn a successful query into a failed result.
- The server returns native FCT XML; the browser parses that response for the UI.
- Error and partial-result handling must preserve the distinction between a failed request and an upstream response that contains incomplete results.
