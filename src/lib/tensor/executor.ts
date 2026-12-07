import { axisMatrix, maximum, sum, dot } from "./numerics";
/** Pure, root-scoped numerical executor. The approved consumer owns transport,
 * registry capabilities and cancellation. No chart geometry or paging. */
import type { SankeyTerm } from "../sankey-coverage";
import { sankeyTermKey } from "../sankey-query-tree";
import type { AxisSpecification, FunctionReference, PolygonSpecification } from "./axis-specification";
import type { ComparisonProvenance, PrototypeAxis, PrototypeFeature } from "./compiler";
import type { CandidateAxis, CandidateTensor, CandidateObject } from "./evidence";
import type { materializeTensorExecutionPlan } from "./execution-plan";
import { MUI, type TensorRegistry } from "./registry";
import { ComputeEngine } from "@cortex-js/compute-engine";

import { snapshotMaestroKinds, type MaestroKindSnapshot } from "../maestro-kinds";
import { IncompatibleTensorOperand, resolveTensorOperand, type ResolvedOperand, type OperandInterpretation } from "./operand";
import { isValidFctNodeId } from "../fct-node-identity";

export type MaterializedTensorPlan = ReturnType<typeof materializeTensorExecutionPlan>;
/** Scoped by the worker to the exact completed evidence, registry and Kind
 * revision. Bounded, in-memory only; never shared across sessions. */
export type TensorComparisonMemo = {raw:Map<string,number>;normalized:Map<string,number>;polygons:Map<string,{trace:PolygonTrace;comparisons:number}>;limit:number};
export type TensorExecutorOptions = Readonly<{
  memo?:TensorComparisonMemo;
  batchSize?: number;
  kinds?: MaestroKindSnapshot;
  signal?: AbortSignal;
  /** Trusted, synchronous domain codec for structured RDF values only. No implicit JSON/list interpretation. */
  decodeStructuredOperand?: (term: Readonly<SankeyTerm>, inputKind: string) => unknown;
  resolvedAggregationBindings?: readonly Readonly<{row:number;nodeId:string;value:number}>[];
}>;
export type ScoreState = "scored" | "unknown" | "rejected";
type FeatureState = ScoreState | "excluded" | "zero-weight";
export type FunctionTrace = Readonly<FunctionReference & { implementation: string; implementationVersion: string; entryPoint: string }>;
export type PairTrace = Readonly<{
  candidate: Readonly<SankeyTerm>; candidateKey: string; witnessRows: readonly number[];
  state: ScoreState; raw: number | null; closeness: number | null;
  child?: PolygonTrace;
  provenance?: ComparisonProvenance;
  incompatibility?: string;
  operands?: Readonly<{prototype?:OperandInterpretation;candidate?:OperandInterpretation}>;
}>;
export type FeatureTrace = Readonly<{
  featureId: string; unionId?:string; groupCloseness?:number|null; prototype: Readonly<SankeyTerm>; weight: number; state: FeatureState;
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
type CustomMathExpression = { subs(values: Record<string, number>): { evaluate(): { N(): { numericValue: number | null } } } };
function customMathExpression(engine:ComputeEngine,cache:Map<string,CustomMathExpression>,latex:string):CustomMathExpression {
  const cached=cache.get(latex);
  if(cached)return cached;
  const expression=engine.parse(latex) as unknown as CustomMathExpression;
  if(cache.size<256)cache.set(latex,expression);
  return expression;
}
type CustomAggregationAssignment=Readonly<{name:string;symbol:string;expression:string}>;
type CustomAggregationProgram=Readonly<{assignments:readonly CustomAggregationAssignment[];result:string}>;
function splitCustomAggregationProgram(latex:string):string[] {
  const parts:string[]=[];let start=0,braces=0,parens=0,brackets=0;
  for(let i=0;i<latex.length;i++){
    const ch=latex[i];
    if(ch==="{")braces++;else if(ch==="}")braces=Math.max(0,braces-1);
    else if(ch==="(")parens++;else if(ch===")")parens=Math.max(0,parens-1);
    else if(ch==="[")brackets++;else if(ch==="]")brackets=Math.max(0,brackets-1);
    if(braces===0&&parens===0&&brackets===0&&(ch===","||ch===";"||ch==="\n"||ch==="\r")){
      const part=latex.slice(start,i).trim();if(part)parts.push(part);
      if(ch==="\r"&&latex[i+1]==="\n")i++;
      start=i+1;
    }
  }
  const tail=latex.slice(start).trim();if(tail)parts.push(tail);
  return parts;
}
function customAssignment(part:string):{name:string;expression:string}|undefined {
  let braces=0,parens=0;
  for(let i=0;i<part.length;i++){
    const ch=part[i];
    if(ch==="{")braces++;else if(ch==="}")braces=Math.max(0,braces-1);
    else if(ch==="(")parens++;else if(ch===")")parens=Math.max(0,parens-1);
    else if(ch==="="&&braces===0&&parens===0&&part[i-1]!=="<"&&part[i-1]!==">"&&part[i-1]!=="!"&&part[i+1]!=="="){
      const name=part.slice(0,i).trim(),expression=part.slice(i+1).trim();
      if(!/^(?:[A-Za-z][A-Za-z0-9_]*|[A-Za-z]\s*_\s*\{[^{}]+\})$/.test(name)||!expression)fail("invalid custom aggregation assignment: "+part);
      return {name,expression};
    }
  }
  return undefined;
}
function canonicalCustomSymbol(name:string):string {
  const normalized=name.replace(/\\mathrm\s*\{([^{}]+)\}/g,"$1").replace(/[{}\\\s]/g,"").replace(/[^A-Za-z0-9_]/g,"_");
  return "maestro_"+normalized;
}
function replaceCustomSymbol(source:string,name:string,symbol:string):string {
  const escaped=name.replace(/[.*+?^$()|[\]\\]/g,"\\function evaluateCustomAggregation(latex:string,values:Record<string,number>,engine:ComputeEngine,cache:Map<string,CustomMathExpression>):number {
  const numericValue=customMathExpression(engine,cache,latex).subs(values).evaluate().N().numericValue;
  if(numericValue===null||numericValue===undefined)return fail("custom aggregation formula did not resolve to a numeric result");
  const result=Number(numericValue);
  if(!Number.isFinite(result)||result<0||result>1)return fail("custom aggregation must produce a finite unit-interval result; define any desired scaling in the formula itself");
  return result;
}");
  return source.replace(new RegExp("(^|[^A-Za-z0-9_])"+escaped+"(?=$|[^A-Za-z0-9_])","g"),(_match,prefix:string)=>prefix+symbol);
}
function parseCustomAggregationProgram(latex:string):CustomAggregationProgram {
  const statements=splitCustomAggregationProgram(latex),assignments:CustomAggregationAssignment[]=[],seen=new Set<string>();
  let result:string|undefined;
  for(const statement of statements){
    const assignment=customAssignment(statement);
    if(assignment){
      if(seen.has(assignment.name))fail("duplicate custom aggregation assignment "+JSON.stringify(assignment.name));
      seen.add(assignment.name);
      assignments.push({name:assignment.name,symbol:canonicalCustomSymbol(assignment.name),expression:assignment.expression});
    }else{
      if(result!==undefined)fail("custom aggregation must contain exactly one final expression");
      result=statement;
    }
  }
  if(result===undefined)fail("custom aggregation has no result expression");
  const symbols=[...assignments].sort((a,b)=>b.name.length-a.name.length);
  const canonicalize=(source:string)=>symbols.reduce((value,item)=>replaceCustomSymbol(value,item.name,item.symbol),source);
  const canonicalAssignments=assignments.map(item=>({...item,expression:canonicalize(item.expression)}));
  return Object.freeze({assignments:Object.freeze(canonicalAssignments),result:canonicalize(result)});
}
function evaluateCustomAggregation(latex:string,values:Record<string,number>,engine:ComputeEngine,cache:Map<string,CustomMathExpression>):{result:number;assignments:readonly {name:string;value:string}[]} {
  const program=parseCustomAggregationProgram(latex),bySymbol=new Map(program.assignments.map(item=>[item.symbol,item]));
  const resolved:Record<string,number>={...values},state=new Map<string,"visiting"|"done">(),assignmentValues:{name:string;value:string}[]=[];
  const contains=(source:string,symbol:string)=>new RegExp("(^|[^A-Za-z0-9_])"+symbol+"(?=$|[^A-Za-z0-9_])").test(source);
  const evaluate=(source:string,context:string):number=>{
    let numericValue:number|null|undefined;
    try{numericValue=customMathExpression(engine,cache,source).subs(resolved).evaluate().N().numericValue;}
    catch(error){return fail(context+" could not be evaluated: "+(error instanceof Error?error.message:String(error)));}
    if(numericValue===null||numericValue===undefined){
      const stripped=source.replace(/\\mathrm\s*\{[^{}]*\}/g,"").replace(/\\[A-Za-z]+/g," ").replace(/[{}]/g," ");
      const known=new Set([...Object.keys(resolved),...bySymbol.keys(),"pi","e","infty"]);
      const unknown=[...new Set(stripped.match(/[A-Za-z][A-Za-z0-9_]*/g)??[])].filter(name=>!known.has(name)&&!["sqrt","frac","cdot","times","left","right","operatorname"].includes(name));
      return fail(context+" has unresolved "+(unknown.length?"variable(s): "+unknown.join(", "):"non-numeric symbols"));
    }
    const result=Number(numericValue);
    if(!Number.isFinite(result))return fail(context+" did not produce a finite numeric value");
    return result;
  };
  const resolve=(item:CustomAggregationAssignment):number=>{
    if(state.get(item.symbol)==="done")return resolved[item.symbol];
    if(state.get(item.symbol)==="visiting")return fail("circular custom aggregation assignment involving "+JSON.stringify(item.name));
    state.set(item.symbol,"visiting");
    for(const dependency of program.assignments){
      if(dependency.symbol!==item.symbol&&contains(item.expression,dependency.symbol))resolve(dependency);
    }
    const value=evaluate(item.expression,'custom aggregation assignment "'+item.name+'"');
    resolved[item.symbol]=value;state.set(item.symbol,"done");assignmentValues.push({name:item.name,value:String(value)});return value;
  };
  for(const assignment of program.assignments)resolve(assignment);
  const result=evaluate(program.result,"custom aggregation result");
  if(result<0||result>1)return fail("custom aggregation must produce a finite unit-interval result; define any desired scaling in the formula itself");
  return {result,assignments:Object.freeze(assignmentValues)};
}
function evaluateCustomDistance(latex:string,v1:number,v2:number,engine:ComputeEngine,cache:Map<string,CustomMathExpression>):number {
  const result=Number(customMathExpression(engine,cache,latex).subs({v_1:v1,v_2:v2}).evaluate().N().numericValue);
  if(!Number.isFinite(result)||result<0||result>1)return fail("custom distance formula must return a finite resemblance in [0,1]; include its scale in the formula");
  return result;
}
async function evaluatePolymorphicAggregation(
  custom:NonNullable<PolygonSpecification["customAggregation"]>,
  witnessRows:readonly number[],
  rows:readonly import("./evidence").EvidenceRow[],
  axes:readonly AxisTrace[],
  registry:TensorRegistry,
  kinds:MaestroKindSnapshot,
  engine:ComputeEngine,
  cache:Map<string,CustomMathExpression>,
  decodeStructuredOperand?:TensorExecutorOptions["decodeStructuredOperand"],
):Promise<{result:number;variables:readonly {name:string;value:string}[]}>{
  const raw=new Map<string,SankeyTerm>();
  for(const argument of custom.arguments){
    const observed=new Map<string,SankeyTerm>();
    for(const rowIndex of witnessRows){
      // Tensor evidence deliberately factors independent sibling paths into
      // separate UNION witnesses. A sibling binding is therefore absent from
      // rows belonging to another path; gather each argument independently.
      const term=rows[rowIndex]?.bindings[argument.nodeId];
      if(term)observed.set(sankeyTermKey(term),term);
    }
    if(!observed.size)return fail(`custom aggregation raw argument ${argument.name} (?${argument.nodeId}) is absent from candidate evidence`);
    if(observed.size!==1)return fail(`custom aggregation raw argument ${argument.name} (?${argument.nodeId}) is ambiguous across candidate evidence`);
    raw.set(argument.name,observed.values().next().value!);
  }
  let expression=custom.latex;
  // Canonical FCT variables in a custom formula denote the corresponding
  // prototype values; x_* denotes the candidate evidence selected above.
  // Resolve these aliases before parsing LaTeX so formulas can express
  // prototype-to-candidate distances without duplicating prototype constants.
  const values:Record<string,number>=Object.create(null);
  for(const argument of custom.arguments){
    const reference=new RegExp("\\?"+argument.nodeId+"\\b","g");
    if(!reference.test(expression))continue;
    const axis=axes.find(item=>item.branchId===argument.nodeId);
    if(!axis)return fail("custom aggregation prototype reference ?"+argument.nodeId+" cannot resolve its query axis");
    const prototypes=axis.features.filter(feature=>feature.weight>0);
    if(prototypes.length!==1)return fail("custom aggregation prototype reference ?"+argument.nodeId+" must resolve to exactly one positively weighted prototype value");
    let operand:ResolvedOperand;
    try{operand=resolveTensorOperand(prototypes[0].prototype,MUI+"TensorNumberPair",kinds,decodeStructuredOperand);}
    catch{return fail("custom aggregation prototype reference ?"+argument.nodeId+" must be numeric");}
    const numeric=Number(operand.value);
    if(!Number.isFinite(numeric))return fail("custom aggregation prototype reference ?"+argument.nodeId+" is not finite numeric evidence");
    const symbol="maestro_proto_"+argument.nodeId;
    values[symbol]=numeric;
    expression=expression.replace(reference,symbol);
  }
  const calls=[...expression.matchAll(/\\nu\\delta\\s*\\(\\s*(x_[1-9][0-9]*)\\s*\\)|\\delta\\s*\\(\\s*(x_[1-9][0-9]*)\\s*\\)/g)];
  const computed=new Map<string,number>();
  const resolvedColumns:{name:string;value:string}[]=[],distanceColumns:{name:string;value:string}[]=[];
  for(const call of calls){
    const argumentName=call[1]??call[2],normalized=Boolean(call[1]),term=raw.get(argumentName);
    if(!term)return fail(`polymorphic distance references unbound argument ${argumentName}`);
    const cacheKey=argumentName+(normalized?":normalized":":raw");
    let value=computed.get(cacheKey);
    if(value===undefined){
      const axis=axes.find(item=>item.branchId===custom.arguments.find(argument=>argument.name===argumentName)?.nodeId);
      if(!axis)return fail(`polymorphic distance ${normalized?"\\nu\\delta":"\\delta"}(${argumentName}) cannot resolve its configured query axis`);
      const metricRef=axis.specification.metric;
      if(!metricRef)return fail(`polymorphic distance axis ${axis.predicate} has no registered Distance function`);
      const metric=registry.get(metricRef.iri,metricRef.version);
      if(metric.kind!=="DistanceFunction")return fail(`polymorphic distance axis ${axis.predicate} does not select a Distance function`);
      if(!metric.latex?.trim())return fail(`LaTeX serialization unavailable for Distance function ${metric.label} (${metric.iri})`);
      const prototypes=axis.features.filter(feature=>feature.weight>0);
      if(prototypes.length!==1)return fail(`polymorphic distance axis ${axis.predicate} must have exactly one positively weighted prototype RDF value`);
      const prototype=resolveTensorOperand(prototypes[0].prototype,metric.input,kinds,decodeStructuredOperand);
      const candidate=resolveTensorOperand(term,metric.input,kinds,decodeStructuredOperand);
      value=await registry.resolve(metric.iri,metric.version).compare(prototype.value,candidate.value,{...metricRef.metadata,predicate:axis.predicate});
      if(!Number.isFinite(value)||value<0)return fail(`Distance function ${metric.label} returned an invalid raw distance`);
      if(normalized){
        const normalizationRef=axis.specification.normalization;
        if(!normalizationRef)return fail(`polymorphic normalized distance axis ${axis.predicate} has no Normalization function`);
        const normalization=registry.get(normalizationRef.iri,normalizationRef.version);
        if(normalization.kind!=="NormalizationFunction")return fail(`polymorphic normalized distance axis ${axis.predicate} selects an incompatible Normalization function`);
        if(!normalization.latex?.trim())return fail(`LaTeX serialization unavailable for Normalization function ${normalization.label} (${normalization.iri})`);
        value=registry.normalize(normalization.iri,value,metric.output,normalizationRef.metadata,normalizationRef.version);
      }
      if(!Number.isFinite(value))return fail(`polymorphic distance ${argumentName} did not produce a finite result`);
      computed.set(cacheKey,value);
      distanceColumns.push({name:normalized?`\\nu\\delta(${argumentName})`:`\\delta(${argumentName})`,value:String(value)});
    }
    expression=expression.replace(call[0],`(${String(value)})`);
  }
  for(const argument of custom.arguments){
    const term=raw.get(argument.name)!;
    resolvedColumns.push({name:argument.name,value:term.type==="uri"?`<${term.value}>`:term.type==="bnode"?`_:${term.value}`:term.value});
  }
  resolvedColumns.push(...distanceColumns);
  for(const argument of custom.arguments){
    const pattern=new RegExp(`(^|[^A-Za-z0-9_])${argument.name}([^A-Za-z0-9_]|$)`);
    if(pattern.test(expression)){
      const term=raw.get(argument.name)!;
      let operand:ResolvedOperand;
      try{operand=resolveTensorOperand(term,MUI+"TensorNumberPair",kinds,decodeStructuredOperand);}
      catch{return fail(`custom aggregation raw argument ${argument.name} must be numeric when used outside \\\\delta`);}
      const numeric=Number(operand.value);
      if(!Number.isFinite(numeric))return fail(`custom aggregation raw argument ${argument.name} is not finite numeric evidence`);
      values[argument.name]=numeric;
    }
  }
  const evaluated=evaluateCustomAggregation(expression,values,engine,cache);
  resolvedColumns.push(...evaluated.assignments);
  return {result:evaluated.result,variables:Object.freeze(resolvedColumns)};
}
export type CustomAggregationPreview=Readonly<{sample:string;variables:readonly {name:string;value:string}[];result:number}>;
export async function previewCustomAggregation(
  custom:NonNullable<PolygonSpecification["customAggregation"]>,
  trace:PolygonTrace,
  rows:readonly import("./evidence").EvidenceRow[],
  registry:TensorRegistry,
  kinds:MaestroKindSnapshot,
  decodeStructuredOperand?:TensorExecutorOptions["decodeStructuredOperand"],
):Promise<CustomAggregationPreview>{
  const evaluated=await evaluatePolymorphicAggregation(custom,trace.witnessRows,rows,trace.axes,registry,kinds,new ComputeEngine(),new Map(),decodeStructuredOperand);
  return Object.freeze({sample:trace.candidate.type==="uri"?trace.candidate.value:trace.candidate.type==="bnode"?`_:${trace.candidate.value}`:trace.candidate.value,variables:evaluated.variables,result:evaluated.result});
}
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
 * metric or backend failure. Unknown/rejected are explicit outcomes,
 * not numeric zero. Scores are sorted only after the whole population is evaluated. */
export async function executeTensorPlan(materialized: MaterializedTensorPlan, registry: TensorRegistry, options: TensorExecutorOptions): Promise<TensorExecutionResult> {
  const { plan, evidence, candidates } = materialized;
  if (materialized.complete !== true || evidence.complete !== true) return fail("complete evidence required");
  const batchSize = options.batchSize ?? 256;
  if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 65536) return fail("invalid comparison batch size");
  const check = () => options.signal?.throwIfAborted();
  check();
  const roots = new Set(evidence.rows.map(r => sankeyTermKey(r.root)));
  if (roots.size !== candidates.length || candidates.some(c => !roots.delete(sankeyTermKey(c.root))) || roots.size) return fail("root population differs from complete evidence");
  // Immutable terms and function traces are shared within this invocation.
  const termPool=new Map<string,Readonly<SankeyTerm>>();
  const termCopy=(t:SankeyTerm)=>{const k=sankeyTermKey(t);let v=termPool.get(k);if(!v){v=Object.freeze({...t});termPool.set(k,v);}return v;};
  const witnessPool=new WeakMap<readonly number[],readonly number[]>();
  const witnessCopy=(rows:readonly number[])=>{let v=witnessPool.get(rows);if(!v){v=Object.isFrozen(rows)?rows:Object.freeze([...rows]);witnessPool.set(rows,v);}return v;};
  const functions=new WeakMap<FunctionReference,FunctionTrace>();
  const traceFunction=(ref:FunctionReference)=>{let trace=functions.get(ref);if(!trace){trace=functionTrace(registry,ref);functions.set(ref,trace);}return trace;};
  const kinds=options.kinds??snapshotMaestroKinds();
  const mathEngine=new ComputeEngine(),mathExpressions=new Map<string,CustomMathExpression>();
  const operands=new Map<string,ResolvedOperand>();
  function resolveOperand(t:SankeyTerm,input:string,branch:PrototypeAxis["branch"],role:string,resource:SankeyTerm):ResolvedOperand {
    const key=JSON.stringify([input,sankeyTermKey(t)]);
    const cached=operands.get(key);if(cached)return cached;
    try {const resolved=resolveTensorOperand(t,input,kinds,options.decodeStructuredOperand);operands.set(key,resolved);return resolved;}
    catch(error){return fail(`${role} operand at ${branch.iri} (${branch.id}), resource ${resource.value}, value ${JSON.stringify(t.value)}, datatype ${t.datatype??t.type}: ${error instanceof Error?error.message:String(error)}`);}
  }
  type CandidateOperand = {operand:ResolvedOperand;reason?:never}|{operand?:never;reason:string};
  const incompatible=(o:CandidateObject,reason:string):PairTrace=>Object.freeze({candidate:termCopy(o.term),candidateKey:sankeyTermKey(o.term),witnessRows:witnessCopy(o.witnessRows),state:"rejected",raw:null,closeness:null,incompatibility:reason});
  const candidateOperands=new Map<string,CandidateOperand>();
  function candidateOperand(t:SankeyTerm,input:string):CandidateOperand {
    const key=JSON.stringify([input,sankeyTermKey(t)]);const cached=candidateOperands.get(key);if(cached)return cached;
    let result:CandidateOperand;
    try{result={operand:resolveTensorOperand(t,input,kinds,options.decodeStructuredOperand)};}
    catch(e){if(!(e instanceof IncompatibleTensorOperand))throw e;result={reason:e.message};}
    candidateOperands.set(key,result);return result;
  }
  // Check authored operands even when the corresponding candidate property is missing.
  function validatePrototype(axes:readonly PrototypeAxis[],resource:SankeyTerm){
    for(const a of axes)for(const f of a.features){
      if(f.weight===0)continue;
      if(a.specification.mode==="recursive"&&!a.specification.recursivePresenceOnly)validatePrototype(f.children,f.term);
      else if(f.provenance!=="query-tree"&&(a.specification.customMetric!==undefined||a.specification.metric)){const input=a.specification.customMetric!==undefined?MUI+"TensorNumberPair":registry.get(a.specification.metric!.iri,a.specification.metric!.version).input;resolveOperand(f.term,input,a.branch,"prototype",resource);}
    }
  }
  validatePrototype(plan.authoring.prototype.axes,plan.authoring.prototype.term);
  let comparisons = 0, sinceYield = 0;
  const memo=options.memo;
  const remember=<V>(map:Map<string,V>|undefined,key:string,value:V)=>{if(map&&memo&&map.size<memo.limit)map.set(key,value);};
  const axisKeys=new WeakMap<readonly PrototypeAxis[],string>();
  const axesKey=(axes:readonly PrototypeAxis[])=>{let key=axisKeys.get(axes);if(key===undefined){key=JSON.stringify(axes);axisKeys.set(axes,key);}return key;};
  function reserve(n: number) {
    check();
    if (!Number.isSafeInteger(n) || n < 0 || !Number.isSafeInteger(comparisons+n)) fail("invalid comparison count");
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
  // Discover every remote operand across the complete root population before
  // starting IO. The same recursive witness rules apply as in polygon(). Local-only execution skips this pass.
  const remoteRaw=new Map<string,number>();
  const comparisonKey=(metric:FunctionReference,a:SankeyTerm,b:SankeyTerm)=>JSON.stringify([metric.iri,metric.version,metric.metadata,sankeyTermKey(a),sankeyTermKey(b)]);
  const hasRemote=(axes:readonly PrototypeAxis[]):boolean=>axes.some(a=>Boolean(a.specification.metric&&!a.specification.recursiveOntologicalSuppressed&&!a.specification.recursivePresenceOnly&&registry.hasBatchAdapter(registry.get(a.specification.metric.iri,a.specification.metric.version).entryPoint))||!a.specification.recursivePresenceOnly&&a.features.some(f=>hasRemote(f.children)));
  async function prefetchRemote(){
    type Group={metric:FunctionReference;pairs:Map<string,readonly [unknown,unknown]>};
    const groups=new Map<string,Group>();
    const visit=async(prototype:SankeyTerm,candidate:SankeyTerm,axes:readonly PrototypeAxis[],candidateAxes:readonly CandidateAxis[],witnessRows:readonly number[],spec:PolygonSpecification):Promise<void>=>{
      check();const byId=sameAxes(axes,candidateAxes);
      const prior=memo?.polygons.get(JSON.stringify([sankeyTermKey(prototype),sankeyTermKey(candidate),witnessRows,axesKey(axes),spec]));
      if(prior)return;
      for(const a of axes){
        const objects=checkedObjects(byId.get(a.branch.id)!);const s=a.specification;
        for(const f of a.features)if(!Number.isFinite(f.weight)||f.weight<0)fail("invalid feature weight");
        for(const f of a.features){
          if(f.weight<=0)continue;
          if(s.mode==="recursive"&&!s.recursivePresenceOnly){
            for(const o of objects){if(f.exactAlternative&&sankeyTermKey(o.term)!==sankeyTermKey(f.term))continue;
              await visit(f.term,o.term,f.children,o.axes,o.witnessRows,s.polygon);}
          }else if(f.provenance!=="query-tree"&&s.metric){
            const metric=s.metric,d=registry.get(metric.iri,metric.version);
            if(!registry.hasBatchAdapter(d.entryPoint))continue;
            const k=JSON.stringify([metric.iri,metric.version,metric.metadata]);let group=groups.get(k);
            if(!group){group={metric,pairs:new Map()};groups.set(k,group);}
            const lhs=resolveOperand(f.term,d.input,a.branch,"prototype",prototype);
            for(const o of objects){const key=comparisonKey(metric,f.term,o.term);
              if(memo?.raw.has(key)||group.pairs.has(key))continue;
              const rhs=candidateOperand(o.term,d.input);if(rhs.operand)group.pairs.set(key,[lhs.value,rhs.operand.value]);}
          }
          await checkpoint();
        }
      }
    };
    const root=plan.authoring.prototype;
    for(const c of candidates){await visit(root.term,c.root,root.axes,c.axes,c.witnessRows,root.polygon);await checkpoint();}
    // Sequential bounded batches share
    // the owning mount, never one request per polygon or an unbounded fan-out.
    for(const {metric,pairs} of groups.values()){
      const compare=registry.resolve(metric.iri,metric.version),entries=[...pairs];
      for(let i=0;i<entries.length;i+=Math.min(batchSize,4096)){
        check();const chunk=entries.slice(i,i+Math.min(batchSize,4096));
        const values=await compare.compareBatch(chunk.map(e=>e[1]),metric.metadata);check();
        if(values.length!==chunk.length)fail("incomplete comparison batch");
        chunk.forEach(([key],j)=>{remoteRaw.set(key,values[j]);remember(memo?.raw,key,values[j]);});
        await checkpoint(chunk.length);
      }
      pairs.clear();
    }
  }
  if(hasRemote(plan.authoring.prototype.axes))await prefetchRemote();
  async function polygon(prototype: SankeyTerm, candidate: SankeyTerm, prototypeAxes: readonly PrototypeAxis[], candidateAxes: readonly CandidateAxis[], witnessRows: readonly number[], spec: PolygonSpecification): Promise<PolygonTrace> {
    check();
    const byId = sameAxes(prototypeAxes, candidateAxes);
    const memoKey=memo?JSON.stringify([sankeyTermKey(prototype),sankeyTermKey(candidate),witnessRows,axesKey(prototypeAxes),spec]):"";
    const prior=memo?.polygons.get(memoKey);
    if(prior){reserve(prior.comparisons);await checkpoint();return prior.trace;}
    const comparisonStart=comparisons;
    const aggregation = traceFunction(spec.aggregation), specification = traceFunction(spec.specification);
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
      const metric = s.metric&&!s.recursiveOntologicalSuppressed&&!s.recursivePresenceOnly ? traceFunction(s.metric) : undefined;
      const normalization = s.normalization&&!s.recursiveOntologicalSuppressed&&!s.recursivePresenceOnly ? traceFunction(s.normalization) : undefined;
      const features: FeatureTrace[] = [];
      const columnByKey=new Map(objects.map((o,j)=>[sankeyTermKey(o.term),j]));
      const positiveRows=a.features.filter(f=>f.weight>0).length;
      reserve(positiveRows*objects.length);
      const matrix=axisMatrix(positiveRows,objects.length);
      let rowIndex=-1;
      let activeCount = 0, axisUnresolved = false;
      for (const f of a.features) {
        check();
        let result: { state: FeatureState; closeness: number | null } = { state: "zero-weight", closeness: null };
        const pairs: PairTrace[] = [];
        if (f.weight > 0) {
          rowIndex++;
          if (s.mode === "recursive") {
            for (const o of objects) {
              if(f.exactAlternative&&sankeyTermKey(o.term)!==sankeyTermKey(f.term))continue;
              if(s.recursivePresenceOnly){pairs.push(Object.freeze({candidate:termCopy(o.term),candidateKey:sankeyTermKey(o.term),witnessRows:witnessCopy(o.witnessRows),state:"scored",raw:0,closeness:1,provenance:"metric"}));await checkpoint();continue;}
              const child = await polygon(f.term, o.term, f.children, o.axes, o.witnessRows, s.polygon);
              pairs.push(Object.freeze({ candidate: termCopy(o.term), candidateKey: sankeyTermKey(o.term), witnessRows: witnessCopy(o.witnessRows), state: child.state, raw: child.score, closeness: child.score, child }));
              await checkpoint();
            }
          } else if(f.provenance==="query-tree") {
            // The population compiler already enforced this constant binding.
            // An OR group guarantees one alternative, not all alternatives.
            for(const o of objects){
              const candidateKey=sankeyTermKey(o.term);
              if(f.exactAlternative&&candidateKey!==sankeyTermKey(f.term))continue;
              pairs.push(Object.freeze({candidate:termCopy(o.term),candidateKey,witnessRows:witnessCopy(o.witnessRows),state:"scored",raw:0,closeness:1,provenance:"query-tree"}));
              await checkpoint();
            }
          } else if(s.customMetric!==undefined) {
            if(f.children.length)fail("custom distance formulas cannot evaluate recursive feature values");
            const lhs=resolveOperand(f.term,MUI+"TensorNumberPair",a.branch,"prototype",prototype);
            const left=Number(lhs.value);
            if(!Number.isFinite(left))fail("custom distance prototype operand is not finite numeric evidence");
            for(let i=0;i<objects.length;i+=batchSize){
              check();const chunk=objects.slice(i,i+batchSize);
              chunk.forEach((o,j)=>{
                const operand=resolveOperand(o.term,MUI+"TensorNumberPair",a.branch,"candidate",candidate);
                const right=Number(operand.value);
                if(!Number.isFinite(right)){pairs.push(incompatible(o,"custom distance candidate operand is not finite numeric evidence"));return;}
                const closeness=evaluateCustomDistance(s.customMetric!,left,right,mathEngine,mathExpressions);
                pairs.push(Object.freeze({candidate:termCopy(o.term),candidateKey:sankeyTermKey(o.term),witnessRows:witnessCopy(o.witnessRows),state:"scored",raw:closeness,closeness,provenance:"metric"}));
              });
              await checkpoint(chunk.length);
            }
          } else {
            if (!metric || !normalization || f.children.length) fail("invalid terminal comparison specification");
            const d = registry.get(metric!.iri, metric!.version), compare = registry.resolve(metric!.iri, metric!.version);
            const lhs = resolveOperand(f.term,d.input,a.branch,"prototype",prototype);
            for (let i = 0; i < objects.length; i += batchSize) {
              check();
              const chunk = objects.slice(i, i + batchSize);
              const rhs=chunk.map(o=>candidateOperand(o.term,d.input));
              const isRemote=registry.hasBatchAdapter(d.entryPoint);
              const keys=memo||isRemote?chunk.map(o=>comparisonKey(metric!,f.term,o.term)):[];
              const raw: number[] = [];
              const misses:number[]=[];
              for(let j=0;j<chunk.length;j++){if(!rhs[j].operand)continue;const value=remoteRaw.get(keys[j])??memo?.raw.get(keys[j]);if(value===undefined)misses.push(j);else raw[j]=value;}
              if(misses.length){if(isRemote)fail("missing prefetched remote comparison");const values=await compare.compareBatch(misses.map(j=>[lhs.value,rhs[j].operand!.value] as const),metric!.metadata);check();if(values.length!==misses.length)fail("incomplete comparison batch");misses.forEach((j,k)=>{raw[j]=values[k];remember(memo?.raw,keys[j],values[k]);});}
              check();
              chunk.forEach((o, j) => {
                const operand=rhs[j].operand;if(!operand){pairs.push(incompatible(o,rhs[j].reason!));return;}
                const normalizationKey=memo?JSON.stringify([keys[j],normalization!.iri,normalization!.version,normalization!.metadata]):"";
                let q=memo?.normalized.get(normalizationKey);
                if(q===undefined){q=unit(registry.normalize(normalization!.iri,raw[j],d.output,normalization!.metadata,normalization!.version));remember(memo?.normalized,normalizationKey,q);}
                pairs.push(Object.freeze({ candidate: termCopy(o.term), candidateKey: sankeyTermKey(o.term), witnessRows: witnessCopy(o.witnessRows), state: "scored", raw: raw[j], closeness: q, provenance: "metric", ...(lhs.interpretation||operand.interpretation?{operands:Object.freeze({prototype:lhs.interpretation,candidate:operand.interpretation})}:{}) }));
              });
              await checkpoint(chunk.length);
            }
          }
          // An unresolved pair is not known to lose. Propagate rather than invent a winner.
          if (pairs.some(p => p.state === "unknown")) result = { state: "unknown", closeness: null };
          else if (pairs.some(p => p.state === "rejected") && !pairs.some(p => p.state === "scored")) {
            // MissingZero applies only when evidence is absent. It must never
            // convert an attempted, rejected recursive comparison into a score.
            result = { state: "rejected", closeness: null };
          } else {
            let best: number | null = null;
            if(pairs.some(p=>p.state==="scored")){
              pairs.forEach((p,j)=>{if(p.state==="scored")matrix.set(rowIndex,columnByKey.get(p.candidateKey)??j,unit(p.closeness!));});
              best=matrix.rowMax(rowIndex);
            }
            result = best === null ? missingState(s, registry) : { state: "scored", closeness: best };
          }
        }
        const tied = result.state === "scored" ? pairs.filter(p => p.state === "scored" && p.closeness === result.closeness).map(p => p.candidateKey) : [];
        const winners = s.ties === "all" ? tied : tied.slice(0, 1);
        const missing = f.weight > 0 && !pairs.some(p => p.state === "scored" || p.state === "unknown");
        features.push(Object.freeze({ featureId: f.id, ...(f.unionId?{unionId:f.unionId}:{}), prototype: termCopy(f.term), weight: f.weight, state: result.state, closeness: result.closeness, missing, pairs: Object.freeze(pairs), winner: winners[0] ?? null, winners: Object.freeze(winners) }));
      }
      const grouped=new Map<string,FeatureTrace[]>();
      for(const f of features){const key=f.unionId?`union:${f.unionId}`:`feature:${f.featureId}`;const rows=grouped.get(key)??[];rows.push(f);grouped.set(key,rows);}
      const active:{weight:number;closeness:number}[]=[];
      const groupStates=new Map<string,FeatureTrace>();
      for(const rows of grouped.values()){
        const scored=rows.filter(f=>f.state==="scored"),best=scored.length?maximum(scored.map(f=>f.closeness!)):null;
        const groupState:FeatureState=rows.some(f=>f.state==="unknown")?"unknown":best!==null?"scored":rows.some(f=>f.state==="rejected")?"rejected":rows.some(f=>f.state==="excluded")?"excluded":"zero-weight";
        const groupWeight=sum(rows.map(f=>f.weight));
        if(groupState==="rejected"){state="rejected";axisUnresolved=true;}
        else if(groupState==="unknown"){if(state!=="rejected")state="unknown";axisUnresolved=true;}
        else if(groupState==="scored"&&groupWeight>0){scores.push(unit(best!));weights.push(groupWeight);activeCount++;active.push({weight:groupWeight,closeness:best!});}
        // All alternatives are evaluated, but only group-wide maxima are Winners.
        let hasWinner=false;
        for(const f of rows){
          let winners:readonly string[]=f.winners;
          if(f.unionId){winners=groupState==="scored"&&f.state==="scored"&&f.closeness===best?f.winners:[];if(s.ties==="first"&&hasWinner)winners=[];if(winners.length)hasWinner=true;}
          groupStates.set(f.featureId,Object.freeze({...f,...(f.unionId?{groupCloseness:best,state:groupState}:{}),winner:winners[0]??null,winners:Object.freeze([...winners])}));
        }
      }
      const displayFeatures=features.map(f=>groupStates.get(f.featureId)!);
      const max = active.length?maximum(active.map(f=>f.weight)):0;
      const localWeights=active.map(f=>f.weight/max);
      const localWeight=sum(localWeights);
      const underSum=dot(localWeights,active.map(f=>Math.max(0,(s.penalty.tau-f.closeness!)/s.penalty.tau)));
      const n = objects.length, m = activeCount;
      const measures = axisUnresolved || !localWeight ? null : Object.freeze({
        Us: unit(underSum / localWeight), Uc: Math.max(0, m - n) / m,
        Es: n ? unit(sum(objects.map((_,j)=>1-matrix.columnMax(j))) / n) : 0,
        Ec: Math.max(0, n - m) / Math.max(1, n),
      });
      axes.push(Object.freeze({ branchId: a.branch.id, predicate: a.branch.iri, direction: a.branch.direction, specification: s, metric, normalization, candidateObjects: Object.freeze(objects.map(o => termCopy(o.term))), features: Object.freeze(displayFeatures), activeWeight: 0, prototypeCardinality: m, candidateCardinality: n, measures }));
    }
    // Scale against active (not excluded) weights so exclusion cannot erase
    // all remaining positive weight via floating-point underflow.
    const maxActive = weights.length?maximum(weights):0;
    const groups: Record<string, unknown>[] = [];
    const weightedAxes = axes.map(a => {
      const weight = maxActive ? sum(a.features.map(f=>f.state === "scored" ? f.weight/maxActive : 0)) : 0;
      if (a.measures && weight > 0) groups.push({ ...spec.specification.metadata, ...a.specification.penalty, ...a.measures, weight });
      return Object.freeze({...a, activeWeight:weight});
    });
    if (state === "scored" && !maxActive) state = "unknown";
    const base = state === "scored" ? unit(spec.customAggregation ? (await evaluatePolymorphicAggregation(spec.customAggregation, witnessRows, evidence.rows, weightedAxes, registry, kinds, mathEngine, mathExpressions, options.decodeStructuredOperand)).result : registry.aggregate(aggregation.iri, scores, weights, aggregation.metadata, aggregation.version)) : null;
    const score = base === null ? null : unit(registry.specification(specification.iri, base, groups, specification.version));
    check();
    const trace:PolygonTrace=Object.freeze({ prototype: termCopy(prototype), candidate: termCopy(candidate), witnessRows: witnessCopy(witnessRows), state, base, score, aggregation, specification, axes: Object.freeze(weightedAxes) });
    // Retain only a bounded number of subtree models (including their traces).
    // Reuse still counts logical comparisons and observes cancellation.
    if(memo&&memo.polygons.size<Math.min(512,memo.limit))memo.polygons.set(memoKey,{trace,comparisons:comparisons-comparisonStart});
    return trace;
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
