"use client";

import {useCallback,useEffect,useMemo,useState,isValidElement,type ReactNode,type CSSProperties} from "react";
import {CompactSelection,DataEditor,GridCellKind,getDefaultTheme,type GridCell,type GridColumn,type GridSelection,type Item,type Theme} from "@glideapps/glide-data-grid";
import { useTheme } from "next-themes";
import { useMaestroVisualTheme } from "@/components/theme-provider";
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
export function MaestroAnalysisDataTable({columns,rows,selectedKeys,onToggle,onToggleAll,label,onColumnResize,tableStyle,headerStyle,cellStyle,compactColumns=false,sort=null,sorts,onSortChange}:{
 columns:MaestroDataColumn[];rows:MaestroDataRow[];selectedKeys:string[];
 onToggle:(key:string,checked:boolean)=>void;onToggleAll:(checked:boolean)=>void;label:string;
 headerStyle?:CSSProperties;cellStyle?:CSSProperties;tableStyle?:CSSProperties;compactColumns?:boolean;
 onColumnResize?:(id:string,width:number)=>void;
 sort?:{nodeId:string;desc:boolean}|null;
 sorts?:readonly {nodeId:string;desc:boolean}[];
 onSortChange?:(nodeId:string,desc:boolean,kind?:FctSortKind,additive?:boolean)=>void;
}){
 const [widths,setWidths]=useState<Record<string,number>>({});
 const [headerScrollOffset,setHeaderScrollOffset]=useState(0);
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
  id:column.id,title:(nodeText(column.heading)||column.label)+(active?` ${position+1}${active.desc?" ↓":" ↑"}`:""),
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
 return <div role="region" aria-label={label} className="relative h-full min-h-[320px] w-full overflow-hidden" style={tableStyle}>
  {/* Keep the real breadcrumb React nodes interactive above Glide's canvas header.
      The visible-region transform keeps these DOM headers aligned while scrolling. */}
  <div role="row" aria-label="Column headers" data-maestro-grid-header="true"
    className="pointer-events-none absolute right-0 top-0 z-20 h-[34px] overflow-hidden border-b bg-muted/30"
    style={{left:36}}>
   <div className="flex h-full w-max items-stretch" style={{transform:`translateX(${headerScrollOffset}px)`}}>
    {columns.map((column,index)=>{
     const gridColumn=gridColumns[index];
     const headerWidth=gridColumn&&"width" in gridColumn?gridColumn.width:column.width??190;
     const priority=orderedSorts.findIndex(item=>item.nodeId===column.sortNodeId);
     const active=priority>=0?orderedSorts[priority]:null;
     return <div key={column.id} role="columnheader" aria-label={column.label}
       aria-sort={active?(active.desc?"descending":"ascending"):"none"}
       className="pointer-events-auto relative flex h-full shrink-0 items-center overflow-hidden border-r border-border/60 px-1.5 text-left"
       style={{width:headerWidth,...(column.headerStyle??headerStyle)}}
       onClick={event=>{const target=event.target;if(target instanceof Element&&target.closest("button,a,input,[role='button']"))return;handleHeaderSort(column,event.shiftKey);}}>
      <div className="min-w-0 flex-1 overflow-hidden pr-5">{column.heading}</div>
      {column.sortNodeId&&onSortChange&&<button type="button"
        aria-label={active?`Change sort direction for ${column.label}`:`Sort by ${column.label}`}
        title={active?`Priority ${priority+1} · ${active.desc?"Descending":"Ascending"} (Shift-click to reorder)`:"Sort (Shift-click to add secondary sort)"}
        className="absolute right-0 top-0 z-10 flex h-full min-w-7 items-center justify-center gap-0.5 bg-background/90 px-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={event=>handleHeaderSort(column,event.shiftKey)}>{active?`${priority+1}${active.desc?"↓":"↑"}`:"↕"}</button>}
     </div>;
    })}
   </div>
  </div>
  <DataEditor
   width="100%" height="100%" theme={theme} columns={gridColumns} rows={rows.length} getCellContent={getCellContent}
   gridSelection={gridSelection} onGridSelectionChange={handleSelection}
   rowMarkers="checkbox" rowSelectionMode="multi" rowMarkerWidth={36}
   headerHeight={34} rowHeight={42} minColumnWidth={88} maxColumnWidth={900}
   onVisibleRegionChanged={(_range,tx)=>setHeaderScrollOffset(tx)}
   onHeaderClicked={columnIndex=>{const column=columns[columnIndex];if(column)handleHeaderSort(column);}}
   onColumnResize={(column,width)=>{if(column.id){setWidths(current=>({...current,[column.id!]:width}));onColumnResize?.(column.id,width);}}}
   onCellClicked={([column,rowIndex]:Item)=>{const row=rows[rowIndex];if(!row)return;const activate=row.cellValues?.[column]?.activate;if(activate)activate();else if(column===0)row.activate?.();}}
   smoothScrollX smoothScrollY
  />
 </div>;
}
