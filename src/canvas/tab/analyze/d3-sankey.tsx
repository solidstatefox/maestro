"use client";

import { useEffect, useId, useMemo, useRef, useState, type PointerEvent } from "react";
import { sankey, sankeyCenter, sankeyJustify, sankeyLeft, sankeyLinkHorizontal, sankeyRight } from "d3-sankey";
import { Minus, Plus, RotateCcw } from "lucide-react";
import type { SankeyCoverageGraph, SankeyCoverageNode } from "@/lib/sankey-coverage";
import { traceSankeyStreams } from "@/lib/sankey-stream-focus";
import { ErrorDetails } from "@/components/ui/error-details";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/** Only rendering and experimentation live here: RDF/FCT projection, coverage
 * denominators, paging, navigation and provider approval are shared with the
 * original Recharts Analysis provider. No mutable RDF or FCT query state. */
const palettes: Record<string,Record<SankeyCoverageNode["kind"], string>> = {
  "Tableau": {scope:"#64748b", resource:"#2563eb",predicate:"#0d9488",value:"#a78bfa"},
  "Vivid": {scope:"#df1e36",resource:"#e69b17",predicate:"#16a34a",value:"#7c3aed"},
  "Pastel": {scope:"#94a3b8",resource:"#93c5fd",predicate:"#99f6e4",value:"#ddd6fe"},
  "Monochrome": {scope:"#475569",resource:"#64748b",predicate:"#94a3b8",value:"#cbd5e1"},
};
type Align = "left" | "right" | "center" | "justify";
type LinkColor = "source" | "target" | "source-target" | "stage" | "neutral";
type NodeSort = "auto" | "label" | "value";
type Node = { id: string; name: string; kind: SankeyCoverageNode["kind"]; uri?: string; tooltip?: string;
  x0: number; x1: number; y0: number; y1: number; value?: number; index?: number };
type Link = { source: Node; target: Node; value: number; width: number; y0: number; y1: number; index?: number; winner?:boolean; similarity?:number|null; state?:string };
const aligners = {left:sankeyLeft,right:sankeyRight,center:sankeyCenter,justify:sankeyJustify};
const clamp = (n:number,min:number,max:number) => Math.min(max,Math.max(min,n));
const format = (n:number) => `${n.toLocaleString(undefined,{maximumFractionDigits:2})} percentage points`;

type SankeyOption = { value: string; label: string };

/** Cosmetic-only shadcn replacements for the original native form controls. */
function SankeySelect({ label, value, options, onChange }: {
  label: string; value: string; options: readonly SankeyOption[]; onChange: (value: string) => void;
}) {
  const id = useId();
  return <div className="flex flex-col gap-1 text-xs text-muted-foreground">
    <Label htmlFor={id} className="text-xs text-muted-foreground">{label}</Label>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="h-7 w-auto min-w-0 rounded-md px-2 py-1 text-xs" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>{options.map(option =>
        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
      )}</SelectContent>
    </Select>
  </div>;
}

function SankeySlider({ label, min, max, step, value, onChange }: {
  label: string; min: number; max: number; step: number; value: number; onChange: (value: number) => void;
}) {
  const id = useId();
  return <div className="flex flex-col gap-1 text-xs text-muted-foreground">
    <Label id={id} className="text-xs text-muted-foreground">{label}</Label>
    <Slider className="w-32" min={min} max={max} step={step} value={[value]}
      aria-labelledby={id} onValueChange={values => {
        if (typeof values[0] === "number") onChange(values[0]);
      }} />
  </div>;
}

function SankeyCheckbox({ label, checked, onChange, compact = false }: {
  label: string; checked: boolean; onChange: (checked: boolean) => void; compact?: boolean;
}) {
  const id = useId();
  return <div className={`flex items-center ${compact ? "gap-1 text-xs" : "gap-2 text-xs text-muted-foreground"}`}>
    <Checkbox id={id} checked={checked} onCheckedChange={value => onChange(value === true)} />
    <Label htmlFor={id} className="cursor-pointer text-xs font-normal">{label}</Label>
  </div>;
}

export function D3SankeyDiagram({data,minWidth,onOpenResource,correspondence=false}:{data:SankeyCoverageGraph;minWidth:number;onOpenResource:(uri:string)=>void;correspondence?:boolean}) {
  const gradientPrefix = useId().replace(/[^a-zA-Z0-9_-]/g,"-");
  const [align,setAlign] = useState<Align>("justify");
  const [linkColor,setLinkColor] = useState<LinkColor>("source-target");
  const [nodeSort,setNodeSort] = useState<NodeSort>("auto");
  const [nodeWidth,setNodeWidth] = useState(16);
  const [nodePadding,setNodePadding] = useState(12);
  const [iterations,setIterations] = useState(32);
  const [linkOpacity,setLinkOpacity] = useState(0.55);
  const [nodeOpacity,setNodeOpacity] = useState(0.88);
  const [showLabels,setShowLabels] = useState(true);
  const [paletteName,setPaletteName] = useState("Tableau");
  const [multicolorColumns,setMulticolorColumns] = useState(false);
  const [selectedNode,setSelectedNode] = useState<string|null>(null);
  useEffect(()=>setSelectedNode(null),[data]);
  const [nodeStrokeWidth,setNodeStrokeWidth] = useState(0.5);
  const [labelPadding,setLabelPadding] = useState(6);
  const [blendMode,setBlendMode] = useState<"normal"|"multiply"|"screen">("normal");
  const [canvasHeight,setCanvasHeight] = useState(0);
  const [widthMultiplier,setWidthMultiplier] = useState(100);
  const palette=palettes[paletteName];
  const [zoom,setZoom] = useState(1);
  const [offset,setOffset] = useState({x:0,y:0});
  const dragging = useRef<{x:number;y:number;offsetX:number;offsetY:number}|null>(null);
  const width = correspondence?Math.max(440,minWidth):Math.round(Math.max(960,minWidth)*widthMultiplier/100);
  const height = correspondence?Math.max(220,Math.min(650,data.nodes.length*30+45)):canvasHeight || Math.max(560,Math.min(980,data.nodes.length*17+250));
  const graph = useMemo(()=> {
    const validLinks=data.links.filter(l=>Number.isInteger(l.source)&&Number.isInteger(l.target)&&l.source>=0&&l.target>=0&&
      l.source<data.nodes.length&&l.target<data.nodes.length&&Number.isFinite(l.value)&&l.value>0);
    try {
      const nodes=data.nodes.map((n,index)=>({...n,id:String(index)}));
      if(correspondence&&!validLinks.length){const n=nodes.length;return {nodes:nodes.map((node,i)=>({...node,x0:140,x1:140+nodeWidth,y0:20+(height-40)*i/Math.max(1,n),y1:20+(height-40)*i/Math.max(1,n)+12,value:0})),links:[] as Link[],error:""};}
      const links=validLinks.map(l=>({source:String(l.source),target:String(l.target),value:l.value,winner:l.winner,similarity:l.similarity,state:l.state}));
      const builder=sankey<Node,Link>()
        .nodeId(n=>n.id).nodeAlign(aligners[align]).nodeWidth(nodeWidth).nodePadding(nodePadding)
        .iterations(iterations).extent([[correspondence?140:18,20],[width-(correspondence?140:200),height-20]]);
      if(nodeSort!=="auto") builder.nodeSort(nodeSort==="label"
        ? (a,b)=>a.name.localeCompare(b.name)
        : (a,b)=>(b.value??0)-(a.value??0));
      const connected=new Set(validLinks.flatMap(l=>[l.source,l.target]));
      const isolated=correspondence?nodes.filter((_,i)=>!connected.has(i)):[];
      const connectedNodes=correspondence?nodes.filter((_,i)=>connected.has(i)):nodes;
      if(isolated.length)builder.extent([[140,20],[width-140,Math.max(40,height-20-isolated.length*18)]]);
      const result=builder({nodes:connectedNodes,links} as never);
      const extra=isolated.map((node,i)=>({...node,x0:140,x1:140+nodeWidth,y0:height-20-(isolated.length-i)*18,y1:height-20-(isolated.length-i)*18+12,value:0}));
      return {nodes:[...result.nodes as Node[],...extra],links:result.links as Link[],error:""};
    } catch (cause) {
      // D3 Sankey requires an acyclic projection. A failed layout must never
      // fabricate links or replace the original working Recharts provider.
      return {nodes:[] as Node[],links:[] as Link[],error:cause instanceof Error?cause.message:"Layout unavailable"};
    }
  },[data,align,nodeSort,nodeWidth,nodePadding,iterations,width,height,correspondence]);
  // A stage uses one color by default. In multicolor mode each row in the
  // same column receives a distinct hue, without changing the graph weights.
  const nodeColors=useMemo(()=>{
    const colors=new Map<string,string>();
    if(!multicolorColumns){for(const node of graph.nodes)colors.set(node.id,palette[node.kind]);return colors;}
    const columns=new Map<number,Node[]>();
    for(const node of graph.nodes){const key=Math.round(node.x0);
      const column=columns.get(key)??[];column.push(node);columns.set(key,column);}
    for(const [column,rows] of columns){
      rows.sort((a,b)=>a.y0-b.y0 || a.id.localeCompare(b.id));
      rows.forEach((node,index)=>{
        const hue=((index*137.508 + column*0.63 + (paletteName==="Vivid"?30:paletteName==="Pastel"?180:0))%360+360)%360;
        const light=paletteName==="Pastel"?73:paletteName==="Monochrome"?48:56;
        const saturation=paletteName==="Monochrome"?12:paletteName==="Pastel"?64:70;
        colors.set(node.id,`hsl(${hue.toFixed(2)} ${saturation}% ${light}%)`);
      });
    }
    return colors;
  },[graph.nodes,multicolorColumns,palette,paletteName]);
  const nodeColor=(node:Node)=>nodeColors.get(node.id)??palette[node.kind];
  const streamFocus=useMemo(()=>selectedNode!==null
    ?traceSankeyStreams(graph.links.map(link=>({source:link.source.id,target:link.target.id})),selectedNode)
    :null,[graph.links,selectedNode]);
  const path = sankeyLinkHorizontal<Node,Link>();
  const gradientId = (index:number) => `${gradientPrefix}-ribbon-${index}`;
  const edgeStroke=(l:Link,i:number) => correspondence?(l.winner?"var(--chart-2, #0d9488)":"var(--muted-foreground)"):linkColor==="source-target"?`url(#${gradientId(i)})`
    :linkColor==="source"?nodeColor(l.source)
    :linkColor==="target" || linkColor==="stage"?nodeColor(l.target)
    :"var(--muted-foreground)";
  const reset=()=>{setZoom(1);setOffset({x:0,y:0});};
  const pointerDown=(event:PointerEvent<SVGSVGElement>)=>{
    if(event.button!==0 || (event.target as Element).closest('[data-d3-sankey-node]')) return;
    dragging.current={x:event.clientX,y:event.clientY,offsetX:offset.x,offsetY:offset.y};
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove=(event:PointerEvent<SVGSVGElement>)=>{
    if(!dragging.current)return;
    const start=dragging.current;
    setOffset({x:start.offsetX+(event.clientX-start.x),y:start.offsetY+(event.clientY-start.y)});
  };
  return <div className="flex w-full min-w-0 flex-col gap-3" data-d3-sankey-renderer="true">
    {!correspondence&&<div role="group" aria-label="D3 Sankey layout controls" className="flex w-full flex-wrap items-end gap-3 rounded-md border bg-muted/20 px-3 py-2">
      <SankeySelect label="Node alignment" value={align} onChange={value=>setAlign(value as Align)}
        options={[{value:"justify",label:"Justify"},{value:"left",label:"Left"},{value:"right",label:"Right"},{value:"center",label:"Center"}]}/>
      <SankeySelect label="Link color" value={linkColor} onChange={value=>setLinkColor(value as LinkColor)}
        options={[{value:"source-target",label:"Source → target gradient"},{value:"source",label:"Source"},{value:"target",label:"Target"},{value:"stage",label:"Stage"},{value:"neutral",label:"Neutral"}]}/>
      <SankeyCheckbox label="Multicolor columns" checked={multicolorColumns} onChange={setMulticolorColumns}/>
      {selectedNode!==null && <Button type="button" variant="outline" size="xs"
        onClick={()=>setSelectedNode(null)}>Show all streams</Button>}
      <SankeySelect label="Colors by node stage" value={paletteName} onChange={setPaletteName}
        options={Object.keys(palettes).map(name=>({value:name,label:name}))}/>
      <SankeySelect label="Node order" value={nodeSort} onChange={value=>setNodeSort(value as NodeSort)}
        options={[{value:"auto",label:"Automatic"},{value:"label",label:"Alphabetical"},{value:"value",label:"Value"}]}/>
      <SankeySlider label={`Node width: ${nodeWidth}px`} min={4} max={40} step={2} value={nodeWidth} onChange={setNodeWidth}/>
      <SankeySlider label={`Node padding: ${nodePadding}px`} min={0} max={40} step={2} value={nodePadding} onChange={setNodePadding}/>
      <SankeySlider label={`Label padding: ${labelPadding}px`} min={0} max={24} step={2} value={labelPadding} onChange={setLabelPadding}/>
      <SankeySlider label={`Node border: ${nodeStrokeWidth}px`} min={0} max={3} step={0.5} value={nodeStrokeWidth} onChange={setNodeStrokeWidth}/>
      <SankeySlider label={`Iterations: ${iterations}`} min={0} max={64} step={4} value={iterations} onChange={setIterations}/>
      <SankeySlider label={`Ribbons: ${Math.round(linkOpacity*100)}%`} min={0.1} max={1} step={0.05} value={linkOpacity} onChange={setLinkOpacity}/>
      <SankeySlider label={`Nodes: ${Math.round(nodeOpacity*100)}%`} min={0.2} max={1} step={0.05} value={nodeOpacity} onChange={setNodeOpacity}/>
      <SankeySelect label="Ribbon blend mode" value={blendMode} onChange={value=>setBlendMode(value as typeof blendMode)}
        options={[{value:"normal",label:"Normal"},{value:"multiply",label:"Multiply"},{value:"screen",label:"Screen"}]}/>
      <SankeySlider label={`Chart width: ${widthMultiplier}%`} min={100} max={200} step={10} value={widthMultiplier} onChange={setWidthMultiplier}/>
      <SankeySelect label="Chart height" value={String(canvasHeight)} onChange={value=>setCanvasHeight(Number(value))}
        options={[{value:"0",label:"Automatic"},{value:"560",label:"560px"},{value:"760",label:"760px"},{value:"960",label:"960px"},{value:"1200",label:"1200px"}]}/>
      <SankeyCheckbox label="Labels" checked={showLabels} onChange={setShowLabels} compact/>
      <div className="flex items-center gap-1" role="group" aria-label="D3 Sankey zoom controls">
        <Button type="button" variant="outline" size="icon-xs" aria-label="Zoom out" onClick={()=>setZoom(v=>clamp(v/1.25,0.3,4))}><Minus className="size-4"/></Button>
        <span className="min-w-12 text-center text-xs tabular-nums">{Math.round(zoom*100)}%</span>
        <Button type="button" variant="outline" size="icon-xs" aria-label="Zoom in" onClick={()=>setZoom(v=>clamp(v*1.25,0.3,4))}><Plus className="size-4"/></Button>
        <Button type="button" variant="outline" size="icon-xs" aria-label="Reset zoom and pan" onClick={reset}><RotateCcw className="size-4"/></Button>
      </div>
    </div>
    }
    {graph.error ? <ErrorDetails prefix="D3 Sankey layout" error={`${graph.error}. You can use the original Sankey Analysis provider.`} />
    : <div className="w-full overflow-auto rounded-md border bg-card" role="img" aria-label={correspondence?"Feature correspondence":"Interactive D3 Sankey of FCT resource coverage and descendant relationships"}>
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} style={{minWidth:correspondence?undefined:width}} className="touch-pan-y" onPointerDown={pointerDown} onPointerMove={pointerMove}
        onPointerUp={()=>{dragging.current=null;}} onPointerCancel={()=>{dragging.current=null;}}>
        <defs>{linkColor==="source-target" && graph.links.map((link,i)=><linearGradient key={gradientId(i)} id={gradientId(i)} gradientUnits="userSpaceOnUse" x1={link.source.x1} x2={link.target.x0} y1={link.y0} y2={link.y1}>
          <stop offset="0%" stopColor={nodeColor(link.source)}/><stop offset="100%" stopColor={nodeColor(link.target)}/>
        </linearGradient>)}</defs>
        <g transform={`translate(${offset.x},${offset.y}) scale(${zoom})`}>
          <g fill="none" style={{mixBlendMode:blendMode}}>{graph.links.map((link,i)=><path key={`link-${i}`} d={path(link)??""} stroke={edgeStroke(link,i)} strokeWidth={Math.max(1,link.width)} strokeOpacity={streamFocus && !streamFocus.links.has(i) ? Math.min(0.04,linkOpacity*0.08) : correspondence?(link.winner ? .8 : .18):linkOpacity}>
            <title>{`${link.source.name} → ${link.target.name}: ${correspondence?(link.similarity==null?link.state??"Unscored":`${(100*link.similarity).toFixed(2)}% similarity${link.winner?" · Winner":""}`):format(link.value)}`}</title>
          </path>)}</g>
          <g>{graph.nodes.map(node=><g key={node.id} data-d3-sankey-node="true"
            tabIndex={0}
            role="button"
            aria-pressed={selectedNode===node.id}
            aria-label={`Isolate streams through ${node.name}. Shift-click to open resource.`}
            className="cursor-pointer"
            onClick={event=>{
              if(!event.shiftKey && !event.metaKey && !event.ctrlKey){
                setSelectedNode(previous=>previous===node.id?null:node.id);return;
              }
              if(node.kind==="resource"&&node.uri)onOpenResource(node.uri);
            }}
            onDoubleClick={()=>{if(node.kind==="resource"&&node.uri)onOpenResource(node.uri);}}
            onKeyDown={event=>{if(event.key!=="Enter"&&event.key!==" ")return;
              event.preventDefault();
              if(!event.shiftKey){setSelectedNode(previous=>previous===node.id?null:node.id);return;}
              if(node.kind==="resource"&&node.uri)onOpenResource(node.uri);
            }}>
            <rect x={node.x0} y={node.y0} width={Math.max(1,node.x1-node.x0)} height={Math.max(1,node.y1-node.y0)} rx={2}
              fill={nodeColor(node)} fillOpacity={streamFocus && !streamFocus.nodes.has(node.id)?0.1:nodeOpacity}
              stroke={streamFocus?.nodes.has(node.id) && node.id===selectedNode?"var(--foreground)":"var(--border)"}
              strokeWidth={node.id===selectedNode?Math.max(2,nodeStrokeWidth):nodeStrokeWidth}/>
            <title>{node.tooltip??(correspondence?node.name:`${node.name}: ${format(node.value??0)}`)}</title>
            {showLabels && <text x={correspondence&&node.kind==="predicate"?node.x0-labelPadding:node.x1+labelPadding} textAnchor={correspondence&&node.kind==="predicate"?"end":"start"} y={(node.y0+node.y1)/2} dominantBaseline="middle" fontSize="11"
              fill="var(--foreground)" opacity={streamFocus && !streamFocus.nodes.has(node.id)?0.3:1}
              className={node.kind==="resource"&&node.uri?"cursor-pointer":undefined}
              pointerEvents={node.kind==="resource"&&node.uri?"auto":"none"}
              onClick={event=>{if(node.kind==="resource"&&node.uri){event.stopPropagation();onOpenResource(node.uri);}}}>
              {node.name.length>35?`${node.name.slice(0,34)}…`:node.name}
            </text>}
          </g>)}</g>
        </g>
      </svg>
    </div>}
    {!correspondence&&<p className="text-xs text-muted-foreground">The D3 provider shares the same FCT focus, forward query-tree traversal, result pagination and predicate-coverage weights as Recharts. Controls and zoom are presentation-only; drag the chart background to pan. In either color mode, click a node to isolate its incoming and outgoing paths; click it again or use Show all streams to clear. Click a resource label, double-click the node, or Shift-click to open Record. No personal graph updates.</p>}
  </div>;
}
