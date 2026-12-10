import {prepareSpiderGeometry} from "./spider-hit-index";
import {projectSpiderInterpolation} from "./resemblance-presentation";
/** No HTTP, browser storage or application state. An approved mount supplies
 * exact evidence, registry RDF and a frozen Kind snapshot. Traces stay here. */
import {TensorRegistry} from "./registry";
import {snapshotMaestroKinds} from "../maestro-kinds";
import {decodeTensorEvidence,expandFeatureTree,type TensorEvidence,type CandidateTensor} from "./evidence";
import {projectTraceCorrespondence,rootContextsForFocus} from "./correspondence-graph";
import {sankeyTermKey} from "../sankey-query-tree";
import {executeTensorPlan,previewCustomAggregation,type TensorExecutionResult,type PolygonTrace,type TensorComparisonMemo} from "./executor";
import {focusTensorPopulation,focusedResultRows,focusedEntryBadges,withFocusedStructuralBadges,focusedPageGeometry,unscoredResourceFocus,isLiteralOnlyFocus,makeSpiderGeometry,type FocusedTensorPopulation,type FocusedTensorEntry,type SpiderGeometry} from "./resemblance-presentation";
import type {TensorExecutionPlan} from "./execution-plan";
import type {PrototypeAxis} from "./compiler";
import type {TensorWorkerRequest,TensorWorkerReply,EvidenceBytes,LabelSnapshot,FocusSummary,RemoteComparisonReply} from "./worker-protocol";
const port=self as unknown as {onmessage:((event:MessageEvent<TensorWorkerRequest|RemoteComparisonReply>)=>void)|null;postMessage:(reply:TensorWorkerReply)=>void};
let remoteSequence=0;
const remotePending=new Map<number,{resolve:(values:number[])=>void;reject:(error:Error)=>void}>();
let result:TensorExecutionResult|undefined,evidence:TensorEvidence|undefined,plan:TensorExecutionPlan|undefined,population:FocusedTensorPopulation|undefined,activeRegistry:TensorRegistry|undefined,activeKinds:ReturnType<typeof snapshotMaestroKinds>|undefined;
let candidates:readonly CandidateTensor[]|undefined, evidenceIdentity="", metricIdentity="", candidateShape="";
let comparisonMemo:TensorComparisonMemo={raw:new Map(),normalized:new Map(),polygons:new Map(),limit:100000};
let focusIdentity="", focusSummary:FocusSummary|undefined, pageIdentity="", pageProjection:{geometry:SpiderGeometry;rows:import("../provider-workspace-furniture").ProviderResultRow[]}|undefined;
let label:(iri:string)=>string=iri=>iri;
let byKey=new Map<string,FocusedTensorEntry>();
const children=new Map<string,{axes:readonly PrototypeAxis[];trace:PolygonTrace;key:string;label:string;color:string}>();
function labelResolver(snapshot:LabelSnapshot) {
  const labels=new Map(snapshot.labels),shortforms=new Map(snapshot.shortforms),prefixes=new Map(snapshot.prefixes);let next=snapshot.nextNamespaceNumber;
  return (value:string)=>{
    const uri=value.trim(),known=labels.get(uri)||shortforms.get(uri);
    if(known&&known!==uri)return known.replace(/^([A-Za-z][A-Za-z0-9_.-]*):([^/].*)$/,(_whole,prefix:string,local:string)=>`${prefix.toLowerCase()}:${local}`);
    if(!/^[a-z][a-z0-9+.-]*:/i.test(uri)||!/^https?:\/\//i.test(uri)&&!uri.includes("/"))return value;
    const split=[uri.lastIndexOf("#"),uri.lastIndexOf("/"),uri.lastIndexOf(":")].find(i=>i>=0&&i<uri.length-1);
    if(split===undefined)return value;
    const ns=uri.slice(0,split+1),raw=uri.slice(split+1);let prefix=prefixes.get(ns);if(!prefix){prefix=`ns${next++}`;prefixes.set(ns,prefix);}
    let local=raw;try{local=decodeURIComponent(raw);}catch{/* retain lexical form */}
    const text=`${prefix.toLowerCase()}:${local}`;shortforms.set(uri,text);return text;
  };
}
function decode(p:TensorExecutionPlan,response:EvidenceBytes){return decodeTensorEvidence(p.authoring,p.projection,{status:response.status,partial:response.partial,scope:response.scope,payload:JSON.parse(new TextDecoder().decode(response.bytes))});}
function summary():FocusSummary {
  if(!population||!result||!plan)throw new Error("No completed Tensor focus.");
  byKey=new Map(population.entries.map(e=>[e.key,e]));children.clear();
  const {entries,axes,branches,...rest}=population;
  return {...rest,count:entries.length,rows:focusedResultRows(population,label,false),comparisons:result.comparisons,needsFocused:population.focusId!==plan.authoring.rootId&&!plan.projection.columns.some(c=>c.branchId===population!.focusId)};
}
// Child trace references prevent sending the entire recursive tree on every page.
function detachChildren(geometry:SpiderGeometry,axes:readonly PrototypeAxis[],prefix:string):SpiderGeometry {
  const features=new Map(axes.map(a=>[a.branch.id,new Map(a.features.map(f=>[f.id,f]))]));
  return {...geometry,series:geometry.series.map((s,si)=>({...s,vertices:s.vertices.map((v,vi)=>{
    if(!v.child)return v;const {child,...vertex}=v,ref=`${prefix}/${si}/${vi}`;
    const feature=features.get(v.branchId)?.get(v.featureId);
    if(!feature?.children.length)return vertex;
    children.set(ref,{axes:feature.children,trace:child,key:s.key,label:v.label,color:s.color});return {...vertex,childRef:ref};
  })}))};
}
async function run(request:TensorWorkerRequest):Promise<unknown>{
  const phase=async<T>(name:string,fn:()=>T|Promise<T>):Promise<T>=>{const start=performance.now();try{return await fn();}finally{port.postMessage({id:request.id,phase:name,milliseconds:performance.now()-start});}};
  switch(request.command){
    case "compute":{const input=request.input;plan=input.plan;result=undefined;population=undefined;children.clear();
      const batches=Object.fromEntries((input.remoteEntryPoints??[]).map(entry=>[entry,(pairs:readonly (readonly [unknown,unknown])[],metadata:import("./value-domain").Metadata)=>new Promise<number[]>((resolve,reject)=>{
        const comparisonId=++remoteSequence;remotePending.set(comparisonId,{resolve,reject});port.postMessage({id:request.id,comparisonId,entry,pairs,metadata});
      })]));
      const registry=new TensorRegistry(input.registry.builtin,input.registry.extensions,{batches});activeRegistry=registry;activeKinds=snapshotMaestroKinds(input.kinds);
      const nextEvidenceIdentity=JSON.stringify([input.plan.authoring.populationTree.attributes.addr,input.plan.sparql,input.plan.projection,input.plan.authoring.branches]);
      const nextMetricIdentity=JSON.stringify([input.registry,input.kinds,input.remoteEntryPoints]);
      const shape=(axes:readonly PrototypeAxis[]):unknown=>axes.map(a=>[a.branch.id,shape(a.features[0]?.children??[])]);
      const nextShape=JSON.stringify(shape(input.plan.authoring.prototype.axes));
      focusIdentity="";focusSummary=undefined;pageIdentity="";pageProjection=undefined;
      if(input.evidence){evidence=await phase("evidence decoding",()=>decode(input.plan,input.evidence!));candidates=await phase("recursive feature expansion",()=>expandFeatureTree(input.plan.authoring,evidence!));comparisonMemo={raw:new Map(),normalized:new Map(),polygons:new Map(),limit:100000};}
      else if(!evidence||!candidates||nextEvidenceIdentity!==evidenceIdentity)throw new Error("No matching completed candidate evidence.");
      else if(nextShape!==candidateShape){candidates=await phase("recursive feature expansion",()=>expandFeatureTree(input.plan.authoring,evidence!));comparisonMemo.polygons.clear();}
      candidateShape=nextShape;
      if(nextMetricIdentity!==metricIdentity)comparisonMemo={raw:new Map(),normalized:new Map(),polygons:new Map(),limit:100000};
      evidenceIdentity=nextEvidenceIdentity;metricIdentity=nextMetricIdentity;
      result=await phase("metric evaluation and ranking",()=>executeTensorPlan({plan:input.plan,evidence:evidence!,candidates:candidates!,complete:true},registry,{batchSize:4096,kinds:activeKinds,memo:comparisonMemo}));return null;}
    case "previewAggregation":{
      if(!result||!evidence||!activeRegistry||!activeKinds||!plan||!population)throw new Error("No completed Tensor evidence is available for an aggregation preview.");
      const selected=byKey.get(request.input.selectedKey);
      const roots=selected
        ?isLiteralOnlyFocus(evidence,population.focusId)&&selected.trace
          ?[selected.trace]
          :rootContextsForFocus(result.ranked.map(item=>item.trace),population.focusId,plan.authoring.rootId,selected.term)
        :result.ranked.slice(0,1).map(item=>item.trace);
      if(!roots.length)throw new Error("The selected candidate has no completed Tensor trace for an aggregation preview.");
      const selectedTermKey=selected?sankeyTermKey(selected.term):undefined;
      const find=(trace:PolygonTrace):PolygonTrace|undefined=>{
        if(request.input.branchId===plan!.authoring.rootId)return trace;
        for(const axis of trace.axes){
          if(axis.branchId===request.input.branchId){
            const pairs=axis.features.flatMap(feature=>feature.pairs.filter(pair=>pair.child).map(pair=>({pair,winner:feature.winners.includes(pair.candidateKey)})));
            const chosen=(selectedTermKey?pairs.find(item=>item.pair.candidateKey===selectedTermKey):undefined)??pairs.find(item=>item.winner)??pairs[0];
            if(chosen?.pair.child)return chosen.pair.child;
          }
          for(const feature of axis.features)for(const pair of feature.pairs)if(pair.child){const found=find(pair.child);if(found)return found;}
        }
        return undefined;
      };
      const target=roots.map(find).find((trace):trace is PolygonTrace=>Boolean(trace));
      if(!target)throw new Error("No evaluated candidate polygon is available for aggregation axis "+request.input.branchId+".");
      return phase("custom aggregation preview",()=>previewCustomAggregation(request.input.custom,target,evidence!.rows,activeRegistry!,activeKinds!));
    }
    case "focus":{if(!result||!evidence)throw new Error("No completed root ranking.");plan=request.input.plan;
      const key=JSON.stringify([plan.authoring.rankKey,plan.authoring.configurationFocusId,request.input.labels]);
      if(focusIdentity===key&&focusSummary)return focusSummary;
      focusIdentity=key;pageIdentity="";pageProjection=undefined;label=labelResolver(request.input.labels);
      population=await phase("focused population",()=>withFocusedStructuralBadges(focusTensorPopulation(plan!.authoring,result!,label,evidence),evidence!,label,plan!.authoring.rootId,plan!.authoring.populationTree.children));focusSummary=await phase("ranked row summaries",summary);return focusSummary;}
case "focusedEvidence":{
  if(!population||!plan||!result||!evidence)throw new Error("No completed root ranking.");
  const input=request.input;
  const focused=await phase("focused evidence decoding",()=>decode(input.plan,input.evidence));

  if(!isLiteralOnlyFocus(focused,population.focusId)){
    population=unscoredResourceFocus(population,focused);
  }

  population=withFocusedStructuralBadges(
    population,
    focused,
    label,
    plan.authoring.rootId,
    input.plan.authoring.populationTree.children
  );

  focusSummary={
    ...await phase("focused row summaries",summary),
    needsFocused:false
  };
  return focusSummary;
}
    case "page":{if(!population)throw new Error("No focused population.");const rows=request.input.rows;const key=JSON.stringify(rows.map(r=>[r.uri,r.title,r.score,r.color]));if(key===pageIdentity&&pageProjection)return pageProjection;children.clear();
      const geometry=await phase("page geometry",()=>prepareSpiderGeometry(detachChildren(focusedPageGeometry(population!,{rows},label,byKey),population!.axes,`page/${request.id}`)));
      const decorated=await phase("page badges",()=>rows.map(row=>{const entry=byKey.get(row.uri);if(!entry)throw new Error("Stale Tensor page.");return {...row,badges:focusedEntryBadges(entry,label)};}));pageIdentity=key;pageProjection={geometry,rows:decorated};return pageProjection;}
    case "correspondence":{if(!plan||!result||!population)throw new Error("No completed Tensor correspondence.");const selected=byKey.get(request.input.selectedKey);const inFocus=(axes:readonly PrototypeAxis[]):boolean=>axes.some(a=>a.branch.id===request.input.branchId||a.features.some(f=>inFocus(f.children)));const traces=selected?(inFocus(population.axes)&&selected.trace?[selected.trace]:rootContextsForFocus(result.ranked.map(r=>r.trace),population.focusId,plan.authoring.rootId,selected.term)):[];return phase("correspondence projection",()=>projectTraceCorrespondence(plan!.authoring.prototype.axes,traces,request.input.branchId,label));}
    case "project":return phase("Spider projection",()=>prepareSpiderGeometry(projectSpiderInterpolation(request.input.geometry,request.input.mode)));
    case "child":{const c=children.get(request.input.ref);if(!c)return undefined;return phase("child geometry",()=>prepareSpiderGeometry(detachChildren(makeSpiderGeometry(c.axes,[{key:c.key,label:c.label,color:c.color,trace:c.trace}],label),c.axes,request.input.ref)));}
  }
}
// A single queue prevents async metric execution from interleaving worker state.
let pending=Promise.resolve();
port.onmessage=event=>{const request=event.data;if("comparisonId" in request){const p=remotePending.get(request.comparisonId);if(p){remotePending.delete(request.comparisonId);if("error" in request)p.reject(new Error(request.error));else p.resolve(request.values);}return;}pending=pending.then(async()=>{try{port.postMessage({id:request.id,ok:true,value:await run(request)});}catch(error){port.postMessage({id:request.id,ok:false,error:error instanceof Error?error.message:String(error)});}});};
