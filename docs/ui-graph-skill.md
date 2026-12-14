# Maestro UI graph skill

## Purpose and approval model

Use versioned, source-derived RDF UI graphs as Maestro's regression and review evidence. The user accumulates these graphs in their Personal Graph, ranks candidates against the approved prototype, inspects divergences, and decides whether to approve them.

main is the sole approval authority. A PR merge into main is acceptance of the reviewed UI shape. The resulting main commit becomes the next approved prototype. A feature candidate is never approval.

## Mandatory graph workflow

1. Determine the exact UI source files touched by the proposed change.
2. Generate the prototype from the feature branch's merge-base with main; generate the candidate from the exact feature source commit.
3. Store immutable snapshots in graph/ui/versions/ as prototype-<source-commit-sha>.ttl and candidate-<source-commit-sha>.ttl. A push to main captures its exact accepted commit as a prototype snapshot.
4. Generate each graph by checking out and extracting the exact source commit named by its filename.
5. Do not embed Git commit SHA, branch name, candidate/prototype status, or mutable approval state in RDF. The filename is the external association key. The process that retrieves/imports a graph must attach it to the exact Git commit identified by the filename. The commit containing the snapshot file is not necessarily the source commit represented.
6. Never overwrite an existing snapshot. Keep all historical snapshots.
7. Load prototype and candidate into the user's Personal Graph and run the user's Resemblance query. Present actual results and divergences for review.
8. The user's PR acceptance/merge into main is the approval event. A merge-result snapshot becomes the new approved prototype. Feature branches compare against their merge-base with main, not an unrelated newer main tip.

## Tensor metric and aggregation policy

For every predicate whose RDF range is a CSS-class resource, whose values represent CSS class names/tokens, or whose values store shadcn component or HTML component attribute values:

- Use registered mui:LevenshteinDistance (unit-cost insertions, deletions, substitutions over Unicode code points).
- For predicates such as ui:usesCssClass or ui:targetsCssClass, compare ui:classToken lexical value, not the encoded class IRI.
- Use Levenshtein for direct class-token/class-expression values and every shadcn/HTML component attributeValue. Attribute names remain exact-match.
- Use registered mui:LinearNormalization unless the user later tunes normalization.
- Set root aggregation explicitly to mui:WeightedRadialRMS.
- Do not invent feature weights or specialized specifications; leave importance tuning for later.

For all other scored UI-semantic predicates, use exact-match semantics. Every scored predicate needs an explicit axis. Exclude source/provenance metadata such as source lines, extraction scope and source revision: these are not visual divergence. Tensor axis metadata belongs under axis and is stripped by the normal FCT compiler; prototype authoring performs no RDF graph writes.

## Scope and regression policy

Use the TypeScript compiler API graph generator. Include only source files actually touched, not the entire repository. The graph describes source JSX templates, not every runtime state.

The UI graph protocol replaces test-based regression for this workflow. Do not add or run test cases. Keep test-bearing GitHub Actions workflows manual-only on this branch. Non-test verification remains expected: production builds, type checks, lint, graph generation, and non-test workflows.

## Review caveat

A graph change is evidence for review, not automatic proof of visual equivalence. CSS cascade, Tailwind compilation, responsive states, themes, and runtime data/state can affect appearance beyond static JSX.