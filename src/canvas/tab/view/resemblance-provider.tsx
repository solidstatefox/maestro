"use client";
import {publishCorrespondence} from "@/lib/tensor/correspondence-presentation";
import {useState,useEffect,useCallback} from "react";
import {createRoot} from "react-dom/client";
import {Switch} from "@/components/ui/switch";
import {ToggleGroup,ToggleGroupItem} from "@/components/ui/toggle-group";
import {RadarPresentation} from "@/components/ui/radar-presentation";
import {ErrorDetails} from "@/components/ui/error-details";
import {compileTensorExecutionPlanFromXml,compileTensorFocusedEvidencePlan} from "@/lib/tensor/execution-plan";
import type {TensorExecutionPlan} from "@/lib/tensor/execution-plan";
import {deriveTensorCandidateTree} from "@/lib/tensor/compiler";
import {parseFctAuthoringTree} from "@/lib/fct-query-clone";
import {serializeFctQuery} from "@/lib/fct-query-serialize";
import {snapshotMaestroKindDefinitions} from "@/lib/maestro-kinds";
import {ResemblanceWorkerClient} from "@/lib/tensor/resemblance-worker-client";
import type {FocusSummary} from "@/lib/tensor/worker-protocol";
import {browserLog} from "@/lib/maestro-client-logging";
import type {TensorCatalog} from "@/lib/tensor/catalog";
import {REMOTE_TENSOR_ENTRY_POINTS} from "@/lib/tensor/remote-entry-points";
import {providerComparisonExecutor} from "@/lib/tensor/provider-comparisons";
import {providerTensorRegistry} from "@/lib/tensor/provider-registry";
import {resolveTensorMathDependencies} from "@/lib/tensor/math-dependencies";
import {tensorFocusPath,type SpiderInterpolation,type SpiderGeometry,type SpiderVertex} from "@/lib/tensor/resemblance-presentation";
import {configuredTimeoutMs} from "@/lib/maestro-query-timeouts";
import {initializeMaestroStorage,maestroStorageGet} from "@/lib/maestro-storage";
import {readTensorEvidenceLimit,TENSOR_EVIDENCE_LIMIT_STORAGE_KEY} from "@/lib/tensor/evidence-limits";
import {effectiveMaestroLanguage} from "@/lib/maestro-language";
import {snapshotTensorLabels} from "@/lib/uri-labels";
import type {MaestroProviderBrowserApi} from "@/lib/maestro-provider-dom";
import type {ProviderResultsPage,ProviderWorkspaceMemo} from "@/lib/provider-workspace-furniture";
type Computation={plan:TensorExecutionPlan;population:FocusSummary;worker:ResemblanceWorkerClient};
const phase=(name:string,ms:number)=>{browserLog.debug(`tensor.${name}`,{elapsedMs:Math.round(ms)});};
type Detail={key:string;vertex:SpiderVertex};
type InterpolationSettings={enabled:boolean;style:Exclude<SpiderInterpolation,"off">};
type SavedDetail={key:string;vertex:Pick<SpiderVertex,"branchId"|"featureId"|"angle"|"radius"|"term">};
type PresentationMemory={page:number;selectedUri:string;detail:SavedDetail|null;interpolation:InterpolationSettings};
const blankChart={members:[],chart:[],description:"Fixed prototype and actual current-page candidate polygons; interpolated vertices are not additional scoring weights."};
// Projection runs in the retained worker; stale replies cannot replace a newer view.
function useSpiderProjection(worker:ResemblanceWorkerClient,base:SpiderGeometry|undefined,mode:SpiderInterpolation,signal:AbortSignal,onError:(message:string)=>void) {
 const [projected,setProjected]=useState<{base:SpiderGeometry;mode:SpiderInterpolation;geometry:SpiderGeometry}>();
 useEffect(()=>{if(!base||mode==="concave"||signal.aborted)return;const controller=new AbortController();const abort=()=>controller.abort();signal.addEventListener("abort",abort,{once:true});void worker.call("project",{geometry:{anchors:base.anchors,series:base.series},mode},controller.signal,phase).then(geometry=>{if(!controller.signal.aborted)setProjected({base,mode,geometry});},error=>{if(!controller.signal.aborted)onError(String(error));});return()=>{signal.removeEventListener("abort",abort);controller.abort();};},[worker,base,mode,signal,onError]);
 return mode==="concave"?base:projected&&projected.base===base&&projected.mode===mode?projected.geometry:undefined;
}
function ResemblancePresentation({data,page,baseGeometry,api,signal,memory}:{data:Computation;page:ProviderResultsPage;baseGeometry:SpiderGeometry;api:MaestroProviderBrowserApi;signal:AbortSignal;memory:PresentationMemory}) {
  const {plan,population,worker}=data;
  const [detail,setDetail]=useState<Detail|null>(()=>{
    const previous=memory.detail;if(!previous)return null;
    const vertex=baseGeometry.series.find(s=>s.key===previous.key)?.vertices.find(v=>v.branchId===previous.vertex.branchId&&v.featureId===previous.vertex.featureId&&v.angle===previous.vertex.angle&&v.radius===previous.vertex.radius&&JSON.stringify(v.term)===JSON.stringify(previous.vertex.term));
    return vertex?{key:previous.key,vertex}:null;
  });
  const [actionError,setActionError]=useState("");
  const [child,setChild]=useState<{ref:string;geometry:SpiderGeometry}|null>(null);
  const [interpolation,setInterpolation]=useState<InterpolationSettings>(memory.interpolation);
  const updateInterpolation=(next:InterpolationSettings)=>{Object.assign(memory.interpolation,next);setInterpolation({...next});};
  const interpolationMode=interpolation.enabled?interpolation.style:"off";
  const projectedGeometry=useSpiderProjection(worker,baseGeometry,interpolationMode,signal,setActionError);
  const geometry=projectedGeometry??baseGeometry;
  const {focusLabel,firstFeature}=population;
  const select=useCallback((key:string)=>{if(!signal.aborted&&key!=="prototype")api.selectResult(key,signal);},[api,signal]);
  const highlight=useCallback((key:string)=>{if(!signal.aborted)api.highlightResult(key==="prototype"?"":key,signal);},[api,signal]);
  const active=detail&&geometry.anchors.some(a=>a.branchId===detail.vertex.branchId)&&(detail.key==="prototype"||page.rows.some(row=>row.uri===detail.key))?detail:null;
  const childRef=active?.vertex.childRef;
  useEffect(()=>{
    // A passive effect may run after the owning layout effect has revoked
    // this lease, while the nested provider root is awaiting unmount.
    if(signal.aborted)return;
    let current=true;
    setChild(null);
    if(childRef)void worker.call("child",{ref:childRef},signal,phase).then(geometry=>{
      if(current&&!signal.aborted&&geometry)setChild({ref:childRef,geometry});
    },error=>{
      if(current&&!signal.aborted)setActionError(String(error));
    });
    return()=>{current=false;};
  },[worker,childRef,baseGeometry,signal]);
  const childGeometry=useSpiderProjection(worker,child&&child.ref===childRef?child.geometry:undefined,interpolationMode,signal,setActionError);
  const action=useCallback((fn:()=>void)=>{if(signal.aborted)return;try{setActionError("");fn();}catch(e){setActionError(e instanceof Error?e.message:String(e));}},[signal]);
  const navigate=useCallback((v:SpiderVertex)=>action(()=>api.navigateQueryNode(v.branchId,signal)),[action,api,signal]);
  const onVertex=useCallback((key:string,v:SpiderVertex)=>{if(signal.aborted)return;select(key);const next={key,vertex:v};memory.detail={key,vertex:{branchId:v.branchId,featureId:v.featureId,angle:v.angle,radius:v.radius,term:v.term}};setDetail(next);if(v.term&&(v.term.type==="uri"||v.term.type==="bnode")&&v.branchId!==plan.authoring.configurationFocusId)navigate(v);},[signal,select,memory,plan,navigate]);
  const onAnchor=useCallback((id:string)=>action(()=>api.navigateQueryNode(id,signal)),[action,api,signal]);
  const onAnchorHover=useCallback((id?:string)=>{if(!signal.aborted)api.highlightQueryNode(id??"",signal);},[api,signal]);
  const onVertexHover=useCallback((v?:SpiderVertex)=>onAnchorHover(v?.branchId),[onAnchorHover]);
  return <section className="min-h-0 w-full space-y-3 overflow-auto p-3" aria-label="Resemblance">
    <header className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">Resemblance</h2><p className="text-xs text-muted-foreground">{population.count.toLocaleString()} candidates · {population.comparisons.toLocaleString()} total comparisons</p></header>
    {population.rejected>0&&<p role="status" className="text-xs text-muted-foreground">{population.rejected} candidates explicitly rejected by missing-evidence policies.</p>}
    <p className="text-xs text-muted-foreground">Tensor focus: {focusLabel}. {population.focusId===plan.authoring.rootId?"Results ranked at the root.":"Results show the focused resource population; child scores feed their parent axes."}{firstFeature?" For a multi-feature parent, the first authored feature anchors the focused polygon.":""}</p>
    {population.note&&<p role="status" className="text-xs text-muted-foreground">{population.note}</p>}
    {geometry.anchors.some(a=>a.unscored)&&<p className="text-xs text-muted-foreground">Hollow markers are Query Tree relationships without prototype features; they have no numerical resemblance score.</p>}
    <div className="flex flex-wrap items-center gap-3" aria-label="Spider display options">
      <label className="inline-flex items-center gap-2 text-xs font-medium"><Switch checked={interpolation.enabled} onCheckedChange={enabled=>updateInterpolation({...interpolation,enabled})} aria-label="Show interpolation"/>Show interpolation</label>
      {interpolation.enabled&&<ToggleGroup type="single" value={interpolation.style} onValueChange={style=>{if(style==="concave"||style==="convex")updateInterpolation({...interpolation,style});}} aria-label="Interpolation shape" className="rounded-md border"><ToggleGroupItem value="concave">Concave</ToggleGroupItem><ToggleGroupItem value="convex">Convex</ToggleGroupItem></ToggleGroup>}
    </div>
    {interpolation.enabled&&interpolation.style==="convex"&&<p className="text-xs text-muted-foreground">Outward interpolation is a visual projection; tooltips show the actual resemblance scores.</p>}
    {projectedGeometry?<RadarPresentation chart={blankChart} geometry={projectedGeometry} onAnchor={onAnchor} onAnchorHover={onAnchorHover} selectedKey={page.selectedUri} highlightedKey={page.highlightedUri} onHighlight={highlight} onSelect={select} onVertex={onVertex} onVertexHover={onVertexHover}/>:<p role="status" className="text-xs text-muted-foreground">Preparing Spider projection…</p>}
    {active&&<section className="space-y-2 rounded-md border p-3 text-sm" aria-label="Selected vertex"><div className="font-medium break-words">{active.vertex.label}</div><p className="text-xs text-muted-foreground">{(active.vertex.radius*100).toFixed(2)}% closeness · node {active.vertex.branchId}{active.vertex.winner?" · winning correspondence":""}</p>
      <button type="button" className="rounded-md border px-2 py-1 hover:bg-accent" onClick={()=>navigate(active.vertex)}>Go to Query Tree node</button>
      {active.vertex.term?.type==="uri"&&active.key!=="prototype"&&<button type="button" className="ml-2 rounded-md border px-2 py-1 hover:bg-accent" onClick={()=>action(()=>api.bindQueryNodeResource(active.vertex.branchId,active.vertex.featureId,active.vertex.term!.value,signal))}>Use as prototype</button>}
      {childGeometry&&<RadarPresentation chart={{...blankChart,description:"Actual selected child polygon; parent comparisons are unchanged."}} geometry={childGeometry} onVertex={onVertex} onVertexHover={onVertexHover}/>}
    </section>}
    {actionError&&<ErrorDetails prefix="Query Tree" error={actionError}/>}
    {page.rows.length===0&&<p className="text-sm text-muted-foreground">No ranked resources in this population.</p>}
  </section>;
}
/** Called by the RDF-authored approved XSLT through the generic host bridge. */
export async function mountResemblanceProvider(target:HTMLElement,api:MaestroProviderBrowserApi,signal:AbortSignal,memo?:ProviderWorkspaceMemo) {
  const context=api.getWorkspaceContext(signal);
  const root=createRoot(target);let disposed=false,renderFrame:number|undefined;
  let unsubscribe:(()=>void)|undefined,worker:ResemblanceWorkerClient|undefined;
  const cleanup=()=>{if(disposed)return;disposed=true;if(renderFrame!==undefined)cancelAnimationFrame(renderFrame);unsubscribe?.();if(worker&&memo?.value!==worker)worker.dispose();queueMicrotask(()=>root.unmount());};
  signal.addEventListener("abort",cleanup,{once:true});
  const status=(text:string)=>{if(!disposed)root.render(<p role="status" className="p-4 text-sm text-muted-foreground">{text}</p>);};
  const fail=(error:unknown)=>{if(signal.aborted||disposed){if(worker&&memo?.value!==worker)worker.dispose();return;}worker?.dispose();if(memo?.value===worker&&memo){memo.value=undefined;memo.presentation=undefined;memo.dispose=undefined;memo.key="";memo.evidenceKey="";}if(signal.aborted||disposed)return;const message=error instanceof Error?error.message:String(error);api.publishResultsError(message,signal);root.render(<div className="space-y-2 p-4"><ErrorDetails prefix="Resemblance" error={message}/><p className="text-xs text-muted-foreground">Build a prototype using Query Tree property values and the Axis editor. Unsupported constraints or incomplete evidence are not ranked.</p></div>);};
  try {
    api.publishPopulationQuery({xml:"",bnodeXml:context.queryXml,sparql:"",addr:""},signal);
    const sourceTree=parseFctAuthoringTree(context.queryXml);
    api.publishPopulationQuery({xml:serializeFctQuery(deriveTensorCandidateTree(sourceTree)),bnodeXml:context.queryXml,sparql:"",addr:sourceTree.attributes.addr},signal);
    status("Loading Tensor Registry…");
    const registry=await providerTensorRegistry(api,signal,memo?.registry as TensorCatalog|undefined);signal.throwIfAborted();
    if(memo)memo.registry=registry;
    const start=performance.now();
    const resolvedTree=await resolveTensorMathDependencies(sourceTree,api,signal,api.getWorkspaceContext(signal).scope);
    // Auxiliary graph routing is provider-only metadata; Tensor receives only resolved math.
    const executionAttributes={...resolvedTree.attributes};
    delete executionAttributes["aux-addr"];
    delete executionAttributes["xmlns:math"];
    const executionTree={...resolvedTree,attributes:executionAttributes};
    const executionXml=serializeFctQuery(executionTree);
    await initializeMaestroStorage();signal.throwIfAborted();
    const evidenceLimit=readTensorEvidenceLimit(maestroStorageGet(TENSOR_EVIDENCE_LIMIT_STORAGE_KEY));
    const plan=compileTensorExecutionPlanFromXml(executionXml,registry,evidenceLimit);phase("compile",performance.now()-start);
    const timeout=configuredTimeoutMs("ProviderEvidence")||plan.timeoutMs;
    const remoteEntryPoints=REMOTE_TENSOR_ENTRY_POINTS;
    const remote=providerComparisonExecutor(api,signal,plan.authoring.populationTree,remoteEntryPoints,timeout);
    const kinds=snapshotMaestroKindDefinitions();
    const evidenceKey=JSON.stringify([plan.authoring.populationTree.attributes.addr,plan.sparql,plan.projection,plan.authoring.branches,timeout,effectiveMaestroLanguage()]);
    const key=JSON.stringify([evidenceKey,kinds.revision,plan.authoring.rankKey,registry.definitions,registry.missing,remoteEntryPoints]);
    api.publishPopulationQuery({xml:plan.authoring.populationXml,bnodeXml:context.queryXml,sparql:plan.sparql,addr:plan.authoring.populationTree.attributes.addr},signal);
    const cached=memo?.value as ResemblanceWorkerClient|undefined;
    const reuse=Boolean(memo?.key===key&&cached?.alive);
    if(reuse&&cached)worker=cached;
    else if(cached?.alive&&memo?.evidenceKey===evidenceKey){
      worker=cached;
      status("Updating Tensor comparisons…");
      await worker.call("compute",{plan,registry:registry.workerSource(),kinds,remoteEntryPoints},signal,phase,[],remote);
    } else {
      memo?.dispose?.();
      worker=new ResemblanceWorkerClient();
      status("Acquiring complete relationship-path evidence…");
      const response=await api.executeEvidenceQuery({addr:plan.authoring.populationTree.attributes.addr,sparql:plan.sparql,timeoutMs:timeout},signal);
      signal.throwIfAborted();
      status("Comparing candidate tensors…");
      await worker.call("compute",{plan,evidence:response,registry:registry.workerSource(),kinds,remoteEntryPoints},signal,phase,[response.bytes],remote);
    }
    signal.throwIfAborted();api.getWorkspaceContext(signal);
    const memories=memo?.evidenceKey===evidenceKey&&memo?.presentation?memo.presentation as Map<string,PresentationMemory>:new Map<string,PresentationMemory>();
    if(memo){const owned=worker;memo.key=key;memo.evidenceKey=evidenceKey;memo.value=owned;memo.presentation=memories;memo.dispose=()=>owned.dispose();}
    status("Preparing focused population…");
    let population=await worker.call("focus",{plan,labels:snapshotTensorLabels()},signal,phase);
    if(population.needsFocused){
      status("Acquiring focused resource population…");
      const path=tensorFocusPath({...plan.authoring,configurationFocusId:population.focusId});
      const focusedPlan=compileTensorFocusedEvidencePlan(plan,path);
      const response=await api.executeEvidenceQuery({addr:plan.authoring.populationTree.attributes.addr,sparql:focusedPlan.sparql,timeoutMs:timeout},signal);
      population=await worker.call("focusedEvidence",{plan:focusedPlan,path,evidence:response},signal,phase,[response.bytes]);
    }
    signal.throwIfAborted();api.getWorkspaceContext(signal);
    const data={plan,population,worker};
    const interpolation=memories.values().next().value?.interpolation??{enabled:true,style:"concave" as const};
    const memory=memories.get(population.focusId)??{page:0,selectedUri:"",detail:null,interpolation};
    memories.delete(population.focusId);memories.set(population.focusId,memory);
    while(memories.size>32){const oldest=memories.keys().next().value;if(oldest===undefined)break;memories.delete(oldest);}
    api.publishResults({complete:true,rows:population.rows},signal);
    api.setResultsPage(memory.page,signal);api.selectResult(memory.selectedUri,signal);
    // Hover/selection keeps the same page key and geometry. Coalesce rapid
    // pagination into the latest request; never publish an old page's badges.
    let latest:ProviderResultsPage|undefined,renderedKey="",geometry:SpiderGeometry|undefined,busy=false,failed=false,correspondenceKey:string|undefined;
    const pageKey=(p:ProviderResultsPage)=>`${p.page}:${p.pageSize}`;
    const publishActions=(selectedKey:string)=>{if(correspondenceKey===selectedKey)return;correspondenceKey=selectedKey;publishCorrespondence(signal,{selectedKey,queryXml:context.queryXml,read:branchId=>data.worker.call("correspondence",{branchId,selectedKey},signal,phase),previewAggregation:(branchId,selectedKey,custom)=>data.worker.call("previewAggregation",{branchId,selectedKey,custom},signal,phase)});};
    publishActions(memory.selectedUri&&population.rows.some(row=>row.uri===memory.selectedUri)?memory.selectedUri:population.rows[0]?.uri??"");
    const render=()=>{if(disposed||renderFrame!==undefined)return;renderFrame=requestAnimationFrame(()=>{renderFrame=undefined;if(!disposed&&!signal.aborted&&latest&&geometry&&renderedKey===pageKey(latest)){publishActions(latest.selectedUri||latest.rows[0]?.uri||"");root.render(<ResemblancePresentation key={renderedKey} data={data} page={latest} baseGeometry={geometry} api={api} signal={signal} memory={memory}/>);}});};
    const pump=async()=>{
      if(busy||failed||disposed||signal.aborted||!latest||latest.phase!=="ready"||renderedKey===pageKey(latest))return;
      busy=true;const requested=latest,id=pageKey(requested);renderedKey="";geometry=undefined;status("Preparing Spider page…");
      try{const projected=await data.worker.call("page",{rows:requested.rows},signal,phase);
        if(disposed||signal.aborted||!latest||pageKey(latest)!==id)return;
        api.getWorkspaceContext(signal);geometry=projected.geometry;renderedKey=id;
        api.publishPageResults({complete:true,rows:projected.rows},signal);render();
      }catch(error){failed=true;fail(error);}finally{busy=false;if(!failed&&!disposed&&latest?.phase==="ready"&&renderedKey!==pageKey(latest))void pump();}
    };
    unsubscribe=api.subscribeResultsPage(page=>{if(disposed||failed||signal.aborted)return;latest=page;memory.page=page.page;memory.selectedUri=page.selectedUri;publishActions(page.selectedUri||page.rows[0]?.uri||"");if(renderedKey===pageKey(page))render();else void pump();},signal);
  } catch(error) {fail(error);}
}
