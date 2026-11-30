/** Authoring grammar for <axis>. Function implementations remain registry-owned. */
import type { FctQueryNode } from "../fct-query";
import { MUI, validateParameters, validateValue, type Parameter, type TensorCatalog, type Definition, type ComparisonMetadata } from "./catalog";
export type FunctionReference = Readonly<{ iri: string; version: string; metadata: ComparisonMetadata }>;
export type PolygonSpecification = Readonly<{ aggregation: FunctionReference; specification: FunctionReference }>;
export type AxisSpecification = Readonly<{
  mode: "recursive" | "terminal";
  metric?: FunctionReference; normalization?: FunctionReference;
  polygon: PolygonSpecification;
  weights: Readonly<Record<string, number>>;
  propertyWeight: number;
  unionAggregations?: Readonly<Record<string, FunctionReference>>;
  missing: Readonly<{ iri: string; version: string }>;
  ties: "first" | "all";
  penalty: Readonly<{ tau: number; semanticUnder: number; semanticOver: number; cardinalityUnder: number; cardinalityOver: number }>;
}>;
const fail = (message: string): never => { throw new Error(`Tensor axis: ${message}`); };
const attrs = (n: FctQueryNode, allowed: string[]) => {
  for (const k of Object.keys(n.attributes)) if (k !== "id" && !allowed.includes(k)) fail(`unexpected ${n.name}/@${k}`);
  if (n.text?.trim()) fail(`unexpected text in ${n.name}`);
};
const leaf = (n: FctQueryNode, allowed: string[]) => { attrs(n, allowed); if (n.children.length) fail(`unexpected children of ${n.name}`); };
const single = (parent: FctQueryNode | undefined, name: string) => {
  const matches = parent?.children.filter(n => n.name === name) ?? [];
  if (matches.length > 1) fail(`duplicate ${name}`);
  return matches[0];
};
const decimal = (value: string | undefined, fallback: number, min: number, max = Infinity, exclusive = false) => {
  if (value === undefined) return fallback;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)) fail(`invalid number ${value}`);
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (exclusive && n === min)) fail(`number outside domain ${value}`);
  return n;
};
export function axisChild(node: { children: FctQueryNode[] }): FctQueryNode | undefined {
  return single(node as FctQueryNode, "axis");
}
/** One parser for the authoring form and the compiled XML. Registry bounds,
 * choices and datatypes remain authoritative. */
export function parseAxisParameter(p:Parameter, raw:string):unknown {
  if(p.required && raw === "") fail(`missing parameter ${p.name}`);
  const datatype=p.datatype.split("#").pop();
  let value:unknown=raw;
  if(["integer","decimal","double"].includes(datatype??"")) value=decimal(raw,0,-Infinity);
  else if(datatype==="boolean") {
    if(!["true","false","1","0"].includes(raw)) fail(`invalid Boolean ${p.name}`);
    value=raw==="true"||raw==="1";
  }
  validateValue(p,value);return value;
}
export function functionRef(registry: TensorCatalog, n: FctQueryNode | undefined, fallback: string,
  kinds: readonly Definition["kind"][]): FunctionReference {
  if (n) { attrs(n, ["iri", "version"]); if(!n.attributes.iri) fail(`missing function IRI in ${n.name}`); }
  const d = registry.get(n?.attributes.iri ?? fallback, n?.attributes.version);
  if (!kinds.includes(d.kind) || !registry.isEligible(d)) fail(`unavailable or incompatible function ${d.iri}`);
  const m: Record<string, unknown> = Object.create(null);
  for (const p of n?.children ?? []) {
    if (p.name !== "param") fail(`unexpected ${p.name} in function`);
    leaf(p, ["name", "value"]);
    const name = p.attributes.name, raw = p.attributes.value;
    const def = d.parameters.find(x => x.name === name);
    if (!def || raw === undefined || Object.hasOwn(m, name)) fail(`unknown, missing or duplicate parameter ${name}`);
    m[name] = parseAxisParameter(def!,raw);
  }
  return Object.freeze({ iri: d.iri, version: d.version, metadata: validateParameters(d, m) });
}
export function polygonSpecification(registry: TensorCatalog, axis?: FctQueryNode, root = false): PolygonSpecification {
  if (root && axis) {
    attrs(axis, []);
    if (axis.children.some(n => !["aggregation", "specification"].includes(n.name))) fail("root axis accepts only polygon functions");
  }
  return Object.freeze({
    aggregation: functionRef(registry, single(axis, "aggregation"), MUI + "WeightedRadialRMS", ["AggregationFunction"]),
    specification: functionRef(registry, single(axis, "specification"), MUI + "ExponentialSpecification", ["SpecificationFunction"]),
  });
}
export function compileAxis(registry: TensorCatalog, axis: FctQueryNode | undefined,
  featureIds: readonly string[], hasChildren: boolean, hasMetricFeatures = !hasChildren): AxisSpecification {
  if (axis) {
    attrs(axis, ["mode"]);
    if (axis.children.some(n => !["metric", "normalization", "aggregation", "specification", "weight", "union-aggregation", "missing", "ties", "penalty"].includes(n.name))) fail("unknown axis element");
  }
  const mode = axis?.attributes.mode ?? (hasChildren ? "recursive" : "terminal");
  if (mode !== "recursive" && mode !== "terminal") return fail("invalid comparison mode");
  if (mode === "recursive" && !hasChildren) fail("recursive axis has no child features");
  if (mode === "terminal" && hasChildren) fail("terminal axis cannot discard configured descendants");
  let metric: FunctionReference | undefined, normalization: FunctionReference | undefined;
  if (mode === "terminal" && hasMetricFeatures) {
    metric = functionRef(registry, single(axis, "metric"), MUI + "RDFTermIdentity", ["DistanceFunction", "SimilarityFunction"]);
    const d = registry.get(metric.iri, metric.version);
    normalization = functionRef(registry, single(axis, "normalization"), d.normalization ?? MUI + "IdentityNormalization", ["NormalizationFunction"]);
    if (!registry.get(normalization.iri, normalization.version).accepts.includes(d.output)) fail("normalizer cannot accept metric output");
  }
  if (mode === "recursive" && hasMetricFeatures && (single(axis, "metric") || single(axis, "normalization"))) fail("recursive comparison consumes child polygon closeness directly");
  if (mode === "terminal" && (single(axis, "aggregation") || single(axis, "specification"))) fail("terminal axis has no child polygon");
  const weights: Record<string, number> = Object.fromEntries(featureIds.map(id => [id, 5]));
  let propertyWeight=5;
  const seen=new Set<string>();
  for(const w of axis?.children.filter(n=>n.name==="weight")??[]) {
    attrs({...w,text:undefined},["feature","prototypical"]);
    if(w.attributes.prototypical!==undefined&&(!w.attributes.feature||!["true","false"].includes(w.attributes.prototypical)))fail("invalid prototype membership");
    if(w.children.length||!w.text?.trim())fail("weight must be a numeric leaf");
    const ref=w.attributes.feature??"";
    if(seen.has(ref)||(ref&&!Object.hasOwn(weights,ref)))fail(`unknown or duplicate feature ${ref}`);
    seen.add(ref);const value=decimal(w.text,5,1,10);if(!Number.isInteger(value))fail("importance must be an integer");
    if(ref)weights[ref]=value;else propertyWeight=value;
  }
  const unionAggregations:Record<string,FunctionReference>=Object.create(null);
  for(const u of axis?.children.filter(n=>n.name==="union-aggregation")??[]){
    const {uid,...attributes}=u.attributes;
    if(!uid||!(/^[a-z]+$/.test(uid))||Object.hasOwn(unionAggregations,uid))fail("invalid or duplicate union aggregation");
    unionAggregations[uid]=functionRef(registry,{...u,attributes},MUI+"WeightedRadialRMS",["AggregationFunction"]);
  }
  const missingNode = single(axis, "missing");
  if (missingNode) { leaf(missingNode, ["iri", "version"]); if(!missingNode.attributes.iri) fail("missing evidence policy IRI"); }
  const missing = registry.missing.find(p => p.iri === (missingNode?.attributes.iri ?? MUI + "MissingZero") && (!missingNode?.attributes.version || p.version === missingNode.attributes.version));
  if (!missing) return fail("unknown missing-evidence policy");
  const tieNode = single(axis, "ties"); if (tieNode) leaf(tieNode, ["policy"]);
  const ties = tieNode?.attributes.policy ?? "first";
  if (ties !== "first" && ties !== "all") return fail("invalid tie policy");
  const p = single(axis, "penalty"); if (p) { attrs(p, ["threshold"]); if (p.children.some(n=>n.name!=="semantic"&&n.name!=="cardinality")) fail("unknown penalty element"); }
  const semantic = single(p,"semantic"), cardinality = single(p,"cardinality");
  for (const n of [semantic,cardinality]) if(n) leaf(n,["under","over"]);
  const penalty = Object.freeze({tau:decimal(p?.attributes.threshold,.5,0,1,true),semanticUnder:decimal(semantic?.attributes.under,0,0),semanticOver:decimal(semantic?.attributes.over,0,0),cardinalityUnder:decimal(cardinality?.attributes.under,0,0),cardinalityOver:decimal(cardinality?.attributes.over,0,0)});
  return Object.freeze({mode,metric,normalization,polygon:polygonSpecification(registry,axis),weights:Object.freeze(weights),propertyWeight,unionAggregations:Object.freeze(unionAggregations),missing:Object.freeze({iri:missing.iri,version:missing.version}),ties,penalty});
}
