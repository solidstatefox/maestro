# Maestro source models

`model.ttl` is the top-level RDF resource for one source commit. It links only directory models generated for that commit.

Each `<source-directory>/model.ttl` mirrors a directory beneath the repository's `src/` tree and describes every source file changed in that directory by the commit. It records source status, SHA-256, byte length, line count, language, and commit provenance. Files directly beneath `src/` are represented in `root/model.ttl`.

Git history is the version history. There is no fixed prototype branch: consumers choose their prototype/candidate branches or commits and gather the corresponding `graph/src` models into their candidate population. The workflow writes only directories touched by the source commit; the root model links only those directory models.
