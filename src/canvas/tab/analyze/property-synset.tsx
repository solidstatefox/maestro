"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { InputGroup, InputGroupAddon, InputGroupText } from "@/components/ui/input-group";
import { ErrorDetails } from "@/components/ui/error-details";
import type { MaestroQueryViewCoordinator } from "@/lib/app-lifecycle/query-view-ownership";
import { createMaestroViewDiscoveryController } from "@/lib/app-lifecycle/view-discovery";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { readMaestroConcurrency } from "@/lib/maestro-concurrency";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { parseFctExecutionAddress } from "@/lib/fct-execution-address";
import { providerStorage } from "@/lib/maestro-storage";
import { serializeFctQuery } from "@/lib/fct-query-serialize";
import type { FctQueryTree } from "@/lib/fct-query";
import type { SparqlJsonResults } from "@/lib/fct-sparql-translator";
import { type PredicateSynsetAlgorithm } from "@/lib/fct-view-types";
import {graphCapabilityCache} from "@/lib/client-graph-capability-cache";
import { SYNSET_VERSION_QUERY, probeRuleAlignCapability, type SynsetCapability } from "@/lib/predicate-synset";
import { buildSynsetQuery, synsetCarrier, synsetTreeForRankedProperty, SYNSET_STORAGE_URI, SYNSET_SETTINGS, validSynsetSetting, type SynsetSettings } from "@/lib/property-synset-query";
import { PredicateQueryTray } from "./predicate-query-inspector";
import { traceFromFct, analyticalFctError, type QueryTrace } from "@/lib/predicate-query-diagnostics";
import { parseFctResponse } from "@/canvas/utils/fct-response";
import { PREDICATE_CLUSTERS_ANALYSIS_URI } from "@/lib/predicate-clusters-provider";
import { toLabel } from "@/lib/uri-labels";
import { loadTensorRegistry } from "@/lib/tensor/client-registry";
import { MUI, validateParameters, type Definition } from "@/lib/tensor/catalog";

type Row={uri:string;label:string;similarity:number};
type Option={definition:Definition;algorithm:PredicateSynsetAlgorithm;settings:SynsetSettings};
type Setup={settings:SynsetSettings;capability:SynsetCapability;options:Option[];personalError?:string};
const foregroundScope={tab:"analyze",ribbon:PREDICATE_CLUSTERS_ANALYSIS_URI} as const;
type Props={foregroundCoordinator:MaestroQueryViewCoordinator;foregroundGeneration:number;tree:FctQueryTree;predicate:string;ready:boolean;cancelled:boolean;revision:number;accountScope:string;onTrace:(slot:"synset-capability"|"synset-search",entries:QueryTrace)=>void};
const headers=(component:string)=>({"Content-Type":"application/json",...proxyDebugHeaders("property-synset",component)});
async function setup(tree:FctQueryTree,endpoint:string,accountScope:string,signal:AbortSignal,record:(entries:QueryTrace)=>void):Promise<Setup> {
  const storage=providerStorage(SYNSET_STORAGE_URI,accountScope);
  const settings={...SYNSET_SETTINGS};
  for(const key of Object.keys(settings) as (keyof SynsetSettings)[]) {
    signal.throwIfAborted();
    const saved=await storage.get(key);
    signal.throwIfAborted();
    if(saved===null) await storage.set(key,String(settings[key]));
    else {const value=saved.trim()?Number(saved):NaN;if(!validSynsetSetting(key,value)) throw new Error(`Invalid Sheet property synset setting: ${key}.`);settings[key]=value;}
  }
  const entries:QueryTrace=[];
  const capabilityCache=graphCapabilityCache(endpoint,null);
  const capability=await probeRuleAlignCapability(async query=>{
    entries.push({label:query === SYNSET_VERSION_QUERY ? "Synset version probe" : "Synset SPARQL-BI probe",query,language:"sparql",endpoint});
    if(!signal.aborted)record([...entries]);
    const response=await maestroQueryFetch("/proxy/api/sparql",{method:"POST",cache:"no-store",headers:{...headers("PropertySynset:Capability"),"x-maestro-view-tab":"analyze","x-maestro-view-ribbon":PREDICATE_CLUSTERS_ANALYSIS_URI,"x-maestro-component-retry":"1"},signal,body:JSON.stringify({addr:`@${endpoint}`,query})});
    const raw=await response.text();
    signal.throwIfAborted();
    if(response.status!==200 || response.headers.get("X-Maestro-Incomplete")==="true") throw new Error(`SPARQL-BI capability probe returned HTTP ${response.status}.\n${raw}`);
    const data=JSON.parse(raw) as SparqlJsonResults & {incomplete?:boolean;error?:string};
    if(data.incomplete || data.error || !Array.isArray(data.results?.bindings)) throw new Error(`${data.error || "Incomplete SPARQL-BI probe response."}\n${raw}`);
    return data;
  },signal,capabilityCache);
  if(capability.rulealign){capabilityCache.set("rulealign-v1",true);capabilityCache.set("synset-bi-v1",true);}
  // Eligibility metadata only. Actual synset queries are issued by the selected Analysis actor.
  const predicateEntryPoints=["predicate.relationAgreement",...(capability.rulealign?["predicate.rulealign"]:[])];
  const {registry,personalError}=await loadTensorRegistry(signal,{predicateEntryPoints},true,foregroundScope);
  signal.throwIfAborted();
  const options:Option[]=[];
  for(const definition of registry.definitions){
    const algorithm=definition.entryPoint==="predicate.relationAgreement"?"relation-agreement":definition.entryPoint==="predicate.rulealign"?"rulealign":null;
    if(!algorithm||!registry.isEligible(definition))continue;
    // Preserve Sheet values for the distributed profiles. Personal profiles
    // may supply their own defaults, but cannot change execution budgets.
    const defaults=definition.iri===MUI+(algorithm==="rulealign"?"RuleAlignSimilarity":"RelationAgreementSimilarity")?settings:{};
    try{const values=validateParameters(definition,defaults);const effective={...settings};for(const p of definition.parameters){const k=p.name as keyof SynsetSettings;const v=values[k];if(!(k in effective)||typeof v!=="number"||!validSynsetSetting(k,v))throw new Error("Unsupported Synset parameter");effective[k]=v;}options.push({definition,algorithm,settings:effective});}catch{/* A profile requiring unconfigured parameters is not eligible for this dialog. */}
  }
  return {settings,capability,options,personalError};
}
async function search(tree:FctQueryTree,algorithm:PredicateSynsetAlgorithm,settings:SynsetSettings,signal:AbortSignal,record:(entries:QueryTrace)=>void):Promise<Row[]> {
  const queryXml=buildSynsetQuery(tree,algorithm,settings);
  const fallback:QueryTrace=[{label:"Synset FCT (submitted)",query:queryXml,language:"xml"}];
  record(fallback);
  const response=await maestroQueryFetch("/proxy/api/fct",{method:"POST",cache:"no-store",headers:{...headers("PropertySynset:Search"),"x-maestro-view-tab":"analyze","x-maestro-view-ribbon":PREDICATE_CLUSTERS_ANALYSIS_URI,"x-maestro-concurrency":JSON.stringify(readMaestroConcurrency())},signal,body:JSON.stringify({queryXml})});
  const raw=await response.text();
  signal.throwIfAborted();
  record(traceFromFct(raw,fallback).map(entry=>({...entry,label:`Synset: ${entry.label}`})));
  if(response.status!==200) throw analyticalFctError(response.status,raw,"Property synset");
  const data=parseFctResponse(raw);
  if(data.incomplete || data.complete!=="yes" || data.viewType!=="properties-synset" || data.rows.length>settings.maxCandidates) throw analyticalFctError(response.status,raw,"Incomplete or invalid property synset response");
  const seen=new Set<string>();
  return data.rows.map(row=>{
    const p=row.find(c=>c.attributes.var==="c1");const score=row.find(c=>c.attributes.var==="similarity");
    const similarity=score?.value.trim()?Number(score.value):NaN;
    if(!p || p.termType!=="uri" || !p.value || p.value===synsetCarrier(tree)?.carrier.attributes.iri || seen.has(p.value) || !Number.isFinite(similarity) || similarity<=0 || similarity>1) throw new Error("Invalid property synset result.");
    seen.add(p.value);return {uri:p.value,label:p.label||toLabel(p.value),similarity};
  });
}
export function PropertySynsetButton(props:Props) {
  // Provider-owned dialog closes on query, selected predicate or account replacement.
  const source=useMemo(()=>{
    if(!props.ready || props.cancelled)return null;
    const tree=synsetTreeForRankedProperty(props.tree,props.predicate);
    if(!tree) return null;
    const carrier=synsetCarrier(tree);
    const endpoint=parseFctExecutionAddress(tree.attributes.addr??"")?.endpoint;
    return carrier&&endpoint?{tree,endpoint,iri:carrier.carrier.attributes.iri,xml:serializeFctQuery(tree)}:null;
  },[props.tree,props.predicate,props.ready,props.cancelled]);
  return source?<Launcher key={JSON.stringify([source.xml,props.accountScope,props.revision,props.foregroundGeneration])} {...props} tree={source.tree} endpoint={source.endpoint} iri={source.iri}/>:<Button type="button" variant="outline" size="sm" disabled title="Select a ranked property in a supported FCT scope">Property synonyms</Button>;
}
function Launcher(props:Props&{endpoint:string;iri:string}) {
  const [open,setOpen]=useState(false);
  return <><Button type="button" variant="outline" size="sm" disabled={!props.ready||props.cancelled} onClick={()=>setOpen(true)}>Property synonyms</Button>{open&&<SynsetDialog {...props} close={()=>setOpen(false)}/>}</>;
}
function SynsetDialog({tree,endpoint,iri,ready,cancelled,accountScope,onTrace,close,foregroundCoordinator,foregroundGeneration}:Props&{endpoint:string;iri:string;close:()=>void}) {
  const [selected,setSelected]=useState(MUI+"RelationAgreementSimilarity");
  const [page,setPage]=useState(0);
  const [capTrace,setCapTrace]=useState<QueryTrace>([]);
  const [searchTrace,setSearchTrace]=useState<QueryTrace>([]);
  const [capController]=useState(()=>createMaestroViewDiscoveryController<Setup>("maestro-property-synset-capability"));
  const [searchController]=useState(()=>createMaestroViewDiscoveryController<Row>("maestro-property-synset-search"));
  const cap=useSyncExternalStore(capController.subscribe,capController.getSnapshot,capController.getSnapshot);
  const result=useSyncExternalStore(searchController.subscribe,searchController.getSnapshot,searchController.getSnapshot);
  const attempt=useRef(0);
  useEffect(()=>{capController.start();searchController.start();return()=>{capController.stop();searchController.stop();};},[capController,searchController]);
  useEffect(()=>{
    if(cancelled||!ready){capController.cancel();searchController.cancel();return;}
    capController.discover(JSON.stringify([endpoint,accountScope,foregroundGeneration]),intent=>foregroundCoordinator.execute(foregroundScope,async signal=>[await setup(tree,endpoint,accountScope,signal,entries=>{if(!signal.aborted){setCapTrace(entries);onTrace("synset-capability",entries);}})],intent,foregroundGeneration));
  },[capController,searchController,tree,endpoint,accountScope,ready,cancelled,foregroundCoordinator,foregroundGeneration]);
  const config=cap.matches("ready")?cap.context.items[0]:undefined;
  const rulealign=config?.capability.rulealign===true;
  const option=config?.options.find(o=>o.definition.iri===selected)??config?.options[0];
  const allowed=ready&&!cancelled&&!!option;
  const run=()=>{if(!allowed||!option)return;setPage(0);searchController.discover(String(++attempt.current),intent=>foregroundCoordinator.execute(foregroundScope,signal=>search(tree,option.algorithm,option.settings,signal,entries=>{if(!signal.aborted){setSearchTrace(entries);onTrace("synset-search",entries.map(entry=>({...entry,label:`${option.algorithm} (${iri}): ${entry.label}`})));}}),intent,foregroundGeneration));};
  const rows=result.matches("ready")?result.context.items:[];
  const pending=result.matches("loading");
  return <Dialog open onOpenChange={open=>{if(!open)close();}}><DialogContent className="max-w-xl">
    <DialogHeader className="group/header"><div className="flex items-center gap-2"><DialogTitle>Property synset</DialogTitle><PredicateQueryTray entries={[...capTrace,...searchTrace]} label="Inspect synset queries"/></div><DialogDescription className="break-all">{iri}</DialogDescription></DialogHeader>
    <InputGroup><InputGroupAddon><InputGroupText>Algorithm</InputGroupText></InputGroupAddon><Select value={option?.definition.iri??""} disabled={!option||pending||cancelled} onValueChange={value=>{setSelected(value);searchController.inactive();setSearchTrace([]);onTrace("synset-search",[]);setPage(0);}}><SelectTrigger aria-label="Synset algorithm" className="min-w-0 flex-1 border-0 shadow-none"><SelectValue/></SelectTrigger><SelectContent>{config?.options.map(o=><SelectItem key={o.definition.iri} value={o.definition.iri}>{o.definition.label}</SelectItem>)}</SelectContent></Select></InputGroup>
    {cap.matches("loading")&&<p role="status" className="text-sm text-muted-foreground">Checking graph server capabilities…</p>}
    {config&&!rulealign&&<div className="text-xs text-muted-foreground">RuleAlign unavailable on this server. <ErrorDetails prefix="RuleAlign capability" error={config.capability.reason}/></div>}
    {rulealign&&<p className="text-xs text-muted-foreground">Verified Virtuoso {config?.capability.version} SPARQL-BI. Rules are mined on the graph server.</p>}
    {config?.personalError&&<ErrorDetails prefix="Personal Tensor registry" error={config.personalError}/>}
    {cap.context.error&&<ErrorDetails prefix="Synset settings" error={cap.context.error}/>}
    {result.context.error&&<ErrorDetails prefix="Property synset" error={result.context.error}/>}
    {pending&&<p role="status" className="text-sm text-muted-foreground">Finding synonyms on the graph server…</p>}
    {result.matches("cancelled")&&<p className="text-xs text-muted-foreground">Cancelled. Find synonyms to retry, or close the dialog.</p>}
    {result.matches("ready")&&(rows.length===0?<p className="text-sm text-muted-foreground">No qualifying synonyms.</p>:<><div className="max-h-80 overflow-auto"><table className="w-full text-sm"><thead><tr className="border-b"><th className="text-left font-medium">Property</th><th className="text-right font-medium">Similarity</th></tr></thead><tbody>{rows.slice(page*30,page*30+30).map(row=><tr key={row.uri} className="border-b"><td className="break-all py-1.5 pr-2" title={row.uri}>{row.label}<span className="block text-xs text-muted-foreground">{row.uri}</span></td><td className="text-right tabular-nums">{row.similarity.toFixed(4)}</td></tr>)}</tbody></table></div><div className="flex items-center justify-between text-xs"><Button type="button" size="sm" variant="outline" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Previous</Button>{page*30+1}–{Math.min(rows.length,page*30+30)} of {rows.length}<Button type="button" size="sm" variant="outline" disabled={(page+1)*30>=rows.length} onClick={()=>setPage(p=>p+1)}>Next</Button></div></>)}
    <DialogFooter><Button type="button" variant="outline" onClick={close}>Close</Button>{pending?<Button type="button" variant="outline" onClick={()=>searchController.cancel()}>Cancel search</Button>:<Button type="button" disabled={!allowed} onClick={run}>Find synonyms</Button>}</DialogFooter>
  </DialogContent></Dialog>;
}
