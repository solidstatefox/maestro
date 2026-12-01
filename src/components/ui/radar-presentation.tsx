"use client";
import {useEffect,useRef,useState,useMemo,useCallback,type PointerEvent,type MouseEvent} from "react";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip as RechartsTooltip } from "recharts";
import {Tooltip,TooltipTrigger,TooltipContent} from "@/components/ui/tooltip";
import {coincidentRadarSeries} from "@/lib/provider-radar-series";
import type {ProviderRadar} from "@/lib/provider-page-program";
import {singleAxisCoincidences,type SpiderGeometry,type SpiderVertex} from "@/lib/tensor/resemblance-presentation";
import {createSpiderHitIndex,querySpiderHitGrid,spiderXY as xy,type SpiderHit} from "@/lib/tensor/spider-hit-index";
import {browserLog} from "@/lib/maestro-client-logging";
const colors=["#2563eb","#0284c7","#7c3aed","#0d9488","#e11d48","#d97706","#0891b2","#4f46e5"];
export function RadarPresentation({chart, geometry, highlightedKey, selectedKey, onHighlight, onSelect, onVertex, onVertexHover,onAnchor,onAnchorHover}:{chart:ProviderRadar; geometry?:SpiderGeometry; highlightedKey?:string; selectedKey?:string; onHighlight?:(key:string)=>void; onSelect?:(key:string)=>void; onVertex?:(key:string,vertex:SpiderVertex)=>void; onVertexHover?:(vertex?:SpiderVertex)=>void;onAnchor?:(branchId:string)=>void;onAnchorHover?:(branchId?:string)=>void}){
 const ref=useRef<HTMLDivElement>(null);
 const [chartWidth,setChartWidth]=useState(0);
 const [hidden,setHidden]=useState<Set<string>>(()=>new Set());
 const [highlight,setHighlight]=useState<string|null>(null);
 useEffect(()=>{const node=ref.current;if(!node)return;const observer=new ResizeObserver(entries=>{const width=entries[0]?.contentRect.width??0;setChartWidth(previous=>Math.abs(previous-width)<1?previous:width);});observer.observe(node);return()=>observer.disconnect();},[]);
 const coincident=geometry?[]:coincidentRadarSeries(chart);
 const members=geometry?geometry.series:chart.members.map((member,index)=>({...member,color:colors[index%colors.length],prototype:false}));
 const hoveredKey=highlightedKey!==undefined?highlightedKey:highlight;
 // Selection is sticky; hovering another card or plot must not steal the foreground.
 const effectiveHighlight=geometry?(selectedKey||hoveredKey||null):(hoveredKey||selectedKey||null);
 const changeHighlight=useCallback((key:string|null)=>{if(highlightedKey===undefined)setHighlight(key);onHighlight?.(key??"");},[highlightedKey===undefined,onHighlight]);
 const visible=useMemo(()=>members.filter(member=>member.prototype||!hidden.has(member.key)),[members,hidden]);
 const visibleKeys=useMemo(()=>new Set(visible.map(m=>m.key)),[visible]);
 const coincidences=useMemo(()=>geometry?singleAxisCoincidences(geometry,visibleKeys):[],[geometry,visibleKeys]);
 // Render the highlighted series last, without changing its coordinates or identity.
 const ordered=[...visible.filter(member=>member.key!==effectiveHighlight),...visible.filter(member=>member.key===effectiveHighlight)];
 return <div className="rounded-xl border bg-card p-3 sm:p-5">
   <div ref={ref} className="relative h-[min(65vh,620px)] min-h-[350px] w-full" role={geometry?"group":"img"} aria-label={`Radar chart: ${visible.length} visible of ${members.length} series across ${geometry?.anchors.length??chart.chart.length} axes`}>
     {geometry?<InterpolatedRadar geometry={geometry} visible={visibleKeys} highlighted={effectiveHighlight} onHighlight={changeHighlight} onSelect={onSelect} onVertex={onVertex} onVertexHover={onVertexHover} onAnchor={onAnchor} onAnchorHover={onAnchorHover}/>:<ResponsiveContainer width="100%" height="100%"><RadarChart data={chart.chart} outerRadius="75%" margin={{top:18,right:65,bottom:12,left:65}}>
       <PolarGrid stroke="var(--border)"/><PolarAngleAxis dataKey="axis" tick={{fontSize:11,fill:"var(--foreground)"}}/><PolarRadiusAxis domain={[0, 100]} tick={false} tickLine={false} axisLine={false}/>
       <RechartsTooltip position={{ x: Math.max(8, chartWidth - 272), y: 12 }} wrapperStyle={{pointerEvents:"none",zIndex:10,maxWidth:"min(256px, calc(100% - 16px))"}} formatter={(value,name,item)=>[String((item.payload as Record<string,unknown>)[`raw_${String(item.dataKey)}`]??value),name]} contentStyle={{backgroundColor:"var(--card)",color:"var(--foreground)",border:"1px solid var(--border)",borderRadius:8}}/>
       {ordered.map(member=><Radar key={member.key} name={member.label} dataKey={member.key} stroke={member.color} fill={member.color} fillOpacity={highlight===member.key?0.22:0.07} strokeOpacity={!effectiveHighlight||highlight===member.key?1:0.18} strokeWidth={highlight===member.key?3:1.5} dot={highlight===member.key} isAnimationActive={false}/>)}
     </RadarChart></ResponsiveContainer>}
   </div>
   <div role="group" aria-label="Radar series visibility" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
     {members.map(member=><Tooltip key={member.key}><TooltipTrigger render={<button type="button" aria-pressed={onSelect?selectedKey===member.key||Boolean(member.prototype):!hidden.has(member.key)} className={`inline-flex max-w-64 items-center gap-1 rounded px-1 py-0.5 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring ${hidden.has(member.key)?"opacity-50 line-through":""} ${onSelect&&selectedKey===member.key?"bg-accent ring-1 ring-ring":""}`} onMouseEnter={()=>changeHighlight(member.key)} onMouseLeave={()=>changeHighlight(null)} onFocus={()=>changeHighlight(member.key)} onBlur={()=>changeHighlight(null)} onClick={()=>{if(member.prototype)return;if(onSelect){onSelect(selectedKey===member.key?"":member.key);return;}setHidden(current=>{const next=new Set(current);if(next.has(member.key))next.delete(member.key);else next.add(member.key);return next;});}}><span aria-hidden style={{backgroundColor:member.color}} className="size-2.5 shrink-0 rounded-full"/><span className="truncate">{member.label}</span></button>}/><TooltipContent>{member.prototype?"Fixed prototype":onSelect?`${selectedKey===member.key?"Deselect":"Select"} ${member.label}`:`${member.label} — ${hidden.has(member.key)?"show":"hide"} series`}</TooltipContent></Tooltip>)}
     {hidden.size>0&&<button type="button" className="underline" onClick={()=>setHidden(new Set())}>Show all</button>}
   </div>
   {geometry&&coincidences.length>0&&<p role="status" className="mt-2 text-xs text-muted-foreground">Some Results share an exact dot position. The count marks coincident Results; select a card or legend entry to foreground its dot.</p>}
   {coincident.length>0&&<p role="status" className="mt-2 text-xs text-muted-foreground">{coincident.reduce((count,group)=>count+group.length,0)} series share identical coordinates. Hover or toggle the legend to distinguish them.</p>}
   <p className="mt-3 text-xs text-muted-foreground">{chart.description}</p>
 </div>;
}

/** Tooltip popup is mounted lazily by Base UI. The list is never expanded for
 * every vertex during chart reconciliation; even an open list is paginated. */
function VertexEvidence({v,label}:{v:SpiderVertex;label:string}) {
 const [page,setPage]=useState(0),size=40,count=v.values?.length??0,offset=Math.min(page,Math.max(0,Math.ceil(count/size)-1))*size;
 return <><p className="font-medium break-words">{label} · {v.label} · {(v.radius*100).toFixed(2)}%</p>{v.displayRadius!==undefined&&<p>Outward visual projection; actual score above.</p>}{count>0&&<><ul className="mt-1 max-h-52 space-y-1 overflow-auto">{v.values!.slice(offset,offset+size).map((value,index)=><li key={offset+index} className="break-words">{value.label} · {value.closeness===null?value.state:`${(value.closeness*100).toFixed(2)}%`}{value.winner?" · Best":""}</li>)}</ul>{count>size&&<div className="flex items-center justify-between gap-2 pt-1"><button type="button" disabled={offset===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{offset+1}–{Math.min(offset+size,count)} / {count}</span><button type="button" disabled={offset+size>=count} onClick={()=>setPage(p=>p+1)}>Next</button></div>}</>}</>;
}
// Full polygon coordinates remain exact. Dense series use a single compact
// SVG path for all dots, all-vertex pointer hit testing, and a keyboard-accessible inspection window.
const VERTEX_WINDOW=64;
/** Exact nonuniform angular coordinates, used when a provider supplies an
 * interpolated geometry. The ordinary chart uses the unchanged Recharts plot. */
function InterpolatedRadar({geometry,visible,highlighted,onHighlight,onSelect,onVertex,onVertexHover,onAnchor,onAnchorHover}:{geometry:SpiderGeometry;visible:Set<string>;highlighted:string|null;onHighlight:(key:string|null)=>void;onSelect?:(key:string)=>void;onVertex?:(key:string,v:SpiderVertex)=>void;onVertexHover?:(v?:SpiderVertex)=>void;onAnchor?:(branchId:string)=>void;onAnchorHover?:(branchId?:string)=>void}) {
 const [vertexPage,setVertexPage]=useState(0);
 const [pointerHit,setPointerHit]=useState<SpiderHit|undefined>(undefined);
 const lastHit=useRef<SpiderHit|undefined>(undefined);
 const layout=useMemo(()=>{const started=performance.now();let total=0;const series=geometry.series.filter(s=>visible.has(s.key)).map(s=>{const start=total;total+=s.vertices.length;const prepared=geometry.prepared?.paint.find(p=>p.key===s.key);if(prepared)return {series:s,start,...prepared};const points=s.vertices.map(v=>xy(v.angle,v.displayRadius??v.radius));const dots:string[]=[],winners:string[]=[];points.forEach(([x,y],i)=>(s.vertices[i].winner||s.prototype?winners:dots).push(`M${x},${y}h0`));return {series:s,start,points:points.map(p=>p.join(",")).join(" "),dots:dots.join(""),winners:winners.join("")};});return {series,total,milliseconds:performance.now()-started};},[geometry,visible]);
 useEffect(()=>{browserLog.debug("tensor.Spider layout",{elapsedMs:Math.round(layout.milliseconds),vertices:layout.total});},[layout]);
 const offset=Math.min(vertexPage,Math.max(0,Math.ceil(layout.total/VERTEX_WINDOW)-1))*VERTEX_WINDOW;
 const dense=layout.total>VERTEX_WINDOW;
 const hitTest=useMemo(()=>dense?(geometry.prepared?((x:number,y:number,foreground:string|null)=>querySpiderHitGrid(geometry.prepared!.grid,x,y,foreground,visible)):createSpiderHitIndex(layout.series.map(s=>s.series))):undefined,[layout,dense,geometry.prepared,visible]);
 const hitAt=(event:PointerEvent<SVGSVGElement>|MouseEvent<SVGSVGElement>)=>{const svg=event.currentTarget,ctm=svg.getScreenCTM();if(!hitTest||!ctm)return;const p=svg.createSVGPoint();p.x=event.clientX;p.y=event.clientY;const local=p.matrixTransform(ctm.inverse());return hitTest(local.x,local.y,highlighted);};
 const clearPointer=useCallback(()=>{if(!lastHit.current)return;lastHit.current=undefined;setPointerHit(undefined);onHighlight(null);onVertexHover?.();},[onHighlight,onVertexHover]);
 const activateHit=useCallback((hit:SpiderHit)=>{const previous=lastHit.current;if(previous?.series===hit.series&&previous.vertex===hit.vertex)return;lastHit.current=hit;setPointerHit(hit);if(previous?.series.key!==hit.series.key)onHighlight(hit.series.prototype?null:hit.series.key);if(previous?.vertex.branchId!==hit.vertex.branchId)onVertexHover?.(hit.vertex);},[onHighlight,onVertexHover]);
 const movePointer=(event:PointerEvent<SVGSVGElement>)=>{const hit=hitAt(event);if(!hit){clearPointer();return;}activateHit(hit);};
 useEffect(()=>{clearPointer();},[layout,clearPointer]);
 const vertexLayers=useMemo(()=>new Map(layout.series.map(({series,start})=>[series.key,series.vertices.slice(Math.max(0,offset-start),Math.max(0,Math.min(series.vertices.length,offset+VERTEX_WINDOW-start))).map((v,i)=>{const [x,y]=xy(v.angle,v.displayRadius??v.radius);const inspect=()=>activateHit({series,vertex:v,x,y,order:Math.max(offset,start)+i});return <circle key={`${offset}:${i}`} cx={x} cy={y} r={v.winner||series.prototype?4:3} fill={series.prototype?"var(--background)":series.color} stroke={series.color} pointerEvents={dense?"none":"all"} tabIndex={0} role="button" aria-label={`${series.label} · ${v.label}: ${Math.round(v.radius*100)}%, inspect Query Tree vertex`} className={`maestro-spider-vertex cursor-pointer focus-visible:stroke-foreground focus-visible:stroke-[3px] ${dense?"opacity-0 focus:opacity-100":""}`} onMouseEnter={inspect} onMouseLeave={clearPointer} onFocus={inspect} onBlur={clearPointer} onClick={()=>onVertex?.(series.key,v)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onVertex?.(series.key,v);}}}/>;})])),[layout,offset,dense,activateHit,clearPointer,onVertex]);
 const coincidences=useMemo(()=>singleAxisCoincidences(geometry,visible),[geometry,visible]);
 const ordered=[...layout.series].sort((a,b)=>Number(a.series.key===highlighted)-Number(b.series.key===highlighted));
 const hasUnscored=geometry.anchors.some(a=>a.unscored);
 return <><svg viewBox="0 0 360 360" width="100%" height="100%" role="group" aria-label="Recursive resemblance Spider" className="overflow-visible" onPointerMove={dense?movePointer:undefined} onPointerLeave={dense?clearPointer:undefined} onClickCapture={dense?event=>{if(event.detail===0)return;const hit=hitAt(event);if(hit){event.stopPropagation();onVertex?.(hit.series.key,hit.vertex);}}:undefined}>
   {dense&&<rect width={360} height={360} fill="transparent"/>}
   {[.25,.5,.75,1].map(r=><circle key={r} cx={180} cy={180} r={112*r} stroke="var(--border)" fill="none"/>)}
   {geometry.anchors.map((a,i)=>{const [x,y]=xy(a.angle,1),[tx,ty]=xy(a.angle,1.18);return <g key={i}><line x1={180} y1={180} x2={x} y2={y} stroke="var(--border)" strokeDasharray={a.unscored?"3 3":undefined}/>{a.unscored&&<Tooltip><TooltipTrigger render={<circle cx={x} cy={y} r={5} fill="var(--background)" stroke="var(--muted-foreground)" strokeDasharray="2 2" role="button" tabIndex={0} aria-label={`${a.label}: unscored relationship, navigate Query Tree`} className="cursor-pointer" onMouseEnter={()=>onAnchorHover?.(a.branchId)} onMouseLeave={()=>onAnchorHover?.()} onFocus={()=>onAnchorHover?.(a.branchId)} onBlur={()=>onAnchorHover?.()} onClick={()=>onAnchor?.(a.branchId)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onAnchor?.(a.branchId);}}}/>}/><TooltipContent>{a.label} · no prototype feature</TooltipContent></Tooltip>}<Tooltip><TooltipTrigger render={<text tabIndex={0} x={tx} y={ty} textAnchor="middle" dominantBaseline="middle" fill="currentColor" fontSize={9}>{a.label.length>23?a.label.slice(0,22)+"…":a.label}</text>}/><TooltipContent>{a.label}</TooltipContent></Tooltip></g>;})}
   {ordered.map(({series,points,dots,winners})=><g key={series.key} data-radar-series={series.key} data-foregrounded={highlighted===series.key?"true":"false"} opacity={series.prototype||!highlighted||highlighted===series.key?1:.25}>
      {series.vertices.length>2&&!hasUnscored&&<polygon points={points} stroke={series.color} strokeWidth={series.key===highlighted?2.5:1.3} strokeDasharray={series.prototype?"4 3":undefined} fill={series.prototype?"none":series.color} fillOpacity={series.key===highlighted ? .16 : .08} onMouseEnter={dense?undefined:()=>!series.prototype&&onHighlight(series.key)} onMouseLeave={dense?undefined:()=>onHighlight(null)} onClick={()=>!series.prototype&&onSelect?.(series.key)}/>}
      {series.vertices.length===2&&!hasUnscored&&<polyline points={points} fill="none" stroke={series.color} strokeWidth={series.key===highlighted?2.5:1.3} strokeDasharray={series.prototype?"4 3":undefined} onMouseEnter={dense?undefined:()=>!series.prototype&&onHighlight(series.key)} onMouseLeave={dense?undefined:()=>onHighlight(null)} onClick={()=>!series.prototype&&onSelect?.(series.key)}/>}
      {dense&&<><path d={dots} className="maestro-spider-dense-dots" fill="none" stroke={series.color} strokeWidth={7} strokeLinecap="round" pointerEvents="none"/><path d={winners} className="maestro-spider-dense-dots" fill="none" stroke={series.color} strokeWidth={9} strokeLinecap="round" pointerEvents="none"/>{series.prototype&&<path d={winners} fill="none" stroke="var(--background)" strokeWidth={7} strokeLinecap="round" pointerEvents="none"/>}</>}
      {vertexLayers.get(series.key)}
   </g>)}
   {pointerHit&&<Tooltip open><TooltipTrigger render={<circle cx={pointerHit.x} cy={pointerHit.y} r={5.5} fill={pointerHit.series.prototype?"var(--background)":pointerHit.series.color} stroke={pointerHit.series.color} pointerEvents="none"/>}/><TooltipContent className="max-w-sm"><VertexEvidence key={`${pointerHit.series.key}:${pointerHit.order}`} v={pointerHit.vertex} label={pointerHit.series.label}/></TooltipContent></Tooltip>}
   {coincidences.map(group=>{const [x,y]=xy(geometry.anchors[0].angle,group.radius);return <Tooltip key={group.radius}><TooltipTrigger render={<text tabIndex={0} x={x+9} y={y-6} fill="currentColor" fontSize={9} aria-label={`${group.count} coincident results`}>×{group.count}</text>}/><TooltipContent>{group.labels.join(" · ")}</TooltipContent></Tooltip>;})}
 </svg>{dense&&<div className="absolute bottom-0 left-0 right-0 flex items-center justify-center gap-2 rounded bg-background/90 p-1 text-xs" aria-label="Spider vertex inspection"><button type="button" disabled={offset===0} onClick={()=>setVertexPage(p=>p-1)}>Previous</button><span>Inspect vertices {offset+1}–{Math.min(layout.total,offset+VERTEX_WINDOW)} of {layout.total.toLocaleString()}</span><button type="button" disabled={offset+VERTEX_WINDOW>=layout.total} onClick={()=>setVertexPage(p=>p+1)}>Next</button></div>}</>;

}
