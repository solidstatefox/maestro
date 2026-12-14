# UI graph vocabulary

This directory contains the RDF vocabulary and SHACL shapes used to describe and validate Maestro UI metadata:

- `maestro-ui-ontology.ttl` defines the UI graph vocabulary.
- `maestro-ui-shapes.ttl` defines validation shapes for that vocabulary.

These are schema artifacts, not commit-versioned source snapshots. The old `graph/ui/versions/` candidate/prototype history has been removed and must not be recreated.

**The authoritative commit-scoped source model is under `graph/src/`.** Its top-level `model.ttl` links only the directory models touched by the represented source commit. Git history provides the version history; consumers select the commits they want and gather their `graph/src` models into a candidate population.

For a temporary, current UI composition inspection, `npm.cmd run ui:graph` and `npm.cmd run ui:graph:check` remain available. They do not create candidate/prototype snapshots and are not part of the source-model history.
