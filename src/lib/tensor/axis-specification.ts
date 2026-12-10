/** Authoring grammar for <axis>. Function implementations remain registry-owned. */
import type { FctQueryNode } from "../fct-query";
import { isValidFctNodeId } from "../fct-node-identity";
import { MUI, validateParameters, validateValue, type Parameter, type TensorCatalog, type Definition, type ComparisonMetadata } from "./catalog";
export type FunctionReference = Readonly<{ iri: string; version: string; metadata: ComparisonMetadata }>;
export type CustomAggregationArgument = Readonly<{ name: string; nodeId: string }>;
export type CustomAggregation = Readonly<{ latex: string; reference?:string; version?:string; arguments: readonly CustomAggregationArgument[] }>;
export type PolygonSpecification = Readonly<{ aggregation: FunctionReference; customAggregation?: CustomAggregation; specification: FunctionReference }>;
export type AxisSpecification = Readonly<{
  mode: "recursive" | "terminal";
  /** Ontological presence-only mode: score the relationship's existence and ignore its value/descendants. */
  recursivePresenceOnly?: boolean;
  /** Retain authored Ontological metadata; the executor suppresses its scoring contribution when child axes are explicitly scored. */
  recursiveOntologicalSuppressed?: boolean;
  metric?: FunctionReference; normalization?: FunctionReference; customMetric?: string;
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
  for (const k of Object.keys(n.attributes)) {
    // XML namespace declarations are scope metadata, not Tensor grammar attributes.
    if (k === "xmlns" || k.startsWith("xmlns:")) continue;
    if (k !== "id" && !allowed.includes(k)) fail(`unexpected ${n.name}/@${k}`);
  }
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
export type TensorFunctionIriResolver = (value: string, nodeId?: string) => string;
export function functionRef(registry: TensorCatalog, n: FctQueryNode | undefined, fallback: string,
  kinds: readonly Definition["kind"][], resolveIri?: TensorFunctionIriResolver): FunctionReference {
  if (n) { attrs(n, ["iri", "version"]); }
  const authoredIri = n?.attributes.iri;
  const resolvedIri = authoredIri && resolveIri ? resolveIri(authoredIri, n?.id) : authoredIri;
  const d = registry.get(resolvedIri ?? fallback, n?.attributes.version);
  if (!kinds.includes(d.kind) || !registry.isEligible(d)) fail(`unavailable or incompatible function ${d.iri}`);
  // Initialize registry defaults before overlaying explicitly supplied XML.
  const m: Record<string, unknown> = Object.assign(Object.create(null),
    Object.fromEntries(d.parameters.filter(p => p.defaultValue !== undefined).map(p => [p.name, p.defaultValue])));
  const seenParameters=new Set<string>();
  for (const p of n?.children ?? []) {
    if (p.name !== "param") fail(`unexpected ${p.name} in function`);
    leaf(p, ["name", "value"]);
    const name = p.attributes.name, raw = p.attributes.value;
    const def = d.parameters.find(x => x.name === name);
    if (!def || seenParameters.has(name)) fail(`unknown or duplicate parameter ${name}`);
    seenParameters.add(name);
    if(raw !== undefined) m[name] = parseAxisParameter(def!,raw);
  }
  return Object.freeze({ iri: d.iri, version: d.version, metadata: validateParameters(d, m) });
}
export function polygonSpecification(registry: TensorCatalog, axis?: FctQueryNode, root = false, resolveIri?: TensorFunctionIriResolver): PolygonSpecification {
  if (root && axis) {
    attrs(axis, []);
    if (axis.children.some(n => !["aggregation", "specification"].includes(n.name))) fail("root axis accepts only polygon functions");
  }
  const aggregationNode = single(axis, "aggregation");
  let customAggregation: CustomAggregation | undefined;
  if (aggregationNode?.attributes.type === "custom") {
    if (Object.keys(aggregationNode.attributes).some(k => k !== "id" && k !== "type")) fail("custom aggregation has unexpected attributes");
    if (aggregationNode.text?.trim()) fail("unexpected text in custom aggregation");
    const latexNodes = aggregationNode.children.filter(n => n.name === "latex");
    if (latexNodes.length !== 1) fail("custom aggregation requires exactly one LaTeX expression");
    const latexNode = latexNodes[0];
    const isReference=Boolean(latexNode.attributes.ref);
    if (Object.keys(latexNode.attributes).some(k => !["id","ref","version"].includes(k)) || latexNode.children.length || (latexNode.text ?? "").length > 4096 || (!isReference && !(latexNode.text ?? "").trim()) || (isReference && (!/^math:[A-Za-z][A-Za-z0-9._-]*$/.test(latexNode.attributes.ref??"") || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(latexNode.attributes.version??"")))) fail("invalid custom aggregation LaTeX");
    const args: CustomAggregationArgument[] = [];
    const names = new Set<string>();
    for (const argument of aggregationNode.children.filter(n => n.name === "argument")) {
      leaf(argument, ["name", "node", "comment"]);
      const name = argument.attributes.name ?? "", nodeId = argument.attributes.node ?? "";
      if (!/^x_[1-9][0-9]*$/.test(name) || names.has(name) || !isValidFctNodeId(nodeId)) fail("invalid or duplicate custom aggregation argument");
      names.add(name);
      args.push(Object.freeze({ name, nodeId }));
    }
    if (aggregationNode.children.some(n => n.name !== "latex" && n.name !== "argument")) fail("unexpected custom aggregation child");
    if(args.length>16)fail("custom aggregation supports at most 16 formal arguments");
    if(isReference&&(latexNode.text??"").length)fail("a referenced LaTeX node cannot also contain inline text");
    if (!args.length || args.some((arg,index)=>arg.name!==`x_${index+1}`)) fail("custom aggregation arguments must be contiguous x_1, x_2, … slots");
    customAggregation = Object.freeze({ latex: latexNode.text ?? "", ...(isReference?{reference:latexNode.attributes.ref,version:latexNode.attributes.version}:{}), arguments: Object.freeze(args) }) as CustomAggregation;
  }
  return Object.freeze({
    aggregation: functionRef(registry, aggregationNode?.attributes.type === "custom" ? undefined : aggregationNode, MUI + "WeightedRadialRMS", ["AggregationFunction"], resolveIri),
    ...(customAggregation ? { customAggregation } : {}),
    specification: functionRef(registry, single(axis, "specification"), MUI + "ExponentialSpecification", ["SpecificationFunction"], resolveIri),
  });
}
export function compileAxis(registry: TensorCatalog, axis: FctQueryNode | undefined,
  featureIds: readonly string[], hasChildren: boolean, hasMetricFeatures = !hasChildren, hasScoredChildMetadata = false, resolveIri?: TensorFunctionIriResolver): AxisSpecification {
  if (axis) {
    attrs(axis, ["mode"]);
    if (axis.children.some(n => !["metric", "normalization", "aggregation", "specification", "weight", "union-aggregation", "missing", "ties", "penalty"].includes(n.name))) fail("unknown axis element");
  }
  const mode = axis?.attributes.mode ?? (hasChildren ? "recursive" : "terminal");
  if (mode !== "recursive" && mode !== "terminal") return fail("invalid comparison mode");
  if (mode === "recursive" && !hasChildren) fail("recursive axis has no child features");
  if (mode === "terminal" && hasChildren) fail("terminal axis cannot discard configured descendants");
  let metric: FunctionReference | undefined, normalization: FunctionReference | undefined, customMetric: string | undefined;
  if (mode === "terminal" && hasMetricFeatures) {
    const metricNode = single(axis, "metric");
    if (metricNode?.attributes.type === "custom") {
      if (Object.keys(metricNode.attributes).some(k => k !== "id" && k !== "type")) fail("custom metric has unexpected attributes");
      if (metricNode.text?.trim() || metricNode.children.length !== 1) fail("custom metric requires exactly one LaTeX child");
      const latex = metricNode.children[0];
      const isReference=Boolean(latex.attributes.ref);
      if(latex.name==="latex"&&!isReference&&!(latex.text??"").trim())fail("custom metric requires a LaTeX expression");
      if (latex.name !== "latex" || Object.keys(latex.attributes).some(k => !["id","ref","version"].includes(k)) || latex.children.length || (latex.text ?? "").length > 4096 || (!isReference && !(latex.text ?? "").trim()) || (isReference && ((latex.text??"").length>0 || !/^math:[A-Za-z][A-Za-z0-9._-]*$/.test(latex.attributes.ref??"") || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(latex.attributes.version??"")))) fail("invalid custom metric LaTeX node");
      customMetric = latex.text ?? "";
      if(single(axis,"normalization"))fail("a custom distance formula supplies its own scale and cannot use a registered normalizer");
      normalization = undefined;
    } else {
      metric = functionRef(registry, metricNode, MUI + "RDFTermIdentity", ["DistanceFunction", "SimilarityFunction"], resolveIri);
      const d = registry.get(metric.iri, metric.version);
      normalization = functionRef(registry, single(axis, "normalization"), d.normalization ?? MUI + "IdentityNormalization", ["NormalizationFunction"], resolveIri);
      if (!registry.get(normalization.iri, normalization.version).accepts.includes(d.output)) fail("normalizer cannot accept metric output");
    }
  }
  const recursiveMetricNode=single(axis,"metric");
  const recursiveOntological=mode==="recursive"&&Boolean(recursiveMetricNode)&&functionRef(registry,recursiveMetricNode,MUI+"RDFTermIdentity",["DistanceFunction","SimilarityFunction"],resolveIri).iri===MUI+"OntologicalDistance";
  const recursivePresenceOnly=Boolean(recursiveOntological&&hasChildren&&!hasScoredChildMetadata);
  const recursiveOntologicalSuppressed=Boolean(recursiveOntological&&hasChildren&&hasScoredChildMetadata);
  if(mode==="recursive"&&recursiveOntological){
    const recursiveMetric=functionRef(registry,recursiveMetricNode,MUI+"RDFTermIdentity",["DistanceFunction","SimilarityFunction"],resolveIri);
    const normalizationNode=single(axis,"normalization");
    if(normalizationNode){
      const recursiveNormalization=functionRef(registry,normalizationNode,MUI+"IdentityNormalization",["NormalizationFunction"],resolveIri);
      if(!registry.get(recursiveNormalization.iri,recursiveNormalization.version).accepts.includes(registry.get(recursiveMetric.iri,recursiveMetric.version).output))fail("normalizer cannot accept metric output");
    }
    // Recursive Ontological Distance is represented by the explicit policy
    // flags below; it is never retained as an executable parent metric.
    metric=undefined;
    normalization=undefined;
  }
  if (mode === "recursive" && hasMetricFeatures && (recursiveMetricNode || single(axis, "normalization")) && !recursiveOntological) fail("recursive comparison consumes child polygon closeness directly");
  if (mode === "terminal" && (single(axis, "aggregation") || single(axis, "specification"))) fail("terminal axis has no child polygon");
  const weights: Record<string, number> = Object.fromEntries(featureIds.map(id => [id, 5]));
  let propertyWeight=5;
  const seen=new Set<string>();
  for(const w of axis?.children.filter(n=>n.name==="weight")??[]) {
    attrs({...w,text:undefined},["feature"]);
    if(w.children.length)fail("weight must be a numeric leaf");
    const ref=w.attributes.feature??"";
    if(seen.has(ref)||(ref&&!Object.hasOwn(weights,ref)))fail(`unknown or duplicate feature ${ref}`);
    seen.add(ref);const value=decimal(w.text?.trim()||undefined,5,1,10);if(!Number.isInteger(value))fail("importance must be an integer");
    if(ref)weights[ref]=value;else propertyWeight=value;
  }
  const unionAggregations:Record<string,FunctionReference>=Object.create(null);
  for(const u of axis?.children.filter(n=>n.name==="union-aggregation")??[]){
    const {uid,...attributes}=u.attributes;
    if(!uid||!(/^[a-z]+$/.test(uid))||Object.hasOwn(unionAggregations,uid))fail("invalid or duplicate union aggregation");
    unionAggregations[uid]=functionRef(registry,{...u,attributes},MUI+"WeightedRadialRMS",["AggregationFunction"], resolveIri);
  }
  const missingNode = single(axis, "missing");
  if (missingNode) { leaf(missingNode, ["iri", "version"]);  }
  const missingIri = missingNode?.attributes.iri && resolveIri ? resolveIri(missingNode.attributes.iri, missingNode.id) : missingNode?.attributes.iri ?? MUI + "MissingZero";
  const missing = registry.missing.find(p => p.iri === missingIri && (!missingNode?.attributes.version || p.version === missingNode.attributes.version));
  if (!missing) return fail("unknown missing-evidence policy");
  const tieNode = single(axis, "ties"); if (tieNode) leaf(tieNode, ["policy"]);
  const ties = tieNode?.attributes.policy ?? "first";
  if (ties !== "first" && ties !== "all") return fail("invalid tie policy");
  const p = single(axis, "penalty"); if (p) { attrs(p, ["threshold"]); if (p.children.some(n=>n.name!=="semantic"&&n.name!=="cardinality")) fail("unknown penalty element"); }
  const semantic = single(p,"semantic"), cardinality = single(p,"cardinality");
  for (const n of [semantic,cardinality]) if(n) leaf(n,["under","over"]);
  const penalty = Object.freeze({tau:decimal(p?.attributes.threshold,.5,0,1,true),semanticUnder:decimal(semantic?.attributes.under,0,0),semanticOver:decimal(semantic?.attributes.over,0,0),cardinalityUnder:decimal(cardinality?.attributes.under,0,0),cardinalityOver:decimal(cardinality?.attributes.over,0,0)});
  return Object.freeze({mode,...(recursivePresenceOnly?{recursivePresenceOnly:true}:{}),...(recursiveOntologicalSuppressed?{recursiveOntologicalSuppressed:true}:{}),metric,normalization,...(customMetric!==undefined?{customMetric}:{}),polygon:polygonSpecification(registry,axis,false,resolveIri),weights:Object.freeze(weights),propertyWeight,unionAggregations:Object.freeze(unionAggregations),missing:Object.freeze({iri:missing.iri,version:missing.version}),ties,penalty});
}
