"use client";

import {useCallback,useEffect,useMemo,useState,useSyncExternalStore,isValidElement,type ReactNode,type CSSProperties} from "react";
import {CompactSelection,DataEditor,GridCellKind,getDefaultTheme,type GridCell,type GridColumn,type GridSelection,type Item,type Theme} from "@glideapps/glide-data-grid";
import { useMaestroVisualTheme } from "@/components/theme-provider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ArrowDownAZ, ArrowDownZA, ArrowDown01, ArrowDown10, ClockArrowUp, ClockArrowDown, CalendarArrowUp, CalendarArrowDown, CableCar, Letters, Numbers, CalendarClock, Calendar, Clock, Link, Image, HatGlasses, Eye, EyeClosed } from "lucide-react";
import { MAESTRO_DATATYPE_ICONS, MONOSPACE_FONT_FAMILY } from "@/constants";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import type { FctSortKind } from "@/lib/fct-sort-kind";
import {getActiveSparqlBuilderCatalogue,subscribeSparqlBuilderCatalogue} from "@/lib/sparql-builder-catalogue-store";

export type MaestroDataKind="text"|"numeric"|"datetime"|"date"|"time"|"uri"|"image"|"bnode";
export type MaestroDataColumn={id:string;sortNodeId?:string;sortKind?:FctSortKind;datatypeKind?:MaestroDataKind;heading:ReactNode;label:string;width?:number;headerStyle?:CSSProperties;visible?:boolean;onToggleVisibility?:()=>void};
export type MaestroDataCell={display:string;copy:string;bubbles?:string[];activate?:()=>void;align?:"left"|"center"|"right";termType?:"uri"|"literal"|"bnode";datatype?:string;lang?:string;literal?:boolean};
export type MaestroDataRow={key:string;uri?:string;activate?:()=>void;cells:ReactNode[];cellValues?:MaestroDataCell[];rowStyle?:CSSProperties};
const SORT_ICON_COMPONENTS:Record<string,typeof ArrowDownAZ>={
 "arrow-down-a-z":ArrowDownAZ,"arrow-down-z-a":ArrowDownZA,
 "arrow-down-0-1":ArrowDown01,"arrow-down-1-0":ArrowDown10,
 "clock-arrow-up":ClockArrowUp,"clock-arrow-down":ClockArrowDown,
 "calendar-arrow-up":CalendarArrowUp,"calendar-arrow-down":CalendarArrowDown,
};

function nodeText(node:ReactNode):string{
 if(node===null||node===undefined||typeof node==="boolean")return "";
 if(typeof node==="string"||typeof node==="number")return String(node);
 if(Array.isArray(node))return node.map(nodeText).filter(Boolean).join(" ");
 if(isValidElement(node)){
  const props=node.props as {children?:ReactNode;["aria-label"]?:string};
  return props["aria-label"]==="Present"?"Present":nodeText(props.children);
 }
 return "";
}
function createGridTheme(isDark:boolean):Theme{
 const base=getDefaultTheme();
 const styles=typeof document!=="undefined"?window.getComputedStyle(document.documentElement):null;
 const color=(token:string,fallback:string)=>styles?.getPropertyValue(token).trim()||fallback;
 const foreground=isDark?"#e5ecf7":"#111827";
 const mutedForeground=isDark?"#94a3b8":"#64748b";
 const border=isDark?"#263954":"#cbd5e1";
 const muted=isDark?"#111c2e":"#f1f5f9";
 const secondary=isDark?"#17243a":"#e2e8f0";
 const accent=isDark?"#233653":"#dbeafe";
 return {...base,
  accentColor:color("--primary",isDark?"#7aa2f7":"#2563eb"),
  accentFg:color("--primary-foreground","#ffffff"),
  accentLight:color("--accent",accent),
  bgCell:color("--background",isDark?"#080f20":"#ffffff"),
  bgCellMedium:color("--muted",muted),
  bgHeader:color("--secondary",secondary),
  bgHeaderHovered:color("--accent",accent),
  bgHeaderHasFocus:color("--accent",accent),
  bgBubble:color("--muted",muted),
  bgBubbleSelected:color("--accent",accent),
  bgSearchResult:color("--accent",accent),
  bgIconHeader:color("--secondary",secondary),
  fgIconHeader:color("--foreground",foreground),
  textBubble:color("--foreground",foreground),
  textDark:color("--foreground",foreground),
  textMedium:color("--muted-foreground",mutedForeground),
  textLight:color("--muted-foreground",mutedForeground),
  textHeader:color("--foreground",foreground),
  textHeaderSelected:color("--primary-foreground","#ffffff"),
  textGroupHeader:color("--foreground",foreground),
  borderColor:color("--border",border),
  horizontalBorderColor:color("--border",border),
  drilldownBorder:color("--border",border),
  linkColor:color("--primary",isDark?"#7aa2f7":"#2563eb"),
 };
}
function measuredTextWidth(value:string):number {
 return Array.from(value).reduce((width,ch)=>width+(
  /[MW@#%]/.test(ch)?10:/[il.,'|]/.test(ch)?4:/[^\x00-\x7f]/.test(ch)?13:7
 ),0);
}
function clampColumnWidth(width:number):number{return Math.max(88,Math.min(900,Math.ceil(width)));}

function nodeTitle(node:ReactNode):string|undefined{
 if(!isValidElement(node))return undefined;
 const title=(node.props as {title?:unknown}).title;
 return typeof title==="string"&&title?title:undefined;
}
function DatatypeIcon({kind}:{kind:MaestroDataKind}){
 let iconName:string;
 switch(kind){
  case "text": iconName=MAESTRO_DATATYPE_ICONS.text; break;
  case "numeric": iconName=MAESTRO_DATATYPE_ICONS.numeric; break;
  case "datetime": iconName=MAESTRO_DATATYPE_ICONS.datetime; break;
  case "date": iconName=MAESTRO_DATATYPE_ICONS.date; break;
  case "time": iconName=MAESTRO_DATATYPE_ICONS.time; break;
  case "uri": iconName=MAESTRO_DATATYPE_ICONS.uri; break;
  case "image": iconName=MAESTRO_DATATYPE_ICONS.image; break;
  case "bnode": iconName=MAESTRO_DATATYPE_ICONS.bnode; break;
 }
 switch(iconName){
  case MAESTRO_DATATYPE_ICONS.text: return <Letters className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
  case MAESTRO_DATATYPE_ICONS.numeric: return <Numbers className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
  case MAESTRO_DATATYPE_ICONS.datetime: return <CalendarClock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
  case MAESTRO_DATATYPE_ICONS.date: return <Calendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
  case MAESTRO_DATATYPE_ICONS.time: return <Clock className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
  case MAESTRO_DATATYPE_ICONS.uri: return <Link className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
  case MAESTRO_DATATYPE_ICONS.image: return <Image className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
  case MAESTRO_DATATYPE_ICONS.bnode: return <HatGlasses className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>;
 }
}
export function MaestroAnalysisDataTable({columns,rows,selectedKeys,onToggle,onToggleAll,label,onColumnResize,tableStyle,cellStyle,compactColumns=false,sort=null,sorts,onSortChange,rowMarkerStartIndex=1}:{
 columns:MaestroDataColumn[];rows:MaestroDataRow[];selectedKeys:string[];
 onToggle:(key:string,checked:boolean)=>void;onToggleAll:(checked:boolean)=>void;label:string;
 headerStyle?:CSSProperties;cellStyle?:CSSProperties;tableStyle?:CSSProperties;compactColumns?:boolean;
 onColumnResize?:(id:string,width:number)=>void;
 sort?:{nodeId:string;desc:boolean}|null;
 sorts?:readonly {nodeId:string;desc:boolean}[];
 onSortChange?:(nodeId:string,desc:boolean,kind?:FctSortKind,additive?:boolean,enabled?:boolean)=>void;
 rowMarkerStartIndex?:number;
}){
 const sortCatalogue=useSyncExternalStore(subscribeSparqlBuilderCatalogue,getActiveSparqlBuilderCatalogue,()=>null);
 const sortMetadata=sortCatalogue?.sortMetadata??[];
 const [widths,setWidths]=useState<Record<string,number>>({});
 const [headerScrollOffset,setHeaderScrollOffset]=useState(0);
 const [openSortColumnId,setOpenSortColumnId]=useState<string|null>(null);
 const [columnOrder,setColumnOrder]=useState<string[]>([]);
 const [draggedColumnId,setDraggedColumnId]=useState<string|null>(null);
 const [resizeDrag,setResizeDrag]=useState<{id:string;startX:number;startWidth:number}|null>(null);
 const [activeSelection,setActiveSelection]=useState<GridSelection>({rows:CompactSelection.empty(),columns:CompactSelection.empty()});
 const { visualTheme } = useMaestroVisualTheme();
 const [theme,setTheme]=useState<Theme>(()=>createGridTheme(typeof document!=="undefined"&&document.documentElement.classList.contains("dark")));
 useEffect(()=>{
  const root=document.documentElement;
  const update=()=>setTheme(createGridTheme(root.classList.contains("dark")));
  update();
  // Observe next-themes' resolved class, including OS-driven system-mode changes.
  const observer=new MutationObserver(update);
  observer.observe(root,{attributes:true,attributeFilter:["class","data-maestro-theme"]});
  return ()=>observer.disconnect();
 },[visualTheme]);
 const orderedSorts=sorts??(sort?[sort]:[]);
 const orderedColumns=useMemo(()=>{
  const byId=new Map(columns.filter(column=>column.visible!==false).map(column=>[column.id,column]));
  const ordered=columnOrder.flatMap(id=>{const column=byId.get(id);return column?[column]:[];});
  const present=new Set(ordered.map(column=>column.id));
  return [...ordered,...columns.filter(column=>column.visible!==false&&!present.has(column.id))];
 },[columns,columnOrder]);
 const sourceColumnIndices=useMemo(()=>orderedColumns.map(column=>columns.findIndex(item=>item.id===column.id)),[orderedColumns,columns]);
 const measuredColumnWidths=useMemo(()=> {
  const result=new Map<string,number>();
  orderedColumns.forEach((column,index)=>{
   let width=0;
   if(compactColumns){
    // Measure the complete header: label, datatype icon, breadcrumb minus action,
    // sort/dropdown trigger, inter-item gaps, and horizontal padding.
    const datatypeWidth=14;
    const breadcrumbActionWidth=column.heading?28:0;
    const visibilityActionWidth=column.onToggleVisibility?28:0;
    const sortActionWidth=column.sortNodeId&&onSortChange?28:0;
    const contentGaps=column.heading?12:8;
    const horizontalPadding=12;
    width=measuredTextWidth(column.label)+datatypeWidth+breadcrumbActionWidth+visibilityActionWidth+sortActionWidth+contentGaps+horizontalPadding+2;
   }else{
    // Expand mode fits the longest displayed cell value in this column.
    const sourceIndex=sourceColumnIndices[index]??index;
    for(const row of rows){
     const cell=row.cellValues?.[sourceIndex];
     const value=cell?.bubbles?.length?cell.bubbles.join("  "):cell?.display??nodeText(row.cells[sourceIndex]);
     width=Math.max(width,measuredTextWidth(value));
    }
    width+=32;
   }
   result.set(column.id,clampColumnWidth(width));
  });
  return result;
 },[orderedColumns,rows,compactColumns,sourceColumnIndices,onSortChange]);
 useEffect(()=>{setWidths({});},[compactColumns]);
 const gridColumns=useMemo<GridColumn[]>(()=>orderedColumns.map(column=>({
  id:column.id,title:"",width:widths[column.id]??measuredColumnWidths.get(column.id)??190,
 })),[orderedColumns,widths,measuredColumnWidths]);
 const selectedIndices=useMemo(()=>rows.flatMap((row,index)=>selectedKeys.includes(row.key)?[index]:[]),[rows,selectedKeys]);
 const gridSelection=useMemo<GridSelection>(()=>({...activeSelection,
  rows:selectedIndices.reduce((selection,index)=>selection.add(index),CompactSelection.empty()),
 }),[selectedIndices,activeSelection]);
 const getCellContent=useCallback(([column,rowIndex]:Item):GridCell=>{
  const sourceIndex=sourceColumnIndices[column]??column;
  const row=rows[rowIndex],cell=row?.cells[sourceIndex];
  const source=row?.cellValues?.[sourceIndex],text=source?.display??nodeText(cell),present=isValidElement(cell)&&(cell.props as {["aria-label"]?:string})["aria-label"]==="Present";
  if(source?.bubbles?.length && !source.literal)return {kind:GridCellKind.Bubble,data:source.bubbles,allowOverlay:false,copyData:source.copy};
  const displayData=present?"●":source?source.display:text||"—";
  const data=source?.copy??(sourceIndex===0&&row?.uri?row.uri:(nodeTitle(cell)??text)||"");
  return {kind:GridCellKind.Text,data,displayData,allowOverlay:false,allowWrapping:true,readonly:true,hoverEffect:sourceIndex===0,copyData:data,themeOverride:source?.literal?{fontFamily:MONOSPACE_FONT_FAMILY}:undefined,contentAlign:source?.align??(present?"center":cellStyle?.textAlign==="right"||cellStyle?.textAlign==="center"?cellStyle.textAlign:"left")};
 },[rows,cellStyle,sourceColumnIndices]);
 const handleSelection=useCallback((selection:GridSelection)=>{
  setActiveSelection(selection);
  const indices=selection.rows.toArray(),previous=gridSelection.rows.toArray();
  if(indices.length===previous.length&&indices.every((value,index)=>value===previous[index]))return;
  const selected=new Set(indices);
  if(selected.size===rows.length){onToggleAll(true);return;}
  if(selected.size===0){onToggleAll(false);return;}
  rows.forEach((row,index)=>onToggle(row.key,selected.has(index)));
 },[rows,onToggle,onToggleAll,gridSelection]);
 return <div role="region" aria-label={label} data-maestro-analysis-table="true" className="relative h-full min-h-[320px] w-full overflow-hidden bg-background text-foreground" style={{...tableStyle,backgroundColor:"var(--background)",color:"var(--foreground)"}}
   onPointerMove={event=>{if(!resizeDrag)return;const width=Math.max(88,Math.min(900,resizeDrag.startWidth+event.clientX-resizeDrag.startX));setWidths(current=>({...current,[resizeDrag.id]:width}));onColumnResize?.(resizeDrag.id,width);}}
   onPointerUp={()=>setResizeDrag(null)} onPointerCancel={()=>setResizeDrag(null)}>
  {/* Opaque DOM headers replace Glide's canvas titles while preserving interactive breadcrumbs. */}
  <div role="row" aria-label="Column headers" data-maestro-grid-header="true"
    className="absolute right-0 top-0 z-20 h-[44px] overflow-visible border-b border-border bg-muted"
    style={{left:44,boxSizing:"border-box"}}>
   <div className="flex h-full w-max items-stretch border-r border-border" style={{transform:`translateX(${headerScrollOffset}px)`}}>
    {orderedColumns.map((column,index)=>{
     const gridColumn=gridColumns[index];
     const headerWidth=gridColumn&&"width" in gridColumn?gridColumn.width:column.width??190;
     const priority=orderedSorts.findIndex(item=>item.nodeId===column.sortNodeId);
     const active=priority>=0?orderedSorts[priority]:null;
     const kind=column.sortKind??"text";
     const sortDefinition=sortMetadata.find(item=>item.kind===kind);
     const AscIcon=sortDefinition?SORT_ICON_COMPONENTS[sortDefinition.ascendingIcon]:undefined;
     const DescIcon=sortDefinition?SORT_ICON_COMPONENTS[sortDefinition.descendingIcon]:undefined;
     const choices=sortDefinition&&AscIcon&&DescIcon
       ? [{desc:false,Icon:AscIcon,label:sortDefinition.ascendingLabel},{desc:true,Icon:DescIcon,label:sortDefinition.descendingLabel}]
       : [];
     const activeChoice=choices.find(choice=>choice.desc===active?.desc);
     return <div key={column.id} role="columnheader" aria-label={column.label}
       aria-sort={active?(active.desc?"descending":"ascending"):"none"}
       className="relative box-border flex h-full shrink-0 items-center overflow-visible border-l border-border px-0 text-left"
       draggable
       onDragStart={event=>{if((event.target as HTMLElement).closest("button")){event.preventDefault();return;}setDraggedColumnId(column.id);event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("text/plain",column.id);}}
       onDragOver={event=>{event.preventDefault();event.dataTransfer.dropEffect="move";}}
       onDrop={event=>{event.preventDefault();const dragged=draggedColumnId??event.dataTransfer.getData("text/plain");const from=orderedColumns.findIndex(item=>item.id===dragged);const to=orderedColumns.findIndex(item=>item.id===column.id);if(from<0||to<0||from===to)return;const next=orderedColumns.map(item=>item.id);const [moved]=next.splice(from,1);next.splice(to,0,moved);setColumnOrder(next);setDraggedColumnId(null);}}
       onDragEnd={()=>setDraggedColumnId(null)}
       style={{width:headerWidth,boxSizing:"border-box",backgroundColor:"var(--muted)",opacity:draggedColumnId===column.id?0.55:1}}>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden px-1.5 text-xs font-medium text-foreground">
       <DatatypeIcon kind={column.datatypeKind??"text"}/>
       <div className="min-w-0 flex-1 whitespace-nowrap">{column.label}</div>
       {column.heading && <div className="inline-flex min-w-0 shrink-0 items-center gap-1">{column.heading}</div>}
      </div>
      {(column.onToggleVisibility || (column.sortNodeId&&onSortChange))&&<div className="group/sort relative flex h-full shrink-0 items-center">
       <ButtonGroup className="h-7">
        {column.onToggleVisibility&&<Tooltip><TooltipTrigger render={<Button type="button" variant="outline" size="icon-sm"
         aria-label={`${column.visible===false?"Show":"Hide"} ${column.label} column`}
         title={`${column.visible===false?"Show":"Hide"} ${column.label} column`}
         aria-pressed={column.visible!==false}
         className="group/visibility"
         onClick={event=>{event.stopPropagation();column.onToggleVisibility?.();}}
         onDragStart={event=>event.preventDefault()}>
         {column.visible===false?<><EyeClosed className="size-4 group-hover/visibility:hidden"/><Eye className="hidden size-4 group-hover/visibility:inline"/></>:<><Eye className="size-4 group-hover/visibility:hidden"/><EyeClosed className="hidden size-4 group-hover/visibility:inline"/></>}
        </Button>}/><TooltipContent>{column.visible===false?"Show this column":"Hide this column"}</TooltipContent></Tooltip>}
        {column.sortNodeId&&onSortChange&&<Button type="button" variant="outline" size="icon-sm"
         aria-label={active?choices.find(c=>c.desc===active.desc)?.label??"Sorted":"No sort"}
         title={active?`Priority ${priority+1} · ${activeChoice?.label}`:"No sort"}
         aria-haspopup="true"
         aria-expanded={openSortColumnId===column.id}
         onClick={event=>{event.stopPropagation();setOpenSortColumnId(current=>current===column.id?null:column.id);}}>
         {activeChoice?<activeChoice.Icon className="size-4" aria-hidden="true"/>:<CableCar className="size-4" aria-hidden="true"/>}
        </Button>}
       </ButtonGroup>
       {column.sortNodeId&&onSortChange&&<div role="group" aria-label={`Sort options for ${column.label}`}
        className={`absolute right-0 top-full z-50 min-w-40 flex-col gap-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg ${openSortColumnId===column.id?"flex":"hidden group-hover/sort:flex group-focus-within/sort:flex"}`}>
        <button type="button" aria-pressed={!active}
         className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent"
         onClick={event=>{event.stopPropagation();onSortChange(column.sortNodeId!,false,kind,false,false);setOpenSortColumnId(null);}}>
         <CableCar className="size-4" aria-hidden="true"/>No sort
        </button>
        {choices.map(({desc,Icon,label:choiceLabel})=><button key={choiceLabel} type="button"
         aria-pressed={active?.desc===desc}
         className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent"
         onClick={event=>{event.stopPropagation();onSortChange(column.sortNodeId!,desc,kind,event.shiftKey,true);setOpenSortColumnId(null);}}>
         <Icon className="size-4" aria-hidden="true"/>{choiceLabel}
        </button>)}
       </div>}
      </div>}
      {!compactColumns&&<div role="separator" aria-orientation="vertical" aria-label={`Resize ${column.label} column`}
       className="absolute right-0 top-0 z-40 h-full w-1.5 cursor-col-resize touch-none hover:bg-primary/40"
       onPointerDown={event=>{event.preventDefault();event.stopPropagation();const width=widths[column.id]??column.width??190;setResizeDrag({id:column.id,startX:event.clientX,startWidth:width});event.currentTarget.setPointerCapture(event.pointerId);}}/>}
     </div>;
    })}
   </div>
  </div>
  <DataEditor
   width="100%" height="100%" theme={theme} columns={gridColumns} rows={rows.length} getCellContent={getCellContent}
   gridSelection={gridSelection} onGridSelectionChange={handleSelection}
   rowMarkers="both" rowMarkerStartIndex={rowMarkerStartIndex} rowSelectionMode="multi" rowMarkerWidth={44}
   headerHeight={44} rowHeight={42} minColumnWidth={88} maxColumnWidth={900} verticalBorder={true}
   onVisibleRegionChanged={(_range,tx)=>setHeaderScrollOffset(tx)}
   onHeaderClicked={()=>{}}
   onColumnResize={(column,width)=>{if(column.id){setWidths(current=>({...current,[column.id!]:width}));onColumnResize?.(column.id,width);}}}
   onCellClicked={([column,rowIndex]:Item)=>{const sourceIndex=sourceColumnIndices[column]??column;const row=rows[rowIndex];if(!row)return;const activate=row.cellValues?.[sourceIndex]?.activate;if(activate)activate();else if(sourceIndex===0)row.activate?.();}}
   smoothScrollX smoothScrollY
  />
 </div>;
}
