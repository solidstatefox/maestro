# Tensor executor (Stage 4)

The Stage 4 library consumes the exact materialized Stage 3 plan. It neither opens a new application mode nor acquires data, changes a live query, owns a state machine, mounts a chart, or paginates. Stage 5 supplies the approved Perspective's existing mount signal, registry and authorized transport.

```ts
import { executeTensorPlan } from '@/lib/tensor/executor';

const result = await executeTensorPlan(materialized, registry, {
  maxComparisons: comparisonBudget, // explicit Sheet-controlled budget in Stage 5
  batchSize: 256,
  signal: approvedMountSignal,
});
```

The registry and any remote adapters must be bound to that same authorized signal. The executor checks cancellation before work, after registry awaits, at cooperative event-loop yields and before returning the complete evaluation. It cannot cancel an independently constructed, uncooperative remote adapter. Work is bounded by the compiler's evidence-row budget and an explicit pair-comparison budget (terminal and recursive pairs). Neither is a display limit. Any invalid evidence, failed function, unsupported input, budget excess or cancellation throws, with no partial result published. This is a scalar reference executor with per-feature batched terminal comparisons; cross-candidate batching/worker or server acceleration can follow without changing the scalar comparison API.

## Scoring

For each canonical relationship branch, compare each positive-weight prototype feature with every distinct observed candidate object in that same correlated predicate/direction branch. Recursively complete each real child polygon before using its scalar score. Do not merge attributes from different child resources. Independently take each row maximum; candidate objects may win multiple rows. Stable RDF term key order breaks ties for `first`; `all` retains every exact tie. Angular interpolation belongs to Stage 5 geometry; it is not a numerical input.

Terminal pairs resolve the exact metric and normalization versions via the Stage 1 RDF registry. The executor converts typed numeric literals (finite IEEE-754, safe integral values), string/language literals, timezone-qualified dateTime literals, RDF term identities, and named resource/predicate IRIs to the existing kernel contracts. It does not infer a vector, point or set from arbitrary strings. A trusted caller-supplied structured operand codec can support those contracts; Stage 5 must provide verified data representation before offering those choices. Live Virtuoso graph and embedding adapters remain capability gated. An invalid typed operand or backend error is a failure, not missing evidence.

The default polygon aggregate is registry-owned weighted radial RMS: Phi = 1 - sqrt(sum(w*(1-q)^2)/sum(w)). Alternate registered aggregation functions are supported. Axis-owned adequacy threshold and four nonnegative strengths determine the under/over terms exactly as declared in `graph/tensor/specification.ttl`:

- Us: weighted semantic shortfall relative to tau.
- Uc: positive prototype cardinality shortfall.
- Es: mean unmatched semantic mass of distinct observed candidate columns, based on column maxima.
- Ec: positive candidate cardinality excess.

These measures and their axis strengths feed the registered polygon specification function, default exponential attenuation. Axis-local penalties override specification function default parameter values. Positive active features participate; excluded features and zero weights do not contribute. The group weights are scaled against the greatest active feature weight (the ratios are unchanged). Zero-strength penalties leave the base score unchanged. MissingZero gives a zero coordinate without inventing a winner. MissingUnknown propagates indeterminacy (including when an unresolved child pair could have won). MissingExclude removes the missing feature and renormalizes; an entirely excluded polygon is indeterminate. MissingReject rejects the affected polygon; rejected child pairs are ineligible for parent pooling. Candidate cardinality counts observed distinct objects, including objects whose child comparison was rejected; a column with no eligible match has zero closeness. Only the four distributed missing policy contracts v1.0.0 are executable.

## Outputs

`ranked` contains all scored roots in descending score order, using the exact RDF identity key for deterministic ties. `unresolved` and `rejected` contain explicit root traces without invented numeric scores. `populationSize` includes all three categories. `complete` means evaluation of complete evidence finished, not that every root has a score; `allScored` distinguishes that. Stage 5 must present unknown/rejected outcomes explicitly and must not describe a numeric subset as an all-scored population. A verified empty population returns an empty complete result. The immutable result is scoped by the compiler's rank key and evidence response identity (not a cross-session cache key).

Each trace contains prototype and candidate RDF terms, branch IDs, witness row indices, exact registry function/implementation/version and metadata, raw distances/similarities, normalized pair values, child traces, row winners, feature weights, missing markers, cardinalities, four specification measures, aggregate and final score. A provider can use this to render the current Results page, draw recursive polygons and map a resource vertex to its canonical Query Tree node without reranking.

Stage 3's unsupported compiler semantics remain unchanged. Stage 5 owns approval-gated dispatch, Axis UI, query actions, structured operand discovery, Sheet settings, Spider geometry and Results publication. Stage 6 owns complete integration verification.
