# Maestro UI graph skill

## Purpose

Use versioned, source-derived RDF UI graphs as Maestro's regression and review evidence. The user accumulates these graphs in their Personal Graph, ranks candidates against their prototype, inspects divergences, and decides whether to approve them.

## Mandatory workflow

1. Determine the exact source files that a proposed UI change will touch.
2. Generate a prototype UI graph scoped only to those files. The prototype dataset root must record the actual source commit SHA.
3. Extract the relevant component, JSX-instance, CSS-class, selector, and attribute fields into the prototype form.
4. Author the graph blank node and an FCT `<query>` that queries against that blank node. Do not author only an unbound query.
5. Add explicit `<axis>` elements for every predicate being compared. Do not rely on implicit axis defaults.
6. By default, axes use the existing exact-match semantics: verify the registered `mui:OntologicalDistance` and `mui:ExactMatchNormalization` identifiers in the active Tensor registry before authoring.
7. Apply the UI string metric policy below where it overrides exact match.
8. Generate a candidate UI graph from the proposed source state. Its dataset root must record the actual source commit SHA.
9. Attach immutable prototype and candidate graph content to the exact source commit with Git notes. Never overwrite an existing note.
10. Load accumulated versions into the user's Personal Graph and run the user's Resemblance query. Present the candidate graph and query results for review.
11. Ask for explicit user approval before committing or merging a visible UI divergence. A candidate graph is evidence for review, not approval.
12. Keep the normal FCT compiler contract: axis metadata belongs under `<axis>` and is stripped from the data query. Tensor prototype authoring itself performs no RDF graph writes.

## Metric and aggregation policy

For every predicate whose RDF range is a CSS-class resource, whose values represent CSS class names/tokens, or whose values store shadcn component or HTML component attribute values:

- Use the registered `mui:LevenshteinDistance` metric (unit-cost insertions, deletions, and substitutions over Unicode code points).
- When a predicate such as `ui:usesCssClass` or `ui:targetsCssClass` points to a `ui:CSSClass` resource, compare its `ui:classToken` lexical value; do not compare the encoded class IRI as a string.
- Use Levenshtein for direct class-token/class-expression values (including JSX `className`/`class`) and for every shadcn/HTML component `attributeValue`. Attribute names such as `ui:attributeName` remain exact-match features.
- Use the metric's registered `mui:LinearNormalization` default unless the user later tunes normalization.
- Use the base/default `mui:WeightedRadialRMS` aggregation (the registered weighted radial root-mean-square aggregation).
- Do not substitute Damerau-Levenshtein or exact-match normalization for these predicates.
- Keep weights and more specialized specifications open for later tuning; do not invent importance weights.

This is a deliberate override to the general exact-match default. Score only UI-semantic fields. Do not create axes for source/provenance metadata such as `ui:sourceLine`, `ui:sourceStartLine`, `ui:sourceRevision`, or `ui:extractionScope`; line shifts are not visual divergence.

For all other scored UI-semantic predicates, use exact-match semantics until the user explicitly changes the policy. Every scored predicate must have an explicit `<axis>`; the root aggregation must be explicitly set to `mui:WeightedRadialRMS`.

## Graph versions and provenance

Git notes are the canonical immutable store. Graph content is attached to the exact source commit represented by the snapshot:

- `refs/notes/ui-graphs-v1` preserves migrated snapshots from the former version files.
- `refs/notes/ui-graphs-v2` stores new scoped prototype and candidate snapshots.

Each graph root records `ui:sourceRevision`, the exact extraction scope, and generator provenance. Export with `git notes --ref=refs/notes/ui-graphs-v2 show <source-commit> > <source-commit>.ttl` (use `ui-graphs-v1` for legacy snapshots). Source revision is the commit represented by the graph, not the later commit that generated or stored the note. Never overwrite an existing note. Keep legacy files until migration is verified.

## Scope and evidence

The graph generator accepts explicit `--file`, `--source-revision`, and `--output` arguments. For a proposed patch, include only the UI source files actually touched, not the entire repository. A scope may include TSX and CSS files. Dynamic expressions remain source expressions; do not claim that source graphs enumerate all runtime UI states.

## Regression policy

The UI graph protocol replaces test-based regression for this workflow. Do not add or run test cases. Keep test-bearing GitHub Actions workflows manual-only on this branch so source pushes do not start tests implicitly. Non-test verification remains expected and permitted: production builds, type checks, lint, graph generation, and non-test GitHub Actions workflows.

## Review and approval

A candidate may contain expected structural changes even when the implementation is primarily plumbing. Show the candidate graph and the actual resemblance-query results; explain the divergences without deciding on the user's behalf. Never silently accept a visible UI change.
