# Maestro UI graph

The UI graph is a source-derived RDF model of the current React/Next.js UI.

## What is represented

- React component definitions, JSX instances, ownership and nesting.
- Imported local component invocation relationships.
- JSX attributes and class expressions.
- Static CSS class tokens, checked-in stylesheets, selectors and declarations.
- Source paths and line numbers for traceability.

The graph describes source-level JSX templates. It does not enumerate every runtime repetition, conditional rendering path, provider value, or browser-only state.

## Generate and check

Run from the repository root:

    npm.cmd run ui:graph
    npm.cmd run ui:graph:check

The working graph is graph/ui/maestro-ui.ttl. Immutable review snapshots are stored under graph/ui/versions/.

## Versioned graph regression and approval

The GitHub Actions workflow checks out the exact source commit being captured and writes an immutable Turtle file:
- prototype-<commit-sha>.ttl: approved main snapshot, or the merge-base snapshot used as a feature's starting point.
- candidate-<commit-sha>.ttl: feature-branch candidate generated from that exact feature commit.
- A push to main captures the accepted main commit as a new prototype snapshot.

The commit SHA is deliberately not embedded in RDF. The versioned filename is the external association key: the importer/retrieval process must associate the file with the commit SHA in its filename when attaching the graph to the corresponding Git commit. Do not infer the represented commit from the later commit that happens to contain the graph file.

The workflow never overwrites an existing snapshot. Historical candidates and prototypes remain available for Personal Graph import. main is the sole approval authority: PR review and merge accept the proposed UI shape; the merge-result commit becomes the next approved baseline. A feature branch compares against its merge-base with main.

## Authoring and review protocol

1. Identify the exact UI source files affected by a change. Generate the prototype scoped to those files.
2. Generate a candidate from the proposed source commit, using the same extraction scope.
3. Keep both graph files in graph/ui/versions/; never rewrite an existing snapshot.
4. Import both graphs into the user's Personal Graph. The import process associates each graph with the source commit identified by its filename; commit identity is not an RDF predicate.
5. Run the user's Resemblance query and inspect the actual divergence.
6. Present the candidate and resemblance results for user review. PR merge into main is the approval event.
7. UI graphs are the regression evidence. Do not add or run test cases. Production builds, type checks, lint, graph generation, and non-test workflows remain permitted.

A graph comparison is evidence for review, not automatic proof of visual equivalence. CSS cascade, Tailwind compilation, responsive states, themes, and runtime data/state can affect appearance beyond static JSX.