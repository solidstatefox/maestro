"use client";
import { useEffect,useMemo,useRef,useState } from "react";
import { scaleLinear,scalePoint } from "d3-scale";
import { Info } from "lucide-react";
import { Tooltip,TooltipTrigger,TooltipContent } from "@/components/ui/tooltip";
import { Tabs,TabsList,TabsTrigger,TabsContent } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/base-scroll-area";
import { MaestroSelect } from "@/components/ui/maestro-select";
import { ErrorDetails } from "@/components/ui/error-details";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { compileFctAnalysisObservations,type SparqlJsonResults,type SparqlBindingTerm } from "@/lib/fct-sparql-translator";
import { FUNCTION_ANALYSIS_URI } from "@/lib/function-analysis-id";
import { toLabel } from "@/lib/uri-labels";
import type { FctQueryNode,FctQueryTree } from "@/lib/fct-query";
import type { WorkspaceController } from "@/canvas/utils/workspace-controller";

type Term=SparqlBindingTerm;
type Sample={item:Term;subject:Term;object:Term;value:Term;input?:Term};
const key=(term:Term)=>JSON.stringify([term.type,term.value,term.datatype??"",term["xml:lang"]??""]);
const number=(term:Term|undefined):number|null=>term&&term.type==="literal"&&term.value.trim()&&Number.isFinite(Number(term.value))?Number(term.value):null;
/** Mirror the Map Color-by / Personal facets selection scope. A facet
 * occurrence is identified by its own node ID, not by predicate IRI. */
const viewAxes=(tree:FctQueryTree):FctQueryNode[]=>{
  const find=(nodes:FctQueryNode[]):FctQueryNode[]|null=>{
    if(nodes.some(n=>n.name==="view"))return nodes;
    for(const n of nodes){const nested=find(n.children);if(nested)return nested;}
    return null;
  };
  return (find(tree.children)??[]).filter(n=>
    (n.name==="property"||n.name==="property-of") && !!n.attributes.iri && n.attributes.exclude!=="yes");
};
function functionCurve(expression:string,inputId:string):string|null {
  // The mathematical curve is only a visual underlay; actual SPARQL-evaluated
  // observations always determine the plotted result points and their identity.
  let math=expression.trim()
    .replace(new RegExp(`xsd:(?:double|decimal|integer|float)\\(\\?${inputId}\\)`,"gi"),"x")
    .replace(new RegExp(`\\?${inputId}\\b`,"g"),"x")
    .replace(/bif:pi\s*\(\s*\)/gi,"pi")
    .replace(/bif:(log10|sqrt|sin|cos|tan|asin|acos|atan|sinh|cosh|tanh|exp|power|log|floor|ceiling|round)\s*\(/gi,
      (_,fn:string)=>`${fn.toLowerCase()==="power"?"pow":fn.toLowerCase()==="ceiling"?"ceil":fn.toLowerCase()}(`)
    .replace(/\b(ABS|FLOOR|CEIL|ROUND)\s*\(/g,(_,fn:string)=>`${fn.toLowerCase()}(`);
  if(/\?|[<>!=&|;{}:]/.test(math))return null;
  const functions=[...math.matchAll(/([A-Za-z][A-Za-z0-9]*)\s*\(/g)].map(m=>m[1].toLowerCase());
  if(functions.some(fn=>!["sqrt","sin","cos","tan","asin","acos","atan","sinh","cosh","tanh","log10","log","abs","exp","pow","floor","ceil","round"].includes(fn)))return null;
  // `pi` is the only non-x variable. No user-controlled JavaScript execution.
  if(!/^[0-9a-zA-Z.\s+*/()^,-]+$/.test(math))return null;
  if([...math.matchAll(/\b([A-Za-z][A-Za-z0-9]*)\b/g)].some(m=>!["x","pi","e",...functions].includes(m[1].toLowerCase()) && !/^[eE]$/.test(m[1])))return null;
  return math;
}
const PLOT={width:800,height:420,left:82,right:26,top:32,bottom:60};
function uniqueTerms(samples:Sample[],pick:(item:Sample)=>Term){
  return [...new Map(samples.map(s=>[key(pick(s)),pick(s)])).values()];
}
function labels(term:Term){return term.value.length>70?`${term.value.slice(0,67)}…`:term.value;}
type PlotLayout={key:string;left:number;top:number;x:(value:number)=>number;y:(value:number)=>number};
const expandDomain=(values:number[])=>{if(!values.length)return [0,1];const lo=Math.min(...values),hi=Math.max(...values);return lo===hi?[lo-1,hi+1]:[lo,hi];};
function GraphCurve({curve,domainKey,xLabel,yLabel,onLayout}:{curve:string;domainKey:string;xLabel:string;yLabel:string;onLayout:(layout:PlotLayout|null)=>void}) {
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const element=host.current;
    if(!element)return;
    let cancelled=false;
    const [xDomain,yDomain]=JSON.parse(domainKey) as [number[],number[]];
    void import("function-plot").then(module=>{
      if(cancelled)return;
      element.replaceChildren();
      const chart=(module.default ?? module)({target:element,width:PLOT.width-40,height:PLOT.height-40,disableZoom:true,
        xAxis:{domain:xDomain},yAxis:{domain:yDomain},grid:true,
        data:[{fn:curve,color:"#9ca3af",graphType:"polyline"}]});
      const {xScale,yScale,margin}=chart.meta;
      if(!xScale||!yScale||!margin)throw new Error("Missing function-plot scales");
      // The curve and overlay use the very same plot scales and canvas origin.
      // The explicit viewBox also makes both layers resize identically.
      element.querySelector("svg")?.setAttribute("viewBox",`0 0 ${PLOT.width-40} ${PLOT.height-40}`);
      onLayout({key:JSON.stringify([curve,domainKey,xLabel,yLabel]),left:40+(margin.left??0),top:margin.top??0,x:xScale,y:yScale});
    }).catch(()=>{if(!cancelled){element.replaceChildren();onLayout(null);}});
    return ()=>{cancelled=true;element.replaceChildren();};
  },[curve,domainKey,xLabel,yLabel,onLayout]);
  return <div ref={host} className="pointer-events-none absolute left-[5%] right-0 top-0 bottom-[9.5238095%] overflow-hidden [&_svg]:h-full [&_svg]:w-full" aria-label={`Mathematical curve ${curve}`}/>;
}
const isDerived=(n:FctQueryNode)=>["inline","function","sparql-block"].includes(n.attributes.derive??"");
const facetLabel=(n:FctQueryNode|undefined,fallback:string)=>n?.attributes.label||(n?toLabel(n.attributes.iri||n.id):fallback);
function findNode(nodes:FctQueryNode[],predicate:(n:FctQueryNode)=>boolean):FctQueryNode|undefined{
  for(const n of nodes){if(predicate(n))return n;const child=findNode(n.children,predicate);if(child)return child;}
}
export function AnalyzeFunctionAnalysis({workspace}:{workspace:WorkspaceController}) {
  const allAxes=useMemo(()=>viewAxes(workspace.queryTree),[workspace.queryXml,workspace.queryTree]);
  const [selected,setSelected]=useState(""),[mode,setMode]=useState<"scatter"|"function">("scatter");
  const [heatmap,setHeatmap]=useState(true),[radius,setRadius]=useState(true);
  const axes=mode==="function"?allAxes.filter(isDerived):allAxes;
  const node=axes.find(a=>a.id===selected)??axes[0];
  const [plotLayout,setPlotLayout]=useState<PlotLayout|null>(null);
  const [state,setState]=useState<{id:string;rows:Sample[];error:string;incomplete:boolean}|null>(null);
  const page=workspace.visibleResultsPage.filter(r=>r.termType!=="bnode");
  const pageKey=JSON.stringify([workspace.queryXml,workspace.resultsUiPage,page.map(i=>[i.uri,i.termType,i.datatype,i.lang])]);
  const requestKey=JSON.stringify([workspace.foregroundGeneration,pageKey,node?.id]);
  useEffect(()=>{
    if(!node||!page.length||!workspace.foregroundCapabilities.analysis)return;
    const pageTerms:Term[]=page.slice(0,100).map(item=>({type:item.termType==="literal"?"literal":"uri",value:item.uri,
      ...(item.datatype?{datatype:item.datatype}:{}),...(item.lang?{"xml:lang":item.lang}:{})}));
    const controller=new AbortController();
    setState(null);
    void workspace.foregroundCoordinator.execute({tab:"analyze",ribbon:FUNCTION_ANALYSIS_URI},async signal=>{
      const query=compileFctAnalysisObservations(workspace.queryXml,node.id,pageTerms);
      const response=await maestroQueryFetch("/proxy/api/sparql",{method:"POST",signal,cache:"no-store",
        headers:{"Content-Type":"application/json","x-maestro-view-tab":"analyze","x-maestro-view-ribbon":FUNCTION_ANALYSIS_URI,
          "X-Maestro-Query-Label":"Analysis:Function-observations",
          ...proxyDebugHeaders("function-analysis-observations","AnalyzeFunctionAnalysis")},
        body:JSON.stringify({addr:workspace.queryTree.attributes.addr,query})});
      const raw=await response.text();signal.throwIfAborted();
      if(!response.ok)throw new Error(`Observation SPARQL HTTP ${response.status}: ${raw.slice(0,2000)}`);
      const data=JSON.parse(raw) as SparqlJsonResults & {error?:string;incomplete?:boolean};
      if(data.error||!data.results?.bindings)throw new Error(data.error||"Missing observation bindings.");
      const rows:Sample[]=data.results.bindings.flatMap(row=>
        row.obsItem&&row.obsSubject&&row.obsObject&&row.obsValue
          ? [{item:row.obsItem,subject:row.obsSubject,object:row.obsObject,value:row.obsValue,
            ...(row.obsInput?{input:row.obsInput}:{})}] : []);
      signal.throwIfAborted();
      setState({id:requestKey,rows:rows.slice(0,2500),error:"",incomplete:!!data.incomplete||response.headers.get("X-Maestro-Incomplete")==="true"||rows.length>2500||page.length>100});
    },controller.signal,workspace.foregroundGeneration).catch(error=>{
      if(!controller.signal.aborted&&!(error instanceof DOMException&&error.name==="AbortError"))
        setState({id:requestKey,rows:[],error:error instanceof Error?error.message:String(error),incomplete:false});
    });
    return ()=>controller.abort();
  },[requestKey,workspace.foregroundCoordinator,workspace.foregroundGeneration,workspace.foregroundCapabilities.analysis]);
  const current=state?.id===requestKey?state:null;
  const rows=current?.rows??[];
  const byValue=useMemo(()=>{
    const map=new Map<string,Map<string,Term>>();
    for(const sample of rows){const term=key(sample.value),members=map.get(term)??new Map();members.set(key(sample.item),sample.item);map.set(term,members);}
    return map;
  },[rows]);
  const sorted=useMemo(()=>[...new Map(rows.map(row=>[JSON.stringify([key(row.subject),key(row.object),key(row.value),key(row.input??row.value)]),row])).values()],[rows]);
  const maxCount=Math.max(1,...Array.from(byValue.values()).map(group=>group.size));
  const density=(sample:Sample)=>byValue.get(key(sample.value))?.size??1;
  const r=(count:number)=>radius?5+Math.sqrt(count/maxCount)*12:9;
  const paint=(count:number)=>{if(!heatmap)return "#2588c7";const t=Math.sqrt(count/maxCount);return `rgb(${Math.round(220-195*t)},${Math.round(235-153*t)},${Math.round(249-100*t)})`;};
  const optionName=(n:FctQueryNode)=>`${n.attributes.label||toLabel(n.attributes.iri||n.id,"Property")}${n.name==="property-of"?" of":""} · ?${n.id}${mode==="scatter"&&isDerived(n)?" ƒ":""}`;
  const tooltip=(sample:Sample)=>{
    const members=[...(byValue.get(key(sample.value))?.values()??[])];
    const visible=members.slice(0,12);
    const resultLabels=new Map(workspace.visibleResultsPage.map(i=>[i.uri,i.title||i.uri]));
    return <div className="max-w-[360px] space-y-1 text-xs"><div className="font-semibold">{optionName(node!)}: {labels(sample.value)}</div>
      <div>Frequency: {members.length} distinct Results items on this page</div>
      {sample.value.datatype&&<div>Datatype: {sample.value.datatype}</div>}
      {sample.value["xml:lang"]&&<div>Language: {sample.value["xml:lang"]}</div>}
      {sample.input&&<div>Source: {labels(sample.input)}</div>}
      <div className="border-t border-current/20 pt-1">Matching Results items:</div>
      {visible.map(item=><button key={key(item)} type="button" className="block max-w-full truncate text-left underline" onClick={()=>workspace.setSelectedUri(item.value)}>{resultLabels.get(item.value)||labels(item)}</button>)}
      {members.length>visible.length&&<div>+{members.length-visible.length} more matches on this page</div>}
      {current?.incomplete&&<div>Partial observations — counts may be incomplete</div>}
    </div>;
  };
  const functionNode=["inline","function","sparql-block"].includes(node?.attributes.derive??"");
  const availableInput=rows.filter(s=>number(s.input)!==null&&number(s.value)!==null);
  const inputVariable=(node?.attributes.expression||"").match(/\?([a-z][a-z0-9]*)/g)?.map(v=>v.slice(1)).filter((v,i,a)=>a.indexOf(v)===i)||[];
  const canGraph=Boolean(functionNode&&inputVariable.length===1&&availableInput.length);
  const samples=mode==="function"?sorted.filter(s=>number(s.input)!==null&&number(s.value)!==null):sorted;
  const xs=mode==="function"?samples.map(s=>s.input!).filter(Boolean):samples.map(s=>s.subject);
  const ys=mode==="function"?samples.map(s=>s.value):samples.map(s=>s.object);
  const numericY=ys.length>0&&ys.every(term=>number(term)!==null);
  const numericX=mode==="function"&&xs.length>0&&xs.every(term=>number(term)!==null);
  const xRange=[PLOT.left,PLOT.width-PLOT.right] as const,yRange=[PLOT.height-PLOT.bottom,PLOT.top] as const;
  const xNumeric=xs.map(term=>number(term)??0),yNumeric=ys.map(term=>number(term)??0);
  const span=expandDomain;
  const source=findNode(workspace.queryTree.children,n=>n.attributes.rid===node?.attributes.pid && !!node?.attributes.pid);
  const focus=findNode(workspace.queryTree.children,n=>n.children.some(c=>c.name==="view"));
  const inputNode=findNode(workspace.queryTree.children,n=>n.id===inputVariable[0]);
  const xLabel=mode==="function"?facetLabel(inputNode??source,"Original value"):facetLabel(focus,"Results");
  const yLabel=facetLabel(node,mode==="function"?"Derived value":"Object");
  const curve=mode==="function"&&canGraph?functionCurve(node!.attributes.expression,inputVariable[0]):null;
  const domainKey=JSON.stringify([span(xNumeric),span(yNumeric)]);
  const layout=curve&&plotLayout?.key===JSON.stringify([curve,domainKey,xLabel,yLabel])?plotLayout:null;
  const xScale=numericX?scaleLinear().domain(span(xNumeric)).range(xRange):scalePoint<string>().domain(uniqueTerms(samples,s=>mode==="function"?s.input!:s.subject).map(key)).range(xRange);
  const yScale=numericY?scaleLinear().domain(span(yNumeric)).range(yRange):scalePoint<string>().domain(uniqueTerms(samples,s=>mode==="function"?s.value:s.object).map(key)).range(yRange);
  const positions=samples.map(sample=>({sample,
    x:layout?layout.left+layout.x(number(sample.input)??0):numericX?(xScale as (v:number)=>number)(number(mode==="function"?sample.input:sample.subject)??0):(xScale as (v:string)=>number|undefined)(key(mode==="function"?sample.input!:sample.subject))??PLOT.left,
    y:layout?layout.top+layout.y(number(sample.value)??0):numericY?(yScale as (v:number)=>number)(number(mode==="function"?sample.value:sample.object)??0):(yScale as (v:string)=>number|undefined)(key(mode==="function"?sample.value:sample.object))??PLOT.height-PLOT.bottom}));
  return <section className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4" aria-label="Scatterplot and Function Analysis">
    <nav className="flex flex-wrap items-end gap-3 border-b pb-3" aria-label="Function Analysis controls">
      <label className="flex min-w-56 flex-col gap-1 text-xs">Property or role
        <MaestroSelect value={node?.id??""} onChange={e=>setSelected(e.target.value)} aria-label="Selected property or role" className="max-w-md">
          {axes.map(axis=><option key={axis.id} value={axis.id}>{optionName(axis)}</option>)}
        </MaestroSelect></label>
      <div className="inline-flex rounded border" role="group" aria-label="Analysis chart mode">
        {(["scatter","function"] as const).map(value=><button type="button" key={value} aria-pressed={mode===value} onClick={()=>setMode(value)}
          className={`px-3 py-2 text-xs ${mode===value?"bg-accent font-semibold":""}`}>{value==="scatter"?"Scatterplot":"Function graph"}</button>)}
      </div>
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs"><input type="checkbox" checked={heatmap} onChange={e=>setHeatmap(e.target.checked)}/>Heatmap</label>
      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs"><input type="checkbox" checked={radius} onChange={e=>setRadius(e.target.checked)}/>Dot radius</label>
    </nav>
    {!node&&<p className="text-sm text-muted-foreground">{mode==="function"?"No derived facets in this view.":"No in-scope Property or Role can be plotted in this view."}</p>}
    {node&&!page.length&&<p className="text-sm text-muted-foreground">The current FCT Results page is empty.</p>}
    {node&&page.length&&!current&&<p role="status" className="text-sm text-muted-foreground">Loading FCT-scoped observations…</p>}
    {current?.error&&<ErrorDetails prefix="Function Analysis observations" error={current.error}/>}
    {current?.incomplete&&<p role="status" className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"><Info className="size-4"/>Partial Virtuoso response or sampled observations. Markers and frequency counts describe only returned rows.</p>}
    {current&&!current.error&&mode==="function"&&!canGraph&&<p className="text-sm text-muted-foreground">A one-dimensional numeric function plot is unavailable for this facet. Its actual observations are in the Observed values tab.</p>}
    {canGraph&&mode==="function"&&!curve&&<p className="text-xs text-muted-foreground">The expression is not supported by the mathematical curve renderer; markers show the returned numeric observations.</p>}
    <Tabs defaultValue="plot" className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <TabsList className="w-fit shrink-0"><TabsTrigger value="plot">Plot</TabsTrigger><TabsTrigger value="observations">Observed values</TabsTrigger></TabsList>
      <TabsContent value="plot" className="min-h-0 min-w-0 flex-1 overflow-auto">
    {current&&!current.error&&rows.length>0&&(mode==="scatter"||canGraph)&&<div className="relative w-full max-w-5xl aspect-[800/420] rounded ring-1 ring-border bg-background" aria-label={`${mode==="scatter"?"Subject object scatterplot":"Observed function values"} for ${node?.attributes.label||node?.attributes.iri}`}>
      {curve&&<GraphCurve curve={curve} domainKey={domainKey} xLabel={xLabel} yLabel={yLabel} onLayout={setPlotLayout}/>}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${PLOT.width} ${PLOT.height}`} aria-hidden="true">
        {!layout&&[0,.25,.5,.75,1].map(t=><line key={t} x1={PLOT.left} x2={PLOT.width-PLOT.right} y1={PLOT.top+t*(PLOT.height-PLOT.top-PLOT.bottom)} y2={PLOT.top+t*(PLOT.height-PLOT.top-PLOT.bottom)} stroke="currentColor" strokeOpacity=".09"/>)}
        {!layout&&<path d={`M${PLOT.left} ${PLOT.top}V${PLOT.height-PLOT.bottom}H${PLOT.width-PLOT.right}`} fill="none" stroke="currentColor" strokeOpacity=".45"/>}
        {positions.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={r(density(p.sample))} fill={paint(density(p.sample))} fillOpacity=".92" stroke="currentColor" strokeOpacity=".2"/>)}
        {<text x={layout?(PLOT.width+40)/2:PLOT.width/2} y={PLOT.height-15} textAnchor="middle" fontSize="14" fill="currentColor">{xLabel}</text>}
        {<text transform={`translate(20 ${layout?(PLOT.height-40)/2:PLOT.height/2}) rotate(-90)`} textAnchor="middle" fontSize="14" fill="currentColor">{yLabel}</text>}
      </svg>
      {positions.map((p,i)=><Tooltip key={i} disableHoverablePopup={false}>
        <TooltipTrigger render={<button type="button" aria-label={`Sample value ${labels(p.sample.value)}, frequency ${density(p.sample)}`}
          style={{position:"absolute",left:`${100*p.x/PLOT.width}%`,top:`${100*p.y/PLOT.height}%`,width:Math.max(22,r(density(p.sample))*2),height:Math.max(22,r(density(p.sample))*2),transform:"translate(-50%, -50%)"}}
          className="cursor-pointer rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"/>}/>
        <TooltipContent positionerClassName="z-[100]" className="max-w-md p-3">{tooltip(p.sample)}</TooltipContent>
      </Tooltip>)}
    </div>}
      </TabsContent>
      <TabsContent value="observations" className="min-h-0 min-w-0 flex-1 overflow-hidden">
    {current&&!current.error&&<ScrollArea className="h-full w-full rounded-md border">
      <table className="w-full min-w-[480px] border-collapse text-xs"><thead><tr className="text-left text-muted-foreground"><th className="border p-2">Result</th><th className="border p-2">Subject</th><th className="border p-2">Object</th><th className="border p-2">Function input</th><th className="border p-2">Facet value</th><th className="border p-2">Frequency</th></tr></thead>
        <tbody>{sorted.map((s,i)=><tr key={i}><td className="max-w-40 truncate border p-2">{workspace.visibleResultsPage.find(item=>item.uri===s.item.value)?.title||labels(s.item)}</td><td className="max-w-40 truncate border p-2">{labels(s.subject)}</td><td className="max-w-40 truncate border p-2">{labels(s.object)}</td><td className="border p-2">{s.input?labels(s.input):"—"}</td><td className="border p-2">{labels(s.value)}</td><td className="border p-2">{density(s)}</td></tr>)}</tbody>
      </table>
    </ScrollArea>}
      </TabsContent>
    </Tabs>
  </section>;
}
