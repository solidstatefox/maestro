"use client";
import {useEffect,useState,useId,useSyncExternalStore} from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from "@/components/ui/select";
import {Tooltip,TooltipTrigger,TooltipContent} from "@/components/ui/tooltip";
import {ErrorDetails} from "@/components/ui/error-details";
import type {FctQueryTree,FctQueryNode} from "@/lib/fct-query-api";
import {serializeFctQuery} from "@/lib/fct-query-serialize";
import {axisFeatureIds,prototypeValues,axisNode,childNamed,findAuthoringNode,hasPrototypeDescendants,replaceNamedChild,setHardValue,setNodeAxis} from "@/lib/tensor/axis-authoring";
import {compileAxis,polygonSpecification,parseAxisParameter} from "@/lib/tensor/axis-specification";
import {MUI,type Definition,type Parameter,type TensorRegistry} from "@/lib/tensor/registry";
import {providerTensorRegistry} from "@/lib/tensor/provider-registry";
import {toLabel} from "@/lib/uri-labels";
import {snapshotMaestroKinds,subscribeMaestroKinds,getMaestroKindsRevision} from "@/lib/maestro-kinds";
import {prototypeTerm} from "@/lib/tensor/compiler";
import {resolveTensorOperand} from "@/lib/tensor/operand";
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
  return <div className="space-y-1 text-xs"><label htmlFor={id}>{distanceScale ? <Tooltip><TooltipTrigger render={<span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-2 focus-visible:outline focus-visible:outline-ring">{param.label||param.name}</span>} /><TooltipContent className="max-w-sm space-y-2 text-xs leading-relaxed"><p className="font-semibold">Scale is a reference magnitude for the distance function's output.</p><p>Think in orders of magnitude: every successive power of ten is ten times larger, making a given distance less significant.</p><p>Population rank: 10¹ (10) is a reference distance of tens of rank positions.</p><p>Geographical area: 10⁵ (100,000) is a reference distance of hundreds of thousands of square miles.</p><p>Ten is a conventional radix. With any chosen radix, the exponent describes the order of magnitude. Powers of ten are reference points, not restrictions; intermediate values are valid.</p></TooltipContent></Tooltip> : param.label||param.name} {required&&<span aria-hidden="true" className="text-destructive">*</span>}</label>
    {param.choices?.length?<Select required={required} value={value||"unset"} onValueChange={onChange}><SelectTrigger {...common}><SelectValue/></SelectTrigger><SelectContent>{!value&&<SelectItem value="unset" disabled>Choose value</SelectItem>}{param.choices.map(c=><SelectItem key={String(c)} value={String(c)}>{String(c)}</SelectItem>)}</SelectContent></Select>:<Input {...common} required={required} value={value} onChange={e=>onChange(e.target.value)} placeholder={param.defaultValue===undefined?"Enter value":"Default"}/>}
    <p id={`${id}-help`} className="text-muted-foreground">{hint||param.datatype.split("#").pop()}</p>{invalid&&<p id={`${id}-error`} className="text-destructive">{invalid}</p>}
  </div>;
}
function FunctionEditor({title,definitions,node,onChange}:{title:string;definitions:readonly Definition[];node:FctQueryNode;onChange:(n:FctQueryNode)=>void}) {
  const current=definitions.find(d=>d.iri===node.attributes.iri&&(!node.attributes.version||node.attributes.version===d.version));
  const currentId=current?choiceId(current):"unavailable";
  return <div className="space-y-2"><label className="block text-sm font-medium">{title}</label>
    <Select value={currentId} onValueChange={value=>{const d=definitions.find(x=>choiceId(x)===value);if(d)onChange({...node,attributes:{iri:d.iri,version:d.version},children:[]});}}>
      <SelectTrigger aria-label={title}><SelectValue/></SelectTrigger><SelectContent>{!current&&<SelectItem value="unavailable" disabled>Unavailable — {node.attributes.iri}</SelectItem>}{definitions.map(d=><SelectItem key={choiceId(d)} value={choiceId(d)}>{d.label} ({d.version})</SelectItem>)}</SelectContent>
    </Select>
    {current&&<p className="text-xs text-muted-foreground">{current.domain} {current.formula}</p>}
    {current?.parameters.map(param=>{const existing=node.children.find(c=>c.name==="param"&&c.attributes.name===param.name);const value=existing?.attributes.value??(param.defaultValue===undefined?"":String(param.defaultValue));const set=(v:string)=>onChange({...node,children:[...node.children.filter(c=>c.attributes.name!==param.name),axisNode("param",{name:param.name,value:v})]});return <ParameterEditor key={param.name} param={param} value={value} onChange={set} distanceScale={current.kind==="NormalizationFunction"&&param.name==="scale"}/>;})}
  </div>;
}
function defaultFunction(registry:TensorRegistry,name:string,iri:string){const d=registry.get(iri);return axisNode(name,{iri:d.iri,version:d.version});}
export function TensorAxisEditor({tree,nodeId,valueId,onApply,onCancel}:{tree:FctQueryTree;nodeId:string;valueId?:string;onApply:(tree:FctQueryTree,expectedXml:string)=>void;onCancel:()=>void}) {
  useSyncExternalStore(subscribeMaestroKinds,getMaestroKindsRevision,getMaestroKindsRevision);
  const [initialXml]=useState(()=>serializeFctQuery(tree));
  const [draft,setDraft]=useState(tree);
  const [registry,setRegistry]=useState<TensorRegistry>();
  const [error,setError]=useState("");
  useEffect(()=>{let active=true;const api=window.MaestroProvider,signal=api?.getMountSignal(URN);if(!api||!signal||signal.aborted){setError("The approved Perspective is no longer mounted.");return;}
    void providerTensorRegistry(api,signal).then(r=>{if(active&&!signal.aborted)setRegistry(r);},e=>{if(active&&!signal.aborted)setError(e instanceof Error?e.message:String(e));});return()=>{active=false;};},[]);
  const root=nodeId===draft.attributes.id;
  const node=root?{id:nodeId,name:"query",attributes:draft.attributes,children:draft.children}:findAuthoringNode(draft,nodeId);
  if(!node)return <p role="alert">The query node no longer exists.</p>;
  const hard=Boolean(valueId&&childNamed(findAuthoringNode(draft,valueId),"axis"));
  const children=hasPrototypeDescendants(node),featureIds=axisFeatureIds(node);
  const axis=childNamed(node,"axis")??axisNode("axis");
  const update=(next:FctQueryNode|undefined)=>{setError("");setDraft(t=>setNodeAxis(t,nodeId,next));};
  const setChild=(name:string,n?:FctQueryNode)=>update(replaceNamedChild(axis,name,n));
  const commit=()=>{try{
    if(!registry)throw new Error("Tensor Registry not ready.");
    const api=window.MaestroProvider,signal=api?.getMountSignal(URN);if(!api||!signal)throw new Error("Provider mount expired.");api.getWorkspaceContext(signal);
    if(root)polygonSpecification(registry,childNamed(node,"axis"),true);
    else if(featureIds.length)compileAxis(registry,childNamed(node,"axis"),featureIds,children);
    else if(childNamed(node,"axis"))throw new Error("A comparison axis requires a prototype feature.");
    onApply(draft,initialXml);
  }catch(e){setError(e instanceof Error?e.message:String(e));}};
  if(!registry)return <div className="space-y-2">{error?<ErrorDetails prefix="Axis" error={error}/>:<p role="status">Loading Tensor Registry…</p>}<Button variant="outline" onClick={onCancel}>Close</Button></div>;
  const eligible=registry.definitions.filter(d=>registry.isEligible(d));
  const kinds=snapshotMaestroKinds();
  const operands=prototypeValues(node);
  const compatible=(d:Definition)=>{try{for(const n of operands){const weight=childNamed(axis,"features")?.children.find(f=>f.attributes.ref===n.id)?.attributes.weight;if(weight!==undefined&&Number(weight)===0&&weight.trim()!=="")continue;resolveTensorOperand(prototypeTerm(n),d.input,kinds);}return true;}catch{return false;}};
  const metrics=eligible.filter(d=>(d.kind==="DistanceFunction"||d.kind==="SimilarityFunction")&&supportedInputs.has(d.input)&&compatible(d));
  const metric=childNamed(axis,"metric")??defaultFunction(registry,"metric",MUI+"RDFTermIdentity");
  const metricDef=metrics.find(d=>d.iri===metric.attributes.iri&&(!metric.attributes.version||metric.attributes.version===d.version));
  const normalization=childNamed(axis,"normalization")??defaultFunction(registry,"normalization",metricDef?.normalization??MUI+"IdentityNormalization");
  const normalizers=eligible.filter(d=>d.kind==="NormalizationFunction"&&Boolean(metricDef&&d.accepts.includes(metricDef.output)));
  const featureWeights=childNamed(axis,"features")??axisNode("features");
  const penalty=childNamed(axis,"penalty")??axisNode("penalty");
  const missing=childNamed(axis,"missing")?.attributes.iri??MUI+"MissingZero";
  const ties=childNamed(axis,"ties")?.attributes.policy??"first";
  const setPenalty=(kind:"semantic"|"cardinality",key:"under"|"over",v:string)=>{const prev=childNamed(penalty,kind)??axisNode(kind);setChild("penalty",replaceNamedChild(penalty,kind,{...prev,attributes:{...prev.attributes,[key]:v}}));};
  let validationError="";
  try {
    if(root)polygonSpecification(registry,childNamed(node,"axis"),true);
    else if(featureIds.length){const spec=compileAxis(registry,childNamed(node,"axis"),featureIds,children);if(spec.metric&&!metrics.some(d=>d.iri===spec.metric!.iri&&d.version===spec.metric!.version))throw new Error("Select a metric compatible with all active prototype operands.");}
    else if(childNamed(node,"axis"))throw new Error("A comparison axis requires a prototype feature.");
  }catch(e){validationError=e instanceof Error?e.message:String(e);}
  return <div className="max-h-[62vh] space-y-4 overflow-y-auto px-1 pb-1">
    {valueId&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hard} onChange={e=>{setError("");setDraft(t=>setHardValue(t,nodeId,valueId,e.target.checked));}}/>Hard population constraint (not a prototype feature)</label>}
    {!root&&!featureIds.length?<p className="text-sm text-muted-foreground">No prototype features on this relationship. Unmark a bound value or add a prototypical descendant.</p>:<>
      {!root&&!children&&<><FunctionEditor title="Comparison metric" definitions={metrics} node={metric} onChange={n=>update(replaceNamedChild(replaceNamedChild(axis,"metric",n),"normalization"))}/><FunctionEditor title="Normalization" definitions={normalizers} node={normalization} onChange={n=>setChild("normalization",n)}/></>}
      {(root||children)&&<><p className="text-xs text-muted-foreground">{root?"Root polygon":"Recursive child polygon"} aggregation</p><FunctionEditor title="Aggregation" definitions={eligible.filter(d=>d.kind==="AggregationFunction")} node={childNamed(axis,"aggregation")??defaultFunction(registry,"aggregation",MUI+"WeightedRadialRMS")} onChange={n=>setChild("aggregation",n)}/><FunctionEditor title="Specification function" definitions={eligible.filter(d=>d.kind==="SpecificationFunction")} node={childNamed(axis,"specification")??defaultFunction(registry,"specification",MUI+"ExponentialSpecification")} onChange={n=>setChild("specification",n)}/></>}
      {!root&&<>
        <div className="space-y-2 border-t pt-3"><h3 className="font-medium text-sm">Features</h3>{featureIds.map(id=>{const f=featureWeights.children.find(c=>c.attributes.ref===id),value=findAuthoringNode(draft,id);return <label key={id} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 break-all">{value?.text||toLabel(value?.attributes.iri??node.attributes.iri??"")||id} ({id})</span><Input type="number" min="0" step="any" className="w-24" value={f?.attributes.weight??"1"} onChange={e=>setChild("features",{...featureWeights,children:[...featureWeights.children.filter(c=>c.attributes.ref!==id),axisNode("feature",{ref:id,weight:e.target.value})]})}/></label>;})}</div>
        <label className="block space-y-1 text-sm">Missing evidence<Select value={missing} onValueChange={iri=>{const p=registry.missing.find(x=>x.iri===iri);if(p)setChild("missing",axisNode("missing",{iri:p.iri,version:p.version}));}}><SelectTrigger aria-label="Missing evidence"><SelectValue/></SelectTrigger><SelectContent>{registry.missing.map(p=><SelectItem key={p.iri} value={p.iri}>{p.label}</SelectItem>)}</SelectContent></Select></label>
        <label className="block space-y-1 text-sm">Ties<Select value={ties} onValueChange={policy=>setChild("ties",axisNode("ties",{policy}))}><SelectTrigger aria-label="Tie policy"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="first">First</SelectItem><SelectItem value="all">All</SelectItem></SelectContent></Select></label>
        <div className="space-y-2 border-t pt-3"><h3 className="font-medium text-sm">Specification matrix</h3><label className="block text-xs">Adequacy threshold<Input type="number" min="0.001" max="1" step="any" value={penalty.attributes.threshold??"0.5"} onChange={e=>setChild("penalty",{...penalty,attributes:{threshold:e.target.value}})}/></label><div className="grid grid-cols-2 gap-2">{([ ["semantic","under"],["semantic","over"],["cardinality","under"],["cardinality","over"] ] as const).map(([kind,key])=><label key={kind+key} className="block text-xs capitalize">{kind} {key}<Input type="number" min="0" step="any" value={childNamed(penalty,kind)?.attributes[key]??"0"} onChange={e=>setPenalty(kind,key,e.target.value)}/></label>)}</div></div>
      </>}
    </>}
    <p className="text-xs text-muted-foreground"><span className="text-destructive" aria-hidden="true">*</span> Required parameter (defaults satisfy requiredness).</p>
    {validationError&&<p role="status" className="text-xs text-destructive">{validationError}</p>}
    {error&&<ErrorDetails prefix="Axis" error={error}/>}
    <div className="flex justify-end gap-2"><Button variant="outline" onClick={()=>update(undefined)}>Reset Axis defaults</Button><Button variant="outline" onClick={onCancel}>Cancel</Button><Button onClick={commit} disabled={Boolean(validationError)}>Apply</Button></div>
  </div>;
}
