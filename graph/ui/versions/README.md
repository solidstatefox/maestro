# Versioned Maestro UI graph archive

These files are retained as legacy import copies while their exact source-commit snapshots are migrated to Git notes.

- `prototype-76e6ac00b287f359b9be9cc0be7b2fab40f77645.ttl` — pinned prototype baseline.
- `candidate-fd84b4e930dd442f88bbcff89d38c985e256a53f.ttl` — candidate for the numeric/temporal facet plumbing change.

Both roots record their own `ui:sourceRevision` and the original four-file extraction scope:

- `src/canvas/left/filter.tsx`
- `src/canvas/left/filter-pane.tsx`
- `src/canvas/left/personal-date-facet.tsx`
- `src/canvas/left/personal-numeric-facet.tsx`

Canonical migrated copies are stored in `refs/notes/ui-graphs-v1`. New scoped prototype/candidate snapshots are stored in `refs/notes/ui-graphs-v2`, attached to exact source commits. Export with:

```sh
git notes --ref=refs/notes/ui-graphs-v1 show <source-commit> > <source-commit>.ttl
git notes --ref=refs/notes/ui-graphs-v2 show <source-commit> > <source-commit>.ttl
```

Do not overwrite notes or delete these archive files until migration is verified. `main` is the approval authority; its merge-result commit receives its own snapshot.