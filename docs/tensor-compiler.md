# Tensor compiler (Stage 3)

Stage 3 is a headless library. No new application mode, provider, XState actor, proxy endpoint or numerical scoring is introduced. Existing approved-provider execution will supply transport in Stage 5.

## Authoring

The authoritative FCT query keeps its existing canonical IDs. Metadata lives under `axis`. A direct empty `axis` child of a `value` marks a hard value binding; an unmarked enabled constant value is a prototype feature. A root constant is exemplar provenance, not a candidate constraint. Relationship branches with prototype descendants are optional evidence unless their hard constraints require the original correlated relationship binding. The prototype has a synthetic blank-node root; nested structural prototypes have synthetic child blank nodes. No RDF graph writes are involved.

Example relationship metadata (canonical IDs are assigned by the existing query allocator):

```xml
<axis>
  <metric iri="gttp://ggg.maestro.ecosys/ns/ui#AbsoluteDistance"/>
  <normalization iri="gttp://ggg.maestro.ecosys/ns/ui#LinearNormalization">
    <param name="scale" value="20000"/>
  </normalization>
  <features><feature ref="f" weight="0.6"/></features>
  <penalty threshold="0.8">
    <semantic under="2" over="3"/>
    <cardinality under="4" over="5"/>
  </penalty>
</axis>
```

Function elements accept an optional `version` and registry-declared `param` children. Defaults: RDF term identity, the metric's registered normalization, unit feature weights, MissingZero, first tie, threshold 0.5, four zero penalties; weighted radial RMS and exponential specification. Recursive axes consume child closeness directly. Root axis permits polygon aggregation and specification. A recursive axis cannot discard descendants. Invalid or unavailable definitions fail closed. Exact authoring snapshots retain metadata; ordinary data clones strip it. Pure view relocation changes configuration focus, not root ranking identity. `rankKey` is a configuration identity, not a cross-session execution cache key.

## Compiler API

`src/lib/tensor/execution-plan.ts` exports `compileTensorExecutionPlan(tree, registry, maxRows)` and `compileTensorExecutionPlanFromXml(xml, registry, maxRows)`. These return the extracted prototype, detached population, evidence projection and SPARQL. The existing FCT compiler preserves hard constraints and graph scope. The projection includes root and actual descendant bindings in the same solution. `maxRows` is an explicit work ceiling, not a display page. The count witness and row ceiling prevent a truncated result from appearing complete; consumers must also report actual partial-response diagnostics and use a unique response scope. `materializeTensorExecutionPlan(plan, response, signal)` decodes complete evidence and expands ragged, parent-correlated candidates. No similarity values are calculated. The consumer must supply the real authorized transport, response status and partial evidence, not invent them.

The Sankey branch types, typed terms, edge assembly and descendant acquisition utilities are shared. Tensor uses a complete correlated SPARQL projection instead of the visualization's capped per-branch acquisition. Ordinary Sankey retains its existing presentation budgets.

## Explicit boundaries

Status federation, scoring relationships with OR, exclusion or derivation, nested text and class structures not supported by the FCT compiler, nonconstant unmarked values, and persisted response-local bnode prototypes fail closed. Unsupported semantics are not approximated. Axis edits are not exposed in the UI until Stage 5; stale feature references are rejected, not silently repaired. Native endpoint behavior, locked-dependency integration, and provider/browser behavior require subsequent verification. Stage 4 owns scoring, fixed Cartesian correspondence and max pooling, penalties, traces and root ranking. Stage 5 owns approval-gated dispatch, axis editor and Spider integration.
