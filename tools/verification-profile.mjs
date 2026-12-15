/** Shared, explicit verification policy. `npm test` is always Full; ordinary
 * builds default to Targeted. Additional patch tests are additive, never a way
 * to bypass the invariant suite. No git/diff heuristic or shell globs. */
import { relative, resolve, sep } from 'node:path';
export const PROFILES = Object.freeze(['Fast', 'Targeted', 'Full']);
export function verificationProfile(value) {
  if (value === undefined) return 'Targeted';
  const found = PROFILES.find(p => p.toLowerCase() === String(value).toLowerCase());
  if (!found) throw new Error(`Unknown verification profile: ${value}`);
  return found;
}
export const CORE_TARGETS = Object.freeze([
  'app-lifecycle-phase-a.test.ts',
  'app-lifecycle-phase-b.test.ts',
  'app-lifecycle-phase-c.test.ts',
  'app-lifecycle-phase-d.test.ts',
  'app-lifecycle-phase-e.test.ts',
  'maestro-actor-query-authority.test.cjs',
  'maestro-auth-teardown.test.cjs',
  'maestro-session-indexeddb-lifecycle.test.cjs',
  'maestro-exclusive-view-queue.test.cjs',
  'maestro-global-cancel-durable-groups.test.cjs',
  'maestro-initialization-transport-authority.test.cjs',
  'maestro-provider-supervisor-runtime.test.ts',
  'maestro-provider-validation-runtime.test.ts',
  'maestro-query-context-provider-candidates.test.cjs',\n  'maestro-policy-registry.test.cjs',\n  'maestro-perspective-query-validation-split.test.cjs',\n  'phase3-completion-lifecycle.test.cjs',\n  'maestro-status-ods-client-join-perspectives-regression.test.mjs',\n  'maestro-facet-provider-progress-contract.test.cjs',
  'maestro-managed-graph-seed.test.cjs',
  'maestro-provider-furniture-bridge.test.cjs',
  'maestro-map-axis-derived-editor-followup.test.cjs',
  'maestro-provider-workspace-furniture.test.ts',
  'maestro-xstate-final-transitions.test.ts',
  'maestro-verification-profile.test.mjs',
]);
// Current development subsystem. Later patches may extend this explicit list.
export const ACTIVE_TARGETS = Object.freeze([
  'maestro-inline-derived-analysis.test.cjs',
  'maestro-regex-derived-column-observations.test.ts',
  'maestro-record-literal-monospace.test.mjs',
  'maestro-theme-glide-presentation.test.mjs',
  'maestro-theme-indexeddb-bootstrap.test.mjs',
  'maestro-fct-ordering-context.test.mjs',
  'maestro-phase1-v021-groupby-contract.test.cjs',
  'maestro-personal-facet-href.test.ts',
  'maestro-private-fct-protocol-variables.test.ts',
  'maestro-glide-breadcrumb-headers.test.mjs',
  'maestro-function-analysis-standing-todos.test.cjs',
  'maestro-derived-facet-edit-multivariate.test.ts',
  'maestro-numeric-selected-scope-no-optional-bind.test.ts',
  'maestro-derived-function-chain.test.ts',
  'maestro-function-chain-workspace-page-types.test.cjs',
  'maestro-lifecycle-scope.test.ts',
  'maestro-empty-configure-query.test.cjs',
  'maestro-left-pane-skeleton-restore.test.cjs',
  'maestro-facet-provider-progress.test.ts',
  'maestro-facet-provider-progress-contract.test.cjs',
  'maestro-error-propagation-health-tray.test.cjs',
  'maestro-fct-letter-leading-ids.test.mjs',
  'maestro-fct-query-dependencies.test.cjs',
  'maestro-fct-query-version-0-8.test.cjs',
  'maestro-personal-facet-counted-population.test.ts',
  'maestro-home-reset-sort.test.cjs',
  'maestro-sort-kind.test.cjs',
  'maestro-share-query-url.test.cjs',
  'maestro-bookmark-host-handoff-2026.test.cjs',
  'maestro-url-xstate-restoration-terminal.test.cjs',
  'maestro-tensor-custom-aggregation.test.cjs',
  'maestro-tensor-math-dependencies.test.cjs',
  'maestro-tensor-provider-bindings.test.cjs',
  'maestro-shared-codeblock-theme-and-aggregation-preview.test.cjs',
  'maestro-tensor-kernels.test.ts',
  'maestro-string-metrics-wasm-preparation.test.mjs',
  'maestro-iri-constant-propagation.test.ts',
  'maestro-iri-constant-ast.test.cjs',
  'maestro-tensor-registry-rdf.test.ts',
  'tensor-catalog.test.ts',
  'maestro-tensor-compiler.test.ts',
  'maestro-tensor-executor.test.ts',
  'maestro-property-synset.test.ts',
  'maestro-resemblance-provider.test.cjs',
  'maestro-resemblance-scale.test.cjs',
  'maestro-resemblance-abort-boundary.test.cjs',
  'maestro-overview-xstate-connections.test.ts',
  'maestro-overview-xstate-metrics.test.ts',
  'maestro-overview-xstate-ownership.test.mjs',
  'maestro-overview-text-matches.test.mjs',
  'maestro-overview-scoped-labels.test.mjs',
  'maestro-20261124-graph-server-history.test.cjs',
  'maestro-personal-perspective-abort-regression.test.mjs',
  'maestro-tensor-catalog-boundary.test.cjs',
  'maestro-facet-benchmark-results.test.mjs',
  'maestro-todo-hardening.test.mjs',
  'maestro-facet-upstream-diagnostics.test.cjs',
  'maestro-provider-page-contract.test.cjs',
  'maestro-post-deployment-todos.test.cjs',
  'maestro-post-accepted-regressions.test.mjs',
  'maestro-todos-2026-11-17.test.mjs',
  'maestro-transported-count-guest-eurio-labels.test.cjs',
  'maestro-value-reference-and-lifecycle.test.cjs',
  'maestro-compiler-history-bookmark-todos.test.cjs',
  'maestro-graph-manager-axis-followup.test.cjs',
  'maestro-bnode-lazy-fetch.test.cjs',
  'maestro-appbar-broom-home.test.cjs',
  'maestro-20261124-provider-transport-followup.test.cjs',
  'maestro-phase1-v030-perspective-discovery.test.cjs',
  'maestro-perspective-eligibility.test.cjs',
  'maestro-spider-selection.test.cjs',
  'maestro-restored-view-wait.test.ts',
  'maestro-restored-view-readiness.test.cjs',
  'maestro-xstate-wait-page.test.cjs',
  'maestro-all-alert-dialog-footers.test.cjs',
  'maestro-client-memory-bounds.test.cjs',
  'maestro-query-health-actor.test.ts',
  'maestro-skos-tree-independent-lifecycle.test.ts',
  'maestro-glide-compare-dot-alignment.test.cjs',
  'maestro-graph-server-metadata-lifecycle.test.cjs',
  'maestro-graph-server-reasoning-capabilities.test.cjs',
  'maestro-selected-startup-facet-regressions.test.cjs',
  // Covers shared Record URI labels, protected graph discovery, and Theme icon.
]);
export function selectVerificationTests(discovered, testDir, profile, additional = []) {
  profile = verificationProfile(profile);
  if (profile === 'Fast') return [];
  if (profile === 'Full') return [...discovered];
  const index = new Map(discovered.map(p => [relative(testDir, p).split(sep).join('/'), p]));
  const requested = [...new Set([...CORE_TARGETS, ...ACTIVE_TARGETS, ...additional])];
  return requested.map(name => {
    if (typeof name !== 'string' || !name || resolve(testDir, name) !== resolve(index.get(name) ?? testDir) || !index.has(name)) throw new Error(`Missing or invalid targeted test: ${name}`);
    return index.get(name);
  }).sort();
}
export function buildVerificationProfile(argv, env = process.env) {
  if (!argv.length) return 'Full'; // explicit npm test never inherits a build profile
  if (argv.length === 1 && argv[0] === '--build') return verificationProfile(env.MAESTRO_VERIFICATION);
  if (argv.length === 2 && argv[0] === '--profile') return verificationProfile(argv[1]);
  throw new Error('Usage: run-tests.mjs [--build | --profile Fast|Targeted|Full]');
}
