"use client";

import {useCallback,useEffect,useMemo,useState,isValidElement,type ReactNode,type CSSProperties} from "react";
import {CompactSelection,DataEditor,GridCellKind,getDefaultTheme,type GridCell,type GridColumn,type GridSelection,type Item,type Theme} from "@glideapps/glide-data-grid";
import { useTheme } from "next-themes";
import { useMaestroVisualTheme } from "@/components/theme-provider";

export type MaestroDataColumn={id:string;heading:ReactNode;label:string;width?:number;headerStyle?:CSSProperties};
export type MaestroDataCell={display:string;copy:string;bubbles?:string[];activate?:()=>void;align?:"left"|"center"|"right"};
export type MaestroDataRow={key:string;uri?:string;activate?:()=>void;cells:ReactNode[];cellValues?:MaestroDataCell[];sortValues?:string[];rowStyle?:CSSProperties};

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
function nodeTitle(node:ReactNode):string|undefined{
 if(!isValidElement(node))return undefined;
 const title=(node.props as {title?:unknown}).title;
 return typeof title==="string"&&title?title:undefined;
}
export function MaestroAnalysisDataTable({columns,rows,selectedKeys,onToggle,onToggleAll,label,onColumnResize,tableStyle,headerStyle,cellStyle,compactColumns=false}:{
 columns:MaestroDataColumn[];rows:MaestroDataRow[];selectedKeys:string[];
 onToggle:(key:string,checked:boolean)=>void;onToggleAll:(checked:boolean)=>void;label:string;
 headerStyle?:CSSProperties;cellStyle?:CSSProperties;tableStyle?:CSSProperties;compactColumns?:boolean;
 onColumnResize?:(id:string,width:number)=>void;
}){
 const [sort,setSort]=useState<{id:string;desc:boolean}|null>(null);
 const [widths,setWidths]=useState<Record<string,number>>({});
 const [activeSelection,setActiveSelection]=useState<GridSelection>({rows:CompactSelection.empty(),columns:CompactSelection.empty()});
 const { resolvedTheme } = useTheme();
 const { visualTheme } = useMaestroVisualTheme();
 const [theme,setTheme]=useState<Theme>(()=>getDefaultTheme(typeof document!=="undefined"&&document.documentElement.classList.contains("dark")));
 useEffect(()=>{const isDark=resolvedTheme==="dark"||(resolvedTheme===undefined&&document.documentElement.classList.contains("dark"));const styles=window.getComputedStyle(document.documentElement);const color=(token:string,fallback:string)=>styles.getPropertyValue(token).trim()||fallback;setTheme({...getDefaultTheme(isDark),accentColor:color("--primary","#2563eb"),accentFg:color("--primary-foreground","#ffffff"),accentLight:color("--accent","#dbeafe"),bgCell:color("--background","#ffffff"),bgCellMedium:color("--muted","#f1f5f9"),bgHeader:color("--secondary","#e2e8f0"),bgHeaderHovered:color("--accent","#dbeafe"),bgHeaderHasFocus:color("--accent","#dbeafe"),bgBubble:color("--muted","#f1f5f9"),bgBubbleSelected:color("--accent","#dbeafe"),bgSearchResult:color("--accent","#dbeafe"),bgIconHeader:color("--secondary","#e2e8f0"),fgIconHeader:color("--foreground","#111827"),textBubble:color("--foreground","#111827"),textDark:color("--foreground","#111827"),textMedium:color("--muted-foreground","#64748b"),textLight:color("--muted-foreground","#64748b"),textHeader:color("--foreground","#111827"),textHeaderSelected:color("--primary-foreground","#ffffff"),textGroupHeader:color("--foreground","#111827"),borderColor:color("--border","#cbd5e1"),horizontalBorderColor:color("--border","#cbd5e1"),drilldownBorder:color("--border","#cbd5e1"),linkColor:color("--primary","#2563eb")});},[resolvedTheme,visualTheme]);
 const sortedRows=useMemo(()=>{
  if(!sort)return rows;
  const index=columns.findIndex(column=>column.id===sort.id);
  if(index<0)return rows;
  return [...rows].sort((a,b)=>{
   const left=a.sortValues?.[index]??"",right=b.sortValues?.[index]??"";
   const result=left.localeCompare(right,undefined,{numeric:true,sensitivity:"base"});
   return sort.desc?-result:result;
  });
 },[rows,columns,sort]);
 const gridColumns=useMemo<GridColumn[]>(()=>columns.map(column=>({
  id:column.id,title:(nodeText(column.heading)||column.label)+(sort?.id===column.id?(sort.desc?" ↓":" ↑"):""),
  width:compactColumns?Math.min(column.width??190,columns.indexOf(column)===0?180:120):widths[column.id]??column.width??190,themeOverride:headerThemeFromStyle(column.headerStyle??headerStyle),
 })),[columns,sort,widths,headerStyle,compactColumns]);
 const selectedIndices=useMemo(()=>sortedRows.flatMap((row,index)=>selectedKeys.includes(row.key)?[index]:[]),[sortedRows,selectedKeys]);
 const gridSelection=useMemo<GridSelection>(()=>({...activeSelection,
  rows:selectedIndices.reduce((selection,index)=>selection.add(index),CompactSelection.empty()),
 }),[selectedIndices,activeSelection]);
 const getCellContent=useCallback(([column,rowIndex]:Item):GridCell=>{
  const row=sortedRows[rowIndex],cell=row?.cells[column];
  const source=row?.cellValues?.[column],text=source?.display??nodeText(cell),present=isValidElement(cell)&&(cell.props as {["aria-label"]?:string})["aria-label"]==="Present";
  const themeOverride=themeFromStyle({...cellStyle,...row?.rowStyle});
  if(source?.bubbles?.length)return {kind:GridCellKind.Bubble,data:source.bubbles,allowOverlay:false,copyData:source.copy,themeOverride};
  const displayData=present?"●":source?source.display:text||"—";
  const data=source?.copy??(column===0&&row?.uri?row.uri:(nodeTitle(cell)??text)||"");
  return {kind:GridCellKind.Text,data,displayData,allowOverlay:false,allowWrapping:true,readonly:true,hoverEffect:column===0,copyData:data,themeOverride,contentAlign:source?.align??(cellStyle?.textAlign==="right"||cellStyle?.textAlign==="center"?cellStyle.textAlign:"left"),verticalAlignment:"center"};
 },[sortedRows,cellStyle]);
 const handleSelection=useCallback((selection:GridSelection)=>{
  setActiveSelection(selection);
  const indices=selection.rows.toArray(),previous=gridSelection.rows.toArray();
  if(indices.length===previous.length&&indices.every((value,index)=>value===previous[index]))return;
  const selected=new Set(indices);
  if(selected.size===sortedRows.length){onToggleAll(true);return;}
  if(selected.size===0){onToggleAll(false);return;}
  sortedRows.forEach((row,index)=>onToggle(row.key,selected.has(index)));
 },[sortedRows,onToggle,onToggleAll,gridSelection]);
 return <div role="region" aria-label={label} className="h-full min-h-[320px] w-full overflow-hidden" style={tableStyle}>
  <DataEditor
   width="100%" height="100%" theme={theme} columns={gridColumns} rows={sortedRows.length} getCellContent={getCellContent}
   gridSelection={gridSelection} onGridSelectionChange={handleSelection}
   rowMarkers="checkbox" rowSelectionMode="multi" rowMarkerWidth={36}
   headerHeight={34} rowHeight={42} minColumnWidth={88} maxColumnWidth={900}
   onHeaderClicked={columnIndex=>{const column=columns[columnIndex];if(!column)return;setActiveSelection(current=>({...current,current:undefined}));setSort(current=>current?.id===column.id?{id:column.id,desc:!current.desc}:{id:column.id,desc:false});}}
   onColumnResize={(column,width)=>{if(column.id){setWidths(current=>({...current,[column.id!]:width}));onColumnResize?.(column.id,width);}}}
   onCellClicked={([column,rowIndex]:Item)=>{const row=sortedRows[rowIndex];if(!row)return;const activate=row.cellValues?.[column]?.activate;if(activate)activate();else if(column===0)row.activate?.();}}
   smoothScrollX smoothScrollY
  />
 </div>;
}
