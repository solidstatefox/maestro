/** Pure presentation projection. Angular interpolation never feeds scoring. */
import type { AxisTrace, FeatureTrace, PairTrace, PolygonTrace, RankedTensor, TensorExecutionResult } from "./executor";
import type { PrototypeAxis, TensorAuthoringPlan } from "./compiler";
import { providerBlankNodeKey, type ProviderResultBadge, type ProviderResultRow, type ProviderResultsPage } from "../provider-workspace-furniture";
import type { TensorEvidence } from "./evidence";
import type { FctQueryNode } from "../fct-query";
import type { SankeyTerm } from "../sankey-coverage";
import { sankeyTermKey } from "../sankey-query-tree";
import type { SankeyQueryBranch } from "../sankey-query-tree";
export const RESEMBLANCE_COLORS=["#2563eb","#0d9488","#7c3aed","#d97706","#e11d48","#0891b2","#4f46e5","#9333ea"];
export type SpiderValue = {candidateKey?:string;label:string; closeness:number|null; state:string; winner:boolean};
export type SpiderInterpolation = "off"|"concave"|"convex";
export type SpiderVertex = {angle:number; radius:number; displayRadius?:number; values?:SpiderValue[]; branchId:string; featureId:string; term?:Readonly<SankeyTerm>; child?:PolygonTrace; childRef?:string; label:string; winner?:boolean};
export type SpiderSeries = {key:string;label:string;color:string;prototype?:boolean;vertices:SpiderVertex[]};
export type SpiderAnchor = {angle:number;label:string;branchId:string;unscored?:boolean};
export type SpiderGeometry = {anchors:SpiderAnchor[];series:SpiderSeries[];prepared?:import("./spider-hit-index").SpiderPreparedLayout};
export type SpiderTraceSeries = {key:string;label:string;color:string;trace?:PolygonTrace};
export function resultRows(result:TensorExecutionResult,label:(uri:string)=>string):ProviderResultRow[] {
  if (!result.complete) throw new Error("Incomplete Tensor ranking.");
  // Never publish a rank with unresolved scores that might outrank the winners.
  if(result.unresolved.length) throw new Error(`${result.unresolved.length} candidates have indeterminate resemblance; a complete ranking cannot be published. Adjust missing-evidence policies.`);
  return result.ranked.map((r,i)=>({uri:resourceKey(r.root),title:termLabel(r.root,label),score:r.score,color:RESEMBLANCE_COLORS[i%RESEMBLANCE_COLORS.length],...(r.root.type==="bnode"?{blankNode:{scope:r.root.scope!,label:r.root.value}}:{}),...(r.trace?{badges:traceBadges(r.trace,label)}:{})}));
}
export function currentRankedPage(result:TensorExecutionResult,page:ProviderResultsPage):RankedTensor[] {
  const byUri=new Map(result.ranked.map(r=>[resourceKey(r.root),r]));
  return page.rows.map(row=>{const value=byUri.get(row.uri);if(!value)throw new Error("Published page is not part of the ranked population.");return value;});
}
export function makeSpiderGeometry(axes:readonly PrototypeAxis[],traces:readonly SpiderTraceSeries[],label:(iri:string)=>string,branches?:readonly SankeyQueryBranch[]):SpiderGeometry {
  // Keep this chart scoped to the supplied polygon level. Descendant axes are
  // indexed recursively so their evidence remains available to nested/focused
  // charts, but they must not become extra spokes in their parent's polygon.
  const axisById=new Map<string,PrototypeAxis>();
  const collectAxes=(items:readonly PrototypeAxis[])=>{
    for(const axis of items){
      if(!axisById.has(axis.branch.id))axisById.set(axis.branch.id,axis);
      for(const feature of axis.features)collectAxes(feature.children);
    }
  };
  collectAxes(axes);
  const branchEntries=branches?[...branches]:axes.map(axis=>axis.branch);
  const entries=branchEntries.flatMap<{branch:SankeyQueryBranch;axis?:PrototypeAxis;feature?:PrototypeAxis["features"][number]}>(branch=>{
    const axis=axisById.get(branch.id);
    return axis?.features.length?axis.features.map(feature=>({branch,axis,feature})):[{branch,axis:undefined,feature:undefined}];
  });
  const arc=360/Math.max(1,entries.length);
  const anchors:SpiderAnchor[]=entries.map(({branch,axis,feature},i)=>({angle:i*arc,label:`${label(branch.iri)}${axis&&feature&&axis.features.length>1?` · ${feature.term.type==="bnode"?feature.id:feature.term.value}`:""}`,branchId:branch.id,...(!feature?{unscored:true}:{})}));
  const prototype:SpiderSeries={key:"prototype",label:"Prototype",color:"currentColor",prototype:true,vertices:entries.flatMap(({branch,feature},i)=>feature?[{angle:i*arc,radius:1,branchId:branch.id,featureId:feature.id,term:feature.term,label:anchors[i].label}]:[])};
  const series=traces.map(({key,label:seriesLabel,color,trace}):SpiderSeries=>{
    const traceByBranch=new Map<string,Map<string,FeatureTrace[]>>();
    const seen=new WeakSet<object>();
    const collectTrace=(current:PolygonTrace)=>{
      if(seen.has(current as object))return;seen.add(current as object);
      for(const axis of current.axes){
        const byFeature=traceByBranch.get(axis.branchId)??new Map<string,FeatureTrace[]>();
        traceByBranch.set(axis.branchId,byFeature);
        for(const feature of axis.features){
          const matches=byFeature.get(feature.featureId)??[];
          matches.push(feature);byFeature.set(feature.featureId,matches);
          for(const pair of feature.pairs)if(pair.child)collectTrace(pair.child);
        }
      }
    };
    if(trace)collectTrace(trace);
    return {key,label:seriesLabel,color,vertices:entries.flatMap<SpiderVertex>(({branch,feature},i)=>{
      if(!feature)return [];
      const matches=traceByBranch.get(branch.id)?.get(feature.id)??[];
      if(!matches.length)return [];
      const points:Array<{radius:number;pair?:PairTrace;winner:boolean;unionId?:string}>=[];
      const allValues:SpiderValue[]=matches.flatMap(item=>{
        const winners=new Set(item.winners??(item.winner?[item.winner]:[]));
        return item.pairs.map(pair=>({candidateKey:pair.candidateKey,label:termLabel(pair.candidate,label),closeness:pair.closeness,state:pair.state,winner:winners.has(pair.candidateKey)}));
      });
      for(const item of matches){
        if(item.state!=="scored"||item.closeness===null)continue;
        const scored=item.pairs.filter(pair=>pair.state==="scored"&&pair.closeness!==null);
        const winners=new Set(item.winners??(item.winner?[item.winner]:[]));
        if(entries.length===1){
          // A one-axis chart represents each ranked result with one exact dot.
          // Keep every compared RDF operand in values for the tooltip/badges,
          // but use the feature's aggregate closeness rather than fanning out
          // one dot per candidate pair.
          if(!scored.length){points.push({radius:item.groupCloseness??item.closeness,winner:false,unionId:item.unionId});continue;}
          const representative=scored.find(pair=>winners.has(pair.candidateKey))
            ??scored.reduce((best,pair)=>pair.closeness! > best.closeness! ? pair : best);
          points.push({radius:item.closeness,pair:representative,winner:winners.has(representative.candidateKey),unionId:item.unionId});
          continue;
        }
        if(!scored.length){points.push({radius:item.groupCloseness??item.closeness,winner:false,unionId:item.unionId});continue;}
        for(const pair of scored)points.push({radius:pair.closeness!,pair,winner:winners.has(pair.candidateKey),unionId:item.unionId});
      }
      if(!points.length)return [];
      points.sort((a,b)=>Number(b.winner)-Number(a.winner));
      return points.map((point,j)=>{
        const base={branchId:branch.id,featureId:feature.id};
        if(!point.pair)return {...base,angle:i*arc+(j*arc/points.length),radius:point.radius,label:point.unionId?"Alternative":"Missing evidence",winner:false,values:allValues};
        const pair=point.pair;
        return {...base,angle:i*arc+(j*arc/points.length),radius:point.radius,term:pair.candidate,child:pair.child,label:pair.candidate.type==="uri"?label(pair.candidate.value):pair.candidate.type==="bnode"?`_:${pair.candidate.value}`:pair.candidate.value,winner:point.winner,values:allValues};
      });
    })};
  });
  return {anchors,series:[prototype,...series]};
}

/** Pure visual projection: the original radial score and trace are immutable.
 * Concave retains the original angular samples; convex folds inward samples
 * outward relative to the chord between the two measured anchor vertices.
 * The outward radial displacement is fitted into the remaining unit radius.
 * Missing/unscored neighbours cannot define a chord and remain unchanged. */
export function projectSpiderInterpolation(geometry:SpiderGeometry,mode:SpiderInterpolation):SpiderGeometry {
  if(mode==="concave"||geometry.anchors.length<2)return geometry;
  const arc=360/geometry.anchors.length;
  return {anchors:geometry.anchors,series:geometry.series.map(series=>{
    if(series.prototype)return series;
    const base=series.vertices.filter(v=>v.winner!==false);
    const bySlot=new Map(base.map(v=>[Math.round(v.angle/arc),v]));
    if(mode==="off")return {...series,vertices:base};
    return {...series,vertices:series.vertices.map(v=>{
      if(v.winner!==false)return v;
      const slot=Math.floor(v.angle/arc), angle=slot*arc;
      const a=bySlot.get(slot);
      const b=bySlot.get((slot+1)%geometry.anchors.length);
      if(!a||!b)return v;
      const delta=(v.angle-angle)*Math.PI/180, width=arc*Math.PI/180;
      const denominator=b.radius*Math.sin(width-delta)+a.radius*Math.sin(delta);
      const chord=denominator>1e-12?Math.max(0,Math.min(1,a.radius*b.radius*Math.sin(width)/denominator)):0;
      if(chord<=1e-12||v.radius>=chord)return v;
      return {...v,displayRadius:Math.min(1,chord+(chord-v.radius)*(1-chord)/chord)};
    })};
  })};
}

/** Exact evidence badges use the registry's normalized closeness, not a
 * page-relative scale. A recursive raw value is a child score, NOT a distance. */
const termLabel=(term:Readonly<SankeyTerm>,label:(iri:string)=>string)=>term.type==="uri"?label(term.value):term.type==="bnode"?`_:${term.value}`:term.value;
function pairBadge(axis:AxisTrace,feature:FeatureTrace,pair:PairTrace,label:(iri:string)=>string,winners?:ReadonlySet<string>):ProviderResultBadge {
  const inferred=([ ["Prototype",pair.operands?.prototype],["Candidate",pair.operands?.candidate] ] as const).flatMap(([name,op])=>op?.membership==="extensional"?[`${name}: extensional ${op.kind} → ${op.value}`]:[]);
  const note=[...(pair.incompatibility?[`Incompatible: ${pair.incompatibility}`]:pair.state==="scored"?[]:[pair.state]),...inferred].join(" · ");
  const metric=pair.child?"Child score":axis.metric?label(axis.metric.iri):"Raw metric";
  return {label:`${label(axis.predicate)}${axis.direction==="reverse"?" of":""}`,value:termLabel(pair.candidate,label),
    ...(pair.closeness===null?{}:{distance:1-pair.closeness}),...(pair.raw===null?{}:{raw:pair.raw,rawLabel:metric}),
    ...(note?{note}:{}),winner:winners?winners.has(pair.candidateKey):feature.winners?.includes(pair.candidateKey)??feature.winner===pair.candidateKey};
}
export function traceBadges(trace:PolygonTrace,label:(iri:string)=>string):ProviderResultBadge[] {
  return trace.axes.flatMap(axis=>axis.features.flatMap(feature=>{
    const winners=new Set(feature.winners??(feature.winner?[feature.winner]:[]));
    return feature.pairs.length?feature.pairs.map(pair=>pairBadge(axis,feature,pair,label,winners)):
      [{label:label(axis.predicate),value:feature.missing?"Missing evidence":"No comparison",...(feature.closeness===null?{}:{distance:1-feature.closeness}),note:feature.state==="scored"?"Missing policy":feature.state}];
  }));
}
export type FocusedTensorEntry={key:string;term:Readonly<SankeyTerm>;score?:number;trace?:PolygonTrace;structuralBadges?:readonly ProviderResultBadge[];incoming?:{axis:AxisTrace;feature:FeatureTrace;pair:PairTrace}};
export type FocusedTensorPopulation={focusId:string;focusLabel:string;axes:readonly PrototypeAxis[];branches:readonly SankeyQueryBranch[];entries:readonly FocusedTensorEntry[];firstFeature:boolean;rejected:number;note?:string};
export function tensorFocusPath(authoring:TensorAuthoringPlan):SankeyQueryBranch[] {
  const find=(branches:readonly SankeyQueryBranch[],id:string):SankeyQueryBranch[]|undefined=>{
    for(const b of branches){if(b.id===id)return [b];const path=find(b.children,id);if(path)return [b,...path];}return undefined;
  };
  const path=authoring.configurationFocusId===authoring.rootId?[]:find(authoring.presentationBranches,authoring.configurationFocusId);
  if(!path)throw new Error("Spider focus is not a relationship in the current Query Tree.");return path;
}
const resource=(term:Readonly<SankeyTerm>)=>term.type==="uri"||term.type==="bnode";
export function isLiteralOnlyFocus(evidence:TensorEvidence,branchId:string):boolean {
  let literal=false;
  for(const row of evidence.rows){const term=row.bindings[branchId];if(!term)continue;if(resource(term))return false;literal=true;}
  return literal;
}
const resourceKey=(term:Readonly<SankeyTerm>)=>term.type==="uri"?term.value:term.type==="bnode"&&term.scope?providerBlankNodeKey(term.scope,term.value):(()=>{throw new Error("Invalid response-local resource identity.");})();
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
// Witness row indexes differ for the same resource under different parents.
// All other trace evidence must agree before treating those contexts as one.
// Intern exact canonical structural subtrees once per deduplication. This is
// collision-free (not a hash) and ignores precisely the former witnessRows key.
function traceIdentity() {
  const objects=new WeakMap<object,number>(),intern=new Map<string,number>();
  const id=(value:unknown):number=>{
    if(value&&typeof value==="object"){
      const old=objects.get(value);if(old!==undefined)return old;
      const key=Array.isArray(value)?JSON.stringify(["array",value.map(v=>id(v===undefined?null:v))]):JSON.stringify(["object",Object.entries(value).filter(([k,v])=>k!=="witnessRows"&&v!==undefined).map(([k,v])=>[k,id(v)])]);
      let n=intern.get(key);if(n===undefined){n=intern.size+1;intern.set(key,n);}objects.set(value,n);return n;
    }
    const key=JSON.stringify(["primitive",value===undefined?"undefined":JSON.stringify(value)]);
    let n=intern.get(key);if(n===undefined){n=intern.size+1;intern.set(key,n);}return n;
  };return id;
}
function deduplicate(entries:readonly FocusedTensorEntry[]):FocusedTensorEntry[] {
  const found=new Map<string,FocusedTensorEntry>(),comparableTrace=traceIdentity();
  for(const entry of entries){
    const old=found.get(entry.key);
    if(old&&(old.score!==entry.score||comparableTrace(old.trace)!==comparableTrace(entry.trace)))throw new Error("The same focused resource has conflicting correlated comparisons. Refine the parent population before ranking this pivot.");
    if(!old)found.set(entry.key,entry);
  }
  return [...found.values()].sort((a,b)=> (b.score??-1)-(a.score??-1)||order(a.key,b.key));
}
/** A resource focus is a local tensor root. Traverse EVERY real pair, not
 * just the parent winners or the current root page. Parent traces/scores are
 * immutable: the parent still receives its own independent max-pooled result.
 * For multiple authored features, use the same explicit first-feature anchor
 * as the existing chart, never merge distinct prototype comparisons. */
export function focusTensorPopulation(authoring:TensorAuthoringPlan,result:TensorExecutionResult,label:(iri:string)=>string,evidence?:TensorEvidence):FocusedTensorPopulation {
  if(!result.complete)throw new Error("Incomplete Tensor ranking.");
  if(evidence&&(!evidence.complete||evidence.scope!==result.evidenceScope))throw new Error("Focused evidence differs from the completed ranking scope.");
  const path=tensorFocusPath(authoring);
  if(!path.length){
    // The root UI still requires complete determinate rankings.
    if(result.unresolved.length)throw new Error(`${result.unresolved.length} candidates have indeterminate resemblance; a complete ranking cannot be published. Adjust missing-evidence policies.`);
    return {focusId:authoring.rootId,focusLabel:"Root",axes:authoring.prototype.axes,branches:authoring.presentationBranches,firstFeature:false,rejected:result.rejected.length,entries:result.ranked.map(r=>({key:resourceKey(r.root),term:r.root,score:r.score,trace:r.trace}))};
  }
  let axes=authoring.prototype.axes;
  let traces:PolygonTrace[]=[...result.ranked.map(r=>r.trace),...result.unresolved,...result.rejected];
  let entries:FocusedTensorEntry[]=[],firstFeature=false,rejected=0,note:string|undefined;
  for(let i=0;i<path.length;i++){
    const branch=path[i],axis=axes.find(a=>a.branch.id===branch.id),feature=axis?.features[0];
    firstFeature ||= Boolean(axis&&axis.features.length>1);
    const next:FocusedTensorEntry[]=[],nextTraces:PolygonTrace[]=[];
    const rejectedKeys=new Set<string>(),unknownKeys=new Set<string>();
    for(const trace of traces){
      const a=trace.axes.find(a=>a.branchId===branch.id),f=a?.features.find(f=>f.featureId===feature?.id);
      if(!a||!f)continue;
      for(const pair of f.pairs){
        if(!resource(pair.candidate))continue;
        const key=resourceKey(pair.candidate);
        if(pair.state==="unknown"){unknownKeys.add(key);if(pair.child)nextTraces.push(pair.child);continue;}
        if(pair.state==="rejected"){rejectedKeys.add(key);if(pair.child)nextTraces.push(pair.child);continue;}
        if(pair.closeness===null)throw new Error("Scored pivot has no comparison score.");
        if(pair.child)nextTraces.push(pair.child);
        next.push({key,term:pair.candidate,score:pair.closeness,trace:pair.child,incoming:{axis:a,feature:f,pair}});
      }
    }
    // Preserve all complete observed resources, including those whose parent
    // feature had zero weight. They have no computed score, not a zero score.
    const observed=new Map<string,Readonly<SankeyTerm>>();
    if(evidence?.complete){for(const row of evidence.rows){const term=row.bindings[branch.id];if(term&&resource(term))observed.set(resourceKey(term),term);}}
    const scoredKeys=new Set(next.map(e=>e.key));
    for(const [key,term] of observed)if(!scoredKeys.has(key)&&!rejectedKeys.has(key)&&!unknownKeys.has(key))next.push({key,term});
    if(i===path.length-1&&unknownKeys.size)throw new Error(`${unknownKeys.size} focused resources have indeterminate resemblance; a complete local ranking cannot be published.`);
    if(i===path.length-1&&[...rejectedKeys].some(key=>scoredKeys.has(key)))throw new Error("Conflicting scored and rejected contexts for a focused resource.");
    entries=i===path.length-1?deduplicate(next):next;rejected=rejectedKeys.size;traces=nextTraces;axes=feature?.children??[];
    if(!axis)note="No comparison specification is authored for this relationship. Observed resources are unscored.";
    else if(entries.some(e=>e.score===undefined))note="Some observed resources have no computed comparison (for example, a zero-weight feature). They are unscored.";
    else note=undefined;
  }
  const branch=path[path.length-1];

  if(evidence&&isLiteralOnlyFocus(evidence,branch.id)){
    const rootEntries=new Map<string,FocusedTensorEntry>();

    // Keep the original root ranking and its scores/traces.
    for(const r of result.ranked){
      const key=resourceKey(r.root);
      rootEntries.set(key,{key,term:r.root,score:r.score,trace:r.trace});
    }

    // Also retain observed root resources that have no ranked entry.
    for(const row of evidence.rows){
      const term=row.root;
      if(!term||!resource(term))continue;
      const key=resourceKey(term);
      if(!rootEntries.has(key))rootEntries.set(key,{key,term});
    }

    entries=[...rootEntries.values()];
  }

  return {focusId:branch.id,focusLabel:label(branch.iri),axes,branches:branch.children,entries,firstFeature,rejected,note};
}
export function focusedResultRows(population:FocusedTensorPopulation,label:(iri:string)=>string,includeBadges=true):ProviderResultRow[] {
  return population.entries.map((entry,i)=>({uri:entry.key,title:termLabel(entry.term,label),score:entry.score,color:RESEMBLANCE_COLORS[i%RESEMBLANCE_COLORS.length],
    ...(entry.term.type==="bnode"?{blankNode:{scope:entry.term.scope!,label:entry.term.value}}:{}),
    ...(includeBadges?{badges:focusedEntryBadges(entry,label)}:{})}));
}
/** Structural badges are witnessed edges of this exact focus, never the
 * incoming axis. All scored distances come from the comparison trace. */
export function withFocusedStructuralBadges(population:FocusedTensorPopulation,evidence:TensorEvidence,label:(iri:string)=>string,rootId:string,_hardNodes:readonly FctQueryNode[]=[]):FocusedTensorPopulation {
  const scored=new Set(population.axes.map(a=>a.branch.id));
  const branches=population.branches.filter(b=>!scored.has(b.id));
  if(!branches.length)return population;
  const values=new Map<string,Map<string,ProviderResultBadge>>();
  for(const row of evidence.rows){
  const focused=row.bindings[population.focusId];
  const parent=population.focusId===rootId||focused?.type==="literal"
    ?row.root
    :focused;
  if(!parent||!resource(parent))continue;
    const key=resourceKey(parent);for(const branch of branches){const value=row.bindings[branch.id];if(!value)continue;
      const badges=values.get(key)??new Map<string,ProviderResultBadge>();values.set(key,badges);
      badges.set(JSON.stringify([branch.id,sankeyTermKey(value)]),{label:`${label(branch.iri)}${branch.direction==="reverse"?" of":""}`,value:termLabel(value,label)});
    }
  }
  return {...population,entries:population.entries.map(entry=>({...entry,structuralBadges:[...(values.get(entry.key)?.values()??[])]}))};
}
export function focusedEntryBadges(entry:FocusedTensorEntry,label:(iri:string)=>string):ProviderResultBadge[] {
  return [...(entry.trace?traceBadges(entry.trace,label):[]),...(entry.structuralBadges??[])];
}
export function focusedPageGeometry(population:FocusedTensorPopulation,page:Pick<ProviderResultsPage,"rows">,label:(iri:string)=>string,byKey=new Map(population.entries.map(e=>[e.key,e]))):SpiderGeometry {
  return makeSpiderGeometry(population.axes,page.rows.map(row=>{
    const entry=byKey.get(row.uri);if(!entry)throw new Error("Published page is not part of the focused population.");
    return {key:entry.key,label:row.title,color:row.color??"#2563eb",trace:entry.trace};
  }),label,population.branches);
}
/** Structural/non-scoring path: the separately authorized focus evidence query
 * has no score and never supplies identities to the root computation. */
export function unscoredResourceFocus(population:FocusedTensorPopulation,evidence:TensorEvidence):FocusedTensorPopulation {
  if(!evidence.complete)throw new Error("Incomplete focused resource evidence.");
  const entries=deduplicate(evidence.rows.flatMap(row=>{const term=row.bindings[population.focusId];return term&&resource(term)?[{key:resourceKey(term),term}]:[];}));
  return {...population,entries,axes:[],rejected:0,note:!entries.length&&evidence.rows.some(row=>row.bindings[population.focusId]?.type==="literal")?"This focus has literal-valued evidence, not a resource population.":"No prototype comparison is authored for this relationship. Observed resources are unscored."};
}

/** Exact one-dimensional coincidences: report, never jitter, radii. */
export function singleAxisCoincidences(geometry:SpiderGeometry,visible?:ReadonlySet<string>):{radius:number;count:number;labels:string[]}[] {
  if(geometry.anchors.length!==1)return [];
  const byRadius=new Map<number,string[]>();
  for(const series of geometry.series){if(series.prototype||visible&&!visible.has(series.key)||series.vertices.length!==1)continue;const r=series.vertices[0].radius;const group=byRadius.get(r)??[];group.push(series.label);byRadius.set(r,group);}
  return [...byRadius].flatMap(([radius,labels])=>labels.length>1?[{radius,count:labels.length,labels}]:[]);
}
