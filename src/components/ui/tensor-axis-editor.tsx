"use client";
import { Ruler, SlidersHorizontal, LayoutGrid, Sigma, DiagramSankey } from "lucide-react";
import { CodeBlock } from "@/components/ui/code-block";
import katex from "katex";
import {useEffect,useState,useId,useSyncExternalStore,useCallback,type ReactNode} from "react";
import {DialogFooter} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Label} from "@/components/ui/label";
import {suggestedDistanceScale,distanceScaleRange,scaleFromExponent} from "@/lib/tensor/scale-suggestion";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from "@/components/ui/select";
import {Tooltip,TooltipTrigger,TooltipContent} from "@/components/ui/tooltip";
import {ErrorDetails} from "@/components/ui/error-details";
import type {FctQueryTree,FctQueryNode} from "@/lib/fct-query-api";
import {serializeFctQuery} from "@/lib/fct-query-serialize";
import {createFctQueryIriApi} from "@/lib/fct-query-iri";
import {axisFeatureIds,prototypeValues,axisNode,childNamed,findAuthoringNode,hasScoredDescendants,scoredValues,scoredAxisMetadata,replaceNamedChild,setNodeAxis,weightFor,setAxisWeight} from "@/lib/tensor/axis-authoring";
import {compileAxis,polygonSpecification,parseAxisParameter,functionRef,type CustomAggregation} from "@/lib/tensor/axis-specification";
import type {CustomAggregationPreview} from "@/lib/tensor/executor";
import {MUI,type Definition,type Parameter,type TensorCatalog} from "@/lib/tensor/catalog";
import {isRemoteTensorEntryPoint} from "@/lib/tensor/remote-entry-points";
import {getCachedProviderTensorRegistry,providerTensorRegistry} from "@/lib/tensor/provider-registry";
import {toLabel} from "@/lib/uri-labels";
import {snapshotMaestroKinds,subscribeMaestroKinds,getMaestroKindsRevision} from "@/lib/maestro-kinds";
import {prototypeTerm,hasScoredChildAxisMetadata} from "@/lib/tensor/compiler";
import {resolveTensorOperand} from "@/lib/tensor/operand";
import {Tabs,TabsList,TabsTrigger,TabsContent} from "@/components/ui/tabs";
import {scalePreview,scaleTicks} from "@/lib/tensor/scale-preview";
import {Slider} from "@/components/ui/slider";
import {importanceDescription,importanceScale,groupedImportance} from "@/lib/tensor/importance";
import {correspondenceSnapshot,subscribeCorrespondence} from "@/lib/tensor/correspondence-presentation";
import type {SankeyCoverageGraph} from "@/lib/sankey-coverage";
import {D3SankeyDiagram} from "@/canvas/tab/analyze/d3-sankey";
import {OrUidIcon} from "@/components/ui/or-uid-label";
import {Checkbox} from "@/components/ui/checkbox";
import {InputGroup,InputGroupAddon,InputGroupText} from "@/components/ui/input-group";
import {savePersonalMathDefinition,loadPersonalMathDefinitions,resolveTensorMathDependencies,collectReferencedMathDefinitions,MATH_NAMESPACE,type MathFormulaDefinition,type MathFormulaKind} from "@/lib/tensor/math-dependencies";
import {applyFctQueryDependencyRequirements} from "@/lib/fct-query-dependencies";
import {loadPersonalAuthSession} from "@/lib/personal-auth";
const URN="urn:maestro:component:view:provider";
const supportedInputs=new Set(["TensorRDFTermPair","TensorNumberPair","TensorStringPair","TensorDateTimePair","TensorPredicatePair","TensorResourcePair"].map(k=>MUI+k));
function choiceId(d:Definition){return `${d.iri}|${d.version}`;}
function hasCustomLatex(nodes:readonly FctQueryNode[]):boolean{return nodes.some(n=>((n.name==="metric"||n.name==="aggregation")&&n.attributes.type==="custom"&&n.children.some(c=>c.name==="latex"))||hasCustomLatex(n.children));}
function hasReferencedLatex(nodes:readonly FctQueryNode[]):boolean{return nodes.some(n=>(n.name==="latex"&&Boolean(n.attributes.ref))||hasReferencedLatex(n.children));}
function ParameterEditor({param,value,onChange,distanceScale,rhs=[],matrixCell=false,normalizer="",metricEntry=""}:{param:Parameter;value:string;onChange:(v:string)=>void;distanceScale:boolean;rhs?:readonly number[];matrixCell?:boolean;normalizer?:string;metricEntry?:string}) {
  const id=useId();
  // Registry v1 requires sh:minCount=1 for all declared parameters. A default
  // fulfills that requirement without requiring additional user input.
  const required=param.required;
  let invalid="";
  try {if(required&&!value && param.defaultValue===undefined)throw new Error("Required field");parseAxisParameter(param,value);}catch(e){invalid=e instanceof Error?e.message:String(e);}
  const boundLabels:Record<string,string>={minInclusive:"Minimum",minExclusive:"Greater than",maxInclusive:"Maximum",maxExclusive:"Less than",minLength:"Minimum length"};
  const hint=[param.description,...Object.entries(param.bounds).map(([k,v])=>`${boundLabels[k]??k}: ${v}`),param.defaultValue===undefined?undefined:`Default: ${param.defaultValue}`].filter(Boolean).join(" · ");
  const common={id,"aria-required":required,"aria-invalid":Boolean(invalid),"aria-describedby":`${id}-help${invalid?` ${id}-error`:""}`};
  const [scaleBase,setScaleBase]=useState("10");
  const base=scaleBase==="e"?Math.E:Number(scaleBase);
  const range=distanceScale?distanceScaleRange(rhs,Number(value),base):undefined;
  const formatScale=(exponent:number)=>Number(scaleFromExponent(exponent,base).toPrecision(6)).toLocaleString(undefined,{maximumSignificantDigits:6});
  return <div className="space-y-2"><Label htmlFor={id} className={matrixCell?"sr-only":undefined}>{distanceScale ? <Tooltip><TooltipTrigger render={<span tabIndex={0} className="focus-visible:outline focus-visible:outline-ring">{param.label||param.name}</span>} /><TooltipContent className="max-w-sm space-y-2 text-xs leading-relaxed"><p className="font-semibold">Scale is a reference magnitude for the distance function's output.</p><p>Think in orders of magnitude k of a base n: every successive power of n is n times larger, making a given distance less significant. For example:</p><p>Population rank: n<sup>k</sup> = 10¹ (10) is a reference distance of tens of rank positions.</p><p>Geographical area: n<sup>k</sup> = 10⁵ (100,000) is a reference distance of hundreds of thousands of square miles.</p></TooltipContent></Tooltip> : param.label||param.name} {required&&<span aria-hidden="true" className="text-destructive">*</span>}</Label>
    {param.choices?.length?<Select required={required} value={value||"unset"} onValueChange={onChange}><SelectTrigger {...common}><SelectValue/></SelectTrigger><SelectContent>{!value&&<SelectItem value="unset" disabled>Choose value</SelectItem>}{param.choices.map(c=><SelectItem key={String(c)} value={String(c)}>{String(c)}</SelectItem>)}</SelectContent></Select>:<Input {...common} type={/#[a-z]*(?:integer|decimal|double)$/i.test(param.datatype)?"number":"text"} step="any" required={required} value={value} onChange={e=>onChange(e.target.value)} placeholder={param.defaultValue===undefined?"Enter value":"Default"}/>}
    {range&&<><div className="flex items-center gap-2"><Label htmlFor={`${id}-base`} className="whitespace-nowrap">Logarithmic base</Label><Select value={scaleBase} onValueChange={v=>{if(v)setScaleBase(v);}}><SelectTrigger id={`${id}-base`} className="w-24"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="2">2</SelectItem><SelectItem value="e">e</SelectItem><SelectItem value="10">10</SelectItem></SelectContent></Select></div><div className="pt-7"><Slider aria-label="Distance Scale" min={range.min} max={range.max} step={range.step} value={[range.value]} thumbLabel={formatScale} onValueChange={v=>{const next=scaleFromExponent(v[0],base);if(next>0&&Number.isFinite(next))onChange(String(Number(next.toPrecision(12))));}}/></div><div aria-hidden="true" className="relative mx-[7px] h-7 text-xs text-muted-foreground">{scaleTicks(range.min,range.max).map(t=><span key={t.exponent} style={{left:`${t.fraction*100}%`}} className="absolute top-0"><i className="absolute h-1.5 w-px bg-muted-foreground/60"/>{t.label&&<span className={`absolute top-2 whitespace-nowrap ${t.fraction===0?"left-0":t.fraction===1?"right-0":"-translate-x-1/2"}`}>{formatScale(t.exponent)}</span>}</span>)}</div><ScaleSensitivity scale={Number(value)} normalizer={normalizer} prototype={metricEntry==="numeric.absolute"&&rhs.length===1?rhs[0]:undefined} reference={metricEntry==="numeric.absolute"&&rhs.length?rhs.reduce((m,v)=>Math.max(m,Math.abs(v)),0):undefined}/><p className="text-xs text-muted-foreground">Logarithmic editing range; enter any positive scale above.</p></>}
    <p id={`${id}-help`} className={matrixCell?"sr-only":"text-xs text-muted-foreground"}>{hint||param.datatype.split("#").pop()}</p>{invalid&&<p id={`${id}-error`} className="text-destructive">{invalid}</p>}
  </div>;
}
function MathNotation({markup}:{markup:string}){return <span className="inline-block align-middle font-normal" dangerouslySetInnerHTML={{__html:`<math xmlns="http://www.w3.org/1998/Math/MathML">${markup}</math>`}}/>;}
function katexOptionHtml(latex:string):string {
  try{return katex.renderToString(latex,{throwOnError:false,trust:false,strict:"ignore"});}
  catch{return latex.replace(/[&<>"]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[char]??char));}
}
const operands='<mo stretchy="false">(</mo><mi>?p</mi><mo>,</mo><msub><mi>?o</mi><mn>1</mn></msub><mo>,</mo><msub><mi>?o</mi><mn>2</mn></msub><mo stretchy="false">)</mo>';
const distanceNotation='<mi>δ</mi>'+operands;
const normalizationNotation='<mi>ν</mi><mo stretchy="false">(</mo><mi>δ</mi>'+operands+'<mo stretchy="false">)</mo><mo>∈</mo><mo>[</mo><mn>0</mn><mo>,</mo><mn>1</mn><mo>]</mo>';
const nu='<mi>ν</mi><mo stretchy="false">(</mo><mi>δ</mi><mo stretchy="false">)</mo><mo>=</mo>';
const fraction='<mfrac><mi>δ</mi><mi>s</mi></mfrac>';
const formulas:Record<string,string>={
 'normalization.linear':'<mi>max</mi><mo fence="true" stretchy="true">(</mo><mn>0</mn><mo>,</mo><mn>1</mn><mo>−</mo>'+fraction+'<mo fence="true" stretchy="true">)</mo>',
 'normalization.identity':'<mi>δ</mi>',
 'normalization.reciprocal':'<mfrac><mn>1</mn><mrow><mn>1</mn><mo>+</mo>'+fraction+'</mrow></mfrac>',
 'normalization.exponential':'<msup><mi>e</mi><mrow><mo>−</mo>'+fraction+'</mrow></msup>',
 'normalization.gaussian':'<msup><mi>e</mi><mrow><mo>−</mo><msup><mrow><mo>(</mo>'+fraction+'<mo>)</mo></mrow><mn>2</mn></msup></mrow></msup>',
 'normalization.exact':'<mn>1</mn><mspace width="0.25em"/><mtext>if</mtext><mspace width="0.25em"/><mi>δ</mi><mo>=</mo><mn>0</mn><mspace width="0.25em"/><mtext>; otherwise</mtext><mspace width="0.25em"/><mn>0</mn>',
 'normalization.threshold':'<mn>1</mn><mspace width="0.25em"/><mtext>if</mtext><mspace width="0.25em"/><mi>δ</mi><mo>≤</mo><mi>tolerance</mi><mspace width="0.25em"/><mtext>; otherwise</mtext><mspace width="0.25em"/><mn>0</mn>',
 'normalization.signedUnit':'<mfrac><mrow><mi>δ</mi><mo>+</mo><mn>1</mn></mrow><mn>2</mn></mfrac>',
 'normalization.bounded':'<mi>max</mi><mo fence="true" stretchy="true">(</mo><mn>0</mn><mo>,</mo><mi>min</mi><mo fence="true" stretchy="true">(</mo><mn>1</mn><mo>,</mo><mfrac><mrow><mi>δ</mi><mo>−</mo><mi>lower</mi></mrow><mrow><mi>upper</mi><mo>−</mo><mi>lower</mi></mrow></mfrac><mo fence="true" stretchy="true">)</mo><mo fence="true" stretchy="true">)</mo>'};
const normalizationFormulas:Record<string,ReactNode>=Object.fromEntries(Object.entries(formulas).map(([k,v])=>[k,<MathNotation key={k} markup={nu+v}/>]));
function ScaleSensitivity({scale,normalizer,prototype,reference}:{scale:number;normalizer:string;prototype?:number;reference?:number}){
  // Fix the distance window for this editor session: otherwise moving Scale
  // would stretch the horizontal axis and hide the actual sensitivity change.
  const [initialScale]=useState(()=>Number.isFinite(scale)&&scale>0?scale:1);
  if(scalePreview(normalizer,0,scale)===undefined)return null;
  const extent=Math.max(reference||0,initialScale<=Number.MAX_VALUE/2?initialScale*2:initialScale);if(!Number.isFinite(extent)||extent<=0)return null;
  const numeric=prototype!==undefined&&Number.isFinite(prototype)&&Number.isFinite(prototype+extent)&&Number.isFinite(prototype-extent);
  const x0=numeric?prototype!-extent:0,x1=numeric?prototype!+extent:extent;
  const fractions=Array.from({length:121},(_,i)=>i/120);
  // Include the exact cutoff knots even when Scale is far smaller than the plot window.
  if(scale<=extent)fractions.push(...(numeric?[.5-scale/extent/2,.5+scale/extent/2]:[scale/extent]));
  const path=[...new Set(fractions)].sort((a,b)=>a-b).map((f,i)=>{const d=numeric?Math.abs(2*f-1)*extent:f*extent;return `${i===0?'M':'L'}${36+f*280} ${100-80*(scalePreview(normalizer,d,scale)??0)}`;}).join(' ');
  const fmt=(n:number)=>Number(n.toPrecision(5)).toLocaleString();
  return <figure className="rounded-md border p-2 text-xs text-muted-foreground">
    <figcaption className="font-medium text-foreground">Sensitivity preview</figcaption>
    <svg viewBox="0 0 360 140" className="w-full max-h-44" role="img" aria-label={numeric?"Candidate value versus normalized resemblance":"Raw distance versus normalized resemblance"}>
      <text x="12" y="60" transform="rotate(-90 12 60)" textAnchor="middle" fill="currentColor" fontSize="10">Normalized resemblance ν(δ)</text>
      <g transform="translate(22 0)">
        <path d="M36 20 V100 H316 M36 60 H316 M36 20 H316" fill="none" stroke="currentColor" opacity=".25"/>
        <text x="30" y="24" textAnchor="end" fill="currentColor" fontSize="10">1</text>
        <text x="30" y="64" textAnchor="end" fill="currentColor" fontSize="10">0.5</text>
        <text x="30" y="104" textAnchor="end" fill="currentColor" fontSize="10">0</text>
        <path d={path} stroke="var(--chart-1)" strokeWidth="2" fill="none"/>
        {normalizer==="normalization.linear"&&scale<=extent&&(numeric?[176-140*scale/extent,176+140*scale/extent]:[36+280*scale/extent]).map(x=><line key={x} x1={x} x2={x} y1="20" y2="100" stroke="currentColor" opacity=".5" strokeDasharray="3 3"/>)}
        <text x="36" y="116" textAnchor="start" fill="currentColor" fontSize="10">{fmt(x0)}</text>
        <text x="316" y="116" textAnchor="end" fill="currentColor" fontSize="10">{fmt(x1)}</text>
        {numeric&&<text x="176" y="116" textAnchor="middle" fill="currentColor" fontSize="10">{fmt(prototype!)}</text>}
        <text x="176" y="134" textAnchor="middle" fill="currentColor" fontSize="10">{numeric?"Candidate value (distance from prototype)":"Raw distance δ"}</text>
      </g>
    </svg>
    {normalizer==="normalization.linear"?<p>Distance scale controls how quickly resemblance falls to zero as distance increases. Smaller scale means greater sensitivity to differences; larger scale means greater tolerance. Resemblance reaches zero at distance ≥ {fmt(scale)}. Sensitivity within the unclipped range: −{fmt(1/scale)} per distance unit.</p>:<p>Distance scale controls how quickly resemblance approaches zero as distance increases. Smaller scale means greater sensitivity to differences; larger scale means greater tolerance. This normalization approaches zero asymptotically rather than reaching zero at a finite distance.</p>}
    <p>Fixed comparison window for this editor session.</p>
  </figure>;
}
function FunctionEditor({title,ariaLabel,definitions,node,onChange,rhs=[],penaltyMatrix=false,metricEntry=""}:{title:ReactNode;ariaLabel?:string;definitions:readonly Definition[];node:FctQueryNode;onChange:(n:FctQueryNode)=>void;rhs?:readonly number[];penaltyMatrix?:boolean;metricEntry?:string}) {
  const current=definitions.find(d=>d.iri===node.attributes.iri&&(!node.attributes.version||node.attributes.version===d.version));
  const currentId=current?choiceId(current):"unavailable";
  const id=useId();
  const description=current?`${current.domain} ${current.formula}`:"";
  const specification=current?.kind==="SpecificationFunction";
  const suggested=suggestedDistanceScale(rhs);
  const initialized=(n:FctQueryNode,d:Definition)=>{
    if(d.kind!=="NormalizationFunction"||suggested===undefined||!d.parameters.some(p=>p.name==="scale")||n.children.some(c=>c.name==="param"&&c.attributes.name==="scale"&&c.attributes.value!==undefined&&c.attributes.value!==""))return n;
    const param=d.parameters.find(p=>p.name==="scale")!;
    try{parseAxisParameter(param,String(suggested));}catch{return n;}
    return {...n,children:[...n.children.filter(c=>c.name!=="param"||c.attributes.name!=="scale"),axisNode("param",{name:"scale",value:String(suggested)})]};
  };
  // Initialization is committed by the draft selection/apply path, not a render effect.
  const displayed=current?initialized(node,current):node;
  return <div className="space-y-2"><Label htmlFor={id} className="flex-wrap leading-normal">{specification?<Tooltip><TooltipTrigger render={<span tabIndex={0}>{title}</span>}/><TooltipContent className="max-w-md whitespace-normal leading-relaxed">{description}</TooltipContent></Tooltip>:title}{current?.kind==="NormalizationFunction"&&normalizationFormulas[current.entryPoint]&&<>, <span className="inline-block font-normal">{normalizationFormulas[current.entryPoint]}</span></>}</Label>
    <Select value={currentId} onValueChange={value=>{const d=definitions.find(x=>choiceId(x)===value);if(d)onChange(initialized({...node,attributes:{iri:d.iri,version:d.version},children:[]},d));}}>
      <SelectTrigger id={id} aria-label={ariaLabel??(typeof title==="string"?title:undefined)}><SelectValue/></SelectTrigger><SelectContent>{!current&&<SelectItem value="unavailable" disabled>Unavailable — {node.attributes.iri}</SelectItem>}{definitions.map(d=><SelectItem key={choiceId(d)} value={choiceId(d)}><Tooltip><TooltipTrigger render={<span tabIndex={0} className="block w-full text-left">{d.label} ({d.version}){isRemoteTensorEntryPoint(d.entryPoint)?" — checked on execution":""}</span>}/><TooltipContent side="right" className="max-w-md whitespace-normal text-xs leading-relaxed"><span className="font-medium">{d.domain}</span><span className="block">{d.formula}</span></TooltipContent></Tooltip></SelectItem>)}</SelectContent>
    </Select>
    {current&&!specification&&<p className="text-xs text-muted-foreground">{description}</p>}
    {current&&(()=>{
      const dimensions = ["semantic", "cardinality"] as const;
      const directions = ["Under", "Over"] as const;
      const matrixNames = dimensions.flatMap(dimension=>directions.map(direction=>dimension+direction));
      const parameters = new Map(current.parameters.map(param=>[param.name,param]));
      const showMatrix = penaltyMatrix && current.kind==="SpecificationFunction" && matrixNames.every(name=>parameters.has(name));
      const renderParameter=(param:Parameter,matrixCell=false)=>{
        const existing=displayed.children.find(c=>c.name==="param"&&c.attributes.name===param.name);
        const value=existing?.attributes.value??(param.defaultValue===undefined?"":String(param.defaultValue));
        const set=(v:string)=>onChange({...displayed,children:[...displayed.children.filter(c=>c.attributes.name!==param.name),axisNode("param",{name:param.name,value:v})]});
        return <ParameterEditor key={param.name} param={param} value={value} onChange={set} distanceScale={current.kind==="NormalizationFunction"&&param.name==="scale"} rhs={rhs} matrixCell={matrixCell} normalizer={current.entryPoint} metricEntry={metricEntry}/>;
      };
      return <>{current.parameters.filter(param=>(!showMatrix && !(specification && !penaltyMatrix && current.entryPoint==="specification.exponential")) || !matrixNames.includes(param.name)).map(param=>renderParameter(param))}
        {showMatrix&&<div className="space-y-2" role="group" aria-label="Penalty strengths"><Label>Penalty strengths</Label><div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] items-start gap-2">
          <span/><Label className="justify-center text-center">Under-specification</Label><Label className="justify-center text-center">Over-specification</Label>
          {dimensions.map(dimension=><div key={dimension} className="contents"><Label className="self-center capitalize">{dimension}</Label>{directions.map(direction=>renderParameter(parameters.get(dimension+direction)!,true))}</div>)}
        </div></div>}
      </>;
    })()}
  </div>;
}
function DistanceFunctionEditor({definitions,node,onChange,savedDefinitions,sessionAvailable,customAvailable,onSavePreference}:{definitions:readonly Definition[];node:FctQueryNode;onChange:(n:FctQueryNode)=>void;savedDefinitions:readonly MathFormulaDefinition[];sessionAvailable:boolean;customAvailable:boolean;onSavePreference?:(value:boolean,name:string,version:string,nodeId:string)=>void}){
  const id=useId(),custom=node.attributes.type==="custom",latexNode=node.children.find(c=>c.name==="latex");
  const referenced=latexNode?.attributes.ref?savedDefinitions.find(d=>d.kind==="distance"&&d.name===latexNode.attributes.ref?.replace(/^math:/,"")&&d.version===latexNode.attributes.version):undefined;
  const latex=latexNode?.text??referenced?.latex??"";
  const [persist,setPersist]=useState(Boolean(latexNode?.attributes.ref)),[definitionName,setDefinitionName]=useState(latexNode?.attributes.ref?.replace(/^math:/,"")??"Custom_"+node.id),[definitionVersion,setDefinitionVersion]=useState(latexNode?.attributes.version??"1.0.0");
  useEffect(()=>{const enabled=sessionAvailable&&persist;if(persist!==enabled)setPersist(enabled);onSavePreference?.(enabled,definitionName,definitionVersion,node.id);},[persist,sessionAvailable,definitionName,definitionVersion,onSavePreference,node.id]);
  const current=definitions.find(d=>d.iri===node.attributes.iri&&(!node.attributes.version||d.version===node.attributes.version));
  const selected=custom?"__custom__":current?choiceId(current):"unavailable";
  const chooseSaved=(key:string)=>{const d=savedDefinitions.find(x=>x.iri===key&&x.kind==="distance");if(!d)return;onChange({...axisNode("metric",{type:"custom"}),id:node.id,children:[sessionAvailable?{...axisNode("latex"),attributes:{ref:"math:"+d.name,version:d.version}}:{...axisNode("latex"),text:d.latex}]});setPersist(sessionAvailable);setDefinitionName(d.name);setDefinitionVersion(d.version);onSavePreference?.(sessionAvailable,d.name,d.version,node.id);};
  let preview="",previewError="";if(latex){try{preview=katex.renderToString(latex,{throwOnError:true,displayMode:true,strict:"error",trust:false});}catch(e){previewError=e instanceof Error?e.message:String(e);}}
  const setLatex=(value:string)=>onChange({...node,attributes:{type:"custom"},children:[{...axisNode("latex"),text:value}]});
  return <div className="space-y-2"><Label htmlFor={id} className="flex-wrap leading-normal"><strong>Distance formula,</strong> <MathNotation markup={distanceNotation}/></Label>
    <Select value={selected} onValueChange={value=>{if(value==="__custom__"){onChange({...axisNode("metric",{type:"custom"}),id:node.id,children:[{...axisNode("latex"),text:latex}]});return;}const d=definitions.find(x=>choiceId(x)===value);if(d){setPersist(false);onSavePreference?.(false,definitionName,definitionVersion,node.id);onChange({...axisNode("metric",{iri:d.iri,version:d.version}),id:node.id});}}}>
      <SelectTrigger id={id} aria-label="Distance function"><SelectValue/></SelectTrigger><SelectContent>{!current&&!custom&&<SelectItem value="unavailable" disabled>Unavailable — {node.attributes.iri}</SelectItem>}{definitions.map(d=><SelectItem key={choiceId(d)} value={choiceId(d)}><Tooltip><TooltipTrigger render={<span tabIndex={0} className="block w-full text-left">{d.label} ({d.version})</span>}/><TooltipContent side="right" className="max-w-md whitespace-normal text-xs leading-relaxed"><span className="font-medium">{d.domain}</span><span className="block">{d.formula}</span></TooltipContent></Tooltip></SelectItem>)}<SelectItem value="__custom__" disabled={!customAvailable}>Custom formula…</SelectItem></SelectContent>
    </Select>
    {custom&&<div className="space-y-2"><Textarea id={id+"-latex"} value={latex} maxLength={4096} onChange={e=>setLatex(e.target.value)} placeholder="Enter a formula using ?o_1 and ?o_2" rows={4} spellCheck={false} className="font-mono text-sm"/>
      <p className="text-right text-xs text-muted-foreground">{latex.length.toLocaleString()} / 4,096</p><p className="text-xs text-muted-foreground">?o_1 is the prototype value; ?o_2 is the candidate value. The formula must return a resemblance in [0,1].</p>
      {sessionAvailable&&<div className="flex items-center gap-2"><Checkbox id={id+"-persist"} checked={persist} disabled={!sessionAvailable||!onSavePreference} onCheckedChange={value=>{const checked=value===true;if(!checked&&latexNode?.attributes.ref){if(!referenced){setPersist(true);return;}setLatex(referenced.latex);}setPersist(checked);onSavePreference?.(checked,definitionName,definitionVersion,node.id);}}/><Label htmlFor={id+"-persist"}>Save to my personal graph and reference this version</Label></div>}
      {persist&&<div className="grid grid-cols-2 gap-2"><div><Label htmlFor={id+"-name"}>Definition name</Label><Input id={id+"-name"} value={definitionName} onChange={e=>{setDefinitionName(e.target.value);onSavePreference?.(persist,e.target.value,definitionVersion,node.id);}} placeholder="LocalName"/></div><div><Label htmlFor={id+"-version"}>Version</Label><Input id={id+"-version"} value={definitionVersion} onChange={e=>{setDefinitionVersion(e.target.value);onSavePreference?.(persist,definitionName,e.target.value,node.id);}} placeholder="1.0.0"/></div></div>}
      {savedDefinitions.some(d=>d.kind==="distance")&&<div className="space-y-1"><Label htmlFor={id+"-saved"}>Use a saved formula</Label><Select value={referenced?.iri??""} onValueChange={chooseSaved}><SelectTrigger id={id+"-saved"}><SelectValue placeholder="Choose a personal distance formula"/></SelectTrigger><SelectContent>{savedDefinitions.filter(d=>d.kind==="distance").map(d=><SelectItem key={d.iri} value={d.iri}><div className="flex min-w-0 flex-col gap-1"><span>{d.name} ({d.version})</span><span className="text-xs" dangerouslySetInnerHTML={{__html:katexOptionHtml(d.latex)}}/></div></SelectItem>)}</SelectContent></Select></div>}
      {preview&&!previewError&&<div className="overflow-x-auto rounded-md border bg-muted/20 p-3" aria-label="Formula preview"><div dangerouslySetInnerHTML={{__html:preview}}/></div>}{previewError&&<p role="status" className="text-xs text-destructive">KaTeX preview: {previewError}</p>}
    </div>}
    {!custom&&current&&<p className="text-xs text-muted-foreground">{current.domain} {current.formula}</p>}
  </div>;
}
function CustomAggregationEditor({node,onChange,branchId,selectedKey,variables,savedDefinitions,sessionAvailable,onSavePreference,onCompute}:{node:FctQueryNode;onChange:(n:FctQueryNode)=>void;branchId:string;selectedKey:string;variables:readonly {id:string;label:string}[];savedDefinitions:readonly MathFormulaDefinition[];sessionAvailable:boolean;onSavePreference?:(value:boolean,name:string,version:string,nodeId:string)=>void;onCompute?:(branchId:string,selectedKey:string,custom:CustomAggregation)=>Promise<CustomAggregationPreview>}) {
  const id=useId(),latexNode=node.children.find(c=>c.name==="latex"),referenced=latexNode?.attributes.ref?savedDefinitions.find(d=>d.kind==="aggregation"&&d.name===latexNode.attributes.ref?.replace(/^math:/,"")&&d.version===latexNode.attributes.version):undefined;
  const latex=latexNode?.text??referenced?.latex??"",args=node.children.filter(c=>c.name==="argument");
  const [computeBusy,setComputeBusy]=useState(false),[computed,setComputed]=useState<CustomAggregationPreview>(),[computeError,setComputeError]=useState("");
  const bindingKey=args.map(argument=>`${argument.attributes.name}:${argument.attributes.node}`).join("|");
  useEffect(()=>{setComputed(undefined);setComputeError("");},[latex,bindingKey,selectedKey]);
  const traceSelectedKey=selectedKey;
  const compute=async()=>{if(!onCompute)return;setComputeBusy(true);setComputeError("");setComputed(undefined);try{const result=await onCompute(branchId,traceSelectedKey,{latex,arguments:args.map(argument=>({name:argument.attributes.name??"",nodeId:argument.attributes.node??""}))});setComputed(result);}catch(error){setComputeError(error instanceof Error?error.message:String(error));}finally{setComputeBusy(false);}};
  const [persist,setPersist]=useState(Boolean(latexNode?.attributes.ref)),[definitionName,setDefinitionName]=useState(latexNode?.attributes.ref?.replace(/^math:/,"")??"Custom_"+node.id),[definitionVersion,setDefinitionVersion]=useState(latexNode?.attributes.version??"1.0.0");
  useEffect(()=>{const enabled=sessionAvailable&&persist;if(persist!==enabled)setPersist(enabled);onSavePreference?.(enabled,definitionName,definitionVersion,node.id);},[persist,sessionAvailable,definitionName,definitionVersion,onSavePreference,node.id]);
  const chooseSaved=(key:string)=>{const d=savedDefinitions.find(x=>x.iri===key&&x.kind==="aggregation");if(!d)return;const next=d.parameters.map(p=>axisNode("argument",{name:p.name,node:"",comment:p.comment}));const latex=sessionAvailable?{...axisNode("latex"),attributes:{ref:"math:"+d.name,version:d.version}}:{...axisNode("latex"),text:d.latex};onChange({...node,attributes:{...node.attributes,type:"custom"},children:[latex,...next]});setDefinitionName(d.name);setDefinitionVersion(d.version);setPersist(sessionAvailable);onSavePreference?.(sessionAvailable,d.name,d.version,node.id);};
  let preview="",previewError="";if(latex){try{preview=katex.renderToString(latex,{throwOnError:true,displayMode:true,strict:"error",trust:false});}catch(e){previewError=e instanceof Error?e.message:String(e);}}
  const setLatex=(value:string)=>{if(value.length<=4096)onChange({...node,attributes:{...node.attributes,type:"custom"},children:[{...axisNode("latex"),text:value},...args]});};
  const setArgument=(index:number,nodeId:string)=>{const next=[...args],old=next[index];next[index]={...old,attributes:{...old.attributes,name:old.attributes.name??"x_"+(index+1),node:nodeId}};onChange({...node,children:[...node.children.filter(c=>c.name!=="argument"),...next]});};
  const add=()=>onChange({...node,children:[...node.children.filter(c=>c.name!=="argument"),...args,axisNode("argument",{name:"x_"+(args.length+1),node:variables[0]?.id??""})]});
  const remove=()=>onChange({...node,children:[...node.children.filter(c=>c.name!=="argument"),...args.slice(0,-1)]});
  return <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(16rem,0.8fr)]"><section className="min-w-0 space-y-3 rounded-md border p-3"><div className="space-y-1"><Label htmlFor={id+"-formula"}>Custom aggregation formula</Label><CodeBlock code={latex} language="latex" editable onChange={setLatex} filename="aggregation.tex" className="h-64 w-full"/><p className="text-right text-xs text-muted-foreground">{latex.length.toLocaleString()} / 4,096</p>
    {sessionAvailable&&<div className="flex items-center gap-2"><Checkbox id={id+"-persist"} checked={persist} disabled={!sessionAvailable||!onSavePreference} onCheckedChange={value=>{const checked=value===true;if(!checked&&latexNode?.attributes.ref){if(!referenced){setPersist(true);return;}setLatex(referenced.latex);}setPersist(checked);onSavePreference?.(checked,definitionName,definitionVersion,node.id);}}/><Label htmlFor={id+"-persist"}>Save to my personal graph and reference this version</Label></div>}
    {persist&&<div className="grid grid-cols-2 gap-2"><div><Label htmlFor={id+"-name"}>Definition name</Label><Input id={id+"-name"} value={definitionName} onChange={e=>{setDefinitionName(e.target.value);onSavePreference?.(persist,e.target.value,definitionVersion,node.id);}} placeholder="LocalName"/></div><div><Label htmlFor={id+"-version"}>Version</Label><Input id={id+"-version"} value={definitionVersion} onChange={e=>{setDefinitionVersion(e.target.value);onSavePreference?.(persist,definitionName,e.target.value,node.id);}} placeholder="1.0.0"/></div></div>}
    {savedDefinitions.some(d=>d.kind==="aggregation")&&<div className="space-y-1"><Label htmlFor={id+"-saved"}>Use a saved formula</Label><Select value={referenced?.iri??""} onValueChange={chooseSaved}><SelectTrigger id={id+"-saved"}><SelectValue placeholder="Choose a personal aggregation formula"/></SelectTrigger><SelectContent>{savedDefinitions.filter(d=>d.kind==="aggregation").map(d=><SelectItem key={d.iri} value={d.iri}><div className="flex min-w-0 flex-col gap-1"><span>{d.name} ({d.version})</span><span className="text-xs" dangerouslySetInnerHTML={{__html:katexOptionHtml(d.latex)}}/></div></SelectItem>)}</SelectContent></Select></div>}
    {preview&&!previewError&&<div className="overflow-x-auto rounded-md border bg-muted/20 p-3" aria-label="Formula preview"><div dangerouslySetInnerHTML={{__html:preview}}/></div>}{previewError&&<p role="status" className="text-xs text-destructive">KaTeX preview: {previewError}</p>}
    <div className="flex justify-end"><Button type="button" size="sm" variant="outline" disabled={!onCompute||computeBusy||!latex.trim()||args.length===0||args.some(argument=>!argument.attributes.node)} onClick={()=>void compute()}>{computeBusy?"Computing…":"Compute"}</Button></div>
    {computeError&&<p role="status" className="text-xs text-destructive">{computeError}</p>}
    {computed&&<div className="space-y-2 rounded-md border p-3"><p className="text-xs text-muted-foreground">Sample candidate: <span className="break-all font-mono">{computed.sample}</span></p><div className="overflow-x-auto"><table className="w-full border-collapse text-xs"><thead><tr>{computed.variables.map((variable,index)=><th key={index} className="border-b px-2 py-1 text-left font-medium">{variable.name}</th>)}<th className="border-b px-2 py-1 text-left font-semibold">Result</th></tr></thead><tbody><tr>{computed.variables.map((variable,index)=><td key={index} className="max-w-56 break-all px-2 py-2 font-mono">{variable.value}</td>)}<td className="px-2 py-2 font-mono font-semibold">{computed.result}</td></tr></tbody></table></div></div>}
    </div>
  </section><section className="min-w-0 space-y-2 rounded-md border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><Label>Formal arguments and query bindings</Label><div className="flex gap-2"><Button type="button" size="sm" variant="outline" disabled={!args.length} onClick={remove}>Remove</Button><Button type="button" size="sm" variant="outline" disabled={!variables.length||args.length>=16} onClick={add}>Add argument</Button></div></div>
    {args.map((argument,index)=>{
      const name=argument.attributes.name??`x_${index+1}`;
      const latexName=katexOptionHtml(name);
      const selected=variables.find(v=>v.id===argument.attributes.node);
      return <InputGroup key={name} className="min-w-0 flex-nowrap">
        <InputGroupAddon className="border-r">
          <InputGroupText className="font-mono text-sm font-medium" dangerouslySetInnerHTML={{__html:latexName}}/>
        </InputGroupAddon>
        <Select value={argument.attributes.node??""} onValueChange={value=>setArgument(index,value)}>
          <SelectTrigger aria-label={`Bind ${name}`} className="h-9 min-w-0 flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0">
            <SelectValue placeholder="Choose a direct child node">{selected?`${selected.label} · ?${selected.id}`:undefined}</SelectValue>
          </SelectTrigger>
          <SelectContent>{variables.map(v=><SelectItem key={v.id} value={v.id}>{v.label} · ?{v.id}</SelectItem>)}</SelectContent>
        </Select>
      </InputGroup>;
    })}
    {!variables.length&&<p className="text-xs text-muted-foreground">No projected query variables are available for raw candidate bindings.</p>}<p className="text-xs text-muted-foreground">The formula is portable; these bindings belong to this query. Added Arguments bind the raw RDF object from candidate evidence. Use \\delta(x_*) for the axis Distance function or \\nu\\delta(x_*) for its normalized form. Direct arithmetic requires a numeric literal; \\delta(x_*) overloads the selected axis's three-argument Distance function, and \\nu\\delta(x_*) applies that axis's configured Normalization.</p>
  </section></div>;
}
function AggregationFunctionEditor({definitions,node,onChange,branchId,selectedKey,variables,savedDefinitions,sessionAvailable,onSavePreference,onCompute}:{definitions:readonly Definition[];node:FctQueryNode;onChange:(n:FctQueryNode)=>void;branchId:string;selectedKey:string;variables:readonly {id:string;label:string}[];savedDefinitions:readonly MathFormulaDefinition[];sessionAvailable:boolean;onSavePreference?:(value:boolean,name:string,version:string,nodeId:string)=>void;onCompute?:(branchId:string,selectedKey:string,custom:CustomAggregation)=>Promise<CustomAggregationPreview>}) {
  const custom=node.attributes.type==="custom";
  const current=definitions.find(d=>d.iri===node.attributes.iri&&(!node.attributes.version||node.attributes.version===d.version));
  const id=useId();
  return <div className="min-w-0 space-y-3"><Label htmlFor={id}>Aggregation</Label>
    <Select value={custom?"__custom__":current?choiceId(current):"unavailable"} onValueChange={value=>{
      if(value==="__custom__"){onChange({...axisNode("aggregation",{type:"custom"}),id:node.id,children:[{...axisNode("latex"),text:node.children.find(c=>c.name==="latex")?.text??""},...node.children.filter(c=>c.name==="argument")]});return;}
      const definition=definitions.find(d=>choiceId(d)===value);if(definition){onSavePreference?.(false,"","1.0.0",node.id);onChange({...axisNode("aggregation",{iri:definition.iri,version:definition.version}),id:node.id});}
    }}>
      <SelectTrigger id={id} aria-label="Aggregation function" className="w-full min-w-0"><SelectValue/></SelectTrigger><SelectContent>{!current&&!custom&&<SelectItem value="unavailable" disabled>Unavailable — {node.attributes.iri}</SelectItem>}{definitions.map(d=><SelectItem key={choiceId(d)} value={choiceId(d)}>{d.label} ({d.version})</SelectItem>)}<SelectItem value="__custom__" disabled={!variables.length}>Custom formula…</SelectItem></SelectContent>
    </Select>
    {custom?<CustomAggregationEditor node={node} onChange={onChange} branchId={branchId} selectedKey={selectedKey} variables={variables} savedDefinitions={savedDefinitions} sessionAvailable={sessionAvailable} onSavePreference={onSavePreference} onCompute={onCompute}/>:current?<p className="text-xs text-muted-foreground">{current.domain} {current.formula}</p>:null}
  </div>;
}
function defaultFunction(registry:TensorCatalog,name:string,iri:string){const d=registry.get(iri);return axisNode(name,{iri:d.iri,version:d.version});}
export function TensorAxisEditor({tree,nodeId,valueId,sourceXml,onApply,onCancel}:{tree:FctQueryTree;nodeId:string;valueId?:string;sourceXml?:string;onApply:(tree:FctQueryTree,expectedXml:string)=>void;onCancel:()=>void}) {
  useSyncExternalStore(subscribeMaestroKinds,getMaestroKindsRevision,getMaestroKindsRevision);
  const correspondenceId=useId();
  const [initialXml]=useState(()=>serializeFctQuery(tree));
  const [draft,setDraft]=useState(tree);
  const [registry,setRegistry]=useState<TensorCatalog|undefined>(()=>{const api=typeof window!=="undefined"?window.MaestroProvider:undefined;const signal=api?.getMountSignal(URN);return signal&&!signal.aborted?getCachedProviderTensorRegistry(signal):undefined;});
  const [savedMathDefinitions,setSavedMathDefinitions]=useState<readonly MathFormulaDefinition[]>([]);
  const [personalSessionAvailable,setPersonalSessionAvailable]=useState(false);
  const [mathReady,setMathReady]=useState(()=>!hasCustomLatex(tree.children));
  const [persistCustomMath,setPersistCustomMath]=useState(false);
  const [persistMathName,setPersistMathName]=useState("");
  const [persistMathVersion,setPersistMathVersion]=useState("1.0.0");
  const [persistMathNodeId,setPersistMathNodeId]=useState("");
  const [error,setError]=useState("");
  const [committedOrder,setCommittedOrder]=useState<Record<string,number>>({});
  const [tab,setTab]=useState(()=>nodeId===tree.attributes.id?"specification":"distance");
  const mount=typeof window!=="undefined"?window.MaestroProvider?.getMountSignal(URN):undefined;
  const subscribe=useCallback((cb:()=>void)=>subscribeCorrespondence(mount,cb),[mount]);
  const getSnapshot=useCallback(()=>correspondenceSnapshot(mount),[mount]);
  const trace=useSyncExternalStore(subscribe,getSnapshot,()=>undefined);
  // Resolve the current provider snapshot at click time. The dialog can open
  // before the first completed Tensor page publishes its selection actions.
  const previewAggregation=useCallback((branchId:string,selectedKey:string,custom:CustomAggregation)=>{
    const current=correspondenceSnapshot(mount);
    if(!current)throw new Error("Completed Tensor evidence is not available for an aggregation preview yet.");
    const key=selectedKey||current.selectedKey;
    if(!key)throw new Error("Select a Tensor result before previewing the aggregation.");
    return current.previewAggregation(branchId,key,custom);
  },[mount]);
  const [graphState,setGraphState]=useState<{snapshot:typeof trace;branchId:string;graph?:SankeyCoverageGraph;error?:string}>();
  useEffect(()=>{if(nodeId===tree.attributes.id||tab!=="correspondence"||!trace||trace.queryXml!==(sourceXml??initialXml))return;
    let active=true;void trace.read(nodeId).then(graph=>{if(active)setGraphState({snapshot:trace,branchId:nodeId,graph});},error=>{if(active)setGraphState({snapshot:trace,branchId:nodeId,error:error instanceof Error?error.message:String(error)});});return()=>{active=false;};
  },[trace,nodeId,tab,sourceXml,initialXml,tree.attributes.id]);
  useEffect(()=>{let active=true;const api=window.MaestroProvider,signal=api?.getMountSignal(URN);if(!api||!signal||signal.aborted){setError("The approved Perspective is no longer mounted.");return;}
    void providerTensorRegistry(api,signal).then(r=>{if(active&&!signal.aborted)setRegistry(r);},e=>{if(active&&!signal.aborted)setError(e instanceof Error?e.message:String(e));});
    if(!hasCustomLatex(tree.children)||!hasReferencedLatex(tree.children)){setMathReady(true);return()=>{active=false;};}
    void loadPersonalAuthSession().then(async session=>{if(!active||signal.aborted)return;setPersonalSessionAvailable(Boolean(session));const scope=api.getWorkspaceContext(signal).scope;const personal=session?await loadPersonalMathDefinitions(signal,scope):[];const resolved=await resolveTensorMathDependencies(tree,api,signal,scope);const referenced=collectReferencedMathDefinitions(tree,resolved);const merged=new Map<string,MathFormulaDefinition>();for(const d of personal)merged.set(d.iri,d);for(const d of referenced)merged.set(d.iri,d);if(!session){const attributes={...resolved.attributes};delete attributes["xmlns:math"];const other=Object.keys(attributes).some(name=>(name==="xmlns"||name.startsWith("xmlns:"))&&name!=="xmlns:xml");if(!other)delete attributes["aux-addr"];if(active&&!signal.aborted)setDraft({...resolved,attributes});}if(active&&!signal.aborted){setSavedMathDefinitions([...merged.values()]);setMathReady(true);}}).catch(e=>{if(active&&!signal.aborted){setError(e instanceof Error?e.message:String(e));setMathReady(true);}});return()=>{active=false;};},[]);
  const root=nodeId===draft.attributes.id;
  const node=root?{id:nodeId,name:"query",attributes:draft.attributes,children:draft.children}:findAuthoringNode(draft,nodeId);
  if(!node)return <div><p role="alert">The query node no longer exists.</p><DialogFooter><Button variant="outline" onClick={onCancel}>Close</Button></DialogFooter></div>;

  const children=hasScoredDescendants(node),featureIds=root?[]:axisFeatureIds(node),softValues=root?[]:prototypeValues(node),hasMetricFeatures=softValues.length>0;
  const axis=childNamed(node,"axis")??axisNode("axis");
  const update=(next:FctQueryNode|undefined)=>{setError("");setDraft(t=>setNodeAxis(t,nodeId,next));};
  const setChild=(name:string,n?:FctQueryNode)=>update(replaceNamedChild(axis,name,n));
  const commit=async()=>{try{
    if(!registry)throw new Error("Tensor Registry not ready.");
    const api=window.MaestroProvider,signal=api?.getMountSignal(URN);if(!api||!signal)throw new Error("Provider mount expired.");api.getWorkspaceContext(signal);
    if(root)polygonSpecification(registry,childNamed(node,"axis"),true);
    else if(featureIds.length)compileAxis(registry,scoredAxisMetadata(node),featureIds,children,hasMetricFeatures,hasScoredChildAxisMetadata(node.children.filter(child=>child.name!=="axis")));
    else if(scoredAxisMetadata(node)?.children.length)throw new Error("A comparison axis requires a prototype feature.");
    let next=draft;
    const selectedNormalizer=!customMetric&&normalization?normalizers.find(d=>d.iri===normalization.attributes.iri&&(!normalization.attributes.version||d.version===normalization.attributes.version)):undefined;
    const suggested=suggestedDistanceScale(rhs);
    if(!customMetric&&normalization&&!root&&!children&&suggested!==undefined&&selectedNormalizer?.parameters.some(p=>p.name==="scale")&&!normalization.children.some(c=>c.name==="param"&&c.attributes.name==="scale"&&c.attributes.value!==undefined&&c.attributes.value!=="")){
      const param=selectedNormalizer.parameters.find(p=>p.name==="scale")!;
      parseAxisParameter(param,String(suggested));
      next=setNodeAxis(draft,nodeId,replaceNamedChild(axis,"normalization",{...normalization,children:[...normalization.children.filter(c=>c.name!=="param"||c.attributes.name!=="scale"),axisNode("param",{name:"scale",value:String(suggested)})]}));
      compileAxis(registry,scoredAxisMetadata(findAuthoringNode(next,nodeId)!),featureIds,children,hasMetricFeatures,hasScoredChildAxisMetadata(findAuthoringNode(next,nodeId)!.children.filter(child=>child.name!=="axis")));
    }
    if(persistCustomMath){
      const hasReferences=(nodes:readonly FctQueryNode[]):boolean=>nodes.some(n=>Boolean(n.name==="latex"&&n.attributes.ref)||hasReferences(n.children));
      const resolvedForSave=hasReferences(next.children)
        ?await resolveTensorMathDependencies(next,api,signal,api.getWorkspaceContext(signal).scope)
        :next;
      const owner=nodeId===next.attributes.id?{id:nodeId,name:"query",attributes:next.attributes,children:next.children}:findAuthoringNode(next,nodeId);
      const resolvedOwner=nodeId===resolvedForSave.attributes.id?{id:nodeId,name:"query",attributes:resolvedForSave.attributes,children:resolvedForSave.children}:findAuthoringNode(resolvedForSave,nodeId);
      if(!owner||!resolvedOwner)throw new Error("The selected query node is no longer available.");
      const axisForOwner=childNamed(owner,"axis")??owner;
      const resolvedAxis=childNamed(resolvedOwner,"axis")??resolvedOwner;
      const metricNode=childNamed(axisForOwner,"metric"),aggregationNode=childNamed(axisForOwner,"aggregation");
      const customTargets=[metricNode,aggregationNode].filter((candidate):candidate is FctQueryNode=>candidate?.attributes.type==="custom");
      const target=customTargets.find(candidate=>candidate.id===persistMathNodeId)??(customTargets.length===1?customTargets[0]:undefined);
      const resolvedTarget=target?resolvedAxis.children.find(candidate=>candidate.id===target.id):undefined;
      if(!target){if(!customTargets.length){onApply(next,initialXml);return;}throw new Error("The selected custom formula is ambiguous; reopen its editor and try again.");}
      if(!resolvedTarget)throw new Error("The selected custom formula could not be resolved.");
      const kind:MathFormulaKind=target.name==="metric"?"distance":"aggregation";
      const latex=resolvedTarget.children.find(child=>child.name==="latex")?.text??"";
      const parameters=kind==="distance"?[{name:"v_1",order:1,comment:"Prototype numeric value"},{name:"v_2",order:2,comment:"Candidate numeric value"}]:target.children.filter(child=>child.name==="argument").map((argument,index)=>({name:argument.attributes.name??"x_"+(index+1),order:index+1,comment:argument.attributes.comment??""}));
      const saved=await savePersonalMathDefinition({iri:"",name:persistMathName||"custom",version:persistMathVersion,kind,latex,parameters},signal,api.getWorkspaceContext(signal).scope);
      setSavedMathDefinitions(current=>[...new Map([...current,saved.definition].map(definition=>[definition.iri,definition])).values()]);
      const updatedTarget={...target,children:target.children.map(child=>child.name==="latex"?{...child,attributes:{ref:"math:"+saved.definition.name,version:saved.definition.version},text:undefined}:child)};
      const updatedOwner={...owner,children:owner.children.map(child=>child.name==="axis"?{...child,children:child.children.map(axisChild=>axisChild===target?updatedTarget:axisChild)}:child)};
      const replace=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.map(n=>n.id===nodeId?updatedOwner:{...n,children:replace(n.children)});
      const rootAttributes={...next.attributes};
      const hasOtherNamespaces=Object.keys(rootAttributes).some(name=>(name==="xmlns"||name.startsWith("xmlns:"))&&name!=="xmlns:math"&&name!=="xmlns:xml");
      if(rootAttributes["aux-addr"]&&rootAttributes["aux-addr"]!==saved.auxAddress&&hasOtherNamespaces)throw new Error("Another query dependency uses a different auxiliary graph address; its requirement cannot be overwritten.");
      if(rootAttributes["aux-addr"]!==saved.auxAddress)delete rootAttributes["aux-addr"];
      const withDependencies=applyFctQueryDependencyRequirements({...next,attributes:rootAttributes},{rootAttributes:{"aux-addr":saved.auxAddress},namespaces:{math:MATH_NAMESPACE}});
      next=nodeId===next.attributes.id
        ?{...withDependencies,children:updatedOwner.children}
        :{...withDependencies,children:replace(next.children)};
    }
    const hasMathReferences=(nodes:readonly FctQueryNode[]):boolean=>nodes.some(n=>Boolean(n.name==="latex"&&n.attributes.ref)||hasMathReferences(n.children));
    if(!hasMathReferences(next.children)&&next.attributes["xmlns:math"]===MATH_NAMESPACE){
      const attributes={...next.attributes};delete attributes["xmlns:math"];
      const hasOtherNamespaces=Object.keys(attributes).some(name=>(name==="xmlns"||name.startsWith("xmlns:"))&&name!=="xmlns:xml");
      if(!hasOtherNamespaces)delete attributes["aux-addr"];
      next={...next,attributes};
    }
    onApply(next,initialXml);
  }catch(e){setError(e instanceof Error?e.message:String(e));}};
  const eligible=registry?.definitions.filter(d=>registry.isEligible(d))??[];
  const functionIriApi=createFctQueryIriApi(draft);
  const resolveFunctionIri=(value:string,nodeId?:string)=>functionIriApi.expand(value,nodeId);
  const kinds=snapshotMaestroKinds();
  const operands=root?[]:scoredValues(node);
  const compatible=(d:Definition)=>{try{for(const n of operands){resolveTensorOperand(prototypeTerm(n),d.input,kinds);}return true;}catch{return false;}};
  const metrics=eligible.filter(d=>(d.kind==="DistanceFunction"||d.kind==="SimilarityFunction")&&supportedInputs.has(d.input)&&compatible(d));
  const metric=childNamed(axis,"metric")??(registry?defaultFunction(registry,"metric",MUI+"RDFTermIdentity"):axisNode("metric",{iri:MUI+"RDFTermIdentity"}));
  const customMetric=metric.attributes.type==="custom";
  const customMathCompatible=!root&&operands.length>0&&operands.every(value=>{
    try {const resolved=resolveTensorOperand(prototypeTerm(value),MUI+"TensorNumberPair",kinds);return Number.isFinite(Number(resolved.value));}
    catch{return false;}
  });
  const metricIri=metric.attributes.iri?resolveFunctionIri(metric.attributes.iri,metric.id):"";
  const metricDef=metrics.find(d=>d.iri===metricIri&&(!metric.attributes.version||d.version===metric.attributes.version));
  const normalization=childNamed(axis,"normalization")??(registry?defaultFunction(registry,"normalization",metricDef?.normalization??MUI+"IdentityNormalization"):axisNode("normalization",{iri:MUI+"IdentityNormalization"}));
  const rhs=metricDef?.input===MUI+"TensorNumberPair"?softValues.flatMap(v=>{try{const n=resolveTensorOperand(prototypeTerm(v),metricDef.input,kinds).value;return typeof n==="number"?[n]:[];}catch{return [];}}):[];
  const normalizers=eligible.filter(d=>d.kind==="NormalizationFunction"&&(customMetric?d.accepts.includes(MUI+"TensorNonNegativeDistance"):Boolean(metricDef&&d.accepts.includes(metricDef.output))));
  const penalty=childNamed(axis,"penalty")??axisNode("penalty");
  const missing=childNamed(axis,"missing")?.attributes.iri??MUI+"MissingZero";
  const ties=childNamed(axis,"ties")?.attributes.policy??"first";
  const setPenalty=(kind:"semantic"|"cardinality",key:"under"|"over",v:string)=>{const prev=childNamed(penalty,kind)??axisNode(kind);setChild("penalty",replaceNamedChild(penalty,kind,{...prev,attributes:{...prev.attributes,[key]:v}}));};
  // Custom aggregation arguments bind only to projected direct children of
  // the node whose axis is being edited; never expose unrelated query branches.
  const aggregationVariables: {id:string;label:string}[]=node.children.flatMap(child=>{
    if((child.name!=="property"&&child.name!=="property-of")||!child.id)return [];
    const excluded=["true","yes","1"].includes((child.attributes.exclude??"").toLowerCase());
    const projected=axisFeatureIds(child).length>0||(Boolean(child.attributes.rid)&&!child.attributes.uid&&!excluded);
    if(!projected)return [];
    const label=child.attributes.label||child.text||toLabel(child.attributes.iri??"",child.name==="property-of"?"Role":"Property")||child.id;
    return [{id:child.id,label}];
  });
  const validateCustomAggregationBindings=(targetAxis:FctQueryNode)=>{const aggregation=childNamed(targetAxis,"aggregation");if(aggregation?.attributes.type!=="custom")return;const args=aggregation.children.filter(child=>child.name==="argument");if(!args.length)throw new Error("A custom aggregation formula requires at least one raw query-variable binding.");for(const argument of args){const id=argument.attributes.node??"";if(!aggregationVariables.some(variable=>variable.id===id))throw new Error(`Custom aggregation argument ${argument.attributes.name??""} must bind to a projected query variable for raw candidate evidence.`);}};
  let validationError="";
  try {
    if(root){const rootAxis=childNamed(node,"axis")??node;validateCustomAggregationBindings(rootAxis);if(registry)polygonSpecification(registry,rootAxis,true);}
    else if(featureIds.length){validateCustomAggregationBindings(axis);if(registry){const spec=compileAxis(registry,scoredAxisMetadata(node),featureIds,children,hasMetricFeatures,hasScoredChildAxisMetadata(node.children.filter(child=>child.name!=="axis")),resolveFunctionIri);if(spec.metric&&!metrics.some(d=>d.iri===spec.metric!.iri&&d.version===spec.metric!.version))throw new Error("Select a metric compatible with all active prototype operands.");}if(customMetric&&!customMathCompatible)throw new Error("Every prototype operand used by a custom distance formula must resolve to a finite numeric value.");}
    else if(scoredAxisMetadata(node)?.children.length)throw new Error("A comparison axis requires a prototype feature.");
  }catch(e){validationError=e instanceof Error?e.message:String(e);}
  const parentOf=(nodes:FctQueryNode[],id:string):FctQueryNode|undefined=>{for(const n of nodes){if(n.children.some(c=>c.id===id))return n;const found=parentOf(n.children,id);if(found)return found;}return undefined;};
  const parent=parentOf(draft.children,nodeId);
  const localNodes=(parent?.children??draft.children).filter(n=>(n.name==="property"||n.name==="property-of")&&axisFeatureIds(n).length);
  const valueLabel=(n:FctQueryNode|undefined)=>n?.text?(n.attributes.datatype==="uri"?toLabel(n.text,"OBJECT"):n.text):(n?.attributes.label||toLabel(n?.attributes.iri??"",n?.name==="property-of"?"Role":"Property")||n?.id||"");
  const groups=[...new Set(operands.map(v=>v.attributes.uid).filter((v):v is string=>Boolean(v)))];
  const aggregationDefinitions=eligible.filter(d=>d.kind==="AggregationFunction");
  const unionNode=(uid:string)=>axis.children.find(c=>c.name==="union-aggregation"&&c.attributes.uid===uid)??(registry?{...defaultFunction(registry,"union-aggregation",MUI+"WeightedRadialRMS"),attributes:{...defaultFunction(registry,"union-aggregation",MUI+"WeightedRadialRMS").attributes,uid}}:axisNode("union-aggregation",{iri:MUI+"WeightedRadialRMS",uid}));
  const setUnion=(uid:string,n:FctQueryNode)=>{const old=axis.children.find(c=>c.name==="union-aggregation"&&c.attributes.uid===uid);update({...axis,children:[...axis.children.filter(c=>c!==old),{...n,id:old?.id??n.id,attributes:{...n.attributes,uid}}]});};
  let shares:ReturnType<typeof groupedImportance>|undefined,shareError="";
  try{if(!root&&registry)shares=groupedImportance(registry,localNodes.map(n=>{const a=scoredAxisMetadata(n),v=scoredValues(n);const unionAggregations:Record<string,ReturnType<typeof functionRef>>={};for(const u of a?.children.filter(c=>c.name==="union-aggregation")??[]){const {uid,...attributes}=u.attributes;unionAggregations[uid]=functionRef(registry,{...u,attributes},MUI+"WeightedRadialRMS",["AggregationFunction"]);}return {weight:weightFor(a),features:axisFeatureIds(n).map(id=>({id,weight:weightFor(a,id),unionId:v.find(f=>f.id===id)?.attributes.uid})),unionAggregations};}));}catch(e){shareError=e instanceof Error?e.message:String(e);}
  const selectedIndex=localNodes.findIndex(n=>n.id===nodeId),selected=shares?.[selectedIndex];
  const setWeight=(value:number,feature?:string)=>update(setAxisWeight(axis,value,feature));
  const order=(id:string)=>committedOrder[id]??weightFor(axis,id);
  const orderFeatures=[...operands].sort((a,b)=>order(b.id)-order(a.id));
  const graphReady=graphState?.snapshot===trace&&graphState?.branchId===nodeId?graphState:undefined;
  const emptyGraph:SankeyCoverageGraph={nodes:(operands.length?operands.map(v=>({kind:"predicate" as const,name:v.text??v.id})):featureIds.map(id=>({kind:"predicate" as const,name:id}))),links:[],displayedResources:0,totalResources:0,displayedPredicates:1,totalPredicates:1,coverage:[]};
  const currentGraph=graphReady?.graph??emptyGraph;
  const reset=()=>{if(root){update(undefined);return;}let next=axisNode("axis");for(const v of softValues)next=setAxisWeight(next,5,v.id);if(featureIds.length)next=setAxisWeight(next,5);update(featureIds.length?next:undefined);setCommittedOrder({});};
  const localPolygon=childNamed(parent??draft,"axis");
  const inherited=(()=>{if(root||!registry||!localPolygon)return undefined;try{return polygonSpecification(registry,localPolygon,parent===undefined).aggregation;}catch{return undefined;}})();
  return <div className="flex max-h-[78vh] min-h-0 min-w-0 w-full flex-col overflow-hidden">
    {!root&&!featureIds.length&&<p className="mb-2 shrink-0 text-sm text-muted-foreground">No bound features or scored descendants on this relationship.</p>}
    <Tabs className="flex min-h-0 min-w-0 flex-1 flex-col" value={root&&tab!=="aggregation"?"specification":tab} onValueChange={v=>{if(typeof v==="string")setTab(v)}}>
      <div className="min-w-0 w-full shrink-0 pb-1"><TabsList className="h-auto w-full flex-wrap justify-center gap-1">{!root&&<><TabsTrigger className="shrink-0 gap-1.5" value="distance"><Ruler className="size-4" aria-hidden="true"/>Distance</TabsTrigger><TabsTrigger className="shrink-0 gap-1.5" value="importance"><SlidersHorizontal className="size-4" aria-hidden="true"/>Importance</TabsTrigger></>}<TabsTrigger className="shrink-0 gap-1.5" value="specification"><LayoutGrid className="size-4" aria-hidden="true"/>Penalties</TabsTrigger><TabsTrigger className="shrink-0 gap-1.5" value="aggregation"><Sigma className="size-4" aria-hidden="true"/>Aggregation</TabsTrigger>{!root&&<TabsTrigger className="shrink-0 gap-1.5" value="correspondence"><DiagramSankey className="size-4" aria-hidden="true"/>Correspondence</TabsTrigger>}</TabsList></div>
      {!root&&<TabsContent value="distance" className="min-h-0 min-w-0 flex-1 overflow-y-auto space-y-3 px-1 pt-3 pb-4 [overflow-wrap:anywhere]">{children&&<p className="text-xs text-muted-foreground">Recursive comparison scores child polygon closeness. Parent Distance settings remain editable; an Ontological parent metric is applied only when no child axis carries scoring metadata.</p>}{!mathReady&&metric.attributes.type==="custom"&&metric.children.some(child=>child.name==="latex"&&child.attributes.ref)&&<p role="status" className="text-xs text-muted-foreground">Loading distance formula dependencies…</p>}<DistanceFunctionEditor definitions={metrics} node={metric} onChange={n=>{const changed=(metric.attributes.type==="custom")!==(n.attributes.type==="custom")||metric.attributes.iri!==n.attributes.iri||metric.attributes.version!==n.attributes.version;let next=replaceNamedChild(axis,"metric",n);if(changed)next=replaceNamedChild(next,"normalization");update(next);}} savedDefinitions={savedMathDefinitions} sessionAvailable={personalSessionAvailable} customAvailable={customMathCompatible} onSavePreference={(value,name,version,formulaNodeId)=>{setPersistCustomMath(value);setPersistMathName(name);setPersistMathVersion(version);setPersistMathNodeId(formulaNodeId);}}/>{!customMetric&&(registry?<FunctionEditor title={<><strong>Normalization</strong> <MathNotation markup={normalizationNotation}/></>} ariaLabel="Normalization ν(δ(?p, ?o1, ?o2)) ∈ [0,1]" definitions={normalizers} node={normalization} rhs={rhs} metricEntry={metricDef?.entryPoint} onChange={n=>setChild("normalization",n)}/>:<p role="status" className="text-xs text-muted-foreground">Loading normalization options…</p>)}</TabsContent>}
      {!root&&<TabsContent value="importance" className="min-h-0 min-w-0 flex-1 overflow-y-auto space-y-3 px-1 pt-3 pb-4 [overflow-wrap:anywhere]"><>
        <div className="rounded-md border p-2 text-xs"><p className="mb-2 font-medium">Importance scale · 1–10</p><div className="grid grid-cols-2 gap-1">{importanceScale.map(([range,desc])=><span key={range}><b>{range}</b> {desc}</span>)}</div></div>
        <ImportanceSlider label="Property importance" value={weightFor(axis)} onChange={v=>setWeight(v)}/>
        {shares&&<PartitionBar title="Effective weight · local polygon" rows={localNodes.map((n,i)=>({id:n.id,label:valueLabel(n),share:shares![i].share}))}/>}
        {orderFeatures.map(v=><ImportanceSlider key={v.id} label={<><OrUidIcon uid={v.attributes.uid} inheritColor/>{valueLabel(v)}</>} value={weightFor(axis,v.id)} disabled={!softValues.some(f=>f.id===v.id)} onChange={w=>{if(!softValues.some(f=>f.id===v.id))return;setCommittedOrder(old=>Object.hasOwn(old,v.id)?old:{...Object.fromEntries(operands.map(f=>[f.id,weightFor(axis,f.id)])),...old});setWeight(w,v.id);}} onCommit={w=>setCommittedOrder(old=>({...old,[v.id]:w}))}/>)}
        {groups.map(uid=><div key={uid} className="rounded-md border p-3">{registry?<FunctionEditor title={`Union ${uid} importance aggregation`} definitions={aggregationDefinitions} node={unionNode(uid)} onChange={n=>setUnion(uid,n)}/>:<p role="status" className="text-xs text-muted-foreground">Loading union aggregation options…</p>}<p className="text-xs text-muted-foreground">Alternative importance values are aggregated once; the highest similarity wins.</p></div>)}
        {selected&&<PartitionBar title={selected.groups.some(g=>g.members.length>1)?"Effective weight · alternative shares":"Effective weight · features"} rows={selected.features.map(f=>({id:f.id,label:valueLabel(findAuthoringNode(draft,f.id)),share:f.local,effective:f.effective}))}/>}
        {selected?.groups.some(g=>g.members.length>1)&&<PartitionBar title="Effective weight · logical features" rows={selected.groups.map(g=>({id:g.members[0].id,label:g.members[0].unionId?`Union ${g.members[0].unionId}`:valueLabel(findAuthoringNode(draft,g.members[0].id)),share:g.local,effective:g.effective}))}/>}
        {shareError&&<p role="alert" className="text-xs text-destructive">{shareError}</p>}
      </></TabsContent>}
      <TabsContent value="specification" className="min-h-0 min-w-0 flex-1 overflow-y-auto space-y-3 px-1 pt-3 pb-4 [overflow-wrap:anywhere]">{(root||children)&&(registry?<FunctionEditor penaltyMatrix={root} title="Specification function" definitions={eligible.filter(d=>d.kind==="SpecificationFunction")} node={childNamed(axis,"specification")??defaultFunction(registry,"specification",MUI+"ExponentialSpecification")} onChange={n=>setChild("specification",n)}/>:<p role="status" className="text-xs text-muted-foreground">Loading specification options…</p>)}
        {!root&&<><div className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-2"><span/><Label className="justify-center text-center">Under-specification</Label><Label className="justify-center text-center">Over-specification</Label>{(["semantic","cardinality"] as const).map(kind=><div key={kind} className="contents"><Label className="self-center capitalize">{kind}</Label>{(["under","over"] as const).map(key=><Input key={key} aria-label={`${kind} ${key}`} type="number" min="0" step="any" value={childNamed(penalty,kind)?.attributes[key]??"0"} onChange={e=>setPenalty(kind,key,e.target.value)}/>)}</div>)}</div><Label className="block space-y-2">Adequacy threshold<Input type="number" min="0.001" max="1" step="any" value={penalty.attributes.threshold??"0.5"} onChange={e=>setChild("penalty",{...penalty,attributes:{threshold:e.target.value}})}/></Label></>}
      </TabsContent>
      <TabsContent value="aggregation" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden space-y-4 px-2 pt-3 pb-4 [overflow-wrap:anywhere]">{!mathReady&&childNamed(axis,"aggregation")?.attributes.type==="custom"&&childNamed(axis,"aggregation")?.children.some(child=>child.name==="latex"&&child.attributes.ref)&&<p role="status" className="text-xs text-muted-foreground">Loading aggregation formula dependencies…</p>}{root||children?(registry?<AggregationFunctionEditor definitions={aggregationDefinitions} node={childNamed(axis,"aggregation")??defaultFunction(registry,"aggregation",MUI+"WeightedRadialRMS")} onChange={n=>setChild("aggregation",n)} branchId={nodeId} selectedKey={trace?.selectedKey??""} onCompute={previewAggregation} variables={aggregationVariables} savedDefinitions={savedMathDefinitions} sessionAvailable={personalSessionAvailable} onSavePreference={(value,name,version,formulaNodeId)=>{setPersistCustomMath(value);setPersistMathName(name);setPersistMathVersion(version);setPersistMathNodeId(formulaNodeId);}}/>:<p role="status" className="text-xs text-muted-foreground">Loading aggregation options…</p>):<p className="text-sm text-muted-foreground">Containing polygon aggregation: {inherited&&registry?registry.get(inherited.iri,inherited.version).label:"Unavailable"}</p>}</TabsContent>
      {!root&&<TabsContent value="correspondence" className="min-h-0 min-w-0 flex-1 overflow-y-auto space-y-3 px-1 pt-3 pb-4 [overflow-wrap:anywhere]"><><div className="rounded-md border p-2"><div className="flex justify-between text-xs text-muted-foreground"><span>Prototype</span><span>Candidate</span></div><D3SankeyDiagram data={currentGraph} minWidth={440} onOpenResource={()=>{}} correspondence/>{graphReady?.error?<ErrorDetails prefix="Correspondence" error={graphReady.error}/>:!currentGraph.links.length&&<p className="py-2 text-xs text-muted-foreground">{graphReady?.graph?"No evaluated candidate pairs for this property.":"Awaiting completed correspondence."}</p>}<div className="flex flex-wrap gap-3 text-xs"><span><i className="mr-1 inline-block h-2 w-4 rounded bg-chart-2"/>Winner</span><span><i className="mr-1 inline-block h-2 w-4 rounded bg-muted-foreground/30"/>Other evaluated pairs</span></div></div><p className="text-xs text-muted-foreground">Same-property comparisons; independent winners, shared candidate values permitted. Interpolation is visual only.</p>
        <table className="w-full"><tbody><tr><td className="w-px whitespace-nowrap pr-3 py-1"><Label htmlFor={`${correspondenceId}-missing`}>Missing evidence</Label></td><td className="w-full py-1"><Select value={missing} onValueChange={iri=>{const p=(registry?.missing??[]).find(x=>x.iri===iri);if(p)setChild("missing",axisNode("missing",{iri:p.iri,version:p.version}));}}><SelectTrigger id={`${correspondenceId}-missing`} aria-label="Missing evidence" className="w-full"><SelectValue/></SelectTrigger><SelectContent>{(registry?.missing??[]).map(p=><SelectItem key={p.iri} value={p.iri}>{p.label}</SelectItem>)}</SelectContent></Select></td></tr>
        <tr><td className="w-px whitespace-nowrap pr-3 py-1"><Label htmlFor={`${correspondenceId}-ties`}>Ties</Label></td><td className="w-full py-1"><Select value={ties} onValueChange={policy=>setChild("ties",axisNode("ties",{policy}))}><SelectTrigger id={`${correspondenceId}-ties`} aria-label="Tie policy" className="w-full"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="first">First</SelectItem><SelectItem value="all">All</SelectItem></SelectContent></Select></td></tr></tbody></table></></TabsContent>}
    </Tabs>
    <div className="shrink-0 space-y-1 px-1 pt-2">
      <p className="text-xs text-muted-foreground"><span className="text-destructive" aria-hidden="true">*</span> Required parameter (defaults satisfy requiredness).</p>
      {validationError&&<p role="status" className="text-xs text-destructive">{validationError}</p>}
      {error&&<ErrorDetails prefix="Axis" error={error}/>}
    </div>
    <DialogFooter className="mx-0 mb-0 shrink-0 flex-wrap px-0 py-3"><Button variant="outline" onClick={reset}>Reset Axis defaults</Button><Button variant="outline" onClick={onCancel}>Cancel</Button><Button onClick={()=>void commit()} disabled={Boolean(validationError||shareError||!registry||!mathReady)}>Apply</Button></DialogFooter>
  </div>;
}
function ImportanceSlider({label,value,onChange,onCommit,disabled=false}:{label:ReactNode;value:number;onChange:(v:number)=>void;onCommit?:(v:number)=>void;disabled?:boolean}){
  return <div className="space-y-1"><Label>{label}</Label><div className="px-[min(5rem,18%)] pt-10 pb-2"><Slider disabled={disabled} min={1} max={10} step={1} value={[value]} thumbLabel={importanceDescription} onValueChange={v=>onChange(v[0])} onValueCommit={v=>onCommit?.(v[0])}/><div className="mt-2 flex justify-between" aria-hidden="true">{importanceScale.length&&Array.from({length:10},(_,i)=><span key={i} className="h-1 w-px bg-muted-foreground/50"/>)}</div></div></div>;
}
const palette=["var(--chart-1)","var(--chart-2)","var(--chart-3)","var(--chart-4)","var(--chart-5)"];
const percent=(n:number)=>`${(100*n).toFixed(1)}%`;
function PartitionBar({title,rows}:{title:string;rows:{id:string;label:string;share:number;effective?:number}[]}){
  return <section className="space-y-2 rounded-md border p-3 text-xs"><h3 className="font-medium">{title}</h3><div className="flex h-7 overflow-hidden rounded-md bg-muted" role="img" aria-label={rows.map(r=>`${r.label}: ${percent(r.share)}`).join(", ")}>{rows.map((r,i)=><div key={r.id} title={`${r.label}: ${percent(r.share)}`} className="flex items-center justify-center overflow-hidden text-white text-[10px] tabular-nums" style={{width:percent(r.share),background:palette[i%palette.length]}}>{r.share>=.12&&percent(r.share)}</div>)}</div>{rows.some(r=>r.effective!==undefined)&&<div className="grid grid-cols-[1fr_auto_auto] gap-3 text-muted-foreground"><span/><span>Property</span><span>Polygon</span></div>}{rows.map((r,i)=><div key={r.id} className="flex items-center gap-2"><span className="size-2.5 shrink-0 rounded-sm" style={{background:palette[i%palette.length]}}/><span className="min-w-0 flex-1 break-words">{r.label}</span><span className="tabular-nums">{percent(r.share)}</span>{r.effective!==undefined&&<span className="min-w-12 text-right tabular-nums">{percent(r.effective)}</span>}</div>)}</section>;
}
