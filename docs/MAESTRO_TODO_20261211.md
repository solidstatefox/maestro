# Maestro fresh TODO list — 2026-12-11

Working branch: `feat/selected-maestro-todos-20261205`

## Active TODOs

- [ ] **Migrate every legacy shared-scope elapsed timer to operation-owned clocks.** Preserve proxy-dispatch start/completion semantics. Give each operation its own clock identity and lifecycle, and ensure new Record selections cannot inherit elapsed time from earlier Records.
  - Audit inventory: `src/canvas/right/pane.tsx`, `src/canvas/right/formatted-record-skeleton.tsx`, `src/canvas/tab/browse/results-view.tsx`, `src/canvas/tab/browse/page.tsx`, `src/canvas/center/pane.tsx`, `src/canvas/tab/view/page.tsx`, `src/canvas/left/pane-navigation.tsx`, `src/canvas/left/configure-pane.tsx`, `src/canvas/left/filter-pane.tsx`, `src/canvas/left/personal-widget-cards.tsx`, `src/canvas/left/property-usage-widget.tsx`, `src/canvas/left/status-widget.tsx`, `src/canvas/tab/view/ribbon.tsx`, `src/canvas/tab/view/view-components.tsx`, and `src/canvas/tab/analyze/page.tsx`.
  - Record description now has a per-session operation clock; graph/author discovery and Record policy/format/validation clocks plus the other audited consumers still need migration.
  - Remove the legacy scope fallback from `client-query-cache.ts`, `client-query-events.ts`, `maestro-query-execution-clock.ts`, and `ElapsedStatus` only after all consumers have migrated.
- [ ] **Make every loading indicator report its current lifecycle phase.** Spinners/timers should say what the operation is doing (checking cache, queued, dispatched/executing, fetching a page/batch, validating, persisting, completing, etc.) rather than keeping a generic label for the entire operation.
- [ ] **Investigate and repair missing GraphServerMetadata capability discovery.** Ensure selected graph servers initiate the canonical metadata load, distinguish unsupported features from failed discovery, and retain useful server diagnostics.
- [ ] **Keep the Inference and Sponger section header permanently visible.** The heading must remain present during discovery, after successful discovery with no supported options, and on discovery failure.
- [ ] **Make the default Record Categories filter LOD-backed.** When a Category is selected, dereference that Category's `rdf:type` IRI using the Linked Data lookup path, inspect the returned RDF graph to discover its properties, and restrict the default Record viewer to properties applicable to the selected Categories. Preserve the existing graph-server Record description and behavior when no Category is selected; treat external lookup failure as non-fatal and retain local properties.

## Audit findings

The old shared-scope timer path remains in the consumers listed above. Numeric facet and kind discovery already use operation clocks. Record, Results, facet configuration, View, and Analysis remain migration targets.

## Progress

- [x] Audited the legacy timer consumers and shared-scope fallback.
- [x] Found the Settings pane was reading selected endpoint metadata without initiating the canonical metadata loader.
- [x] Connect Settings to the canonical selected-endpoint metadata loader; attach an operation clock ID to metadata SPARQL requests.
- [x] Display metadata discovery phases and the elapsed timer while capability/BIF probes are dispatched.
- [x] Keep the Inference and Sponger heading visible during loading, failure, and completed-empty states.
- [ ] Finish the application-wide operation-clock migration and lifecycle-phase labels.
- [ ] Validate the metadata discovery fix with GitHub Actions and live Virtuoso endpoints; diagnose any remaining endpoint-specific probe failures.


## Newly reported Inference and Sponger / vector-demo TODOs

- [ ] **Allow only the exact read-only capability-probe pragmas through the SPARQL read guard.** Cover input:ifp, get:soft, and bounded Sponger input:grab-* directives with strict value grammar; continue rejecting arbitrary DEFINE directives.
- [ ] **Make capability discovery endpoint-specific and truthful.** A proxy validation failure must be reported as discovery failure, not converted into an unsupported-capability result or a URIBurner fallback.
- [ ] **Remove the universal URIBurner inference-ruleset default.** Use no inference ruleset unless the selected endpoint metadata has established one; preserve explicit user/server-selected rulesets.
- [ ] **Keep empty FCT inference settings empty through compilation.** Verify an empty inference setting never turns into a default DEFINE input:inference directive in Results, facets, counts, and derived queries.
- [ ] **Add vector-demo regression coverage.** Cover the undefined URIBurner ruleset response, probe-guard acceptance, and endpoint-specific empty inference behavior. Validate against the live endpoint separately from local compiler tests.


## UK Parliament and graph-discovery diagnostics (2026-12-11)

- [x] Omit disabled Same As / IFP Virtuoso pragmas from ordinary FCT SPARQL; keep explicit enabled selections.
- [x] Scope displayed selected-server metadata to its endpoint identity so stale capabilities cannot label a different endpoint.
- [x] Replace the bespoke Inference and Sponger discovery-error presentation with the standard application-wide error popover; remove the section-specific copy button.
- [x] Make ButtonGroup bookend rounding apply to any direct child control, including non-native button triggers.
- [ ] Diagnose the UK Parliament Categories / Graphs HTTP 200 plain-text error and ensure the generic-endpoint FCT compiler emits portable SPARQL.
- [ ] Diagnose the vector-demo Graphs query SP031 syntax error independently of its Sponger RDF_GRAB permission failure; add exact compiler regressions.
- [ ] Verify the generic-server explanation against successful software identification, and distinguish unknown identity from confirmed non-Virtuoso identity in the UI.


## Navigation reset and selected-theme icon follow-up (2026-12-11)

- [x] Replace the navigation reset control's `BrushCleaning` alias with the exact Lucide `Broom` icon.
- [x] Preserve the broom action's existing reset behavior and explicitly set the live FCT `addr` to `$ALL$`; clear the graph text editor state.
- [x] Confirm the selected visual Theme item already uses Lucide `SwatchBook`; add a regression assertion to prevent icon drift.
- [x] Fix graph-discovery language filtering to use positive standard RDF term predicates (`isIRI` / `isBlank`) instead of serializing the pseudo-function `!isLiteral`, which caused Virtuoso's Graphs discovery syntax error.
- [x] Add a compiler regression that compiles a vector-demo Graphs discovery query and asserts the portable filter expression.


## Inference and Sponger error presentation (2026-12-11)

- [x] Keep the existing explanatory text in the Inference and Sponger Settings section, but remove the bespoke inline red discovery-error message.
- [x] Present discovery failures through the normal application-wide error popover pattern, reusing its established styling and interaction rather than introducing section-specific error UI.
- [x] Ensure the popover contains the complete error detail, including Virtuoso/SPARQL request and response diagnostics (request URL, method, headers/body, response status, headers, and response body where available).
- [x] Remove the bespoke Inference and Sponger copy button from the section; rely on the standard error-popover copy affordance. Do not add a separate copy button beside the explanation or error field.


## Inference and Sponger capability discovery authority regression (2026-12-11)

- [x] Fix Graph-server capability discovery reporting `Query has no explicit active XState workspace/view authority` by running the metadata request under its own invoked XState discovery actor and supplying the registered workspace ID; the existing authority guard remains enforced.
- [x] Ensure capability options are scoped to the live FCT endpoint from `queryTree.attributes.addr`, not a stale navigation `selectedEndpointId`. Do not reuse URIBurner (UB) capabilities for another endpoint; metadata must match the active query endpoint and current schema version, and discovery failures remain failures.
- [ ] Correct UK Parliament endpoint identification: investigate why it is still classified as non-Virtuoso while other endpoints fall back to URIBurner options. Base the classification on that endpoint's own successful identity/capability evidence, not stale metadata or a failed probe.
- [x] Add regression tests covering active XState workspace authority, endpoint-specific capability isolation, discovery failure versus unsupported capability, and unknown versus confirmed non-Virtuoso identity.


## Inference and Sponger metadata authority implementation (2026-12-11)

- [x] Give graph-server metadata discovery its own named XState actor authority. The invoked actor owns the request signal; the transport carries the registered workspace identity and remains subject to the normal query scheduler/guard.
- [x] Scope cached metadata to the live FCT endpoint and current schema. Bump metadata to schema v3 so persisted schema-v2 generic classifications are rejected and re-probed rather than reused.
- [x] Do not classify an empty or `Unknown` software product as a confirmed generic SPARQL server; retain it as an identification failure.
- [x] Preserve full request and response details for successful-HTTP/non-JSON metadata responses as well as HTTP failures, so the shared `ErrorDetails` popover can copy the complete diagnostic.
- [x] Replace the bespoke Settings error text/copy control with the app-wide `ErrorDetails` popover and retain the explanatory text.
- [x] Add targeted regressions for the XState actor/workspace identity, live FCT endpoint/schema isolation, generic-versus-unknown classification, and full request/response diagnostics.
- [ ] Live-verify `https://api.parliament.uk/sparql` and the other selected Virtuoso endpoints after the schema-v3 re-probe; confirm the live identity and discovered options from each endpoint.



## Pre-merge polish (2026-12-11)

- [x] **Unify Record IRI label enrichment with Browse result labels.** Remove the Record-only URI cache; hydrate and render from the shared URI-label cache populated by Browse FCT result labels, and asynchronously resolve missing Record IRIs using the same label predicates and precedence.
- [x] **Handle Virtuoso SR186 named-graph discovery restrictions without breaking Record.** Treat anonymous graph enumeration denial as an ACL/capability boundary, retain an explicit graph from the live FCT address when available, and otherwise leave Record in All graphs scope without surfacing a fatal Record error.
- [x] **Use Lucide SwatchBook for the selected visual Theme control.** Replace the Theme trigger's Palette icon while retaining the selected-menu-item marker.
- [ ] Run targeted regression tests and production build on this branch; live-check Record label enrichment and graph behavior against URIBurner and an endpoint permitting named-graph enumeration.


- [ ] **Add an opt-in Linked Data-only Record data toggle.** Place a Lucide `external-link` icon toggle button immediately after the Kinds filter menu in the default Record header. When enabled, dereference the Record URI and compute the set difference between the returned Linked Data RDF graph and the graph-server DESCRIBE triples, using RDF-term-aware triple identity (subject, predicate, object) to exclude every triple already present in DESCRIBE. Use **only that disjoint Linked Data triple set** as the data backing the formatted Record while the toggle is on; do not union it with or retain DESCRIBE triples in the active formatted view. Ensure every downstream Record operation uses that same active data set—including property/category filtering, displayed values, and download/export—so the download button exports the disjoint Linked Data-only set. When toggled off, restore the ordinary DESCRIBE-backed Record data. Preserve source provenance for the active triples and keep the DESCRIBE data available independently for set-difference calculation and fallback. If dereferencing fails, keep the DESCRIBE-backed Record usable and report the lookup failure without replacing local data. Add regression coverage for toggle state, exact triple set difference, RDF-term identity, download/export contents, toggle-off restoration, and lookup failure.
