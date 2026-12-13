# Versioned Maestro UI graphs

Immutable, scoped UI source graphs are stored here. File names include the
actual source commit represented by the graph:

- `prototype-<source-commit>.ttl`: source state before a proposed change.
- `candidate-<source-commit>.ttl`: proposed source state.

Each graph root records `ui:sourceRevision` and its exact extraction scope.
Never overwrite a version. Load accumulated versions into the Personal Graph
and compare each candidate against its prototype with the approved
Resemblance query before accepting visible UI divergence.
