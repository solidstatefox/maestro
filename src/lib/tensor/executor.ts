/** Pure, root-scoped numerical executor. The approved consumer owns transport,
 * registry capabilities, cancellation and work limits. No chart geometry or paging. */
import type { SankeyTerm } from "../sankey-coverage";
import { sankeyTermKey } from "../sankey-query-tree";
import type { AxisSpecification, FunctionReference, PolygonSpecification } from "./axis-specification";
import type { PrototypeAxis, PrototypeFeature } from "./compiler";
import type { CandidateAxis, CandidateTensor, CandidateObject } from "./evidence";
import type { materializeTensorExecutionPlan } from "./execution-plan";
import { MUI, type TensorRegistry } from "./registry";

import { snapshotMaestroKinds, type MaestroKindSnapshot } from "../maestro-kinds";
import { resolveTensorOperand, type ResolvedOperand, type OperandInterpretation } from "./operand";

export type MaterializedTensorPlan = ReturnType<typeof materializeTensorExecutionPlan>;
export type TensorExecutorOptions = Readonly<{
  maxComparisons: number;
  batchSize?: number;
  kinds?: MaestroKindSnapshot;
  signal?: AbortSignal;
  /** Trusted, synchronous domain codec for structured RDF values only. No implicit JSON/list interpretation. */
  decodeStructuredOperand?: (term: Readonly<SankeyTerm>, inputKind: string) => unknown;
}>;
export type ScoreState = "scored" | "unknown" | "rejected";
type FeatureState = ScoreState | "excluded" | "zero-weight";
export type FunctionTrace = Readonly<FunctionReference & { implementation: string; implementationVersion: string; entryPoint: string }>;
export type PairTrace = Readonly<{
  candidate: Readonly<SankeyTerm>; candidateKey: string; witnessRows: readonly number[];
  state: ScoreState; raw: number | null; closeness: number | null;
  child?: PolygonTrace;
  operands?: Readonly<{prototype?:OperandInterpretation;candidate?:OperandInterpretation}>;
}>;
export type FeatureTrace = Readonly<{
  featureId: string; prototype: Readonly<SankeyTerm>; weight: number; state: FeatureState;
  missing: boolean; closeness: number | null; pairs: readonly PairTrace[];
  /** Stable primary winner; all exact ties are exposed only under the all policy. */
  winner: string | null; winners: readonly string[];
}>;
export type SpecificationMeasures = Readonly<{ Us: number; Uc: number; Es: number; Ec: number }>;
export type AxisTrace = Readonly<{
  branchId: string; predicate: string; direction: "forward" | "reverse";
  specification: AxisSpecification; metric?: FunctionTrace; normalization?: FunctionTrace;
  candidateObjects: readonly Readonly<SankeyTerm>[]; features: readonly FeatureTrace[];
  activeWeight: number; prototypeCardinality: number; candidateCardinality: number;
  measures: SpecificationMeasures | null;
}>;
export type PolygonTrace = Readonly<{
  prototype: Readonly<SankeyTerm>; candidate: Readonly<SankeyTerm>; witnessRows: readonly number[];
  state: ScoreState; base: number | null; score: number | null;
  aggregation: FunctionTrace; specification: FunctionTrace;
  axes: readonly AxisTrace[];
}>;
export type RankedTensor = Readonly<{ root: Readonly<SankeyTerm>; rootKey: string; score: number; trace: PolygonTrace }>;
export type TensorExecutionResult = Readonly<{
  rankKey: string; evidenceScope: string; populationSize: number; comparisons: number;
  complete: true; allScored: boolean; ranked: readonly RankedTensor[];
  unresolved: readonly PolygonTrace[]; rejected: readonly PolygonTrace[];
}>;
const fail = (message: string): never => { throw new Error(`Tensor executor: ${message}`); };
const unit = (n: number): number => Number.isFinite(n) && n >= 0 && n <= 1 ? n : fail("invalid unit closeness");
const keyOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const termCopy = (t: SankeyTerm) => Object.freeze({ ...t });
function functionTrace(registry: TensorRegistry, ref: FunctionReference): FunctionTrace {
  const d = registry.get(ref.iri, ref.version);
  if (!registry.isEligible(d)) return fail(`unavailable function ${ref.iri}`);
  return Object.freeze({ ...ref, implementation: d.implementation, implementationVersion: d.implementationVersion, entryPoint: d.entryPoint });
}
function missingState(spec: AxisSpecification, registry: TensorRegistry): { state: FeatureState; closeness: number | null } {
  const p = registry.missing.find(p => p.iri === spec.missing.iri && p.version === spec.missing.version);
  if (!p || p.version !== "1.0.0") return fail("unresolved missing evidence policy");
  switch (p.iri) {
    case MUI + "MissingZero": return { state: "scored", closeness: 0 };
    case MUI + "MissingUnknown": return { state: "unknown", closeness: null };
    case MUI + "MissingExclude": return { state: "excluded", closeness: null };
    case MUI + "MissingReject": return { state: "rejected", closeness: null };
    default: return fail(`no trusted missing policy implementation ${p.iri}`);
  }
}
function sameAxes(prototype: readonly PrototypeAxis[], candidate: readonly CandidateAxis[]): Map<string, CandidateAxis> {
  const map = new Map(candidate.map(a => [a.branchId, a]));
  if (map.size !== candidate.length || prototype.length !== map.size || prototype.some(a => !map.has(a.branch.id))) return fail("candidate axis identity mismatch");
  return map;
}
/** No partial result is returned on cancellation, invalid evidence, an unavailable
 * metric, backend failure or budget overflow. Unknown/rejected are explicit outcomes,
 * not numeric zero. Scores are sorted only after the whole population is evaluated. */
export async function executeTensorPlan(materialized: MaterializedTensorPlan, registry: TensorRegistry, options: TensorExecutorOptions): Promise<TensorExecutionResult> {
  const { plan, evidence, candidates } = materialized;
  if (materialized.complete !== true || evidence.complete !== true) return fail("complete evidence required");
  if (!Number.isSafeInteger(options.maxComparisons) || options.maxComparisons < 1) return fail("explicit positive comparison budget required");
  const batchSize = options.batchSize ?? 256;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 65536) return fail("invalid comparison batch size");
  const check = () => options.signal?.throwIfAborted();
  check();
  const roots = new Set(evidence.rows.map(r => sankeyTermKey(r.root)));
  if (roots.size !== candidates.length || candidates.some(c => !roots.delete(sankeyTermKey(c.root))) || roots.size) return fail("root population differs from complete evidence");
  const kinds=options.kinds??snapshotMaestroKinds();
  const operands=new Map<string,ResolvedOperand>();
  function resolveOperand(t:SankeyTerm,input:string,branch:PrototypeAxis["branch"],role:string,resource:SankeyTerm):ResolvedOperand {
    const key=JSON.stringify([input,sankeyTermKey(t)]);
    const cached=operands.get(key);if(cached)return cached;
    try {const resolved=resolveTensorOperand(t,input,kinds,options.decodeStructuredOperand);operands.set(key,resolved);return resolved;}
    catch(error){return fail(`${role} operand at ${branch.iri} (${branch.id}), resource ${resource.value}, value ${JSON.stringify(t.value)}, datatype ${t.datatype??t.type}: ${error instanceof Error?error.message:String(error)}`);}
  }
  // Check authored operands even when the corresponding candidate property is missing.
  function validatePrototype(axes:readonly PrototypeAxis[],resource:SankeyTerm){
    for(const a of axes)for(const f of a.features){
      if(f.weight===0)continue;
      if(a.specification.mode==="recursive")validatePrototype(f.children,f.term);
      else if(a.specification.metric){const d=registry.get(a.specification.metric.iri,a.specification.metric.version);resolveOperand(f.term,d.input,a.branch,"prototype",resource);}
    }
  }
  validatePrototype(plan.authoring.prototype.axes,plan.authoring.prototype.term);
  let comparisons = 0, sinceYield = 0;
  function reserve(n: number) {
    check();
    if (!Number.isSafeInteger(n) || n < 0 || n > options.maxComparisons - comparisons) fail("comparison budget exceeded");
    comparisons += n;
  }
  async function checkpoint(work = 1) {
    check(); sinceYield += work;
    if (sinceYield >= batchSize) { sinceYield = 0; await new Promise<void>(resolve => setTimeout(resolve, 0)); check(); }
  }
  function checkedObjects(axis: CandidateAxis): CandidateObject[] {
    if (axis.missing !== (axis.objects.length === 0)) return fail("inconsistent missing evidence marker");
    const sorted = [...axis.objects].sort((a, b) => keyOrder(sankeyTermKey(a.term), sankeyTermKey(b.term)));
    if (new Set(sorted.map(o => sankeyTermKey(o.term))).size !== sorted.length) return fail("duplicate candidate object identity");
    return sorted;
  }
  async function polygon(prototype: SankeyTerm, candidate: SankeyTerm, prototypeAxes: readonly PrototypeAxis[], candidateAxes: readonly CandidateAxis[], witnessRows: readonly number[], spec: PolygonSpecification): Promise<PolygonTrace> {
    check();
    const byId = sameAxes(prototypeAxes, candidateAxes);
    const aggregation = functionTrace(registry, spec.aggregation), specification = functionTrace(registry, spec.specification);
    const axes: AxisTrace[] = [];
    let state: ScoreState = "scored";
    // Validate all weights before evaluating any comparison.

    for (const a of prototypeAxes) for (const f of a.features) {
      if (!Number.isFinite(f.weight) || f.weight < 0) fail("invalid feature weight");
    }
    const scores: number[] = [], weights: number[] = [];
    for (const a of prototypeAxes) {
      check();
      const s = a.specification, objects = checkedObjects(byId.get(a.branch.id)!);
      const metric = s.metric ? functionTrace(registry, s.metric) : undefined;
      const normalization = s.normalization ? functionTrace(registry, s.normalization) : undefined;
      const features: FeatureTrace[] = [];
      const columnMax = objects.map(() => 0);
      let activeCount = 0, axisUnresolved = false;
      for (const f of a.features) {
        check();
        let result: { state: FeatureState; closeness: number | null } = { state: "zero-weight", closeness: null };
        const pairs: PairTrace[] = [];
        if (f.weight > 0) {
          reserve(objects.length);
          if (s.mode === "recursive") {
            for (const o of objects) {
              if (o.term.type !== "uri" && o.term.type !== "bnode") fail("recursive vertex is not a resource");
              const child = await polygon(f.term, o.term, f.children, o.axes, o.witnessRows, s.polygon);
              pairs.push(Object.freeze({ candidate: termCopy(o.term), candidateKey: sankeyTermKey(o.term), witnessRows: Object.freeze([...o.witnessRows]), state: child.state, raw: child.score, closeness: child.score, child }));
              await checkpoint();
            }
          } else {
            if (!metric || !normalization || f.children.length) fail("invalid terminal comparison specification");
            const d = registry.get(metric!.iri, metric!.version), compare = registry.resolve(metric!.iri, metric!.version);
            const lhs = resolveOperand(f.term,d.input,a.branch,"prototype",prototype);
            for (let i = 0; i < objects.length; i += batchSize) {
              check();
              const chunk = objects.slice(i, i + batchSize);
              const rhs=chunk.map(o=>resolveOperand(o.term,d.input,a.branch,"candidate",candidate));
              const raw = await compare.compareBatch(rhs.map(v => [lhs.value,v.value] as const), metric!.metadata);
              check();
              if (raw.length !== chunk.length) fail("incomplete comparison batch");
              chunk.forEach((o, j) => {
                const q = unit(registry.normalize(normalization!.iri, raw[j], d.output, normalization!.metadata, normalization!.version));
                pairs.push(Object.freeze({ candidate: termCopy(o.term), candidateKey: sankeyTermKey(o.term), witnessRows: Object.freeze([...o.witnessRows]), state: "scored", raw: raw[j], closeness: q, ...(lhs.interpretation||rhs[j].interpretation?{operands:Object.freeze({prototype:lhs.interpretation,candidate:rhs[j].interpretation})}:{}) }));
              });
              await checkpoint(chunk.length);
            }
          }
          // An unresolved pair is not known to lose. Propagate rather than invent a winner.
          if (pairs.some(p => p.state === "unknown")) result = { state: "unknown", closeness: null };
          else {
            let best: number | null = null;
            for (const p of pairs) if (p.state === "scored") best = best === null ? unit(p.closeness!) : Math.max(best, unit(p.closeness!));
            result = best === null ? missingState(s, registry) : { state: "scored", closeness: best };
          }
        }
        const tied = result.state === "scored" ? pairs.filter(p => p.state === "scored" && p.closeness === result.closeness).map(p => p.candidateKey) : [];
        const winners = s.ties === "all" ? tied : tied.slice(0, 1);
        const missing = f.weight > 0 && !pairs.some(p => p.state === "scored" || p.state === "unknown");
        features.push(Object.freeze({ featureId: f.id, prototype: termCopy(f.term), weight: f.weight, state: result.state, closeness: result.closeness, missing, pairs: Object.freeze(pairs), winner: winners[0] ?? null, winners: Object.freeze(winners) }));
        if (result.state === "rejected") { state = "rejected"; axisUnresolved = true; }
        else if (result.state === "unknown") { if (state !== "rejected") state = "unknown"; axisUnresolved = true; }
        else if (result.state === "scored") {
          const q = unit(result.closeness!);
          scores.push(q); weights.push(f.weight); activeCount++;
          pairs.forEach((p, j) => { if (p.state === "scored") columnMax[j] = Math.max(columnMax[j], unit(p.closeness!)); });
        }
      }
      const active = features.filter(f => f.state === "scored");
      const max = active.reduce((v,f) => Math.max(v,f.weight),0);
      const localWeight = active.reduce((v,f) => v + f.weight / max,0);
      const underSum = active.reduce((v,f) => v + f.weight / max * Math.max(0,(s.penalty.tau - f.closeness!) / s.penalty.tau),0);
      const n = objects.length, m = activeCount;
      const measures = axisUnresolved || !localWeight ? null : Object.freeze({
        Us: unit(underSum / localWeight), Uc: Math.max(0, m - n) / m,
        Es: n ? unit(columnMax.reduce((sum, q) => sum + (1 - q), 0) / n) : 0,
        Ec: Math.max(0, n - m) / Math.max(1, n),
      });
      axes.push(Object.freeze({ branchId: a.branch.id, predicate: a.branch.iri, direction: a.branch.direction, specification: s, metric, normalization, candidateObjects: Object.freeze(objects.map(o => termCopy(o.term))), features: Object.freeze(features), activeWeight: 0, prototypeCardinality: m, candidateCardinality: n, measures }));
    }
    // Scale against active (not excluded) weights so exclusion cannot erase
    // all remaining positive weight via floating-point underflow.
    const maxActive = weights.reduce((v,w) => Math.max(v,w),0);
    const groups: Record<string, unknown>[] = [];
    const weightedAxes = axes.map(a => {
      const weight = maxActive ? a.features.reduce((sum,f) => sum + (f.state === "scored" ? f.weight / maxActive : 0),0) : 0;
      if (a.measures && weight > 0) groups.push({ ...spec.specification.metadata, ...a.specification.penalty, ...a.measures, weight });
      return Object.freeze({...a, activeWeight:weight});
    });
    if (state === "scored" && !maxActive) state = "unknown";
    const base = state === "scored" ? unit(registry.aggregate(aggregation.iri, scores, weights, aggregation.metadata, aggregation.version)) : null;
    const score = base === null ? null : unit(registry.specification(specification.iri, base, groups, specification.version));
    check();
    return Object.freeze({ prototype: termCopy(prototype), candidate: termCopy(candidate), witnessRows: Object.freeze([...witnessRows]), state, base, score, aggregation, specification, axes: Object.freeze(weightedAxes) });
  }
  const ranked: RankedTensor[] = [], unresolved: PolygonTrace[] = [], rejected: PolygonTrace[] = [];
  const rootPrototype = plan.authoring.prototype;
  for (const c of candidates as readonly CandidateTensor[]) {
    const trace = await polygon(rootPrototype.term, c.root, rootPrototype.axes, c.axes, c.witnessRows, rootPrototype.polygon);
    if (trace.state === "scored") ranked.push(Object.freeze({ root: trace.candidate, rootKey: sankeyTermKey(trace.candidate), score: trace.score!, trace }));
    else if (trace.state === "unknown") unresolved.push(trace); else rejected.push(trace);
    await checkpoint();
  }
  check();
  ranked.sort((a, b) => b.score - a.score || keyOrder(a.rootKey, b.rootKey));
  const byRoot = (a: PolygonTrace, b: PolygonTrace) => keyOrder(sankeyTermKey(a.candidate), sankeyTermKey(b.candidate));
  unresolved.sort(byRoot); rejected.sort(byRoot);
  return Object.freeze({ rankKey: plan.authoring.rankKey, evidenceScope: evidence.scope, populationSize: candidates.length, comparisons, complete: true, allScored: !unresolved.length && !rejected.length, ranked: Object.freeze(ranked), unresolved: Object.freeze(unresolved), rejected: Object.freeze(rejected) });
}
