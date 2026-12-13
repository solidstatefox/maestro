# Versioned Maestro UI graphs

Immutable, scoped UI source graphs are preserved here. File names include the actual source commit represented by each graph:

- `prototype-76e6ac00b287f359b9be9cc0be7b2fab40f77645.ttl` — pinned prototype baseline.
- `candidate-fd84b4e930dd442f88bbcff89d38c985e256a53f.ttl` — candidate for the numeric/temporal facet plumbing change.

Both graph roots record their own `ui:sourceRevision` and the same explicit four-file extraction scope:

- `src/canvas/left/filter.tsx`
- `src/canvas/left/filter-pane.tsx`
- `src/canvas/left/personal-date-facet.tsx`
- `src/canvas/left/personal-numeric-facet.tsx`

The candidate is a source snapshot, not approval. The user loads accumulated versions into the Personal Graph and ranks each candidate against the prototype.

## Current candidate comparison note

The current prototype and candidate contain 1,786 triples each. After normalizing away source-line metadata and the source-revision literal, the remaining component, JSX, attribute, CSS-class, and composition statements match. The observed graph delta is limited to source-line/source-start-line metadata and source revision; this is consistent with a plumbing change that does not intentionally alter rendered UI. Do not treat this static comparison as the user's approval or as a substitute for their Personal Graph Resemblance query.

Never overwrite an existing prototype or candidate. Add new source-revision-named files for later changes.
