"use client";
import {useEffect,useState,useRef,useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {ChevronDown,ChevronRight,Trash2,X,Plus,FolderSync,RefreshCw,ListChevronsUpDown,ListChevronsDownUp} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {ButtonGroup} from '@/components/ui/button-group';
import {Input} from '@/components/ui/input';
import {Label} from '@/components/ui/label';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from '@/components/ui/dialog';
import {ConfirmAction} from '@/components/ui/confirm-action';
import {Tooltip,TooltipContent,TooltipTrigger} from '@/components/ui/tooltip';
import {IncompleteWidgetIndicator} from "@/canvas/utils/incomplete-widget";
import {ErrorDetails} from '@/components/ui/error-details';
import {mutatePersonalGraph,deleteTensorGraphs,addPersonalSubgraph,readPersonalGraphs} from '@/lib/client-personal-graph-manager';
import type {PersonalContext} from '@/lib/client-personal-sparql';
import {personalGraphTree,graphAddressTree,graphServerTree,tensorGraphCounts,graphSubtreeTargets,graphStatisticKeys,branchGraphIds,setSubtreeExpanded,type PersonalGraphCount,type PersonalGraphNode,type GraphStatistics} from '@/lib/personal-graph-tree';
import {indexGraph,subgraphIri} from '@/lib/personal-graph-index';
import {GRAPH,resolveGraph} from '@/lib/constants/graphs';
import type {MaestroQueryScope} from '@/lib/app-lifecycle/query-view-ownership';
import {parseFctQueryXml} from '@/canvas/utils/query-controller';
import {graphServerHomeHref} from '@/lib/personal-graph-home';
import {parseFctExecutionAddress} from '@/lib/fct-execution-address';
import {graphServerInventoryContext,readGraphServerInventory,refreshGraphServerStatistics,type GraphServerInventoryContext} from '@/lib/client-graph-server-inventory';
type ShareNavigation={queryXml:string;openShareUrl:(url:string)=>boolean};
type Action={kind:'clear'|'delete';iri:string}|{kind:'all'};
const countText=(n:number|null)=>n===null?'—':n.toLocaleString();
const tableGrid='grid grid-cols-[minmax(10rem,1fr)_repeat(4,7rem)_180px] items-center gap-2';
const statisticLabels={count:'Triples',subjects:'?s',predicates:'?p',objects:'?o'};
const destructiveStyle='text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40';
type GraphNodeControls={closed:ReadonlySet<string>;onDisclosure:(iri:string)=>void;onSubtree:(node:PersonalGraphNode,expand:boolean)=>void;activeTarget:string|null;nodeErrors:ReadonlyMap<string,string>};
function GraphNode({node,personal,depth=0,busy,onAction,onAdd,onCount,homeHref,onNavigate,controls}:{node:PersonalGraphNode;personal?:PersonalContext;depth?:number;busy:boolean;onAction:(action:Action)=>void;onAdd:(iri:string)=>void;onCount:(iri:string)=>void;homeHref:(iri:string)=>string|undefined;onNavigate:(href:string)=>void;controls:GraphNodeControls}){
 const open=!controls.closed.has(node.iri);const branch=node.children.length>0;
 const expanded=branch&&branchGraphIds(node).every(id=>!controls.closed.has(id));
 const nodeError=controls.nodeErrors.get(node.iri);
 const loading=controls.activeTarget===node.iri;
 const index=personal?indexGraph(personal.base):undefined;
 const reserved=!!index&&(node.iri===index||node.iri.startsWith(index+'/')||node.iri.startsWith(index+'#'));
 const canAdd=!!personal&&!reserved;
 // Graph Manager has no bookmarked Status write context; hide actions that
 // the existing transport would refuse rather than offering inert controls.
 const canMutate=!!personal&&node.actual&&!reserved&&node.iri!==resolveGraph(GRAPH.STATUS,personal.base);
 const href=homeHref(node.iri);
 return <><div className={`${tableGrid} border-b py-1 text-sm`}>
  <div className="flex min-w-0 items-center gap-1" style={{paddingInlineStart:depth*16}}>{branch?<button type="button" aria-expanded={open} aria-label={`${open?'Collapse':'Expand'} ${node.label}`} className="size-5 shrink-0 rounded-sm focus-visible:ring-2" onClick={()=>controls.onDisclosure(node.iri)}>{open?<ChevronDown className="size-4"/>:<ChevronRight className="size-4"/>}</button>:<span className="size-5 shrink-0"/>}{href?<a href={href} aria-disabled={busy} title={node.iri} className={`truncate underline-offset-4 hover:underline focus-visible:underline ${branch?'font-medium':''}`} onClick={event=>{if(busy){event.preventDefault();return;}if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();onNavigate(href);}}>{node.label}</a>:<span className="truncate" title={node.iri}>{node.label}</span>}</div>
  {graphStatisticKeys.map(key=><span key={key} className="text-right tabular-nums" title={`${countText(node.statistics[key])} own ${statisticLabels[key]} · ${countText(node.rolled[key])} including descendants${key==='count'?'':' (sum of per-graph distinct counts)'}`}>{countText(node.rolled[key])}</span>)}
  <div className="flex items-center justify-end gap-1">{nodeError&&<ErrorDetails prefix={node.iri} error={nodeError} iconOnly onRetry={busy?undefined:()=>onCount(node.iri)}/>}<ButtonGroup className="shrink-0" aria-label={`Graph node controls for ${node.iri||node.label}`}>
   <Tooltip><TooltipTrigger render={<Button type="button" size="icon-sm" variant="outline" disabled={busy} aria-busy={loading} aria-label={`Refresh graph subtree ${node.iri||node.label}`} onClick={()=>onCount(node.iri)}>{loading?<RefreshCw className="size-4 animate-spin motion-reduce:animate-none"/>:<FolderSync className="size-4"/>}</Button>}/><TooltipContent>Refresh subtree and counts</TooltipContent></Tooltip>
   {branch&&<Tooltip><TooltipTrigger render={<Button type="button" size="icon-sm" variant="outline" aria-label={`${expanded?"Contract":"Expand"} entire subtree ${node.label}`} onClick={()=>controls.onSubtree(node,!expanded)}>{expanded?<ListChevronsDownUp className="size-4"/>:<ListChevronsUpDown className="size-4"/>}</Button>}/><TooltipContent>{expanded?"Contract entire subtree":"Expand entire subtree"}</TooltipContent></Tooltip>}
   {canAdd&&<Tooltip><TooltipTrigger render={<Button type="button" size="icon-sm" variant="outline" disabled={busy} aria-label={`Add subgraph under ${node.iri}`} onClick={()=>onAdd(node.iri)}><Plus className="size-4"/></Button>}/><TooltipContent>Add subgraph</TooltipContent></Tooltip>}
   {canMutate&&<><Tooltip><TooltipTrigger render={<Button type="button" size="icon-sm" variant="outline" className={destructiveStyle} disabled={busy} aria-label={`Clear ${node.iri}`} onClick={()=>onAction({kind:'clear',iri:node.iri})}><X className="size-4"/></Button>}/><TooltipContent>Clear graph</TooltipContent></Tooltip><Tooltip><TooltipTrigger render={<Button type="button" size="icon-sm" variant="outline" className={destructiveStyle} disabled={busy} aria-label={`Delete ${node.iri}`} onClick={()=>onAction({kind:'delete',iri:node.iri})}><Trash2 className="size-4"/></Button>}/><TooltipContent>Delete graph</TooltipContent></Tooltip></>}
  </ButtonGroup></div></div>{open&&node.children.map(child=><GraphNode key={child.iri} node={child} personal={personal} depth={depth+1} busy={busy} onAction={onAction} onAdd={onAdd} onCount={onCount} homeHref={homeHref} onNavigate={onNavigate} controls={controls}/>)}</>;
}
function Manager({signal,scope,navigation}:{signal:AbortSignal;scope:MaestroQueryScope;navigation:ShareNavigation}){
 const [ctx,setContext]=useState<GraphServerInventoryContext>();const [graphs,setGraphs]=useState<PersonalGraphCount[]>([]);const [busy,setBusy]=useState(true);const [error,setError]=useState('');const [inventoryValid,setInventoryValid]=useState(false);const [action,setAction]=useState<Action|null>(null);const lock=useRef(false);
 const [anytime,setAnytime]=useState("");
 const [closed,setClosed]=useState<Set<string>>(()=>new Set());const [activeTarget,setActiveTarget]=useState<string|null>(null);const [nodeErrors,setNodeErrors]=useState<Map<string,string>>(()=>new Map());
 const controls:GraphNodeControls={closed,activeTarget,nodeErrors,onDisclosure:iri=>setClosed(previous=>{const next=new Set(previous);if(next.has(iri))next.delete(iri);else next.add(iri);return next;}),onSubtree:(node,expand)=>setClosed(previous=>setSubtreeExpanded(previous,node,expand))};
 const [parent,setParent]=useState<string|null>(null),[suffix,setSuffix]=useState('');
 const sourceTree=useMemo(()=>parseFctQueryXml(navigation.queryXml),[navigation.queryXml]);
 const executionAddress=sourceTree?parseFctExecutionAddress(sourceTree.attributes.addr??''):null;
 const endpoint=executionAddress?.endpoint;
 const addressGraph=executionAddress?.graph??'';
 const homeHref=(iri:string)=>{if(!ctx||!sourceTree||signal.aborted)return undefined;try{return graphServerHomeHref(sourceTree,iri||'$ALL$',ctx.endpoint,window.location.href);}catch{return undefined;}};
 const navigate=(href:string)=>{if(signal.aborted||lock.current)return;try{if(!navigation.openShareUrl(href))throw new Error('Could not open the graph Home query.');}catch(e){if(!signal.aborted)setError(e instanceof Error?e.message:String(e));}};
 const refresh=async(measure=false,root='')=>{
  if(lock.current||signal.aborted)return;lock.current=true;setBusy(true);setInventoryValid(false);setError('');setActiveTarget(root);setAnytime("");
  try{
   if(!endpoint)throw new Error('Select a graph server.');const c=await graphServerInventoryContext(endpoint,signal,scope);signal.throwIfAborted();
   const sameScope=ctx?.endpoint===c.endpoint&&ctx?.personal?.base===c.personal?.base;
   if(!sameScope){setGraphs([]);setNodeErrors(new Map());setClosed(new Set());}
   setContext(c);if(!root&&c.personal)setActiveTarget(c.personal.base);
   // Public measurements are browser-local. Keep them when the refreshed
   // metadata has no replacement value, but never carry over another server.
   const old=new Map((sameScope&&!c.personal?graphs:[]).map(row=>[row.iri,row]));
   const retain=(rows:PersonalGraphCount[])=>rows.map(row=>{const prior=old.get(row.iri);if(!prior||prior.incomplete)return row;const next={...row};for(const key of graphStatisticKeys){if(next[key]==null&&prior[key]!=null)next[key]=prior[key];}if(!next.incomplete)for(const key of ['subjects','predicates','objects'] as const){if(next.count!==null&&next[key]!=null&&next[key]>next.count)next[key]=null;}return next;});
   let inventoryComplete=true;const report=(message:string)=>{inventoryComplete=false;if(!signal.aborted){setAnytime(previous=>[previous,message].filter(Boolean).join("\n"));}};
   let rows=retain(await readGraphServerInventory(c,signal,scope,measure,page=>{if(!signal.aborted)setGraphs(retain(page));},report));signal.throwIfAborted();setGraphs(rows);setInventoryValid(inventoryComplete);
   const known=new Set(rows.map(row=>row.iri));setNodeErrors(previous=>new Map([...previous].filter(([iri])=>known.has(iri))));
   if(measure&&(!c.personal||inventoryComplete)){
    const index=c.personal?indexGraph(c.personal.base):undefined;
    const targets=graphSubtreeTargets(rows,root);const ordered=targets.filter(g=>g!==index);if(index&&targets.includes(index))ordered.push(index);
    const measured=new Map<string,Required<GraphStatistics>>(),unpersisted=new Set<string>();
    const setNodeError=(iri:string,error:string)=>setNodeErrors(previous=>{const next=new Map(previous);if(error)next.set(iri,error);else next.delete(iri);return next;});
    for(const iri of ordered){signal.throwIfAborted();setActiveTarget(iri);const previous=rows.find(row=>row.iri===iri)!;
     try{const result=await refreshGraphServerStatistics(c,iri,previous,signal,scope);signal.throwIfAborted();measured.set(iri,result.statistics);if(result.errors.some(e=>e.startsWith("Index statistics write:"))||result.incomplete)unpersisted.add(iri);if(result.incomplete){setInventoryValid(false);setAnytime(previous=>[previous,result.errors.join("\n")||"One or more graph statistics are incomplete."].filter(Boolean).join("\n"));}setGraphs(current=>current.map(row=>row.iri===iri?{...row,...result.statistics,incomplete:!!result.incomplete}:row));setNodeError(iri,result.incomplete?result.errors.filter(e=>!/incomplete response|incomplete result|Anytime|S1TAT/i.test(e)).join('\n\n'):result.errors.join('\n\n'));}
     catch(e){signal.throwIfAborted();setNodeError(iri,e instanceof Error?e.message:String(e));}
    }
    if(c.personal&&inventoryComplete){
     // Revalidate authoritative catalog after writes. Local statistics for the
     // self-index are valid only while its measured triple count agrees.
     rows=await readGraphServerInventory(c,signal,scope,false,undefined,report);signal.throwIfAborted();
     const self=index?measured.get(index):undefined;
     setGraphs(rows.map(row=>unpersisted.has(row.iri)?{...row,...measured.get(row.iri),incomplete:true}:row.iri===index&&self&&self.count===row.count?{...row,...self}:row));if(!inventoryComplete)setInventoryValid(false);
    }
   }
  }catch(e){if(!signal.aborted){setInventoryValid(false);setError(e instanceof Error?e.message:String(e));}}
  finally{lock.current=false;if(!signal.aborted){setBusy(false);setActiveTarget(null);}}
 };
 useEffect(()=>{void refresh();},[signal]);
 const run=async(work:(context:PersonalContext)=>Promise<unknown>)=>{
  if(!ctx?.personal||!inventoryValid||lock.current||signal.aborted||!endpoint)return;lock.current=true;setBusy(true);setInventoryValid(false);setError('');let failure='';
  try{const fresh=await graphServerInventoryContext(endpoint,signal,scope);if(!fresh.personal||fresh.personal.base!==ctx.personal.base||fresh.personal.session!==ctx.personal.session)throw new Error('Personal graph server write authority changed.');await work(fresh.personal);}catch(e){failure=e instanceof Error?e.message:String(e);}
  try{const fresh=await graphServerInventoryContext(endpoint,signal,scope);const rows=await readGraphServerInventory(fresh,signal,scope);if(!signal.aborted){setContext(fresh);setGraphs(rows);setInventoryValid(true);}}catch(e){failure=[failure,e instanceof Error?e.message:String(e)].filter(Boolean).join('\n');}finally{lock.current=false;if(!signal.aborted){setBusy(false);setError(failure);}}
 };
 const personal=ctx?.personal;
  const tree=ctx
    ? addressGraph && addressGraph !== "$ALL$"
      ? graphAddressTree(addressGraph, graphs)
      : personal
        ? personalGraphTree(personal.base, graphs)
        : graphServerTree(ctx.endpoint, graphs)
    : undefined;
  const tensor=personal?tensorGraphCounts(personal.base,graphs):[];
 const tensorTotal=tensor.some(g=>g.count===null)?null:tensor.reduce((n,g)=>n+(g.count??0),0);
 let proposed:string|undefined;let suffixError='';if(personal&&parent&&suffix){try{proposed=subgraphIri(personal.base,parent,suffix);if(graphs.some(g=>g.iri===proposed)){suffixError='That graph is already registered.';proposed=undefined;}}catch(e){suffixError=e instanceof Error?e.message:String(e);}}
 const add=()=>{if(!parent||!proposed)return;const p=parent,s=suffix;setParent(null);void run(c=>addPersonalSubgraph(c,p,s,signal,scope));};
 const confirm=()=>{if(!action)return;const a=action;void run(async c=>{if(a.kind==='all')return deleteTensorGraphs(c,signal,scope);const latest=await readPersonalGraphs(c,signal,scope);if(!latest.some(g=>g.iri===a.iri))throw new Error('The graph is no longer registered.');return mutatePersonalGraph(c,a.iri,a.kind,signal,scope);});};
 return <section className="min-h-0 flex-1 space-y-3 overflow-auto p-4" aria-label="Graph Manager" data-maestro-graph-manager="true">
  <header className="flex items-center justify-between gap-2"><div><h2 className="font-semibold">Graph Manager</h2>{ctx&&<p className="text-xs text-muted-foreground break-all">{ctx.endpoint} · {personal?'Personal':'Read-only'}</p>}{busy&&!inventoryValid&&<p role="status" className="text-xs text-muted-foreground">Loading inventory · {graphs.length.toLocaleString()} graphs loaded</p>}</div></header>
  {personal&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"><div><h3 className="font-medium">Tensor Results</h3><p className="text-sm tabular-nums">{(inventoryValid||!!anytime)?(tensorTotal===null?'Unknown total':`${countText(tensorTotal)} triples`):busy?"Reading…":"Unavailable"}</p></div>{tensor.length>0&&inventoryValid&&<Button variant="destructive" disabled={busy} onClick={()=>setAction({kind:'all'})}><Trash2/>Clear All</Button>}</div>}
  {error&&<ErrorDetails prefix="Graph Manager" error={error} onRetry={()=>void refresh(true)}/>}
  {ctx?.notice&&<p className="text-xs text-muted-foreground">{ctx.notice}</p>}

  <div className="min-w-[53rem]"><div className={`${tableGrid} border-b border-border bg-muted/70 py-2 text-xs font-semibold text-foreground`}><span className="flex items-center gap-1"><IncompleteWidgetIndicator source="GraphManager" localStatus={{incomplete:!!anytime,message:anytime}} onRetry={()=>void refresh(true,personal?.base??"")}/>Graph</span>{graphStatisticKeys.map(key=><span key={key} className="text-right">{statisticLabels[key]}</span>)}<span/></div>
  {tree&&ctx&&<GraphNode node={tree} personal={inventoryValid?personal:undefined} busy={busy} onAction={setAction} onAdd={iri=>{setSuffix('');setParent(iri);}} onCount={iri=>void refresh(true,iri)} homeHref={homeHref} onNavigate={navigate} controls={controls}/>}
  {inventoryValid&&!personal&&!graphs.length&&<p className="py-2 text-sm text-muted-foreground">No named graphs found. Use refresh to attempt named graph discovery when published descriptions are absent.</p>}</div>
  {personal&&<><Dialog open={parent!==null} onOpenChange={open=>{if(!open)setParent(null);}}><DialogContent><DialogHeader><DialogTitle>Add subgraph</DialogTitle><DialogDescription>Register a subgraph under {parent}. Enter only its suffix; metadata will be written to your personal graph index.</DialogDescription></DialogHeader><form onSubmit={e=>{e.preventDefault();add();}} className="space-y-3"><Label htmlFor="graph-suffix">Graph suffix</Label><Input id="graph-suffix" autoFocus value={suffix} onChange={e=>setSuffix(e.target.value)} aria-invalid={!!suffixError} placeholder="my-graph"/><p className="break-all text-xs text-muted-foreground">{suffixError||proposed||`${parent??''}/…`}</p><DialogFooter><Button type="button" variant="outline" onClick={()=>setParent(null)}>Cancel</Button><Button type="submit" disabled={!proposed||busy}><Plus/>Add</Button></DialogFooter></form></DialogContent></Dialog>
  <ConfirmAction open={action!==null} onClose={()=>setAction(null)} onConfirm={confirm} title={action?.kind==='all'?'Clear all Tensor results?':action?.kind==='clear'?'Clear graph?':'Delete graph?'} description={action?.kind==='all'?'Delete all indexed Tensor result graphs under /tensor/r/. Unregistered graphs and the Tensor registry are not affected.':action?`${action.kind==='clear'?'Remove all triples from':'Drop and unregister'} ${action.iri}. Descendant graphs are not affected.`:''} action={action?.kind==='all'?'Clear All':action?.kind==='clear'?'Clear':'Delete'}/></>}
 </section>;
}
export function mountPersonalGraphManager(target:HTMLElement,signal:AbortSignal,scope:MaestroQueryScope,navigation:ShareNavigation){signal.throwIfAborted();const root=createRoot(target);signal.addEventListener('abort',()=>queueMicrotask(()=>root.unmount()),{once:true});root.render(<Manager signal={signal} scope={scope} navigation={navigation}/>);}
?graphAddressTree(addressGraph,graphs):(personal?personalGraphTree(personal.base,graphs):graphServerTree(ctx.endpoint,graphs))):undefined;
 const tensor=personal?tensorGraphCounts(personal.base,graphs):[];
 const tensorTotal=tensor.some(g=>g.count===null)?null:tensor.reduce((n,g)=>n+(g.count??0),0);
 let proposed:string|undefined;let suffixError='';if(personal&&parent&&suffix){try{proposed=subgraphIri(personal.base,parent,suffix);if(graphs.some(g=>g.iri===proposed)){suffixError='That graph is already registered.';proposed=undefined;}}catch(e){suffixError=e instanceof Error?e.message:String(e);}}
 const add=()=>{if(!parent||!proposed)return;const p=parent,s=suffix;setParent(null);void run(c=>addPersonalSubgraph(c,p,s,signal,scope));};
 const confirm=()=>{if(!action)return;const a=action;void run(async c=>{if(a.kind==='all')return deleteTensorGraphs(c,signal,scope);const latest=await readPersonalGraphs(c,signal,scope);if(!latest.some(g=>g.iri===a.iri))throw new Error('The graph is no longer registered.');return mutatePersonalGraph(c,a.iri,a.kind,signal,scope);});};
 return <section className="min-h-0 flex-1 space-y-3 overflow-auto p-4" aria-label="Graph Manager" data-maestro-graph-manager="true">
  <header className="flex items-center justify-between gap-2"><div><h2 className="font-semibold">Graph Manager</h2>{ctx&&<p className="text-xs text-muted-foreground break-all">{ctx.endpoint} · {personal?'Personal':'Read-only'}</p>}{busy&&!inventoryValid&&<p role="status" className="text-xs text-muted-foreground">Loading inventory · {graphs.length.toLocaleString()} graphs loaded</p>}</div></header>
  {personal&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"><div><h3 className="font-medium">Tensor Results</h3><p className="text-sm tabular-nums">{(inventoryValid||!!anytime)?(tensorTotal===null?'Unknown total':`${countText(tensorTotal)} triples`):busy?"Reading…":"Unavailable"}</p></div>{tensor.length>0&&inventoryValid&&<Button variant="destructive" disabled={busy} onClick={()=>setAction({kind:'all'})}><Trash2/>Clear All</Button>}</div>}
  {error&&<ErrorDetails prefix="Graph Manager" error={error} onRetry={()=>void refresh(true)}/>}
  {ctx?.notice&&<p className="text-xs text-muted-foreground">{ctx.notice}</p>}

  <div className="min-w-[53rem]"><div className={`${tableGrid} border-b border-border bg-muted/70 py-2 text-xs font-semibold text-foreground`}><span className="flex items-center gap-1"><IncompleteWidgetIndicator source="GraphManager" localStatus={{incomplete:!!anytime,message:anytime}} onRetry={()=>void refresh(true,personal?.base??"")}/>Graph</span>{graphStatisticKeys.map(key=><span key={key} className="text-right">{statisticLabels[key]}</span>)}<span/></div>
  {tree&&ctx&&<GraphNode node={tree} personal={inventoryValid?personal:undefined} busy={busy} onAction={setAction} onAdd={iri=>{setSuffix('');setParent(iri);}} onCount={iri=>void refresh(true,iri)} homeHref={homeHref} onNavigate={navigate} controls={controls}/>}
  {inventoryValid&&!personal&&!graphs.length&&<p className="py-2 text-sm text-muted-foreground">No named graphs found. Use refresh to attempt named graph discovery when published descriptions are absent.</p>}</div>
  {personal&&<><Dialog open={parent!==null} onOpenChange={open=>{if(!open)setParent(null);}}><DialogContent><DialogHeader><DialogTitle>Add subgraph</DialogTitle><DialogDescription>Register a subgraph under {parent}. Enter only its suffix; metadata will be written to your personal graph index.</DialogDescription></DialogHeader><form onSubmit={e=>{e.preventDefault();add();}} className="space-y-3"><Label htmlFor="graph-suffix">Graph suffix</Label><Input id="graph-suffix" autoFocus value={suffix} onChange={e=>setSuffix(e.target.value)} aria-invalid={!!suffixError} placeholder="my-graph"/><p className="break-all text-xs text-muted-foreground">{suffixError||proposed||`${parent??''}/…`}</p><DialogFooter><Button type="button" variant="outline" onClick={()=>setParent(null)}>Cancel</Button><Button type="submit" disabled={!proposed||busy}><Plus/>Add</Button></DialogFooter></form></DialogContent></Dialog>
  <ConfirmAction open={action!==null} onClose={()=>setAction(null)} onConfirm={confirm} title={action?.kind==='all'?'Clear all Tensor results?':action?.kind==='clear'?'Clear graph?':'Delete graph?'} description={action?.kind==='all'?'Delete all indexed Tensor result graphs under /tensor/r/. Unregistered graphs and the Tensor registry are not affected.':action?`${action.kind==='clear'?'Remove all triples from':'Drop and unregister'} ${action.iri}. Descendant graphs are not affected.`:''} action={action?.kind==='all'?'Clear All':action?.kind==='clear'?'Clear':'Delete'}/></>}
 </section>;
}
export function mountPersonalGraphManager(target:HTMLElement,signal:AbortSignal,scope:MaestroQueryScope,navigation:ShareNavigation){signal.throwIfAborted();const root=createRoot(target);signal.addEventListener('abort',()=>queueMicrotask(()=>root.unmount()),{once:true});root.render(<Manager signal={signal} scope={scope} navigation={navigation}/>);}
