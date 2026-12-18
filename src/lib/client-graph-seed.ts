"use client";
/** Build-time RDF archives are static files. At login the browser owns the
 * graph import sequence and talks to the graph server using SPARQL Update.
 * The Next.js host never reads graph/ at request time or seeds user accounts. */
import { SPARQL_UPDATE_MAX_BYTES } from "../constants";
import { GRAPH, resolveGraph, type GraphKey } from "@/constants";
import { personalContext, selectPersonal, updatePersonal, type PersonalRows, type PersonalTransportAuthority } from "@/lib/client-personal-sparql";
import type { MaestroQueryScope } from "./app-lifecycle/query-view-ownership";
import { invalidateClientStatusMachines } from "@/lib/status-machine-client";
import { createBlankNodeLabelAllocator } from "@/lib/bnode";
import { MUI_NS } from "@/lib/personal-status-vocabulary";
import { graphForPrefix, loadPersonalAuthSession } from "@/lib/personal-auth";
import { destinationSeedDigest } from "@/lib/graph-seed-content-digest";
import { readSessionHydration, updateSessionSnapshot } from "@/lib/client-digest-session";
import { checkOpenApiSeedManifest } from "@/lib/service-client";

import type { SeedTerm as Term, SeedTriple as Triple } from "./seed-rdf-types";
export type { SeedTerm, SeedTriple } from "./seed-rdf-types";
type Asset = {file:string; destination:string; digest:string; triples:Triple[]};
type Entry = {file:string;asset:string;destination:string};
const PREFIX="/maestro-seed/";
const BASE_PLACEHOLDER="https://seed.maestro.invalid/base";
const MUI_PROVIDER=`${MUI_NS}Provider`;
const RDF_TYPE="http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const enc=(value:string)=>value.replace(/[\u0000-\u0020<>"{}|^`\\]/g,char=>`\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4,"0")}`);
const iri=(value:string)=>`<${enc(value)}>`;
function literal(term:Term):string {
  const value=term.value.replace(/[\\"\n\r\t\u0000-\u001f\u007f]/g,char=>{
    switch(char){case "\\":return "\\\\";case '"':return '\\"';case "\n":return "\\n";case "\r":return "\\r";case "\t":return "\\t";
      default:return `\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4,"0")}`;}
  });
  if(term.language)return `"${value}"@${term.language}`;
  const datatype=term.datatype?.value;
  if(datatype&&datatype!=="http://www.w3.org/2001/XMLSchema#string"&&datatype!==`${RDF_TYPE.slice(0,RDF_TYPE.lastIndexOf('#')+1)}langString`)
    return `"${value}"^^${iri(datatype)}`;
  return `"${value}"`;
}
async function staticJson<T>(url:string):Promise<T> {
  // The browser HTTP cache handles immutable content-addressed assets. Do not
  // put CacheStorage.open()/match() ahead of fetch: those APIs are not
  // AbortSignal-aware, so a slow cache lookup can consume the fetch timeout
  // and make a healthy local static asset look like a network timeout.
  const immutable=/(?:^|\/)[a-f0-9]{64}\.json$/.test(url);
  let lastError:unknown;
  // Cold starts, transient browser cache stalls, and concurrent startup
  // downloads can time out. Retry once with a fresh deadline and bypass cache.
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await fetch(url,{
        cache:immutable?(attempt===0?"force-cache":"reload"):"no-store",
        signal:AbortSignal.timeout(30_000),
      });
      if(!response.ok)throw new Error(`Missing static graph-seed asset ${url} (HTTP ${response.status}). Run prebuild.`);
      return await response.json() as T;
    }catch(error){
      lastError=error;
      const retryable=error instanceof TypeError||(typeof error==="object"&&error!==null&&"name" in error&&error.name==="TimeoutError");
      if(attempt===0&&retryable)continue;
      throw error;
    }
  }
  throw lastError;
}
function target(base:string,destination:string):string {
  // Asset destinations are stable graph registry keys; an absolute IRI is
  // accepted only for externally authored immutable seed destinations.
  if(/^[a-z][a-z\d+.-]*:[^\s<>"{}|^`\\]+$/i.test(destination))return destination;
  if(!Object.values(GRAPH).includes(destination as GraphKey))throw new Error(`Unknown graph registry key: ${destination}`);
  return resolveGraph(destination as GraphKey,base);
}

/** Static RDF is a browser resource, not an authenticated graph write.
 * Hydrate it once on page load, independently of the personal session. A
 * failed fetch is retriable and never blocks public browsing or login. */
let browserManifest:Promise<Entry[]>|null=null;
let browserAssets:Promise<Array<{entry:Entry;asset:Asset}>>|null=null;
let tensorBrowserAssets:Promise<Array<{entry:Entry;asset:Asset}>>|null=null;
function browserGraphManifest():Promise<Entry[]> {
  if(browserManifest)return browserManifest;
  browserManifest=(async()=>{
    let manifest:Entry[];
    try {
      manifest=await staticJson<Entry[]>(`${PREFIX}manifest.json`);
    } catch(error) {
      throw new Error(`Static graph-seed manifest request failed before any graph-server request: ${error instanceof Error ? error.name+": "+error.message : String(error)}`,{cause:error});
    }
    if(!Array.isArray(manifest)||!manifest.length)throw new Error("No static graph-seed manifest entries.");
    return manifest.filter(entry=>!["graphserver-seed.ttl","eu-data/endpoints.ttl"].includes(entry.file));
  })().catch(error=>{browserManifest=null;throw error;});
  return browserManifest;
}
async function loadBrowserAssets(entries:Entry[],allEntries:Entry[]):Promise<Array<{entry:Entry;asset:Asset}>> {
  const assets:Array<{entry:Entry;asset:Asset}>=new Array(entries.length);
  let cursor=0;
  const worker=async()=>{
    for(;;){
      const index=cursor++;
      if(index>=entries.length)return;
      const entry=entries[index];
      if(!/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/.test(entry.file)||
        !/^[a-f0-9]{64}\.json$/.test(entry.asset))throw new Error("Unsafe static graph-seed entry.");
      let asset:Asset;
      try {
        asset=await staticJson<Asset>(`${PREFIX}${entry.asset}`);
      } catch(error) {
        throw new Error(`Static graph-seed asset request failed for ${entry.file} (${PREFIX}${entry.asset}) before any graph-server request: ${error instanceof Error ? error.name+": "+error.message : String(error)}`,{cause:error});
      }
      if(asset.file!==entry.file||asset.destination!==entry.destination||
        !/^sha256:[0-9a-f]{64}$/.test(asset.digest)||!Array.isArray(asset.triples))
        throw new Error(`Invalid graph-seed asset for ${entry.file}.`);
      assets[index]={entry,asset};
    }
  };
  await Promise.all(Array.from({length:Math.min(4,entries.length)},()=>worker()));
  if(typeof caches!=="undefined")void caches.open("maestro-rdf-assets-v2").then(async cache=>{
    const live=new Set(allEntries.map(entry=>`${PREFIX}${entry.asset}`));
    for(const request of await cache.keys())if(!live.has(new URL(request.url).pathname))await cache.delete(request);
  }).catch(()=>{});
  return assets;
}
/** Ordinary startup loads every distributed graph except the optional Tensor catalog. */
function browserGraphAssets():Promise<Array<{entry:Entry;asset:Asset}>> {
  if(browserAssets)return browserAssets;
  browserAssets=browserGraphManifest().then(entries=>loadBrowserAssets(entries.filter(entry=>entry.destination!==GRAPH.TENSOR),entries))
    .catch(error=>{browserAssets=null;throw error;});
  return browserAssets;
}
/** Tensor definitions are fetched only by the Resemblance/Axis registry path. */
function tensorBrowserGraphAssets():Promise<Array<{entry:Entry;asset:Asset}>> {
  if(tensorBrowserAssets)return tensorBrowserAssets;
  tensorBrowserAssets=browserGraphManifest().then(entries=>loadBrowserAssets(entries.filter(entry=>entry.destination===GRAPH.TENSOR),entries))
    .catch(error=>{tensorBrowserAssets=null;throw error;});
  return tensorBrowserAssets;
}
/** May run before authentication: no personalContext, SPARQL or credentials. */
export async function initializeBrowserGraphAssets():Promise<void>{await browserGraphAssets();}

/** Shared already-loaded asset snapshot. Blank node labels are scoped to their source document. */
export async function readBrowserSeedTriples(destination:GraphKey,signal?:AbortSignal):Promise<Triple[]> {
  const assets=await (destination===GRAPH.TENSOR?tensorBrowserGraphAssets():browserGraphAssets()); signal?.throwIfAborted();
  return assets.filter(({entry})=>entry.destination===destination).flatMap(({entry,asset})=>{
    const copy=(t:Term):Term=>({...t,value:t.termType==="BlankNode"?`${entry.file}:${t.value}`:t.value,...(t.datatype?{datatype:{...t.datatype}}:{})});
    return asset.triples.map(t=>({subject:copy(t.subject),predicate:copy(t.predicate),object:copy(t.object)}));
  });
}
type Document={entry:Entry;graph:string;triples:Triple[];digest:string};
export type SeedPlan={base:string;documents:Document[];desired:Map<string,string>;revision:string};
export type SeedResult={revision:string;changedGraphs:string[];graphRevisions:Record<string,string>};
function resolvedValue(value:string,graph:string,base:string):string {
  return value.replace(/^urn:maestro:graph:([\s\S]*)$/,(_match,suffix:string)=>`${base}${suffix}`).replace(BASE_PLACEHOLDER,graph);
}
/** Static preparation can occur before the initial Digest challenge. */
async function prepareSeedFromAssets(graphPrefix:string,signal:AbortSignal|undefined,assets:Promise<Array<{entry:Entry;asset:Asset}>>):Promise<SeedPlan> {
  const base=graphForPrefix(graphPrefix);
  const entries=await assets;
  const documents:Array<Document>=[];
  const groups=new Map<string,Array<{file:string;digest:string}>>();
  for(const {entry,asset} of entries){
    signal?.throwIfAborted();
    const graph=target(base,entry.destination);
    // Only distributed graph definitions are writable by this synchronizer.
    if(![GRAPH.SHACL_POLICIES,GRAPH.ONTOLOGY_CACHE,GRAPH.STATE_MACHINES,GRAPH.OTC_TRANSCODERS,GRAPH.GRAPHS,GRAPH.BUILDER,GRAPH.TENSOR].some(key=>resolveGraph(key,base)===graph))throw new Error(`Unmanaged seed destination: ${graph}`);
    const triples=[...asset.triples];
    for(const resource of new Set(triples.filter(t=>t.predicate.value===RDF_TYPE&&t.object.value===MUI_PROVIDER&&t.subject.termType==="NamedNode").map(t=>t.subject.value)))
      triples.push({subject:{termType:"NamedNode",value:resource},predicate:{termType:"NamedNode",value:`${MUI_NS}implementationDigest`},object:{termType:"Literal",value:asset.digest}});
    // Local per-graph revisions are compared with the browser snapshot before
    // any authenticated graph write; no graph-store digest query is issued.
    documents.push({entry,graph,triples,digest:asset.digest});
    const current=groups.get(graph)??[];current.push({file:entry.file,digest:asset.digest});groups.set(graph,current);
  }
  const desired=new Map<string,string>();
  for(const [graph,items] of groups){
    // Force one builder-graph reconciliation after introducing obsolete-resource
    // cleanup; older seeders could advance the marker while leaving renamed
    // builder resources behind.
    const strategy=graph===resolveGraph(GRAPH.BUILDER,base)?"managed-builder-resources-v2":"managed-definition-slots-v1";
    desired.set(graph,await destinationSeedDigest(items,strategy));
  }
  const revision=await destinationSeedDigest([...desired].map(([file,digest])=>({file,digest})));
  return {base,documents,desired,revision};
}
/** Login seed excludes Tensor definitions; they are synchronized on first Resemblance/Axis use. */
export function preparePersonalSeed(graphPrefix:string,signal?:AbortSignal):Promise<SeedPlan> {
  return prepareSeedFromAssets(graphPrefix,signal,browserGraphAssets());
}
/** Dedicated Tensor seed plan, invoked only under an approved View mount. */
export function preparePersonalTensorSeed(graphPrefix:string,signal?:AbortSignal):Promise<SeedPlan> {
  return prepareSeedFromAssets(graphPrefix,signal,tensorBrowserGraphAssets());
}
/** Build a canonical local RDF index for each packaged graph. The index is
 * used to validate rooted blank-node trees before replacement writes. */
const BUILDER_NS="https://w3id.org/maestro/sparql-builder#";
const XSD="http://www.w3.org/2001/XMLSchema#";
const LANG_STRING=RDF_TYPE.replace(/type$/,"langString");
const slotKey=(s:string,p:string)=>JSON.stringify([s,p]);
function termKey(t:Term):string {
  if(t.termType!=="Literal")return JSON.stringify([t.termType,t.value]);
  const lang=t.language?.toLowerCase()??"",dt=t.datatype?.value??(lang?LANG_STRING:`${XSD}string`);
  let v=t.value;
  // Virtuoso can canonicalize numeric and boolean lexical forms. Compare
  // integer/decimal values without losing precision through JS Number.
  if(dt===`${XSD}integer`&&/^[+-]?\d+$/.test(v))v=BigInt(v).toString();
  else if(dt===`${XSD}decimal`&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v)){
    const negative=v.startsWith("-");const [whole,fraction=""]=v.replace(/^[+-]/,"").split(".");
    const w=whole.replace(/^0+/,"")||"0",f=fraction.replace(/0+$/,"");v=`${negative&&(w!=="0"||f)?"-":""}${w}${f?`.${f}`:""}`;
  }else if((dt===`${XSD}double`||dt===`${XSD}float`)&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)&&Number.isFinite(Number(v)))v=String(Number(v));
  else if(dt===`${XSD}boolean`&&["true","false","1","0"].includes(v))v=String(v==="true"||v==="1");
  return JSON.stringify(["Literal",v,dt,lang]);
}
type Slot={s:Term;p:Term;objects:Map<string,Term>};
function indexSeedTriples(triples:readonly Triple[]){
  const slots=new Map<string,Slot>(),blank=new Map<string,Triple[]>(),incoming=new Map<string,number>();
  const seen=new Set<string>();
  for(const t of triples){
    const k=JSON.stringify([termKey(t.subject),termKey(t.predicate),termKey(t.object)]);
    if(seen.has(k))continue;seen.add(k);
    if(t.object.termType==="BlankNode")incoming.set(t.object.value,(incoming.get(t.object.value)??0)+1);
    if(t.subject.termType==="BlankNode"){
      const children=blank.get(t.subject.value)??[];children.push(t);blank.set(t.subject.value,children);continue;
    }
    const id=slotKey(t.subject.value,t.predicate.value);let slot=slots.get(id);
    if(!slot){slot={s:t.subject,p:t.predicate,objects:new Map()};slots.set(id,slot);}
    slot.objects.set(termKey(t.object),t.object);
  }
  return {slots,blank,incoming};
}
type SeedIndex=ReturnType<typeof indexSeedTriples>&{managedSubjectPrefixes?:readonly string[]};
/** Compare a rooted RDF blank-node tree independently of its response-local
 * label. Shared/cyclic remote structures cannot be mistaken for a tree. */
function blankTree(index:SeedIndex,root:Term):{key:string;triples:Triple[]}|null {
  const seen=new Set<string>(),triples:Triple[]=[];
  const visit=(node:Term,depth:number):string|null=>{
    if(node.termType!=="BlankNode")return termKey(node);
    if(depth>64||seen.has(node.value)||index.incoming.get(node.value)!==1)return null;
    seen.add(node.value);
    const children:string[]=[];
    for(const t of index.blank.get(node.value)??[]){
      triples.push(t);const object=visit(t.object,depth+1);if(object===null)return null;
      children.push(`${t.predicate.value.length}:${t.predicate.value}${object.length}:${object}`);
    }
    return `B${children.sort().map(child=>`${child.length}:${child}`).join("")}`;
  };
  const key=visit(root,0);return key===null?null:{key,triples};
}
function desiredSeedIndex(plan:SeedPlan,graph:string):SeedIndex {
  const triples:Triple[]=[];
  for(const doc of plan.documents.filter(doc=>doc.graph===graph)){
    const term=(t:Term):Term=>({...t,value:t.termType==="BlankNode"?JSON.stringify([doc.entry.file,t.value]):resolvedValue(t.value,graph,plan.base)});
    for(const t of doc.triples)triples.push({subject:term(t.subject),predicate:term(t.predicate),object:term(t.object)});
  }
  const index=indexSeedTriples(triples),reachable=new Set<string>();
  const rdfValue=RDF_TYPE.replace(/type$/,"value"),templateContent=`${MUI_NS}templateContent`;
  for(const slot of index.slots.values()){
    // The two XSLT predicates are one logical managed slot. An obsolete
    // alternative is removed only when it actually exists in the graph.
    if([rdfValue,templateContent].includes(slot.p.value)&&[...slot.objects.values()].some(t=>t.termType==="Literal"&&/xsl:(stylesheet|transform)/.test(t.value))){
      for(const p of [rdfValue,templateContent])if(!index.slots.has(slotKey(slot.s.value,p)))index.slots.set(slotKey(slot.s.value,p),{s:slot.s,p:{termType:"NamedNode",value:p},objects:new Map()});
    }
    for(const o of slot.objects.values())if(o.termType==="BlankNode"){
      const tree=blankTree(index,o);if(!tree)throw new Error("Distributed seed requires rooted, non-shared blank-node trees.");
      reachable.add(o.value);for(const t of tree.triples)reachable.add(t.subject.value);
    }
  }
  if([...index.blank.keys()].some(b=>!reachable.has(b)))throw new Error("Distributed seed contains an unrooted blank-node definition.");
  const managedSubjectPrefixes=graph===resolveGraph(GRAPH.BUILDER,plan.base)?[BUILDER_NS]:[];
  return {...index,managedSubjectPrefixes};
}
/** Read a single complete response from the changed destination graph.
 * The count is a separate UNION row, not a join against the triples. This
 * avoids repeating a large subject-IN filter and avoids repeating the count
 * per triple. Scope managed subjects locally after validating completeness;
 * blank node labels remain consistent within this one response. */
export function seedDefinitionSelect(graph:string,desired:SeedIndex):string {
  if(!desired.slots.size)throw new Error("Managed seed has no named subjects.");
  const subjects=[...new Set([...desired.slots.values()].map(slot=>slot.s.value))].map(iri);
  const filters=[`?s IN (${subjects.join(" ")})`,`isBlank(?s)`,`isBlank(?o)`,...(desired.managedSubjectPrefixes??[]).map(prefix=>`STRSTARTS(STR(?s), ${literal({termType:"Literal",value:prefix})})`)];
  const pattern=`GRAPH ${iri(graph)} { ?s ?p ?o . FILTER(${filters.join(" || ")}) }`;
  return `SELECT ?s ?p ?o ?total WHERE { { SELECT (COUNT(*) AS ?total) WHERE { ${pattern} } } UNION { ${pattern} } }`;
}
export function parseSeedDefinitions(rows:PersonalRows,desired:SeedIndex):SeedIndex {
  const counts=rows.filter(r=>r.total!==undefined);
  const total=counts[0]?.total?.value;
  if(counts.length!==1||counts[0].s||counts[0].p||counts[0].o||typeof total!=="string"||!/^\d+$/.test(total)||!Number.isSafeInteger(Number(total)))throw new Error("Missing or inconsistent managed definition count.");
  const evidence=rows.filter(r=>r.total===undefined);
  if(evidence.length!==Number(total))throw new Error(`Incomplete managed definition result: expected ${total}, received ${evidence.length}.`);
  const subjects=new Set([...desired.slots.values()].map(s=>s.s.value));
  const managedSubjectPrefixes=desired.managedSubjectPrefixes??[];
  const term=(b:PersonalRows[number][string]|undefined):Term=>{
    if(typeof b?.value!=="string")throw new Error("Invalid managed definition RDF binding.");
    if(b.type==="uri")return {termType:"NamedNode",value:b.value};
    if(b.type==="bnode")return {termType:"BlankNode",value:b.value};
    if(b.type==="literal"||b.type==="typed-literal")return {termType:"Literal",value:b.value,...(b.datatype?{datatype:{value:b.datatype}}:{}),...(b["xml:lang"]?{language:b["xml:lang"]}:{})};
    throw new Error("Unknown managed definition RDF term.");
  };
  const triples=evidence.map(r=>{
    const subject=term(r.s),predicate=term(r.p),object=term(r.o);
    if(subject.termType==="Literal"||predicate.termType!=="NamedNode")throw new Error("Unexpected managed definition subject or predicate.");
    return {subject,predicate,object};
  });
  // Unmanaged named subjects are read but not reconciled. Retain blank
  // subjects exactly as in the previous managed-snapshot contract.
  const index=indexSeedTriples(triples.filter(t=>t.subject.termType==="BlankNode"||t.object.termType==="BlankNode"||subjects.has(t.subject.value)||managedSubjectPrefixes.some(prefix=>t.subject.value.startsWith(prefix))));
  return {...index,managedSubjectPrefixes};
}
type SeedDelta={groundDeletes:Triple[];blankDeletes:Slot[];insertUnits:Triple[][]};
/** Slot reconciliation is finer than document replacement: unchanged RDF is
 * never rewritten, even in a changed document or after an interrupted seed. */
function managedSeedDelta(desired:SeedIndex,actual:SeedIndex):SeedDelta {
  const groundDeletes:Triple[]=[],blankDeletes:Slot[]=[],insertUnits:Triple[][]=[];
  for(const [key,slot] of desired.slots){
    const remote=actual.slots.get(key)?.objects??new Map<string,Term>();
    const edge=(object:Term):Triple=>({subject:slot.s,predicate:slot.p,object});
    for(const [k,o] of remote)if(o.termType!=="BlankNode"&&!slot.objects.has(k))groundDeletes.push(edge(o));
    for(const [k,o] of slot.objects)if(o.termType!=="BlankNode"&&!remote.has(k))insertUnits.push([edge(o)]);
    const wanted=[...slot.objects.values()].filter(t=>t.termType==="BlankNode").map(root=>({root,tree:blankTree(desired,root)!}));
    const pending=[...wanted];let extra=false;
    for(const root of remote.values())if(root.termType==="BlankNode"){
      const tree=blankTree(actual,root),match=tree?pending.findIndex(item=>item.tree.key===tree.key):-1;
      if(match<0)extra=true;else pending.splice(match,1);
    }
    // Missing trees are inserted as complete units. Only if a stale or extra
    // blank link exists must that slot be detached and reconstructed. No
    // response-local blank-node labels are sent to the server in a DELETE.
    if(extra)blankDeletes.push(slot);
    for(const {root,tree} of extra?wanted:pending)insertUnits.push([edge(root),...tree.triples]);
  }
  // The builder graph is an application-owned vocabulary. Remove obsolete
  // resources and predicates in its namespace as well as obsolete values on
  // surviving subjects. Without this pass, renamed templates remain in the
  // Personal Graph Server and are later rejected by catalogue validation.
  const managedPrefixes=desired.managedSubjectPrefixes??[];
  for(const [key,slot] of actual.slots){
    if(desired.slots.has(key)||!managedPrefixes.some(prefix=>slot.s.value.startsWith(prefix)))continue;
    for(const object of slot.objects.values()){
      if(object.termType==="BlankNode")blankDeletes.push(slot);
      else groundDeletes.push({subject:slot.s,predicate:slot.p,object});
    }
  }
  return {groundDeletes,blankDeletes:[...new Map(blankDeletes.map(slot=>[slotKey(slot.s.value,slot.p.value),slot])).values()],insertUnits};
}
const deltaEmpty=(delta:SeedDelta)=>!delta.groundDeletes.length&&!delta.blankDeletes.length&&!delta.insertUnits.length;
function seedDataUpdates(graph:string,verb:"INSERT"|"DELETE",units:readonly Triple[][]):string[]{
  const bnodeId=createBlankNodeLabelAllocator("m"),encoder=new TextEncoder();
  const term=(t:Term):string=>t.termType==="NamedNode"?iri(t.value):t.termType==="Literal"?literal(t):`_:${bnodeId(t.value)}`;
  const start=`${verb} DATA { GRAPH ${iri(graph)} {\n`,end="\n} }",limit=SPARQL_UPDATE_MAX_BYTES,maxLines=1000;
  const overhead=encoder.encode(start+end).byteLength;
  let lines:string[]=[],size=overhead,lineCount=0;const updates:string[]=[];
  const flush=()=>{if(lines.length)updates.push(start+lines.join("\n")+end);lines=[];size=overhead;lineCount=0;};
  for(const unit of units){
    if(verb==="DELETE"&&unit.some(t=>t.subject.termType==="BlankNode"||t.object.termType==="BlankNode"))throw new Error("Cannot delete response-local blank node labels.");
    const line=unit.map(t=>`${term(t.subject)} ${term(t.predicate)} ${term(t.object)} .`).join("\n"),bytes=encoder.encode(line).byteLength,unitLines=unit.length;
    if(unitLines+2>maxLines)throw new Error(`Managed RDF atomic unit exceeds SPARQL line limit (${unitLines+2} lines including update syntax; maximum ${maxLines}).`);
    if(overhead+bytes>limit)throw new Error(`Managed RDF update exceeds atomic SPARQL limit (${overhead+bytes} UTF-8 bytes; maximum ${limit}).`);
    if(lineCount+unitLines+2>maxLines||size+bytes+(lines.length?1:0)>limit)flush();
    size+=bytes+(lines.length?1:0);lineCount+=unitLines;lines.push(line);
  }
  flush();return updates;
}

  const bnodeId=createBlankNodeLabelAllocator("m"),encoder=new TextEncoder();
  const term=(t:Term):string=>t.termType==="NamedNode"?iri(t.value):t.termType==="Literal"?literal(t):`_:${bnodeId(t.value)}`;
  const start=`INSERT DATA { GRAPH ${iri(graph)} {\n`,end="\n} }",limit=SPARQL_UPDATE_MAX_BYTES,maxLines=1000;
  const overhead=encoder.encode(start+end).byteLength;
  let lines:string[]=[],size=overhead,lineCount=0;const updates:string[]=[];
  const flush=()=>{if(lines.length)updates.push(start+lines.join("\n")+end);lines=[];size=overhead;lineCount=0;};
  for(const unit of units){
    const line=unit.map(t=>`${term(t.subject)} ${term(t.predicate)} ${term(t.object)} .`).join("\n"),bytes=encoder.encode(line).byteLength,unitLines=unit.length;
    if(unitLines+2>maxLines)throw new Error(`Managed RDF atomic unit exceeds SPARQL line limit (${unitLines+2} lines including update syntax; maximum ${maxLines}).`);
    if(overhead+bytes>limit)throw new Error(`Managed RDF update exceeds atomic SPARQL limit (${overhead+bytes} UTF-8 bytes; maximum ${limit}).`);
    if(lineCount+unitLines+2>maxLines||size+bytes+(lines.length?1:0)>limit)flush();
    size+=bytes+(lines.length?1:0);lineCount+=unitLines;lines.push(line);
  }
  flush();return updates;
}
/** Build complete replacement inserts from the desired graph snapshot.
 * Each rooted blank-node tree is kept in one atomic request unit. */
function replacementSeedUnits(desired:SeedIndex):Triple[][] {
  const units:Triple[][]=[],seenBlankRoots=new Set<string>();
  for(const slot of desired.slots.values())for(const object of slot.objects.values()){
    const edge:Triple={subject:slot.s,predicate:slot.p,object};
    if(object.termType!=="BlankNode"){units.push([edge]);continue;}
    if(seenBlankRoots.has(object.value))continue;
    seenBlankRoots.add(object.value);
    const tree=blankTree(desired,object);
    if(!tree)throw new Error("Distributed seed requires rooted, non-shared blank-node trees.");
    units.push([edge,...tree.triples]);
  }
  return units;
}
/** Exported pure replacement planner for regression tests. */
export function managedSeedUpdates(plan:SeedPlan,graph:string){
  const desired=desiredSeedIndex(plan,graph);
  return {clear:`CLEAR GRAPH ${iri(graph)}`,inserts:seedDataUpdates(graph,"INSERT",replacementSeedUnits(desired))};
}
function planDeltaUpdates(graph:string,delta:SeedDelta){
  const groundDeletes=seedDataUpdates(graph,"DELETE",delta.groundDeletes.map(t=>[t]));
  const blankDeletes=delta.blankDeletes.map(slot=>`DELETE { GRAPH ${iri(graph)} { ${iri(slot.s.value)} ${iri(slot.p.value)} ?o } } WHERE { GRAPH ${iri(graph)} { ${iri(slot.s.value)} ${iri(slot.p.value)} ?o } FILTER(isBlank(?o)) }`);
  const inserts=seedDataUpdates(graph,"INSERT",delta.insertUnits);
  return {deletes:[...groundDeletes,...blankDeletes],inserts};
}
/** Initialization is serialized by the session actor. Seed freshness is a
 * client/server protocol decision: compare build-published per-graph revisions
 * persisted in this browser's session snapshot. Never query the graph store
 * for seed digests or markers. */
export async function seedPersonalGraphs(signal?:AbortSignal,prepared?:SeedPlan,authority:PersonalTransportAuthority="personal-initialization",scope?:MaestroQueryScope,appliedGraphRevisions:Readonly<Record<string,string>>={}):Promise<SeedResult> {
  if (!signal) throw new Error(authority==="personal-initialization"?"Graph seed requires its personal-initialization XState signal.":"Graph seed requires its active View mount signal.");
  if(authority==="view"&&!scope)throw new Error("On-demand graph seed requires its approved View scope.");
  signal.throwIfAborted();
  const ctx=await personalContext();signal.throwIfAborted();
  const plan=prepared??await preparePersonalSeed(ctx.session.graphPrefix,signal);
  if(plan.base!==ctx.base)throw new Error("Seed plan belongs to another personal graph.");
  if(authority==="view"&&(plan.desired.size!==1||!plan.desired.has(resolveGraph(GRAPH.TENSOR,plan.base))))throw new Error("View-scoped seed synchronization is restricted to the Tensor graph.");
  const graphs=[...plan.desired.keys()];
  const changed=graphs.filter(graph=>appliedGraphRevisions[graph]!==plan.desired.get(graph));
  const operations:Array<{deletes:string[];inserts:string[]}>= [];
  // Read managed definitions only after the /services manifest says the
  // packaged seed changed. This read computes a safe RDF delta; it is not a
  // freshness/digest check and never queries or stores graph seed markers.
  for(const graph of changed){
    signal.throwIfAborted();
    const desired=desiredSeedIndex(plan,graph);
    const rows=await selectPersonal(seedDefinitionSelect(graph,desired),ctx,signal,"GraphSeed:ReadDefinitions",authority,scope);
    signal.throwIfAborted();
    const actual=parseSeedDefinitions(rows,desired);
    const delta=managedSeedDelta(desired,actual);
    const updates=planDeltaUpdates(graph,delta);
    operations.push({deletes:updates.deletes,inserts:updates.inserts});
  }
  const write=(update:string)=>updatePersonal(update,signal,undefined,"GraphSeed:Synchronize",ctx.session,authority,scope);
  for(const {deletes,inserts} of operations){
    signal.throwIfAborted();
    for(const update of deletes)await write(update);
    for(const update of inserts)await write(update);
  }
  if(changed.length&&authority==="personal-initialization")invalidateClientStatusMachines();
  signal.throwIfAborted();
  return {revision:plan.revision,changedGraphs:changed,graphRevisions:Object.fromEntries(plan.desired)};
}

/** Synchronize the distributed Tensor catalog on demand, under the active approved Perspective mount. */
export async function ensurePersonalTensorSeed(signal:AbortSignal,scope:MaestroQueryScope):Promise<SeedResult> {
  if(scope.tab!=="view"||scope.ribbon!=="perspectives:gttp://ggg.maestro.ui/provider/resemblance")throw new Error("Tensor seed synchronization requires the approved Resemblance Perspective mount.");
  signal.throwIfAborted();
  if(!await loadPersonalAuthSession())return {revision:"",changedGraphs:[],graphRevisions:{}};
  const ctx=await personalContext();signal.throwIfAborted();
  const saved=await readSessionHydration(ctx.session);
  const manifest=await checkOpenApiSeedManifest(saved.snapshot?.seedManifestEtag,signal);
  signal.throwIfAborted();
  const tensorGraph=resolveGraph(GRAPH.TENSOR,ctx.base);
  const priorTensorRevision=saved.snapshot?.seedGraphRevisions?.[tensorGraph];
  if(manifest.notModified&&priorTensorRevision){
    return {revision:priorTensorRevision,changedGraphs:[],graphRevisions:{[tensorGraph]:priorTensorRevision}};
  }
  const plan=await preparePersonalTensorSeed(ctx.session.graphPrefix,signal);
  const result=await seedPersonalGraphs(signal,plan,"view",scope,saved.snapshot?.seedGraphRevisions??{});
  signal.throwIfAborted();
  if(saved.snapshot)await updateSessionSnapshot(ctx.session,current=>({
    seedManifestEtag:manifest.etag,
    seedGraphRevisions:{...(current.seedGraphRevisions??{}),...result.graphRevisions},
  }));
  return result;
}
