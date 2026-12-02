"use client";
import { Ruler, SlidersHorizontal, LayoutGrid, Sigma, DiagramSankey } from "lucide-react";
import {useEffect,useState,useId,useSyncExternalStore,useCallback,type ReactNode} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from "@/components/ui/select";
import {Tooltip,TooltipTrigger,TooltipContent} from "@/components/ui/tooltip";
import {ErrorDetails} from "@/components/ui/error-details";
import type {FctQueryTree,FctQueryNode} from "@/lib/fct-query-api";
import {serializeFctQuery} from "@/lib/fct-query-serialize";
import {axisFeatureIds,prototypeValues,axisNode,childNamed,findAuthoringNode,hasScoredDescendants,scoredValues,scoredAxisMetadata,replaceNamedChild,setNodeAxis,weightFor,setAxisWeight} from "@/lib/tensor/axis-authoring";
import {compileAxis,polygonSpecification,parseAxisParameter,functionRef} from "@/lib/tensor/axis-specification";
import {MUI,type Definition,type Parameter,type TensorCatalog} from "@/lib/tensor/catalog";
import {isRemoteTensorEntryPoint} from "@/lib/tensor/remote-entry-points";
import {providerTensorRegistry} from "@/lib/tensor/provider-registry";
import {toLabel} from "@/lib/uri-labels";
import {snapshotMaestroKinds,subscribeMaestroKinds,getMaestroKindsRevision} from "@/lib/maestro-kinds";
import {prototypeTerm} from "@/lib/tensor/compiler";
import {resolveTensorOperand} from "@/lib/tensor/operand";
import {Tabs,TabsList,TabsTrigger,TabsContent} from "@/components/ui/tabs";
import {Slider} from "@/components/ui/slider";
import {importanceDescription,importanceScale,groupedImportance} from "@/lib/tensor/importance";
import {correspondenceSnapshot,subscribeCorrespondence} from "@/lib/tensor/correspondence-presentation";
import type {SankeyCoverageGraph} from "@/lib/sankey-coverage";
import {D3SankeyDiagram} from "@/canvas/tab/analyze/d3-sankey";
import {OrUidIcon} from "@/components/ui/or-uid-label";
const URN="urn:maestro:component:view:provider";
const supportedInputs=new Set(["TensorRDFTermPair","TensorNumberPair","TensorStringPair","TensorDateTimePair","TensorPredicatePair","TensorResourcePair"].map(k=>MUI+k));
function choiceId(d:Definition){return `${d.iri}|${d.version}`;}
function ParameterEditor({param,value,onChange,distanceScale}:{param:Parameter;value:string;onChange:(v:string)=>void;distanceScale:boolean}) {
  const id=useId();
  // Registry v1 requires sh:minCount=1 for all declared parameters. A default
  // fulfills that requirement without requiring additional user input.
  const required=param.required;
  let invalid="";
  try {if(required&&!value && param.defaultValue===undefined)throw new Error("Required field");parseAxisParameter(param,value);}catch(e){invalid=e instanceof Error?e.message:String(e);}
  const boundLabels:Record<string,string>={minInclusive:"Minimum",minExclusive:"Greater than",maxInclusive:"Maximum",maxExclusive:"Less than",minLength:"Minimum length"};
  const hint=[param.description,...Object.entries(param.bounds).map(([k,v])=>`${boundLabels[k]??k}: ${v}`),param.defaultValue===undefined?undefined:`Default: ${param.defaultValue}`].filter(Boolean).join(" · ");
  const common={id,"aria-required":required,"aria-invalid":Boolean(invalid),"aria-describedby":`${id}-help${invalid?` ${id}-error`:""}`};
  return <div className="space-y-1 text-xs"><label htmlFor={id}>{distanceScale ? <Tooltip><TooltipTrigger render={<span tabIndex={0} className="focus-visible:outline focus-visible:outline-ring">{param.label||param.name}</span>} /><TooltipContent className="max-w-sm space-y-2 text-xs leading-relaxed"><p className="font-semibold">Scale is a reference magnitude for the distance function's output.</p><p>Think in orders of magnitude k of a base n: every successive power of n is n times larger, making a given distance less significant. For example:</p><p>Population rank: n<sup>k</sup> = 10¹ (10) is a reference distance of tens of rank positions.</p><p>Geographical area: n<sup>k</sup> = 10⁵ (100,000) is a reference distance of hundreds of thousands of square miles.</p></TooltipContent></Tooltip> : param.label||param.name} {required&&<span aria-hidden="true" className="text-destructive">*</span>}</label>
    {param.choices?.length?<Select required={required} value={value||"unset"} onValueChange={onChange}><SelectTrigger {...common}><SelectValue/></SelectTrigger><SelectContent>{!value&&<SelectItem value="unset" disabled>Choose value</SelectItem>}{param.choices.map(c=><SelectItem key={String(c)} value={String(c)}>{String(c)}</SelectItem>)}</SelectContent></Select>:<Input {...common} required={required} value={value} onChange={e=>onChange(e.target.value)} placeholder={param.defaultValue===undefined?"Enter value":"Default"}/>}
    <p id={`${id}-help`} className="text-muted-foreground">{hint||param.datatype.split("#").pop()}</p>{invalid&&<p id={`${id}-error`} className="text-destructive">{invalid}</p>}
  </div>;
}
const normalizationFormulas:Record<string,ReactNode>={
 "normalization.linear":<>ν(δ) = max(0, 1 − <span className="inline-flex flex-col align-middle text-center leading-tight"><span className="border-b border-current px-1">δ</span><span>s</span></span>)</>,
 "normalization.identity":<>ν(δ) = δ</>,
 "normalization.reciprocal":<>ν(δ) = <span className="inline-flex flex-col align-middle text-center leading-tight"><span className="border-b border-current">1</span><span>1 + δ/s</span></span></>,
 "normalization.exponential":<>ν(δ) = e<sup>−δ/s</sup></>,
 "normalization.gaussian":<>ν(δ) = e<sup>−(δ/s)²</sup></>,
 "normalization.exact":<>ν(δ) = 1 if δ = 0; otherwise 0</>,
 "normalization.threshold":<>ν(δ) = 1 if δ ≤ tolerance; otherwise 0</>,
 "normalization.signedUnit":<>ν(δ) = (δ + 1)/2</>,
 "normalization.bounded":<>ν(δ) = max(0, min(1, (δ − lower)/(upper − lower)))</>,
};
function FunctionEditor({title,ariaLabel,definitions,node,onChange}:{title:ReactNode;ariaLabel?:string;definitions:readonly Definition[];node:FctQueryNode;onChange:(n:FctQueryNode)=>void}) {
  const current=definitions.find(d=>d.iri===node.attributes.iri&&(!node.attributes.version||node.attributes.version===d.version));
  const currentId=current?choiceId(current):"unavailable";
  return <div className="space-y-2"><label className="block text-sm font-medium">{title}{current?.kind==="NormalizationFunction"&&normalizationFormulas[current.entryPoint]&&<>, <span className="inline-block font-normal">{normalizationFormulas[current.entryPoint]}</span></>}</label>
    <Select value={currentId} onValueChange={value=>{const d=definitions.find(x=>choiceId(x)===value);if(d)onChange({...node,attributes:{iri:d.iri,version:d.version},children:[]});}}>
      <SelectTrigger aria-label={ariaLabel??(typeof title==="string"?title:undefined)}><SelectValue/></SelectTrigger><SelectContent>{!current&&<SelectItem value="unavailable" disabled>Unavailable — {node.attributes.iri}</SelectItem>}{definitions.map(d=><SelectItem key={choiceId(d)} value={choiceId(d)}>{d.label} ({d.version}){isRemoteTensorEntryPoint(d.entryPoint)?" — checked on execution":""}</SelectItem>)}</SelectContent>
    </Select>
    {current&&<p className="text-xs text-muted-foreground">{current.domain} {current.formula}</p>}
    {current?.parameters.map(param=>{const existing=node.children.find(c=>c.name==="param"&&c.attributes.name===param.name);const value=existing?.attributes.value??(param.defaultValue===undefined?"":String(param.defaultValue));const set=(v:string)=>onChange({...node,children:[...node.children.filter(c=>c.attributes.name!==param.name),axisNode("param",{name:param.name,value:v})]});return <ParameterEditor key={param.name} param={param} value={value} onChange={set} distanceScale={current.kind==="NormalizationFunction"&&param.name==="scale"}/>;})}
  </div>;
}
function defaultFunction(registry:TensorCatalog,name:string,iri:string){const d=registry.get(iri);return axisNode(name,{iri:d.iri,version:d.version});}
export function TensorAxisEditor({tree,nodeId,valueId,sourceXml,onApply,onCancel}:{tree:FctQueryTree;nodeId:string;valueId?:string;sourceXml?:string;onApply:(tree:FctQueryTree,expectedXml:string)=>void;onCancel:()=>void}) {
  useSyncExternalStore(subscribeMaestroKinds,getMaestroKindsRevision,getMaestroKindsRevision);
  const [initialXml]=useState(()=>serializeFctQuery(tree));
  const [draft,setDraft]=useState(tree);
  const [registry,setRegistry]=useState<TensorCatalog>();
  const [error,setError]=useState("");
  const [committedOrder,setCommittedOrder]=useState<Record<string,number>>({});
  const [tab,setTab]=useState(()=>nodeId===tree.attributes.id?"specification":"distance");
  const mount=typeof window!=="undefined"?window.MaestroProvider?.getMountSignal(URN):undefined;
  const subscribe=useCallback((cb:()=>void)=>subscribeCorrespondence(mount,cb),[mount]);
  const getSnapshot=useCallback(()=>correspondenceSnapshot(mount),[mount]);
  const trace=useSyncExternalStore(subscribe,getSnapshot,()=>undefined);
  const [graphState,setGraphState]=useState<{snapshot:typeof trace;branchId:string;graph?:SankeyCoverageGraph;error?:string}>();
  useEffect(()=>{if(nodeId===tree.attributes.id||tab!=="correspondence"||!trace||trace.queryXml!==(sourceXml??initialXml))return;
    let active=true;void trace.read(nodeId).then(graph=>{if(active)setGraphState({snapshot:trace,branchId:nodeId,graph});},error=>{if(active)setGraphState({snapshot:trace,branchId:nodeId,error:error instanceof Error?error.message:String(error)});});return()=>{active=false;};
  },[trace,nodeId,tab,sourceXml,initialXml,tree.attributes.id]);
  useEffect(()=>{let active=true;const api=window.MaestroProvider,signal=api?.getMountSignal(URN);if(!api||!signal||signal.aborted){setError("The approved Perspective is no longer mounted.");return;}
    void providerTensorRegistry(api,signal).then(r=>{if(active&&!signal.aborted)setRegistry(r);},e=>{if(active&&!signal.aborted)setError(e instanceof Error?e.message:String(e));});return()=>{active=false;};},[]);
  const root=nodeId===draft.attributes.id;
  const node=root?{id:nodeId,name:"query",attributes:draft.attributes,children:draft.children}:findAuthoringNode(draft,nodeId);
  if(!node)return <p role="alert">The query node no longer exists.</p>;

  const children=hasScoredDescendants(node),featureIds=root?[]:axisFeatureIds(node),softValues=root?[]:prototypeValues(node),hasMetricFeatures=softValues.length>0;
  const axis=childNamed(node,"axis")??axisNode("axis");
  const update=(next:FctQueryNode|undefined)=>{setError("");setDraft(t=>setNodeAxis(t,nodeId,next));};
  const setChild=(name:string,n?:FctQueryNode)=>update(replaceNamedChild(axis,name,n));
  const commit=()=>{try{
    if(!registry)throw new Error("Tensor Registry not ready.");
    const api=window.MaestroProvider,signal=api?.getMountSignal(URN);if(!api||!signal)throw new Error("Provider mount expired.");api.getWorkspaceContext(signal);
    if(root)polygonSpecification(registry,childNamed(node,"axis"),true);
    else if(featureIds.length)compileAxis(registry,scoredAxisMetadata(node),featureIds,children,hasMetricFeatures);
    else if(scoredAxisMetadata(node)?.children.length)throw new Error("A comparison axis requires a prototype feature.");
    onApply(draft,initialXml);
  }catch(e){setError(e instanceof Error?e.message:String(e));}};
  if(!registry)return <div className="space-y-2">{error?<ErrorDetails prefix="Axis" error={error}/>:<p role="status">Loading Tensor Registry…</p>}<Button variant="outline" onClick={onCancel}>Close</Button></div>;
  const eligible=registry.definitions.filter(d=>registry.isEligible(d));
  const kinds=snapshotMaestroKinds();
  const operands=root?[]:scoredValues(node);
  const compatible=(d:Definition)=>{try{for(const n of softValues){resolveTensorOperand(prototypeTerm(n),d.input,kinds);}return true;}catch{return false;}};
  const metrics=eligible.filter(d=>(d.kind==="DistanceFunction"||d.kind==="SimilarityFunction")&&supportedInputs.has(d.input)&&compatible(d));
  const metric=childNamed(axis,"metric")??defaultFunction(registry,"metric",MUI+"RDFTermIdentity");
  const metricDef=metrics.find(d=>d.iri===metric.attributes.iri&&(!metric.attributes.version||metric.attributes.version===d.version));
  const normalization=childNamed(axis,"normalization")??defaultFunction(registry,"normalization",metricDef?.normalization??MUI+"IdentityNormalization");
  const normalizers=eligible.filter(d=>d.kind==="NormalizationFunction"&&Boolean(metricDef&&d.accepts.includes(metricDef.output)));
  const penalty=childNamed(axis,"penalty")??axisNode("penalty");
  const missing=childNamed(axis,"missing")?.attributes.iri??MUI+"MissingZero";
  const ties=childNamed(axis,"ties")?.attributes.policy??"first";
  const setPenalty=(kind:"semantic"|"cardinality",key:"under"|"over",v:string)=>{const prev=childNamed(penalty,kind)??axisNode(kind);setChild("penalty",replaceNamedChild(penalty,kind,{...prev,attributes:{...prev.attributes,[key]:v}}));};
  let validationError="";
  try {
    if(root)polygonSpecification(registry,childNamed(node,"axis"),true);
    else if(featureIds.length){const spec=compileAxis(registry,scoredAxisMetadata(node),featureIds,children,hasMetricFeatures);if(spec.metric&&!metrics.some(d=>d.iri===spec.metric!.iri&&d.version===spec.metric!.version))throw new Error("Select a metric compatible with all active prototype operands.");}
    else if(scoredAxisMetadata(node)?.children.length)throw new Error("A comparison axis requires a prototype feature.");
  }catch(e){validationError=e instanceof Error?e.message:String(e);}
  const parentOf=(nodes:FctQueryNode[],id:string):FctQueryNode|undefined=>{for(const n of nodes){if(n.children.some(c=>c.id===id))return n;const found=parentOf(n.children,id);if(found)return found;}return undefined;};
  const parent=parentOf(draft.children,nodeId);
  const localNodes=(parent?.children??draft.children).filter(n=>(n.name==="property"||n.name==="property-of")&&axisFeatureIds(n).length);
  const valueLabel=(n:FctQueryNode|undefined)=>n?.text?(n.attributes.datatype==="uri"?toLabel(n.text,"OBJECT"):n.text):(n?.attributes.label||toLabel(n?.attributes.iri??"",n?.name==="property-of"?"Role":"Property")||n?.id||"");
  const groups=[...new Set(operands.map(v=>v.attributes.uid).filter((v):v is string=>Boolean(v)))];
  const aggregationDefinitions=eligible.filter(d=>d.kind==="AggregationFunction");
  const unionNode=(uid:string)=>axis.children.find(c=>c.name==="union-aggregation"&&c.attributes.uid===uid)??{...defaultFunction(registry,"union-aggregation",MUI+"WeightedRadialRMS"),attributes:{...defaultFunction(registry,"union-aggregation",MUI+"WeightedRadialRMS").attributes,uid}};
  const setUnion=(uid:string,n:FctQueryNode)=>{const old=axis.children.find(c=>c.name==="union-aggregation"&&c.attributes.uid===uid);update({...axis,children:[...axis.children.filter(c=>c!==old),{...n,id:old?.id??n.id,attributes:{...n.attributes,uid}}]});};
  let shares:ReturnType<typeof groupedImportance>|undefined,shareError="";
  try{if(!root)shares=groupedImportance(registry,localNodes.map(n=>{const a=scoredAxisMetadata(n),v=scoredValues(n);const unionAggregations:Record<string,ReturnType<typeof functionRef>>={};for(const u of a?.children.filter(c=>c.name==="union-aggregation")??[]){const {uid,...attributes}=u.attributes;unionAggregations[uid]=functionRef(registry,{...u,attributes},MUI+"WeightedRadialRMS",["AggregationFunction"]);}return {weight:weightFor(a),features:axisFeatureIds(n).map(id=>({id,weight:weightFor(a,id),unionId:v.find(f=>f.id===id)?.attributes.uid})),unionAggregations};}));}catch(e){shareError=e instanceof Error?e.message:String(e);}
  const selectedIndex=localNodes.findIndex(n=>n.id===nodeId),selected=shares?.[selectedIndex];
  const setWeight=(value:number,feature?:string)=>update(setAxisWeight(axis,value,feature));
  const order=(id:string)=>committedOrder[id]??weightFor(axis,id);
  const orderFeatures=[...operands].sort((a,b)=>order(b.id)-order(a.id));
  const graphReady=graphState?.snapshot===trace&&graphState?.branchId===nodeId?graphState:undefined;
  const emptyGraph:SankeyCoverageGraph={nodes:(operands.length?operands.map(v=>({kind:"predicate" as const,name:v.text??v.id})):featureIds.map(id=>({kind:"predicate" as const,name:id}))),links:[],displayedResources:0,totalResources:0,displayedPredicates:1,totalPredicates:1,coverage:[]};
  const currentGraph=graphReady?.graph??emptyGraph;
  const reset=()=>{if(root){update(undefined);return;}let next=axisNode("axis");for(const v of softValues)next=setAxisWeight(next,5,v.id);if(featureIds.length)next=setAxisWeight(next,5);update(featureIds.length?next:undefined);setCommittedOrder({});};
  const localPolygon=childNamed(parent??draft,"axis");
  const inherited=(()=>{if(root)return undefined;try{return polygonSpecification(registry,localPolygon,parent===undefined).aggregation;}catch{return undefined;}})();
  return <div className="min-w-0 w-full max-h-[62vh] space-y-4 overflow-y-auto px-1 pb-1 [overflow-wrap:anywhere]">
    {!root&&!featureIds.length?<p className="text-sm text-muted-foreground">No bound features or scored descendants on this relationship.</p>:<Tabs className="min-w-0" value={root&&tab!=="aggregation"?"specification":tab} onValueChange={v=>{if(typeof v==="string")setTab(v)}}>
      <div className="min-w-0 w-full pb-1"><TabsList className="h-auto w-full flex-wrap justify-start gap-1">{!root&&<><TabsTrigger className="shrink-0 gap-1.5" value="distance"><Ruler className="size-4" aria-hidden="true"/>Distance</TabsTrigger><TabsTrigger className="shrink-0 gap-1.5" value="importance"><SlidersHorizontal className="size-4" aria-hidden="true"/>Importance</TabsTrigger></>}<TabsTrigger className="shrink-0 gap-1.5" value="specification"><LayoutGrid className="size-4" aria-hidden="true"/>Specification</TabsTrigger><TabsTrigger className="shrink-0 gap-1.5" value="aggregation"><Sigma className="size-4" aria-hidden="true"/>Aggregation</TabsTrigger>{!root&&<TabsTrigger className="shrink-0 gap-1.5" value="correspondence"><DiagramSankey className="size-4" aria-hidden="true"/>Correspondence</TabsTrigger>}</TabsList></div>
      {!root&&<TabsContent value="distance" className="space-y-3 pt-3">{!children&&softValues.length>0?<><FunctionEditor title={<><strong>Distance function</strong> <strong>δ</strong>(?p, ?o₁, ?o₂)</>} ariaLabel="Distance function δ(?p, ?o1, ?o2)" definitions={metrics} node={metric} onChange={n=>update(replaceNamedChild(replaceNamedChild(axis,"metric",n),"normalization"))}/><FunctionEditor title={<><strong>Normalization</strong> <strong>ν</strong>(δ(?p, ?o₁, ?o₂)) ∈ [0,1]</>} ariaLabel="Normalization ν(δ(?p, ?o1, ?o2)) ∈ [0,1]" definitions={normalizers} node={normalization} onChange={n=>setChild("normalization",n)}/></>:<p className="text-sm text-muted-foreground">{children?"Recursive comparison consumes the child polygon score.":"Compulsory bindings use Query Tree evidence; no metric is required."}</p>}</TabsContent>}
      {!root&&<TabsContent value="importance" className="space-y-3 pt-3"><>
        <div className="rounded-md border p-2 text-xs"><p className="mb-2 font-medium">Importance scale · 1–10</p><div className="grid grid-cols-2 gap-1">{importanceScale.map(([range,desc])=><span key={range}><b>{range}</b> {desc}</span>)}</div></div>
        <ImportanceSlider label="Property importance" value={weightFor(axis)} onChange={v=>setWeight(v)}/>
        {shares&&<PartitionBar title="Effective weight · local polygon" rows={localNodes.map((n,i)=>({id:n.id,label:valueLabel(n),share:shares![i].share}))}/>}
        {orderFeatures.map(v=><ImportanceSlider key={v.id} label={<><OrUidIcon uid={v.attributes.uid} inheritColor/>{valueLabel(v)}</>} value={weightFor(axis,v.id)} disabled={!softValues.some(f=>f.id===v.id)} onChange={w=>{if(!softValues.some(f=>f.id===v.id))return;setCommittedOrder(old=>Object.hasOwn(old,v.id)?old:{...Object.fromEntries(operands.map(f=>[f.id,weightFor(axis,f.id)])),...old});setWeight(w,v.id);}} onCommit={w=>setCommittedOrder(old=>({...old,[v.id]:w}))}/>)}
        {groups.map(uid=><div key={uid} className="rounded-md border p-3"><FunctionEditor title={`Union ${uid} importance aggregation`} definitions={aggregationDefinitions} node={unionNode(uid)} onChange={n=>setUnion(uid,n)}/><p className="text-xs text-muted-foreground">Alternative importance values are aggregated once; the highest similarity wins.</p></div>)}
        {selected&&<PartitionBar title={selected.groups.some(g=>g.members.length>1)?"Effective weight · alternative shares":"Effective weight · features"} rows={selected.features.map(f=>({id:f.id,label:valueLabel(findAuthoringNode(draft,f.id)),share:f.local,effective:f.effective}))}/>}
        {selected?.groups.some(g=>g.members.length>1)&&<PartitionBar title="Effective weight · logical features" rows={selected.groups.map(g=>({id:g.members[0].id,label:g.members[0].unionId?`Union ${g.members[0].unionId}`:valueLabel(findAuthoringNode(draft,g.members[0].id)),share:g.local,effective:g.effective}))}/>}
        {shareError&&<p role="alert" className="text-xs text-destructive">{shareError}</p>}
      </></TabsContent>}
      <TabsContent value="specification" className="space-y-3 pt-3">{(root||children)&&<FunctionEditor title="Specification function" definitions={eligible.filter(d=>d.kind==="SpecificationFunction")} node={childNamed(axis,"specification")??defaultFunction(registry,"specification",MUI+"ExponentialSpecification")} onChange={n=>setChild("specification",n)}/>}
        {!root&&<><div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-2 text-xs"><span/><span>Under-specification</span><span>Over-specification</span>{(["semantic","cardinality"] as const).map(kind=><div key={kind} className="contents"><span className="self-center capitalize">{kind}</span>{(["under","over"] as const).map(key=><Input key={key} aria-label={`${kind} ${key}`} type="number" min="0" step="any" value={childNamed(penalty,kind)?.attributes[key]??"0"} onChange={e=>setPenalty(kind,key,e.target.value)}/>)}</div>)}</div><label className="block text-xs">Adequacy threshold<Input type="number" min="0.001" max="1" step="any" value={penalty.attributes.threshold??"0.5"} onChange={e=>setChild("penalty",{...penalty,attributes:{threshold:e.target.value}})}/></label></>}
      </TabsContent>
      <TabsContent value="aggregation" className="space-y-3 pt-3">{root||children?<FunctionEditor title="Aggregation" definitions={aggregationDefinitions} node={childNamed(axis,"aggregation")??defaultFunction(registry,"aggregation",MUI+"WeightedRadialRMS")} onChange={n=>setChild("aggregation",n)}/>:<p className="text-sm text-muted-foreground">Containing polygon aggregation: {inherited?registry.get(inherited.iri,inherited.version).label:"Unavailable"}</p>}</TabsContent>
      {!root&&<TabsContent value="correspondence" className="space-y-3 pt-3"><><div className="rounded-md border p-2"><div className="flex justify-between text-xs text-muted-foreground"><span>Prototype</span><span>Candidate</span></div><D3SankeyDiagram data={currentGraph} minWidth={440} onOpenResource={()=>{}} correspondence/>{graphReady?.error?<ErrorDetails prefix="Correspondence" error={graphReady.error}/>:!currentGraph.links.length&&<p className="py-2 text-xs text-muted-foreground">{graphReady?.graph?"No evaluated candidate pairs for this property.":"Awaiting completed correspondence."}</p>}<div className="flex flex-wrap gap-3 text-xs"><span><i className="mr-1 inline-block h-2 w-4 rounded bg-chart-2"/>Winner</span><span><i className="mr-1 inline-block h-2 w-4 rounded bg-muted-foreground/30"/>Other evaluated pairs</span></div></div><p className="text-xs text-muted-foreground">Same-property comparisons; independent winners, shared candidate values permitted. Interpolation is visual only.</p>
        <label className="block space-y-1 text-sm">Missing evidence<Select value={missing} onValueChange={iri=>{const p=registry.missing.find(x=>x.iri===iri);if(p)setChild("missing",axisNode("missing",{iri:p.iri,version:p.version}));}}><SelectTrigger aria-label="Missing evidence"><SelectValue/></SelectTrigger><SelectContent>{registry.missing.map(p=><SelectItem key={p.iri} value={p.iri}>{p.label}</SelectItem>)}</SelectContent></Select></label>
        <label className="block space-y-1 text-sm">Ties<Select value={ties} onValueChange={policy=>setChild("ties",axisNode("ties",{policy}))}><SelectTrigger aria-label="Tie policy"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="first">First</SelectItem><SelectItem value="all">All</SelectItem></SelectContent></Select></label></></TabsContent>}
    </Tabs>}
    <p className="text-xs text-muted-foreground"><span className="text-destructive" aria-hidden="true">*</span> Required parameter (defaults satisfy requiredness).</p>
    {validationError&&<p role="status" className="text-xs text-destructive">{validationError}</p>}
    {error&&<ErrorDetails prefix="Axis" error={error}/>}
    <div className="flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={reset}>Reset Axis defaults</Button><Button variant="outline" onClick={onCancel}>Cancel</Button><Button onClick={commit} disabled={Boolean(validationError||shareError)}>Apply</Button></div>
  </div>;
}
function ImportanceSlider({label,value,onChange,onCommit,disabled=false}:{label:ReactNode;value:number;onChange:(v:number)=>void;onCommit?:(v:number)=>void;disabled?:boolean}){
  return <div className="space-y-1"><div className="flex items-center gap-1 text-sm font-medium">{label}</div><div className="px-[min(5rem,18%)] pt-10 pb-2"><Slider disabled={disabled} min={1} max={10} step={1} value={[value]} thumbLabel={importanceDescription} onValueChange={v=>onChange(v[0])} onValueCommit={v=>onCommit?.(v[0])}/><div className="mt-2 flex justify-between" aria-hidden="true">{importanceScale.length&&Array.from({length:10},(_,i)=><span key={i} className="h-1 w-px bg-muted-foreground/50"/>)}</div></div></div>;
}
const palette=["var(--chart-1)","var(--chart-2)","var(--chart-3)","var(--chart-4)","var(--chart-5)"];
const percent=(n:number)=>`${(100*n).toFixed(1)}%`;
function PartitionBar({title,rows}:{title:string;rows:{id:string;label:string;share:number;effective?:number}[]}){
  return <section className="space-y-2 rounded-md border p-3 text-xs"><h3 className="font-medium">{title}</h3><div className="flex h-7 overflow-hidden rounded-md bg-muted" role="img" aria-label={rows.map(r=>`${r.label}: ${percent(r.share)}`).join(", ")}>{rows.map((r,i)=><div key={r.id} title={`${r.label}: ${percent(r.share)}`} className="flex items-center justify-center overflow-hidden text-white text-[10px] tabular-nums" style={{width:percent(r.share),background:palette[i%palette.length]}}>{r.share>=.12&&percent(r.share)}</div>)}</div>{rows.some(r=>r.effective!==undefined)&&<div className="grid grid-cols-[1fr_auto_auto] gap-3 text-muted-foreground"><span/><span>Property</span><span>Polygon</span></div>}{rows.map((r,i)=><div key={r.id} className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-sm" style={{background:palette[i%palette.length]}}/><span className="min-w-0 flex-1 break-words">{r.label}</span><span className="tabular-nums">{percent(r.share)}</span>{r.effective!==undefined&&<span className="min-w-12 text-right tabular-nums">{percent(r.effective)}</span>}</div>)}</section>;
}
