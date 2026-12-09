"use client";
import {useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {ArrowDown,ArrowUp,ChevronDown,ChevronRight,Plus,Trash2,Folder,File} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {ErrorDetails} from "@/components/ui/error-details";
import {IncompleteWidgetIndicator} from "@/canvas/utils/incomplete-widget";
import type {WorkspaceController} from "@/canvas/utils/workspace-controller";
import {SKOS_TREE_PERSPECTIVE_URI} from "@/lib/app-lifecycle/query-view-ownership";
import {foregroundSparqlTransport} from "@/lib/app-lifecycle/foreground-sparql";
import {readTreePerspectiveData,readWebDavChildren,readWebDavAvailability,type TreeAggregateCard,type TreePerspectiveData,type WebDavResource} from "@/lib/tree-perspective";
import {toLabel} from "@/lib/uri-labels";
const URI=SKOS_TREE_PERSPECTIVE_URI;
const number=(n:number)=>new Intl.NumberFormat(undefined,{maximumFractionDigits:3}).format(n);
export function TreePerspective({workspace}:{workspace:WorkspaceController}){
 const [cards,setCards]=useState<TreeAggregateCard[]>([]),[nextId,setNextId]=useState(1),[closed,setClosed]=useState<Set<string>>(()=>new Set());
 const [result,setResult]=useState<{key:string;data:TreePerspectiveData|null;error:string;loading:boolean}>({key:"",data:null,error:"",loading:false});
 const [retry,setRetry]=useState(0);
 const [webDavState,setWebDavState]=useState<{key:string;available:boolean}>({key:"",available:false});
 const [sourceMode,setSourceMode]=useState<"tree"|"dav">("tree");
 const [davRoot,setDavRoot]=useState("");
 const [davNodes,setDavNodes]=useState<Map<string,WebDavResource>>(new Map());
 const [davChildren,setDavChildren]=useState<Map<string,string[]>>(new Map());
 const [davExpanded,setDavExpanded]=useState<Set<string>>(new Set());
 const [davLoading,setDavLoading]=useState<Set<string>>(new Set());
 const [davErrors,setDavErrors]=useState<Map<string,string>>(new Map());
 const [selectedDavUri,setSelectedDavUri]=useState("");
 const davControllers=useRef(new Map<string,AbortController>());
 useEffect(()=>()=>{for(const controller of davControllers.current.values())controller.abort();davControllers.current.clear();},[]);
 const loadDavChildren=(uri:string,force=false)=>{
  if(!force&&(davChildren.has(uri)||davLoading.has(uri)||davControllers.current.has(uri)))return;
  davControllers.current.get(uri)?.abort();
  const controller=new AbortController();davControllers.current.set(uri,controller);
  setDavLoading(current=>new Set(current).add(uri));setDavErrors(current=>{const next=new Map(current);next.delete(uri);return next;});
  void readWebDavChildren(uri,controller.signal).then(entries=>{
   if(controller.signal.aborted)return;
   setDavNodes(current=>{const next=new Map(current);for(const entry of entries)next.set(entry.href,entry);return next;});
   setDavChildren(current=>new Map(current).set(uri,entries.map(entry=>entry.href)));
  }).catch(error=>{
   if(!controller.signal.aborted)setDavErrors(current=>new Map(current).set(uri,error instanceof Error?error.message:String(error)));
  }).finally(()=>{
   if(davControllers.current.get(uri)===controller)davControllers.current.delete(uri);
   if(!controller.signal.aborted)setDavLoading(current=>{const next=new Set(current);next.delete(uri);return next;});
  });
 };
 const openDavCollection=()=>{
  let url:URL;try{url=new URL(davRoot.trim());}catch{setDavErrors(new Map([["root","Enter a valid WebDAV collection URI."]]));return;}
  if(url.protocol!=="http:"&&url.protocol!=="https:"){setDavErrors(new Map([["root","WebDAV requires an HTTP or HTTPS URI."]]));return;}
  const uri=url.toString(),parts=url.pathname.split("/").filter(Boolean);let label=url.host;try{label=decodeURIComponent(parts.at(-1)??url.host);}catch{label=parts.at(-1)??url.host;}
  for(const pending of davControllers.current.values())pending.abort();davControllers.current.clear();setDavRoot(uri);setSelectedDavUri(uri);setDavNodes(new Map([[uri,{href:uri,displayName:label,collection:true}]]));setDavChildren(new Map());setDavErrors(new Map());setDavExpanded(new Set([uri]));setDavLoading(new Set());loadDavChildren(uri,true);
 };
 const toggleDavCollection=(uri:string)=>{
  const wasOpen=davExpanded.has(uri);
  setDavExpanded(current=>{const next=new Set(current);if(wasOpen)next.delete(uri);else next.add(uri);return next;});
  if(!wasOpen)loadDavChildren(uri);
 };
 const key=JSON.stringify([workspace.queryXml,cards,retry]);
   const transport=useMemo(()=>foregroundSparqlTransport({tab:"view",ribbon:`perspectives:${URI}`}),[]);
  useEffect(()=>{
   if(!workspace.queryXml.trim()){setWebDavState({key:workspace.queryXml,available:false});return;}
   const controller=new AbortController();
   void readWebDavAvailability(workspace.queryXml,controller.signal,transport).then(available=>{
    if(!controller.signal.aborted)setWebDavState({key:workspace.queryXml,available});
   }).catch(()=>{if(!controller.signal.aborted)setWebDavState({key:workspace.queryXml,available:false});});
   return()=>controller.abort();
  },[workspace.queryXml,transport]);
  const webDavAvailable=webDavState.key===workspace.queryXml&&webDavState.available;
  useEffect(()=>{if(!webDavAvailable&&sourceMode==="dav")setSourceMode("tree");},[webDavAvailable,sourceMode]);
 useEffect(()=>{
  if(sourceMode!=="tree"||!workspace.queryXml.trim()){setResult({key,data:null,error:"",loading:false});return;}
  const controller=new AbortController();setResult({key,data:null,error:"",loading:true});
  void readTreePerspectiveData(workspace.queryXml,cards,controller.signal,transport)
   .then(data=>{if(!controller.signal.aborted)setResult({key,data,error:"",loading:false});})
   .catch(e=>{if(!controller.signal.aborted)setResult({key,data:null,error:e instanceof Error?e.message:String(e),loading:false});});
  return()=>controller.abort();
 },[key,workspace.queryXml,cards,transport,sourceMode]);
 const current=result.key===key?result:null,data=current?.data??null,facets=data?.numericFacets??[];
 const edit=(id:string,patch:Partial<TreeAggregateCard>)=>setCards(items=>items.map(c=>c.id===id?{...c,...patch}:c));
 const move=(i:number,d:number)=>setCards(items=>{const j=i+d;if(j<0||j>=items.length)return items;const next=[...items];[next[i],next[j]]=[next[j],next[i]];return next;});
 const rows=(iri:string,path:ReadonlySet<string>,depth:number):ReactNode[]=>{
  if(path.has(iri))return [];
  if(sourceMode==="dav"){
   const resource=davNodes.get(iri);if(!resource)return [];
   const children=davChildren.get(iri)??[],open=davExpanded.has(iri),next=new Set(path);next.add(iri);
   const details=[resource.contentLength!==undefined?number(resource.contentLength)+" bytes":"",resource.lastModified??"",resource.contentType??""].filter(Boolean).join(" · ");
   return [<tr key={[...path,iri].join("|")} aria-selected={selectedDavUri===iri} className={`border-b hover:bg-muted/30 ${selectedDavUri===iri?"bg-accent/60":""}`}>
    <td className="min-w-64 px-2 py-1.5" title={iri}><div className="flex items-center gap-1" style={{paddingInlineStart:depth*18}}>
     {resource.collection?<button type="button" className="size-5" aria-expanded={open} aria-label={(open?"Collapse ":"Expand ")+resource.displayName} onClick={()=>toggleDavCollection(iri)}>{open?<ChevronDown className="size-4"/>:<ChevronRight className="size-4"/>}</button>:<span className="size-5"/>}
     {resource.collection?<Folder className="size-4 shrink-0 text-amber-600"/>:<File className="size-4 shrink-0 text-muted-foreground"/>}
     <button type="button" aria-pressed={selectedDavUri===iri} onClick={()=>setSelectedDavUri(iri)} className="min-w-0 truncate text-left font-medium hover:underline">{resource.displayName}</button>
     {davLoading.has(iri)&&<span className="text-[10px] text-muted-foreground">Loading…</span>}
    </div></td><td className="break-all px-2 py-1.5 text-[10px] text-muted-foreground" title={iri}>{details||iri}
     {davErrors.has(iri)&&<span className="ml-2 text-destructive">{davErrors.get(iri)} <button type="button" className="underline" onClick={()=>loadDavChildren(iri,true)}>Retry</button></span>}
    </td></tr>,
    ...(open?children.flatMap(child=>rows(child,next,depth+1)):[])];
  }
  if(!data)return [];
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
 return <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label={sourceMode==="tree"?"Tree perspective":"WebDAV Tree perspective"}>
  <header className="flex items-center justify-between border-b px-3 py-2"><div><h2 className="text-sm font-semibold">{sourceMode==="tree"?"Tree":"WebDAV Tree"}</h2><p className="text-xs text-muted-foreground">{sourceMode==="tree"?"Current FCT scope · numeric columns show own / rolled sum":"Authenticated WebDAV collection browser · lazy Depth: 1 enumeration"}</p></div><div className="flex items-center gap-2">{sourceMode==="tree"&&<IncompleteWidgetIndicator source="Tree" localStatus={{incomplete:data?.incomplete===true,message:data?.incompleteMessage??"Virtuoso Anytime returned incomplete Tree results."}} onRetry={()=>setRetry(value=>value+1)}/>}{sourceMode==="tree"&&current?.loading&&<span role="status" className="text-xs text-muted-foreground">Building Tree…</span>}</div></header>
  <div className="flex items-center gap-2 border-b px-3 py-2">
   <Button size="sm" variant={sourceMode==="tree"?"default":"outline"} onClick={()=>setSourceMode("tree")}>Tree</Button>
   {webDavAvailable&&<Button size="sm" variant={sourceMode==="dav"?"default":"outline"} onClick={()=>setSourceMode("dav")}>WebDAV</Button>}
  </div>
  <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
   {sourceMode==="dav"&&<section className="flex flex-wrap items-end gap-2 rounded-md border p-3">
    <div className="min-w-64 flex-1 space-y-1"><label className="text-xs font-medium" htmlFor="maestro-webdav-root">WebDAV collection URI</label><Input id="maestro-webdav-root" value={davRoot} onChange={event=>setDavRoot(event.target.value)} placeholder="https://server.example/DAV/home/user/"/></div>
    <Button size="sm" onClick={openDavCollection}>Open collection</Button>
    {davErrors.get("root")&&<ErrorDetails prefix="WebDAV" error={davErrors.get("root")!}/>}
   </section>}
   {sourceMode==="tree"&&workspace.queryXml.trim()&&<section className="space-y-2 rounded-md border p-3"><div className="flex items-center justify-between"><div><h3 className="text-sm font-semibold">Aggregate cards</h3><p className="text-xs text-muted-foreground">Custom SPARQL aggregates, scoped to the active FCT. Maximum four.</p></div><Button size="sm" variant="outline" disabled={cards.length===4} onClick={()=>{const id="aggregate-"+nextId;setNextId(n=>n+1);setCards(a=>[...a,{id,label:"Aggregate "+(a.length+1),expression:"COUNT(DISTINCT ?focus)"}]);}}><Plus/>Add</Button></div>
    <div className="grid gap-2 md:grid-cols-2">{cards.map((c,i)=><div key={c.id} className="space-y-2 rounded border p-2">
     <div className="flex gap-1"><Input aria-label="Aggregate title" value={c.label} onChange={e=>edit(c.id,{label:e.target.value})}/><Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={!i} onClick={()=>move(i,-1)}><ArrowUp/></Button><Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i===cards.length-1} onClick={()=>move(i,1)}><ArrowDown/></Button><Button size="icon-sm" variant="ghost" aria-label="Remove aggregate" onClick={()=>setCards(a=>a.filter(x=>x.id!==c.id))}><Trash2/></Button></div>
     <Textarea rows={2} aria-label="SPARQL aggregate expression" value={c.expression} onChange={e=>edit(c.id,{expression:e.target.value})}/>
     <p className="text-xs text-muted-foreground" aria-live="polite">{current?.loading?"Calculating…":current?.error?"Unavailable":current?.data?.aggregates.get(c.id)??"—"}</p>
    </div>)}</div>
   </section>}
   {sourceMode==="tree"&&!workspace.queryXml.trim()&&<p role="status" className="text-sm text-muted-foreground">Waiting for the current FCT query…</p>}{sourceMode==="tree"&&current?.error&&<ErrorDetails prefix="Tree" error={current.error}/>}
   {sourceMode==="tree"&&data&&<div className="overflow-auto rounded border"><table className="w-full border-collapse text-xs"><thead className="sticky top-0 bg-muted"><tr><th className="border-b px-2 py-2 text-left">Resource / hierarchy</th>{facets.map(f=><th key={f} className="border-b border-l px-2 py-2 text-right" title={f}>{toLabel(f,"OBJECT")}<div className="font-normal text-muted-foreground">Own / rolled</div></th>)}</tr></thead><tbody>{data.hierarchy.roots.flatMap(root=>rows(root,new Set(),0))}</tbody></table></div>}
   {sourceMode==="tree"&&data&&facets.length===0&&<p className="text-xs text-muted-foreground">No numeric facets were found; the hierarchy remains available.</p>}
   {sourceMode==="tree"&&data&&data.hierarchy.roots.length===0&&<p className="text-sm text-muted-foreground">No hierarchy was found in the current FCT population.</p>}
   {sourceMode==="tree"&&data&&data.hierarchy.cycleEdges.length>0&&<p className="text-xs text-muted-foreground">{data.hierarchy.cycleEdges.length} cyclic edges are omitted from recursive display.</p>}
   {sourceMode==="dav"&&davRoot&&<div className="overflow-auto rounded border"><table className="w-full border-collapse text-xs"><thead className="sticky top-0 bg-muted"><tr><th className="border-b px-2 py-2 text-left">WebDAV resource</th><th className="border-b px-2 py-2 text-left">Properties</th></tr></thead><tbody>{rows(davRoot,new Set(),0)}</tbody></table></div>}{selectedDavUri&&davNodes.get(selectedDavUri)&&<section className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-xs" aria-label="Selected WebDAV resource"><div className="min-w-0"><h3 className="font-semibold">{davNodes.get(selectedDavUri)!.displayName}</h3><p className="break-all text-muted-foreground">{selectedDavUri}</p></div><a href={selectedDavUri} target="_blank" rel="noreferrer" className="shrink-0 rounded border px-2 py-1 font-medium hover:bg-accent">Open resource</a></section>}
   {sourceMode==="dav"&&!davRoot&&<p className="text-sm text-muted-foreground">Enter a WebDAV collection URI to browse its immediate children.</p>}
  </div>
 </div>;
}

export const SkosTreePerspective = TreePerspective;
