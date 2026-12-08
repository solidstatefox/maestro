"use client";
import {useEffect,useMemo,useState,type ReactNode} from "react";
import {ArrowDown,ArrowUp,ChevronDown,ChevronRight,Plus,Trash2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {ErrorDetails} from "@/components/ui/error-details";
import {IncompleteWidgetIndicator} from "@/canvas/utils/incomplete-widget";
import type {WorkspaceController} from "@/canvas/utils/workspace-controller";
import {bindForegroundTask} from "@/lib/app-lifecycle/foreground-task";
import {SKOS_TREE_PERSPECTIVE_URI} from "@/lib/app-lifecycle/query-view-ownership";
import {foregroundSparqlTransport} from "@/lib/app-lifecycle/foreground-sparql";
import {readSkosPerspectiveData,type SkosAggregateCard,type SkosPerspectiveData} from "@/lib/skos-tree";
import {toLabel} from "@/lib/uri-labels";
const URI=SKOS_TREE_PERSPECTIVE_URI;
const number=(n:number)=>new Intl.NumberFormat(undefined,{maximumFractionDigits:3}).format(n);
export function SkosTreePerspective({workspace}:{workspace:WorkspaceController}){
 const [cards,setCards]=useState<SkosAggregateCard[]>([]),[nextId,setNextId]=useState(1),[closed,setClosed]=useState<Set<string>>(()=>new Set());
 const [result,setResult]=useState<{key:string;data:SkosPerspectiveData|null;error:string;loading:boolean}>({key:"",data:null,error:"",loading:false});
 const [retry,setRetry]=useState(0);
 const key=JSON.stringify([workspace.queryXml,cards,retry]);
 const task=useMemo(()=>bindForegroundTask(workspace.foregroundCoordinator,{tab:"view",ribbon:URI},workspace.foregroundGeneration),[workspace.foregroundCoordinator,workspace.foregroundGeneration]);
 const transport=useMemo(()=>foregroundSparqlTransport({tab:"view",ribbon:URI}),[]);
 useEffect(()=>{if(!workspace.foregroundCapabilities.perspective||workspace.queryExecutionCancelled){setResult({key,data:null,error:"",loading:false});return;}
  const controller=new AbortController();setResult({key,data:null,error:"",loading:true});
  void task(signal=>readSkosPerspectiveData(workspace.queryXml,cards,signal,transport),controller.signal)
   .then(data=>{if(!controller.signal.aborted)setResult({key,data,error:"",loading:false});})
   .catch(e=>{if(!controller.signal.aborted)setResult({key,data:null,error:e instanceof Error?e.message:String(e),loading:false});});
  return()=>controller.abort();
 },[key,workspace.queryXml,cards,workspace.foregroundCapabilities.perspective,workspace.queryExecutionCancelled,task,transport]);
 const current=result.key===key?result:null,data=current?.data??null,facets=data?.numericFacets??[];
 const edit=(id:string,patch:Partial<SkosAggregateCard>)=>setCards(items=>items.map(c=>c.id===id?{...c,...patch}:c));
 const move=(i:number,d:number)=>setCards(items=>{const j=i+d;if(j<0||j>=items.length)return items;const next=[...items];[next[i],next[j]]=[next[j],next[i]];return next;});
 const rows=(iri:string,path:ReadonlySet<string>,depth:number):ReactNode[]=>{
  if(path.has(iri)||!data)return [];
  const concept=data.hierarchy.concepts.get(iri);if(!concept)return [];
  const label=concept.label===iri?toLabel(iri,"OBJECT"):concept.label;
  const children=data.hierarchy.children.get(iri)??[],open=!closed.has(iri),next=new Set(path);next.add(iri);
  const own=data.numericOwn.get(iri),rolled=data.numericRollups.get(iri);
  return [<tr key={[...path,iri].join("|")} className="border-b hover:bg-muted/30">
   <td className="min-w-64 px-2 py-1.5" title={iri+(concept.schemes.length?" · "+concept.schemes.join(", "):"")}>
    <div className="flex items-center gap-1" style={{paddingInlineStart:depth*18}}>
     {children.length?<button type="button" className="size-5" aria-expanded={open} aria-label={(open?"Collapse ":"Expand ")+label} onClick={()=>setClosed(old=>{const n=new Set(old);if(n.has(iri))n.delete(iri);else n.add(iri);return n;})}>{open?<ChevronDown className="size-4"/>:<ChevronRight className="size-4"/>}</button>:<span className="size-5"/>}
     <span className="truncate font-medium">{label}</span>{concept.schemes.length>0&&<span className="ml-1 truncate text-[10px] text-muted-foreground">{concept.schemes.map(s=>data.hierarchy.schemeLabels.get(s)??toLabel(s,"OBJECT")).join(", ")}</span>}{concept.explicitTop&&<span className="text-[10px] text-muted-foreground">Top</span>}
    </div>
   </td>
   {facets.map(f=>{const samples=own?.get(f)??[],ownSum=samples.reduce((sum,sample)=>sum+sample.value,0),ownCount=samples.length,b=rolled?.get(f);return <td key={f} className="min-w-32 border-l px-2 py-1.5 text-right tabular-nums" title={"Own "+ownSum+" ("+ownCount+") · rolled "+(b?.sum??0)+" ("+(b?.count??0)+" unique samples)"}>{ownCount?number(ownSum):"—"} <span className="text-muted-foreground">/ {b?number(b.sum):"—"}</span></td>; })}</tr>,
   ...(open?children.flatMap(child=>rows(child,next,depth+1)):[])];
 };
 if(!workspace.foregroundCapabilities.perspective)return <p role="status" className="p-4 text-sm text-muted-foreground">{workspace.searchError||"Waiting for the current Results execution context…"}</p>;
 return <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="SKOS Tree perspective">
  <header className="flex items-center justify-between border-b px-3 py-2"><div><h2 className="text-sm font-semibold">SKOS Tree</h2><p className="text-xs text-muted-foreground">Current FCT scope · numeric columns show own / rolled sum</p></div><div className="flex items-center gap-2"><IncompleteWidgetIndicator source="SkosTree" localStatus={{incomplete:data?.incomplete===true,message:data?.incompleteMessage??"Virtuoso Anytime returned incomplete Tree results."}} onRetry={()=>setRetry(value=>value+1)}/>{current?.loading&&<span role="status" className="text-xs text-muted-foreground">Building Tree…</span>}</div></header>
  <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
   <section className="space-y-2 rounded-md border p-3"><div className="flex items-center justify-between"><div><h3 className="text-sm font-semibold">Aggregate cards</h3><p className="text-xs text-muted-foreground">Custom SPARQL aggregates, scoped to the active FCT. Maximum four.</p></div><Button size="sm" variant="outline" disabled={cards.length===4} onClick={()=>{const id="aggregate-"+nextId;setNextId(n=>n+1);setCards(a=>[...a,{id,label:"Aggregate "+(a.length+1),expression:"COUNT(DISTINCT ?focus)"}]);}}><Plus/>Add</Button></div>
    <div className="grid gap-2 md:grid-cols-2">{cards.map((c,i)=><div key={c.id} className="space-y-2 rounded border p-2">
     <div className="flex gap-1"><Input aria-label="Aggregate title" value={c.label} onChange={e=>edit(c.id,{label:e.target.value})}/><Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={!i} onClick={()=>move(i,-1)}><ArrowUp/></Button><Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i===cards.length-1} onClick={()=>move(i,1)}><ArrowDown/></Button><Button size="icon-sm" variant="ghost" aria-label="Remove aggregate" onClick={()=>setCards(a=>a.filter(x=>x.id!==c.id))}><Trash2/></Button></div>
     <Textarea rows={2} aria-label="SPARQL aggregate expression" value={c.expression} onChange={e=>edit(c.id,{expression:e.target.value})}/>
     <p className="text-xs text-muted-foreground" aria-live="polite">{current?.loading?"Calculating…":current?.error?"Unavailable":current?.data?.aggregates.get(c.id)??"—"}</p>
    </div>)}</div>
   </section>
   {current?.error&&<ErrorDetails prefix="SKOS Tree" error={current.error}/>}
   {data&&<div className="overflow-auto rounded border"><table className="w-full border-collapse text-xs"><thead className="sticky top-0 bg-muted"><tr><th className="border-b px-2 py-2 text-left">Concept / scheme</th>{facets.map(f=><th key={f} className="border-b border-l px-2 py-2 text-right" title={f}>{toLabel(f,"OBJECT")}<div className="font-normal text-muted-foreground">Own / rolled</div></th>)}</tr></thead><tbody>{data.hierarchy.roots.flatMap(root=>rows(root,new Set(),0))}</tbody></table></div>}
   {data&&facets.length===0&&<p className="text-xs text-muted-foreground">No numeric facets were found; the hierarchy remains available.</p>}
   {data&&data.hierarchy.roots.length===0&&<p className="text-sm text-muted-foreground">No SKOS hierarchy was found in the current FCT population.</p>}
   {data&&data.hierarchy.cycleEdges.length>0&&<p className="text-xs text-muted-foreground">{data.hierarchy.cycleEdges.length} cyclic edges are omitted from recursive display.</p>}
  </div>
 </div>;
}
