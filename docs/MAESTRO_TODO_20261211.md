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
- [ ] Replace the bespoke Inference and Sponger discovery-error presentation with the standard application-wide error popover; remove the section-specific copy button.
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

- [ ] Keep the existing explanatory text in the Inference and Sponger Settings section, but remove the bespoke inline red discovery-error message.
- [ ] Present discovery failures through the normal application-wide error popover pattern, reusing its established styling and interaction rather than introducing section-specific error UI.
- [ ] Ensure the popover contains the complete error detail, including Virtuoso/SPARQL request and response diagnostics (request URL, method, headers/body, response status, headers, and response body where available).
- [ ] Remove the bespoke Inference and Sponger copy button from the section; rely on the standard error-popover copy affordance. Do not add a separate copy button beside the explanation or error field.


## Inference and Sponger capability discovery authority regression (2026-12-11)

- [ ] Fix Graph-server capability discovery reporting `Query has no explicit active XState workspace/view authority` for endpoints that should be independently probed. Trace the discovery request through the active XState workspace/view lifecycle and provide the real, current authority context; do not bypass the authority guard or manufacture authority headers.
- [ ] Ensure capability options are scoped to the currently selected endpoint. Do not reuse URIBurner (UB) capabilities for other endpoints merely because their own discovery failed; distinguish “probing failed” from “endpoint does not support Virtuoso”.
- [ ] Correct UK Parliament endpoint identification: investigate why it is still classified as non-Virtuoso while other endpoints fall back to URIBurner options. Base the classification on that endpoint's own successful identity/capability evidence, not stale metadata or a failed probe.
- [ ] Add regression tests covering active XState workspace/view authority, endpoint-specific capability isolation, discovery failure versus unsupported capability, and correct UK Parliament / Virtuoso identity classification.
