# Maestro fresh TODO list — 2026-12-11

Working branch: `feat/selected-maestro-todos-20261205`

## Active TODOs

- [x] **Migrate every legacy shared-scope elapsed timer to operation-owned clocks.** Preserve proxy-dispatch start/completion semantics. Give each operation its own clock identity and lifecycle, and ensure new Record selections cannot inherit elapsed time from earlier Records.
  - Audit inventory: `src/canvas/right/pane.tsx`, `src/canvas/right/formatted-record-skeleton.tsx`, `src/canvas/tab/browse/results-view.tsx`, `src/canvas/tab/browse/page.tsx`, `src/canvas/center/pane.tsx`, `src/canvas/tab/view/page.tsx`, `src/canvas/left/pane-navigation.tsx`, `src/canvas/left/configure-pane.tsx`, `src/canvas/left/filter-pane.tsx`, `src/canvas/left/personal-widget-cards.tsx`, `src/canvas/left/property-usage-widget.tsx`, `src/canvas/left/status-widget.tsx`, `src/canvas/tab/view/ribbon.tsx`, `src/canvas/tab/view/view-components.tsx`, and `src/canvas/tab/analyze/page.tsx`.
  - Migrated Record description, graph and author discovery, policy, format, validation, Record services, Results, group values/members, alphabet, Categories tree, Personal facets/roles, Status widgets, Perspective discovery/rendering, Analyze rendering, endpoint health, Bookmark metadata/save, and avatar fetch.
  - Removed the shared-scope timer fallback from `client-query-cache.ts`, `client-query-events.ts`, `maestro-query-execution-clock.ts`, and `ElapsedStatus`; all loading indicators now use operation-owned clocks.
- [x] **Make every loading indicator report its current lifecycle phase.** Spinners/timers now pair operation-specific labels with live Queued, Executing, Completed, Paused, and Stopped phases; operations with local stages can set an explicit phase. Request dispatch/completion remains tied to each operation ID.
- [x] **Investigate and repair missing GraphServerMetadata capability discovery.** Ensure selected graph servers initiate the canonical metadata load, distinguish unsupported features from failed discovery, and retain useful server diagnostics.
- [x] **Keep the Inference and Sponger section header permanently visible.** The heading must remain present during discovery, after successful discovery with no supported options, and on discovery failure.
- [x] **Make the default Record Categories filter LOD-backed.** When a Category is selected, dereference that Category's `rdf:type` IRI using the Linked Data lookup path, inspect the returned RDF graph to discover its properties, and restrict the default Record viewer to properties applicable to the selected Categories. Preserve the existing Categories filter's SPARQL-based behavior; do not decouple it into a client-only filter. The opt-in Linked Data Record import described below must be stored in the user's Personal Graph Server (PGS), using the exact URI shape `[personal-graph]/dref/{URI-BURNER-style prefix that is the URI itself}`: the user's personal graph base followed by the literal `/dref/` path segment and then the URI-BURNER-style prefix derived from the original Record URI itself. When the external-link toggle is enabled, include the imported Linked Data graph in the existing Categories-filter SPARQL query alongside the normal Record DESCRIBE graph; when disabled, omit that graph from the query. Keep the normal graph-server description and behavior intact, and treat dereference/import failures as non-fatal.
- [x] **Use the shared RDF-literal monospace styling in Analyze Table.** In Analyze Table, render literal-valued column cells with the same `MONOSPACE_FONT_FAMILY` used by the default Record formatter. Keep literals as plain monospace text rather than placing them in bubbles/chips or other decorated containers; preserve existing rendering for non-literal RDF terms.


## Audit findings

The audited loading consumers now use operation-owned clocks. The legacy shared-scope implementation and transport fallback have been removed. Operation IDs are isolated across Record selections, facet lanes, page reloads, Status, View, Analyze, Bookmark, avatar, and endpoint-health work.

## Progress

- [x] Audited the legacy timer consumers and shared-scope fallback.
- [x] Found the Settings pane was reading selected endpoint metadata without initiating the canonical metadata loader.
- [x] Connect Settings to the canonical selected-endpoint metadata loader; attach an operation clock ID to metadata SPARQL requests.
- [x] Display metadata discovery phases and the elapsed timer while capability/BIF probes are dispatched.
- [x] Keep the Inference and Sponger heading visible during loading, failure, and completed-empty states.
- [x] Finish the application-wide operation-clock migration and lifecycle-phase labels.
- [ ] Validate the metadata discovery fix with GitHub Actions and live Virtuoso endpoints; diagnose any remaining endpoint-specific probe failures.


## Newly reported Inference and Sponger / vector-demo TODOs

- [x] **Allow only the exact read-only capability-probe pragmas through the SPARQL read guard.** Cover input:ifp, get:soft, and bounded Sponger input:grab-* directives with strict value grammar; continue rejecting arbitrary DEFINE directives.
- [x] **Make capability discovery endpoint-specific and truthful.** A proxy validation failure must be reported as discovery failure, not converted into an unsupported-capability result or a URIBurner fallback.
- [x] **Remove the universal URIBurner inference-ruleset default.** Use no inference ruleset unless the selected endpoint metadata has established one; preserve explicit user/server-selected rulesets.
- [x] **Keep empty FCT inference settings empty through compilation.** Verify an empty inference setting never turns into a default DEFINE input:inference directive in Results, facets, counts, and derived queries.
- [x] **Add vector-demo regression coverage.** Cover the undefined URIBurner ruleset response, probe-guard acceptance, and endpoint-specific empty inference behavior. Validate against the live endpoint separately from local compiler tests.


## UK Parliament and graph-discovery diagnostics (2026-12-11)

- [x] Omit disabled Same As / IFP Virtuoso pragmas from ordinary FCT SPARQL; keep explicit enabled selections.
- [x] Scope displayed selected-server metadata to its endpoint identity so stale capabilities cannot label a different endpoint.
- [x] Replace the bespoke Inference and Sponger discovery-error presentation with the standard application-wide error popover; remove the section-specific copy button.
- [x] Make ButtonGroup bookend rounding apply to any direct child control, including non-native button triggers.
- [ ] Diagnose the UK Parliament Categories / Graphs HTTP 200 plain-text error and ensure the generic-endpoint FCT compiler emits portable SPARQL.
- [x] Diagnose the vector-demo Graphs query SP031 syntax error independently of its Sponger RDF_GRAB permission failure; add exact compiler regressions.
- [x] Verify the generic-server explanation against successful software identification, and distinguish unknown identity from confirmed non-Virtuoso identity in the UI.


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


- [x] **Add an opt-in Linked Data Record import toggle.** Place a Lucide `external-link` icon toggle button immediately after the Kinds filter menu in the default Record header. When enabled, dereference the Record URI, compute the RDF-term-aware set difference between the returned Linked Data RDF graph and the graph-server DESCRIBE triples, and load that disjoint set into the user's Personal Graph Server (PGS). Store it at `[personal-graph]/dref/{URI-BURNER-style prefix that is the URI itself}`—the user's personal graph base followed by the literal `/dref/` path segment and then the URI-BURNER-style prefix derived from that same original Record URI; preserve per-triple provenance and keep the imported graph distinct from the original DESCRIBE graph. Use the imported graph as the additional source for the existing Categories-filter SPARQL query only while the toggle is on; do not replace or decouple the existing SPARQL filter. The formatted Record and download/export must reflect the disjoint Linked Data contribution according to the active toggle, while retaining the ordinary DESCRIBE-backed data and behavior. When toggled off, omit the imported graph from the Categories SPARQL and restore the normal Record presentation. Handle dereference or PGS import failures non-fatally, leaving the DESCRIBE-backed Record usable. Add regression coverage for URI minting/scoping, set difference and RDF-term identity, PGS graph import, Categories SPARQL graph inclusion/exclusion, provenance, download/export, toggle-off restoration, and failure handling.


## Graph Server BIF catalog recovery and error layout (2026-12-12)

- [x] Keep strict executable BIF-name validation; exclude invalid registry names rather than exposing them as callable Derived Facet functions.
- [x] Preserve successfully discovered inference and Sponger capabilities when BIF enumeration or metadata batches fail; retain valid BIF functions and store a partial catalog with registry counts and per-entry diagnostics.
- [x] Allow validated partial BIF catalogs to be cached and persisted without claiming they are complete.
- [x] Explain partial BIF availability in the Inference and Sponger section while retaining the independent reasoning/Sponger options.
- [x] Put the standard graph-server capability error popover on its own row above the explanation and Retry row.
- [x] Add regression coverage for strict names, partial catalog recovery/persistence, preserved capabilities, and the error-row layout.
- [ ] Verify the partial-catalog behavior against the live URI Burner endpoint and capture the actual rejected registry entry; do not assume it is the OAI.DBA.ASSISTANT_ID_TO_URI_INVERSE procedure from the separate SR186 query failure.

## Deferred facet-provider follow-up — blocked on UI graph baseline (2026-12-13)

**Scheduling gate:** Do not begin implementation of either facet item until the complete source-derived Maestro UI graph baseline has been generated by GitHub Actions and committed to this branch. Once the baseline exists, every proposed UI change must produce a fresh candidate graph. The user will run a Resemblance comparison against the committed baseline (or the explicitly accepted prior graph) before the UI change proceeds. Do not bypass this comparison or bundle unrelated UI changes.

- [ ] **Complete the consolidated Calendar facet provider.** Preserve the single `temporal-inferred` provider; do not restore separate `temporal-created` or `temporal-history` providers. Complete the evidence-to-validation path so Calendar eligibility supports (a) inferred temporal datatypes, (b) `dcterms:created`, and (c) `vfct:historyCreated`, including the supported date-string cases. Ensure the SHACL acceptance shape and client-side `validateCalendarEvidence` logic agree: conventional-predicate-only evidence must not be accidentally excluded by a mandatory inferred-datatype constraint. Retain independent provider approval. Add focused tests for each evidence route, mixed evidence, date strings, and rejection of unsupported values. Verify discovery and actual facet filtering against suitable graph servers.
  - Current implementation reference: `graph/maestro-personal-perspectives.ttl` (`temporal-inferred` shape) and `src/lib/client-facet-providers.ts` (Calendar discovery / `validateCalendarEvidence`).
  - Known gap: current discovery supplies only `mui:inferredDatatype` and `mui:inferredDateFormat` evidence to SHACL validation; it does not currently populate the conventional creation/history predicate evidence described by the provider shape. The shape also requires at least one inferred temporal datatype.

- [ ] **Complete finite lexical-numeric provider eligibility.** Preserve the explicit `finite-lexical-v1` contract, standard guarded SPARQL casts, finite lexical grammar, and independent provider approval. Extend provider evidence and SHACL/client validation so explicitly validated finite numeric lexical values (including numeric-looking `xsd:string` values) can qualify, in addition to native numeric RDF datatypes. Do not weaken validation to accept arbitrary strings, units, time offsets, NaN, INF/-INF, overflow, or malformed numeric values. Ensure the same eligibility semantics are used for provider discovery, FCT count projections, and result filtering. Add focused tests for native numeric values, signed decimals, exponent notation, boundary/overflow cases, invalid lexical forms, and mixed datatype populations; verify against supported graph servers.
  - Current implementation reference: `graph/numeric/provider.ttl`, `src/lib/client-facet-providers.ts`, `src/lib/virtuoso-numeric-coercion.ts`, `src/lib/fct-count-sparql.ts`, and `src/lib/fct-sparql-translator.ts`.
  - Known gap: the provider shape and client validation currently gate eligibility on `mui:inferredDatatype` values from a native numeric datatype list. The lexical coercion helpers and FCT compiler support exist, but numeric-looking string evidence is not yet connected to provider acceptance.

**Completion criteria for both items:** focused regression tests pass; GitHub Actions production build passes; live provider discovery and filtering are verified; the source-derived candidate UI graph is generated and supplied for user Resemblance comparison for every UI-affecting change. Keep compiler/provider-only changes separate where possible, but still generate a candidate graph whenever a change affects the UI graph.
