# Maestro sequence diagrams

These diagrams document important runtime interactions in Maestro. They are maintained with the implementation and should be updated in the same change whenever a flow's participants, ordering, concurrency, cancellation, or failure behavior changes.

GitHub renders the Mermaid sequence diagrams directly in these Markdown files.

## Diagrams

1. [Authenticated session restoration and reconciliation](sequence-diagrams/authenticated-session.md) — Digest restoration, provisional cache, parallel refresh/provisioning, catalogue hydration, and readiness.
2. [RDF seed sink provisioning](sequence-diagrams/rdf-seed-provisioning.md) — Manifest verification, WebDAV collection setup, digest-based skip, archive replacement, ingestion verification, and marker publication.
3. [FCT query execution](sequence-diagrams/fct-query-execution.md) — Browser FCT request, server-side compilation, graph-server execution, optional enrichment, and native FCT response.

## Review rules

- A sequence diagram describes messages and control flow, not merely component ownership.
- Use par only for operations that are actually started concurrently.
- Show the synchronization point before any dependent operation.
- Use alt for materially different success, failure, cache, or cancellation paths.
- Show cancellation checks where they prevent subsequent work.
- Keep participant names aligned with real modules, routes, and external systems.
- Treat implementation as authoritative. If code changes, update the corresponding diagram in the same commit.

## Source of truth

The diagrams describe the implementation at the commit in which they are updated. They are not an independent specification that overrides the code. Where a diagram and implementation disagree, resolve the discrepancy explicitly rather than silently treating either as correct.
