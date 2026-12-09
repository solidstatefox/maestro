"use client";

import {useCallback,useEffect,useMemo,useState,isValidElement,type ReactNode,type CSSProperties} from "react";
import {CompactSelection,DataEditor,GridCellKind,getDefaultTheme,type GridCell,type GridColumn,type GridSelection,type Item,type Theme} from "@glideapps/glide-data-grid";
import { useTheme } from "next-themes";
import { useMaestroVisualTheme } from "@/components/theme-provider";
import { ArrowDownAZ, ArrowDownZA, ArrowDown01, ArrowDown10, ClockArrowUp, ClockArrowDown, CalendarArrowUp, CalendarArrowDown, CableCar } from "lucide-react";
import type { FctSortKind } from "@/lib/fct-sort-kind";

export type MaestroDataColumn={id:string;sortNodeId?:string;sortKind?:FctSortKind;heading:ReactNode;label:string;width?:number;headerStyle?:CSSProperties};
export type MaestroDataCell={display:string;copy:string;bubbles?:string[];activate?:()=>void;align?:"left"|"center"|"right";termType?:"uri"|"literal"|"bnode";datatype?:string;lang?:string};
export type MaestroDataRow={key:string;uri?:string;activate?:()=>void;cells:ReactNode[];cellValues?:MaestroDataCell[];rowStyle?:CSSProperties};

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
function themeFromStyle(style:CSSProperties|undefined):Partial<Theme>{
 if(!style)return {};
 const theme:Partial<Theme>={};
 if(typeof style.backgroundColor==="string")theme.bgCell=style.backgroundColor;
 if(typeof style.color==="string")theme.textDark=style.color;
 if(typeof style.borderColor==="string")theme.borderColor=style.borderColor;
 if(style.fontSize||style.fontWeight||style.fontFamily){const size=typeof style.fontSize==="number"?style.fontSize+"px":style.fontSize??"12px";theme.baseFontStyle=[style.fontWeight??"normal",size,style.fontFamily??"Arial, sans-serif"].join(" ");}
 return theme;
}
function headerThemeFromStyle(style:CSSProperties|undefined):Partial<Theme>{
 const cell=themeFromStyle(style),theme:Partial<Theme>={};
 if(cell.bgCell)theme.bgHeader=cell.bgCell;
 if(cell.textDark)theme.textHeader=cell.textDark;
 if(cell.borderColor)theme.borderColor=cell.borderColor;
 if(cell.baseFontStyle)theme.headerFontStyle=cell.baseFontStyle;
 return theme;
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
function nodeTitle(node:ReactNode):string|undefined{
 if(!isValidElement(node))return undefined;
 const title=(node.props as {title?:unknown}).title;
 return typeof title==="string"&&title?title:undefined;
}
export function MaestroAnalysisDataTable({columns,rows,selectedKeys,onToggle,onToggleAll,label,onColumnResize,tableStyle,headerStyle,cellStyle,compactColumns=false,sort=null,sorts,onSortChange,rowMarkerStartIndex=1}:{
 columns:MaestroDataColumn[];rows:MaestroDataRow[];selectedKeys:string[];
 onToggle:(key:string,checked:boolean)=>void;onToggleAll:(checked:boolean)=>void;label:string;
 headerStyle?:CSSProperties;cellStyle?:CSSProperties;tableStyle?:CSSProperties;compactColumns?:boolean;
 onColumnResize?:(id:string,width:number)=>void;
 sort?:{nodeId:string;desc:boolean}|null;
 sorts?:readonly {nodeId:string;desc:boolean}[];
 onSortChange?:(nodeId:string,desc:boolean,kind?:FctSortKind,additive?:boolean,enabled?:boolean)=>void;
 rowMarkerStartIndex?:number;
}){
 const [widths,setWidths]=useState<Record<string,number>>({});
 const [headerScrollOffset,setHeaderScrollOffset]=useState(0);
 const [resizeDrag,setResizeDrag]=useState<{id:string;startX:number;startWidth:number}|null>(null);
 const [activeSelection,setActiveSelection]=useState<GridSelection>({rows:CompactSelection.empty(),columns:CompactSelection.empty()});
 const { resolvedTheme } = useTheme();
 const { visualTheme } = useMaestroVisualTheme();
 const [theme,setTheme]=useState<Theme>(()=>createGridTheme(typeof document!=="undefined"&&document.documentElement.classList.contains("dark")));
 useEffect(()=>{
  const root=document.documentElement;
  const isDark=resolvedTheme==="dark"||(resolvedTheme!=="light"&&root.classList.contains("dark"));
  setTheme(createGridTheme(isDark));
 },[resolvedTheme,visualTheme]);
 const orderedSorts=sorts??(sort?[sort]:[]);
 const gridColumns=useMemo<GridColumn[]>(()=>columns.map(column=>{
  const position=orderedSorts.findIndex(item=>item.nodeId===column.sortNodeId);
  const active=position>=0?orderedSorts[position]:null;
  return {
  id:column.id,title:"",
  width:compactColumns?Math.min(column.width??190,columns.indexOf(column)===0?180:120):widths[column.id]??column.width??190,themeOverride:headerThemeFromStyle(column.headerStyle??headerStyle),
 }}),[columns,orderedSorts,widths,headerStyle,compactColumns]);
 const handleHeaderSort=useCallback((column:MaestroDataColumn,additive=false)=>{
  const nodeId=column.sortNodeId;
  if(!nodeId||!onSortChange)return;
  const active=orderedSorts.find(item=>item.nodeId===nodeId);
  const desc=additive?(active?!active.desc:false):(sort?.nodeId===nodeId?!sort.desc:false);
  onSortChange(nodeId,desc,column.sortKind??"text",additive);
 },[onSortChange,orderedSorts]);
 const selectedIndices=useMemo(()=>rows.flatMap((row,index)=>selectedKeys.includes(row.key)?[index]:[]),[rows,selectedKeys]);
 const gridSelection=useMemo<GridSelection>(()=>({...activeSelection,
  rows:selectedIndices.reduce((selection,index)=>selection.add(index),CompactSelection.empty()),
 }),[selectedIndices,activeSelection]);
 const getCellContent=useCallback(([column,rowIndex]:Item):GridCell=>{
  const row=rows[rowIndex],cell=row?.cells[column];
  const source=row?.cellValues?.[column],text=source?.display??nodeText(cell),present=isValidElement(cell)&&(cell.props as {["aria-label"]?:string})["aria-label"]==="Present";
  const themeOverride=themeFromStyle({...cellStyle,...row?.rowStyle});
  if(source?.bubbles?.length)return {kind:GridCellKind.Bubble,data:source.bubbles,allowOverlay:false,copyData:source.copy,themeOverride};
  const displayData=present?"●":source?source.display:text||"—";
  const data=source?.copy??(column===0&&row?.uri?row.uri:(nodeTitle(cell)??text)||"");
  return {kind:GridCellKind.Text,data,displayData,allowOverlay:false,allowWrapping:true,readonly:true,hoverEffect:column===0,copyData:data,themeOverride,contentAlign:source?.align??(present?"center":cellStyle?.textAlign==="right"||cellStyle?.textAlign==="center"?cellStyle.textAlign:"left")};
 },[rows,cellStyle]);
 const handleSelection=useCallback((selection:GridSelection)=>{
  setActiveSelection(selection);
  const indices=selection.rows.toArray(),previous=gridSelection.rows.toArray();
  if(indices.length===previous.length&&indices.every((value,index)=>value===previous[index]))return;
  const selected=new Set(indices);
  if(selected.size===rows.length){onToggleAll(true);return;}
  if(selected.size===0){onToggleAll(false);return;}
  rows.forEach((row,index)=>onToggle(row.key,selected.has(index)));
 },[rows,onToggle,onToggleAll,gridSelection]);
 return <div role="region" aria-label={label} className="relative h-full min-h-[320px] w-full overflow-hidden" style={tableStyle}
   onPointerMove={event=>{if(!resizeDrag)return;const width=Math.max(88,Math.min(900,resizeDrag.startWidth+event.clientX-resizeDrag.startX));setWidths(current=>({...current,[resizeDrag.id]:width}));onColumnResize?.(resizeDrag.id,width);}}
   onPointerUp={()=>setResizeDrag(null)} onPointerCancel={()=>setResizeDrag(null)}>
  {/* Opaque DOM headers replace Glide's canvas titles while preserving interactive breadcrumbs. */}
  <div role="row" aria-label="Column headers" data-maestro-grid-header="true"
    className="absolute right-0 top-0 z-20 h-[34px] overflow-visible border-b bg-muted"
    style={{left:36}}>
   <div className="flex h-full w-max items-stretch" style={{transform:`translateX(${headerScrollOffset}px)`}}>
    {columns.map((column,index)=>{
     const gridColumn=gridColumns[index];
     const headerWidth=gridColumn&&"width" in gridColumn?gridColumn.width:column.width??190;
     const priority=orderedSorts.findIndex(item=>item.nodeId===column.sortNodeId);
     const active=priority>=0?orderedSorts[priority]:null;
     const kind=column.sortKind??"text";
     const choices=kind==="numeric"
       ? [{desc:false,Icon:ArrowDown01,label:"Numeric ascending"},{desc:true,Icon:ArrowDown10,label:"Numeric descending"}]
       : kind==="time"
         ? [{desc:false,Icon:ClockArrowUp,label:"Time ascending"},{desc:true,Icon:ClockArrowDown,label:"Time descending"}]
         : kind==="date"
           ? [{desc:false,Icon:CalendarArrowUp,label:"Date ascending"},{desc:true,Icon:CalendarArrowDown,label:"Date descending"}]
           : [{desc:false,Icon:ArrowDownAZ,label:"Text ascending"},{desc:true,Icon:ArrowDownZA,label:"Text descending"}];
     const activeChoice=choices.find(choice=>choice.desc===active?.desc);
     return <div key={column.id} role="columnheader" aria-label={column.label}
       aria-sort={active?(active.desc?"descending":"ascending"):"none"}
       className="group relative flex h-full shrink-0 items-center overflow-visible border-r border-border/60 px-1.5 text-left"
       style={{width:headerWidth,...(column.headerStyle??headerStyle),backgroundColor:"var(--muted)"}}>
      <div className="min-w-0 flex-1 overflow-hidden pr-8">{column.heading}</div>
      {column.sortNodeId&&onSortChange&&<div className="absolute right-1 top-0 z-30 flex h-full items-center">
       <button type="button" aria-label={active?choices.find(c=>c.desc===active.desc)?.label??"Sorted":"No sort"}
        title={active?`Priority ${priority+1} · ${activeChoice?.label}`:"No sort"}
        className="flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-haspopup="true" aria-expanded="false">
        {activeChoice?<activeChoice.Icon className="size-4" aria-hidden="true"/>:<CableCar className="size-4" aria-hidden="true"/>}
       </button>
       <div role="group" aria-label={`Sort options for ${column.label}`}
        className="absolute right-0 top-full z-50 hidden min-w-40 flex-col gap-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg group-hover:flex group-focus-within:flex">
        <button type="button" aria-pressed={!active}
         className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent"
         onClick={event=>{event.stopPropagation();onSortChange(column.sortNodeId!,false,kind,false,false);}}>
         <CableCar className="size-4" aria-hidden="true"/>No sort
        </button>
        {choices.map(({desc,Icon,label:choiceLabel})=><button key={choiceLabel} type="button"
         aria-pressed={active?.desc===desc}
         className="flex items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent"
         onClick={event=>{event.stopPropagation();onSortChange(column.sortNodeId!,desc,kind,event.shiftKey,true);}}>
         <Icon className="size-4" aria-hidden="true"/>{choiceLabel}
        </button>)}
       </div>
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
   headerHeight={34} rowHeight={42} minColumnWidth={88} maxColumnWidth={900}
   onVisibleRegionChanged={(_range,tx)=>setHeaderScrollOffset(tx)}
   onHeaderClicked={()=>{}}
   onColumnResize={(column,width)=>{if(column.id){setWidths(current=>({...current,[column.id!]:width}));onColumnResize?.(column.id,width);}}}
   onCellClicked={([column,rowIndex]:Item)=>{const row=rows[rowIndex];if(!row)return;const activate=row.cellValues?.[column]?.activate;if(activate)activate();else if(column===0)row.activate?.();}}
   smoothScrollX smoothScrollY
  />
 </div>;
}
