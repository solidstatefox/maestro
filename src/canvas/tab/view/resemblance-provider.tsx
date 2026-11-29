"use client";
import {useState} from "react";
import {createRoot} from "react-dom/client";
import {Switch} from "@/components/ui/switch";
import {ToggleGroup,ToggleGroupItem} from "@/components/ui/toggle-group";
import {RadarPresentation} from "@/components/ui/radar-presentation";
import {ErrorDetails} from "@/components/ui/error-details";
import {compileTensorExecutionPlanFromXml,compileTensorFocusedEvidencePlan,materializeTensorExecutionPlan} from "@/lib/tensor/execution-plan";
import type {TensorExecutionPlan} from "@/lib/tensor/execution-plan";
import {snapshotMaestroKinds} from "@/lib/maestro-kinds";
import {executeTensorPlan,type TensorExecutionResult} from "@/lib/tensor/executor";
import {providerTensorRegistry} from "@/lib/tensor/provider-registry";
import {focusTensorPopulation,focusedPageGeometry,focusedResultRows,tensorFocusPath,unscoredResourceFocus,isLiteralOnlyFocus,makeSpiderGeometry,projectSpiderInterpolation,type SpiderInterpolation,type FocusedTensorPopulation,type SpiderVertex} from "@/lib/tensor/resemblance-presentation";
import {readTensorLimits} from "@/lib/tensor/limits";
import {configuredTimeoutMs} from "@/lib/maestro-query-timeouts";
import {effectiveMaestroLanguage} from "@/lib/maestro-language";
import {toLabel} from "@/lib/uri-labels";
import type {MaestroProviderBrowserApi} from "@/lib/maestro-provider-dom";
import type {ProviderResultsPage,ProviderWorkspaceMemo} from "@/lib/provider-workspace-furniture";
import {decodeTensorEvidence,type TensorEvidence} from "@/lib/tensor/evidence";
import type {PrototypeAxis} from "@/lib/tensor/compiler";
const displayLabel=(iri:string)=>toLabel(iri)||iri;
type CachedComputation={result:TensorExecutionResult;evidence:TensorEvidence};
type Computation={plan:TensorExecutionPlan;result:TensorExecutionResult;population:FocusedTensorPopulation};
type Detail={key:string;vertex:SpiderVertex};
type InterpolationSettings={enabled:boolean;style:Exclude<SpiderInterpolation,"off">};
type PresentationMemory={page:number;selectedUri:string;detail:Detail|null;interpolation:InterpolationSettings};
const blankChart={members:[],chart:[],description:"Fixed prototype and actual current-page candidate polygons; interpolated vertices are not additional scoring weights."};
function findAxis(axes:readonly PrototypeAxis[],id:string):PrototypeAxis|undefined {
  for(const axis of axes){if(axis.branch.id===id)return axis;for(const feature of axis.features){const child=findAxis(feature.children,id);if(child)return child;}}return undefined;
}
function ResemblancePresentation({data,page,api,signal,memory}:{data:Computation;page:ProviderResultsPage;api:MaestroProviderBrowserApi;signal:AbortSignal;memory:PresentationMemory}) {
  const {plan,result,population}=data;
  const [detail,setDetail]=useState<Detail|null>(memory.detail);
  const [actionError,setActionError]=useState("");
  const [interpolation,setInterpolation]=useState<InterpolationSettings>(memory.interpolation);
  const updateInterpolation=(next:InterpolationSettings)=>{Object.assign(memory.interpolation,next);setInterpolation({...next});};
  const interpolationMode=interpolation.enabled?interpolation.style:"off";
  const geometry=projectSpiderInterpolation(focusedPageGeometry(population,page,displayLabel),interpolationMode);
  const {focusLabel,firstFeature}=population;
  const select=(key:string)=>{if(!signal.aborted&&key!=="prototype")api.selectResult(key,signal);};
  const highlight=(key:string)=>{if(!signal.aborted)api.highlightResult(key==="prototype"?"":key,signal);};
  const active=detail&&geometry.anchors.some(a=>a.branchId===detail.vertex.branchId)&&(detail.key==="prototype"||page.rows.some(row=>row.uri===detail.key))?detail:null;
  const axis=active?findAxis(plan.authoring.prototype.axes,active.vertex.branchId):undefined;
  const feature=axis?.features.find(f=>f.id===active?.vertex.featureId);
  const child=active?.vertex.child;
  const childGeometry=child&&feature?.children.length?projectSpiderInterpolation(makeSpiderGeometry(feature.children,[{key:active!.key,label:active!.vertex.label,color:page.rows.find(r=>r.uri===active!.key)?.color??"#2563eb",trace:child}],displayLabel),interpolationMode):undefined;
  const action=(fn:()=>void)=>{if(signal.aborted)return;try{setActionError("");fn();}catch(e){setActionError(e instanceof Error?e.message:String(e));}};
  const navigate=(v:SpiderVertex)=>action(()=>api.navigateQueryNode(v.branchId,signal));
  const onVertex=(key:string,v:SpiderVertex)=>{if(signal.aborted)return;select(key);const next={key,vertex:v};memory.detail=next;setDetail(next);if(v.term&&(v.term.type==="uri"||v.term.type==="bnode")&&v.branchId!==plan.authoring.configurationFocusId)navigate(v);};
  return <section className="min-h-0 w-full space-y-3 overflow-auto p-3" aria-label="Resemblance">
    <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">Resemblance</h2><p className="text-xs text-muted-foreground">{population.entries.length.toLocaleString()} candidates · {result.comparisons.toLocaleString()} total comparisons</p></header>
    {population.rejected>0&&<p role="status" className="text-xs text-muted-foreground">{population.rejected} candidates explicitly rejected by missing-evidence policies.</p>}
    <p className="text-xs text-muted-foreground">Tensor focus: {focusLabel}. {population.focusId===plan.authoring.rootId?"Results ranked at the root.":"Results show the focused resource population; child scores feed their parent axes."}{firstFeature?" For a multi-feature parent, the first authored feature anchors the focused polygon.":""}</p>
    {population.note&&<p role="status" className="text-xs text-muted-foreground">{population.note}</p>}
    {geometry.anchors.some(a=>a.unscored)&&<p className="text-xs text-muted-foreground">Hollow markers are Query Tree relationships without prototype features; they have no numerical resemblance score.</p>}
    <div className="flex flex-wrap items-center gap-3" aria-label="Spider display options">
      <label className="inline-flex items-center gap-2 text-xs font-medium"><Switch checked={interpolation.enabled} onCheckedChange={enabled=>updateInterpolation({...interpolation,enabled})} aria-label="Show interpolation"/>Show interpolation</label>
      {interpolation.enabled&&<ToggleGroup type="single" value={interpolation.style} onValueChange={style=>{if(style==="concave"||style==="convex")updateInterpolation({...interpolation,style});}} aria-label="Interpolation shape" className="rounded-md border"><ToggleGroupItem value="concave">Concave</ToggleGroupItem><ToggleGroupItem value="convex">Convex</ToggleGroupItem></ToggleGroup>}
    </div>
    {interpolation.enabled&&interpolation.style==="convex"&&<p className="text-xs text-muted-foreground">Outward interpolation is a visual projection; tooltips show the actual resemblance scores.</p>}
    <RadarPresentation chart={blankChart} geometry={geometry} onAnchor={id=>action(()=>api.navigateQueryNode(id,signal))} onAnchorHover={id=>{if(!signal.aborted)api.highlightQueryNode(id??"",signal);}} selectedKey={page.selectedUri} highlightedKey={page.highlightedUri} onHighlight={highlight} onSelect={select} onVertex={onVertex} onVertexHover={v=>{if(!signal.aborted)api.highlightQueryNode(v?.branchId??"",signal);}}/>
    {active&&<section className="space-y-2 rounded-md border p-3 text-sm" aria-label="Selected vertex"><div className="font-medium break-words">{active.vertex.label}</div><p className="text-xs text-muted-foreground">{(active.vertex.radius*100).toFixed(2)}% closeness · node {active.vertex.branchId}{active.vertex.winner?" · winning correspondence":""}</p>
      <button type="button" className="rounded-md border px-2 py-1 hover:bg-accent" onClick={()=>navigate(active.vertex)}>Go to Query Tree node</button>
      {active.vertex.term?.type==="uri"&&active.key!=="prototype"&&<button type="button" className="ml-2 rounded-md border px-2 py-1 hover:bg-accent" onClick={()=>action(()=>api.bindQueryNodeResource(active.vertex.branchId,active.vertex.featureId,active.vertex.term!.value,signal))}>Use as prototype</button>}
      {childGeometry&&<RadarPresentation chart={{...blankChart,description:"Actual selected child polygon; parent comparisons are unchanged."}} geometry={childGeometry} onVertex={onVertex} onVertexHover={v=>{if(!signal.aborted)api.highlightQueryNode(v?.branchId??"",signal);}}/>}
    </section>}
    {actionError&&<ErrorDetails prefix="Query Tree" error={actionError}/>}
    {page.rows.length===0&&<p className="text-sm text-muted-foreground">No ranked resources in this population.</p>}
  </section>;
}
/** Called by the RDF-authored approved XSLT through the generic host bridge. */
export async function mountResemblanceProvider(target:HTMLElement,api:MaestroProviderBrowserApi,signal:AbortSignal,memo?:ProviderWorkspaceMemo) {
  const context=api.getWorkspaceContext(signal);
  const root=createRoot(target);let disposed=false;
  let unsubscribe:(()=>void)|undefined;
  const cleanup=()=>{if(disposed)return;disposed=true;unsubscribe?.();queueMicrotask(()=>root.unmount());};
  signal.addEventListener("abort",cleanup,{once:true});
  const status=(text:string)=>{if(!disposed)root.render(<p role="status" className="p-4 text-sm text-muted-foreground">{text}</p>);};
  try {
    status("Loading Tensor Registry…");
    const registry=await providerTensorRegistry(api,signal);
    signal.throwIfAborted();
    const limits=readTensorLimits();
    const plan=compileTensorExecutionPlanFromXml(context.queryXml,registry,limits.rows);
    const timeout=configuredTimeoutMs("ProviderEvidence")||plan.timeoutMs;
    // The surrounding workspace rotates the memo on account, approval,
    // provider, graph or refresh changes. Only exact complete computations
    // survive focus-only remounts, and only after fresh approval.
    const kinds=snapshotMaestroKinds();
    const key=JSON.stringify([kinds.revision,plan.authoring.rankKey,plan.sparql,timeout,limits,effectiveMaestroLanguage(),registry.definitions,registry.missing]);
    let computation:CachedComputation;
    const reuse=Boolean(memo?.key===key&&memo.value);
    if(reuse&&memo?.value){computation=memo.value as CachedComputation;}
    else {
      status("Acquiring complete correlated candidate evidence…");
      const response=await api.executeEvidenceQuery({addr:plan.authoring.populationTree.attributes.addr,sparql:plan.sparql,timeoutMs:timeout,maxResponseBytes:limits.megabytes*1024*1024},signal);
      const materialized=materializeTensorExecutionPlan(plan,response,signal);
      status("Comparing candidate tensors…");
      const result=await executeTensorPlan(materialized,registry,{maxComparisons:limits.comparisons,signal,kinds});
      computation={result,evidence:materialized.evidence};
    }
    signal.throwIfAborted();api.getWorkspaceContext(signal);
    const {result,evidence}=computation;
    const memories=reuse&&memo?.presentation?memo.presentation as Map<string,PresentationMemory>:new Map<string,PresentationMemory>();
    if(memo){memo.key=key;memo.value=computation;memo.presentation=memories;}
    let population=focusTensorPopulation(plan.authoring,result,displayLabel,evidence);
    // An unscored hard-only relationship was deliberately not acquired by the
    // root scoring projection. Acquire exactly that focus, with the same
    // hard population, using the approved mount's existing read path.
    if(population.focusId!==plan.authoring.rootId&&!plan.projection.columns.some(c=>c.branchId===population.focusId)){
      status("Acquiring focused resource population…");
      const path=tensorFocusPath({...plan.authoring,configurationFocusId:population.focusId});
      const focusedPlan=compileTensorFocusedEvidencePlan(plan,path,limits.rows);
      const response=await api.executeEvidenceQuery({addr:plan.authoring.populationTree.attributes.addr,sparql:focusedPlan.sparql,timeoutMs:timeout,maxResponseBytes:limits.megabytes*1024*1024},signal);
      const focusedEvidence=decodeTensorEvidence(focusedPlan.authoring,focusedPlan.projection,response,signal);
      if(isLiteralOnlyFocus(focusedEvidence,population.focusId)){
        const literalLabel=population.focusLabel;
        const parent=path.slice(0,-1).reverse().find(b=>focusedEvidence.rows.some(row=>{const term=row.bindings[b.id];return term?.type==="uri"||term?.type==="bnode";}));
        population=focusTensorPopulation({...plan.authoring,configurationFocusId:parent?.id??plan.authoring.rootId},result,displayLabel,evidence);
        if(parent&&!plan.projection.columns.some(c=>c.branchId===parent.id))population=unscoredResourceFocus(population,focusedEvidence);
        population={...population,note:`${literalLabel} is literal-valued; displaying its parent resource tensor (${population.focusLabel}).`};
      }else population=unscoredResourceFocus(population,focusedEvidence);
    }
    signal.throwIfAborted();api.getWorkspaceContext(signal);
    const rows=focusedResultRows(population,displayLabel);
    const data={plan,result,population};
    const interpolation=memories.values().next().value?.interpolation??{enabled:true,style:"concave" as const};
    const memory=memories.get(population.focusId)??{page:0,selectedUri:"",detail:null,interpolation};
    memories.set(population.focusId,memory);
    api.publishResults({complete:true,rows},signal);
    api.setResultsPage(memory.page,signal);api.selectResult(memory.selectedUri,signal);
    unsubscribe=api.subscribeResultsPage(page=>{if(!disposed){memory.page=page.page;memory.selectedUri=page.selectedUri;root.render(<ResemblancePresentation data={data} page={page} api={api} signal={signal} memory={memory}/>);}},signal);
  } catch(error) {
    if(signal.aborted||disposed)return;
    const message=error instanceof Error?error.message:String(error);
    api.publishResultsError(message,signal);
    root.render(<div className="space-y-2 p-4"><ErrorDetails prefix="Resemblance" error={message}/><p className="text-xs text-muted-foreground">Build a prototype using Query Tree property values and the Axis editor. Unsupported constraints or incomplete evidence are not ranked.</p></div>);
  }
}
