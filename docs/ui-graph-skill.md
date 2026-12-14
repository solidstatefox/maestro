# Maestro UI graph skill

## Purpose and approval model

Use source-derived RDF UI graphs as Maestro's regression and review evidence. The user accumulates graph models from selected Git commits in their Personal Graph, chooses a prototype source, ranks candidate commits against that prototype, inspects divergences, and decides whether to approve them.

`main` remains the normal and authoritative approval path: merging a reviewed PR into `main` accepts the reviewed UI shape. The user chooses which commit supplies the prototype; `main` is the expected default, not a hard-coded requirement. A feature-branch model is candidate evidence, never approval by itself.

## One commit-versioned source graph

There is one graph layout: `/graph/src/`. Do not create or maintain a parallel `graph/ui/versions/` archive, separate prototype/candidate snapshot files, or generated files named for a role such as `prototype-<sha>.ttl` or `candidate-<sha>.ttl`.

For each source commit being modelled, the graph tree mirrors only the source directories containing files touched by that commit:

- Put a `model.ttl` at `/graph/src/model.ttl`. This is the top-level model and contains the top-level RDF resource for the source graph.
- Put a `model.ttl` in each source directory in which one or more files were touched, for example `/graph/src/canvas/model.ttl` or `/graph/src/canvas/left/model.ttl`.
- Each directory's `model.ttl` describes the current source model for all files touched directly in that directory in that commit. The root model is the graph entry point and represents the top-level source model.
- Create only the directories needed for touched source files. Do not create empty directory placeholders or models for untouched directories.
- Keep the graph scoped to source files actually touched; do not model the entire repository merely because a commit exists.
- The model files are committed with the source change and are generated from the exact source tree represented by that Git commit. Git history is the version store: the same `/graph/src/**/model.ttl` paths at different commits represent different source models.
- Each model describes the current state at its commit, not a patch or delta. Do not append historical triples from earlier commits to the current model.

The source commit is identified by the Git commit from which the `/graph/src/` tree is retrieved. Do not embed commit SHA, branch name, candidate/prototype status, or mutable approval state in RDF. The retrieval/import process must retain the association between each retrieved graph tree and its exact Git commit.

## Prototype and candidate population

1. Determine the exact source files touched by each commit to be modelled.
2. Generate or update the relevant `/graph/src/**/model.ttl` files from that commit's source tree, preserving the directory layout and including only touched directories.
3. To choose a prototype, retrieve the `/graph/src/` tree from the user's selected commit. The expected default is a commit on `main`; the user may choose another commit.
4. To build a candidate population, retrieve the `/graph/src/` tree from every commit the user selects for that population. Do not synthesize candidate snapshots in a separate directory. Keep each imported model associated with its source commit.
5. Load the selected prototype and candidate population into the user's Personal Graph and run the user's Resemblance query. Present the actual results and divergences for review.
6. The user decides which commits belong in the candidate population and which commit supplies the prototype. Do not silently substitute the latest `main`, a merge-base, or a branch tip for the user's selected source commit.
7. A reviewed PR merge into `main` remains the approval event. The resulting commit's `/graph/src/` tree is available as a future prototype source.

## Tensor metric and aggregation policy

For every predicate whose RDF range is a CSS-class resource, whose values represent CSS class names/tokens, or whose values store shadcn component or HTML component attribute values:

- Use registered `mui:LevenshteinDistance` (unit-cost insertions, deletions, substitutions over Unicode code points).
- For predicates such as `ui:usesCssClass` or `ui:targetsCssClass`, compare `ui:classToken` lexical value, not the encoded class IRI.
- Use Levenshtein for direct class-token/class-expression values and every shadcn/HTML component `attributeValue`. Attribute names remain exact-match.
- Use registered `mui:LinearNormalization` unless the user later tunes normalization.
- Set root aggregation explicitly to `mui:WeightedRadialRMS`.
- Do not invent feature weights or specialized specifications; leave importance tuning for later.

For all other scored UI-semantic predicates, use exact-match semantics. Every scored predicate needs an explicit axis. Exclude source/provenance metadata such as source lines, extraction scope and source revision: these are not visual divergence. Tensor axis metadata belongs under `axis` and is stripped by the normal FCT compiler; prototype authoring performs no RDF graph writes.

## Scope and regression policy

Use the TypeScript compiler API graph generator. Graphs describe source JSX templates, not every runtime state. Generate models only for touched source files and only in directories containing touched files.

The UI graph protocol replaces test-based regression for this workflow. Do not add or run test cases. Keep test-bearing GitHub Actions workflows manual-only on this branch. Non-test verification remains expected: production builds, type checks, lint, graph generation, and non-test workflows.

## Review caveat

A graph change is evidence for review, not automatic proof of visual equivalence. CSS cascade, Tailwind compilation, responsive states, themes, and runtime data/state can affect appearance beyond static JSX.
