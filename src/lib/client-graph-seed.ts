"use client";
/** Build-time RDF archives are static files. At login the browser owns the
 * graph import sequence and talks to the graph server using SPARQL Update.
 * The Next.js host never reads graph/ at request time or seeds user accounts. */
import { SPARQL_UPDATE_MAX_BYTES, GRAPH_SEED_SINKS, GRAPH_SEED_DIGEST_HEADER } from "../constants";
import { GRAPH, resolveGraph, type GraphKey } from "@/constants";
import { personalContext, selectPersonal, updatePersonal, type PersonalRows } from "@/lib/client-personal-sparql";
import { invalidateClientStatusMachines } from "@/lib/status-machine-client";
import { createBlankNodeLabelAllocator } from "@/lib/bnode";
import { MUI_NS } from "@/lib/personal-status-vocabulary";
import { graphForPrefix } from "@/lib/personal-auth";
import { destinationSeedDigest } from "@/lib/graph-seed-content-digest";
import { extractGraphTarGzip } from "@/lib/graph-seed-tar";
import { parseClientRdf } from "@/lib/client-rdf-ingest";

import type { SeedTerm as Term, SeedTriple as Triple } from "./seed-rdf-types";
export type { SeedTerm, SeedTriple } from "./seed-rdf-types";
type Asset = {file:string; destination:string; digest:string; triples:Triple[]};
type Entry = {file:string;destination:string};
const BASE_PLACEHOLDER="https://seed.maestro.invalid/base";
const MUI_PROVIDER=`${MUI_NS}Provider`;
const RDF_TYPE="http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const enc=(value:string)=>value.replace(/[\\u0000-\\u0020<>"{}|^`\\\\]/g,char=>`\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4,"0")}`);
const iri=(value:string)=>`<${enc(value)}>`;
function literal(term:Term):string {
  const value=term.value.replace(/[\\\"\\n\\r\\t\\u0000-\\u001f\\u007f]/g,char=>{
    switch(char){case "\\\\":return "\\\\\\\\"";case '"':return '\\\"';case "\\n":return "\\n";case "\\r":return "\\r";case "\\t":return "\\t";
      default:return `\\u${char.charCodeAt(0).toString(16).toUpperCase().padStart(4,"0")}`;}
  });
  if(term.language)return `"${value}"@${term.language}`;
  const datatype=term.datatype?.value;
  if(datatype&&datatype!=="http://www.w3.org/2001/XMLSchema#string"&&datatype!==`${RDF_TYPE.slice(0,RDF_TYPE.lastIndexOf('#')+1)}langString`)
    return `"${value}"^^${iri(datatype)}`;
  return `"${value}"`;
}
async function sha256(data:Uint8Array):Promise<string>{
  const bytes=new Uint8Array(data);
  const hash=await crypto.subtle.digest("SHA-256",bytes.buffer);
  return "sha256:"+Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,"0")).join("");
}
/** Fetch build-generated archives as ordinary same-origin files. cache:no-cache
 * lets the browser revalidate its HTTP cache with the archive's ETag; unchanged
 * archives return 304 and reuse the cached body without transferring the gzip. */
let browserAssets:Promise<Array<{entry:Entry;asset:Asset}>>|null=null;
function browserGraphAssets():Promise<Array<{entry:Entry;asset:Asset}>> {
  if(browserAssets)return browserAssets;
  browserAssets=(async()=>{
    const loaded:Array<{entry:Entry;asset:Asset}>=[];
    let cursor=0;
    const worker=async()=>{
      for(;;){
        const index=cursor++;
        if(index>=GRAPH_SEED_SINKS.length)return;
        const sink=GRAPH_SEED_SINKS[index];
        const url=`/graph/${sink.archive.split("/").map(encodeURIComponent).join("/")}`;
        const signal=AbortSignal.timeout(30_000);
        let response:Response;
        try { response=await fetch(url,{cache:"no-cache",credentials:"same-origin",signal}); }
        catch(error) {
          throw new Error(`Graph archive request failed for ${url}: ${error instanceof Error?error.name+": "+error.message:String(error)}`,{cause:error});
        }
        if(!response.ok)throw new Error(`Missing graph archive ${url} (HTTP ${response.status}). Run predev or prebuild.`);
        const compressed=new Uint8Array(await response.arrayBuffer());
        const expected=response.headers.get(GRAPH_SEED_DIGEST_HEADER);
        const actual=await sha256(compressed);
        if(!expected||expected!==actual)throw new Error(`Graph archive digest verification failed for ${url}.`);
        const files=extractGraphTarGzip(compressed);
        for(const file of files){
          if(["graphs/graphserver-seed.ttl","eu-data/endpoints.ttl"].includes(file.path))continue;
          const extension=file.path.slice(file.path.lastIndexOf(".")).toLowerCase();
          const content=new TextDecoder("utf-8",{fatal:true}).decode(file.bytes);
          const triples=await parseClientRdf(content,extension,BASE_PLACEHOLDER);
          const digest=await sha256(file.bytes);
          const entry:Entry={file:file.path,destination:sink.graph};
          const asset:Asset={file:file.path,destination:sink.graph,digest,triples};
          loaded.push({entry,asset});
        }
      }
    };
    await Promise.all(Array.from({length:Math.min(3,GRAPH_SEED_SINKS.length)},()=>worker()));
    if(!loaded.length)throw new Error("No RDF resources were loaded from the graph archives.");
    return loaded;
  })().catch(error=>{browserAssets=null;throw error;});
  return browserAssets;
}
/** May run before authentication: no personalContext, SPARQL or credentials. */
export async function initializeBrowserGraphAssets():Promise<void>{await browserGraphAssets();}

/** Shared already-loaded asset snapshot. Blank node labels are scoped to their source document. */
export async function readBrowserSeedTriples(destination:GraphKey,signal?:AbortSignal):Promise<Triple[]> {
  const assets=await browserGraphAssets(); signal?.throwIfAborted();
  return assets.filter(({entry})=>entry.destination===destination).flatMap(({entry,asset})=>{
    const copy=(t:Term):Term=>({...t,value:t.termType==="BlankNode"?`${entry.file}:${t.value}`:t.value,...(t.datatype?{datatype:{...t.datatype}}:{})});
    return asset.triples.map(t=>({subject:copy(t.subject),predicate:copy(t.predicate),object:copy(t.object)}));
  });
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
let browserAssets:Promise<Array<{entry:Entry;asset:Asset}>>|null=null;
function browserGraphAssets():Promise<Array<{entry:Entry;asset:Asset}>> {
  if(browserAssets)return browserAssets;
  browserAssets=(async()=>{
    let manifest:Entry[];
    try {
      manifest=await staticJson<Entry[]>(`${PREFIX}manifest.json`,AbortSignal.timeout(30_000));
    } catch(error) {
      throw new Error(`Static graph-seed manifest request failed before any graph-server request: ${error instanceof Error ? error.name+": "+error.message : String(error)}`,{cause:error});
    }
    if(!Array.isArray(manifest)||!manifest.length)throw new Error("No static graph-seed manifest entries.");
    const entries=manifest.filter(entry=>!["graphserver-seed.ttl","eu-data/endpoints.ttl"].includes(entry.file));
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
          asset=await staticJson<Asset>(`${PREFIX}${entry.asset}`,AbortSignal.timeout(30_000));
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
      const live=new Set(entries.map(entry=>`${PREFIX}${entry.asset}`));
      for(const request of await cache.keys())if(!live.has(new URL(request.url).pathname))await cache.delete(request);
    }).catch(()=>{});
    return assets;
  })().catch(error=>{browserAssets=null;throw error;});
  return browserAssets;
}
/** May run before authentication: no personalContext, SPARQL or credentials. */
export async function initializeBrowserGraphAssets():Promise<void>{await browserGraphAssets();}

/** Shared already-loaded asset snapshot. Blank node labels are scoped to their source document. */
export async function readBrowserSeedTriples(destination:GraphKey,signal?:AbortSignal):Promise<Triple[]> {
  const assets=await browserGraphAssets(); signal?.throwIfAborted();
  return assets.filter(({entry})=>entry.destination===destination).flatMap(({entry,asset})=>{
    const copy=(t:Term):Term=>({...t,value:t.termType==="BlankNode"?`${entry.file}:${t.value}`:t.value,...(t.datatype?{datatype:{...t.datatype}}:{})});
    return asset.triples.map(t=>({subject:copy(t.subject),predicate:copy(t.predicate),object:copy(t.object)}));
  });
}
const seedPredicate=`${MUI_NS}seedDigest`;
type Document={entry:Entry;graph:string;triples:Triple[];digest:string};
export type SeedPlan={base:string;documents:Document[];desired:Map<string,string>;revision:string;query:string};
export type SeedResult={revision:string;changedGraphs:string[]};
const seedSource="GraphSeed:CheckDigests";
function resolvedValue(value:string,graph:string,base:string):string {
  return value.replace(/^urn:maestro:graph:([\s\S]*)$/,(_match,suffix:string)=>`${base}${suffix}`).replace(BASE_PLACEHOLDER,graph);
}
/** Include one result per destination even if no marker exists. A missing row
 * is incomplete evidence, not an empty graph. */
export function seedDigestSelect(graphs:readonly string[]):string {
  return `SELECT ?graph ?digest WHERE { VALUES ?graph { ${graphs.map(iri).join(" ")} } OPTIONAL { GRAPH ?graph { ?graph ${iri(seedPredicate)} ?digest } } }`;
}
export function parseSeedDigests(rows:PersonalRows,graphs:readonly string[]):Map<string,string> {
  const expected=new Set(graphs), found=new Map<string,string>();
  for(const row of rows){
    const graph=row.graph?.value;
    if(!graph||!expected.has(graph)||found.has(graph)||row.graph.type!=="uri")throw new Error("Invalid or conflicting graph seed digest result.");
    const digest=row.digest?.value??"";
    if(row.digest && (!/^[a-f0-9]{64}$/.test(digest)||row.digest.type!=="literal"))throw new Error("Invalid graph seed digest marker.");
    found.set(graph,digest);
  }
  if(found.size!==expected.size)throw new Error("Incomplete graph seed digest result.");
  return found;
}
/** Static preparation can occur before the initial Digest challenge. */
export async function preparePersonalSeed(graphPrefix:string,signal?:AbortSignal):Promise<SeedPlan> {
  const base=graphForPrefix(graphPrefix);
  const entries=await browserGraphAssets();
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
    // Compare actual definitions only after the authenticated digest check.
    // No RDF serialization is needed on the unchanged startup path.
    documents.push({entry,graph,triples,digest:asset.digest});
    const current=groups.get(graph)??[];current.push({file:entry.file,digest:asset.digest});groups.set(graph,current);
  }
  const desired=new Map<string,string>();
  for(const [graph,items] of groups)desired.set(graph,await destinationSeedDigest(items,"managed-definition-slots-v1"));
  const revision=await destinationSeedDigest([...desired].map(([file,digest])=>({file,digest})));
  return {base,documents,desired,revision,query:seedDigestSelect([...desired.keys()])};
}
/** Reconcile only distributed named subject/predicate slots. A graph digest
 * mismatch is a reason to READ the definitions, never to delete all of them.
 * Source documents in the distributed archive have rooted blank-node trees;
 * keep their graph-local identities when their structure is unchanged. */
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
type SeedIndex=ReturnType<typeof indexSeedTriples>;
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
  return index;
}
/** Read a single complete response from the changed destination graph.
 * The count is a separate UNION row, not a join against the triples. This
 * avoids repeating a large subject-IN filter and avoids repeating the count
 * per triple. Scope managed subjects locally after validating completeness;
 * blank node labels remain consistent within this one response. */
export function seedDefinitionSelect(graph:string,desired:SeedIndex):string {
  if(!desired.slots.size)throw new Error("Managed seed has no named subjects.");
  const pattern=`GRAPH ${iri(graph)} { ?s ?p ?o }`;
  return `SELECT ?s ?p ?o ?total WHERE { { SELECT (COUNT(*) AS ?total) WHERE { ${pattern} } } UNION { ${pattern} } }`;
}
export function parseSeedDefinitions(rows:PersonalRows,desired:SeedIndex):SeedIndex {
  const counts=rows.filter(r=>r.total!==undefined);
  const total=counts[0]?.total?.value;
  if(counts.length!==1||counts[0].s||counts[0].p||counts[0].o||typeof total!=="string"||!/^\d+$/.test(total)||!Number.isSafeInteger(Number(total)))throw new Error("Missing or inconsistent managed definition count.");
  const evidence=rows.filter(r=>r.total===undefined);
  if(evidence.length!==Number(total))throw new Error(`Incomplete managed definition result: expected ${total}, received ${evidence.length}.`);
  const subjects=new Set([...desired.slots.values()].map(s=>s.s.value));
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
  return indexSeedTriples(triples.filter(t=>t.subject.termType==="BlankNode"||subjects.has(t.subject.value)));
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
  return {groundDeletes,blankDeletes,insertUnits};
}
const deltaEmpty=(delta:SeedDelta)=>!delta.groundDeletes.length&&!delta.blankDeletes.length&&!delta.insertUnits.length;
/** Bound request size without splitting a blank-node tree across requests. */
function seedDataUpdates(graph:string,verb:"INSERT"|"DELETE",units:readonly Triple[][]):string[]{
  const bnodeId=createBlankNodeLabelAllocator("m"),encoder=new TextEncoder();
  const term=(t:Term):string=>t.termType==="NamedNode"?iri(t.value):t.termType==="Literal"?literal(t):`_:${bnodeId(t.value)}`;
  const start=`${verb} DATA { GRAPH ${iri(graph)} {\n`,end="\n} }",limit=SPARQL_UPDATE_MAX_BYTES;
  const overhead=encoder.encode(start+end).byteLength;
  let lines:string[]=[],size=overhead;const updates:string[]=[];
  const flush=()=>{if(lines.length)updates.push(start+lines.join("\n")+end);lines=[];size=overhead;};
  for(const unit of units){
    if(verb==="DELETE"&&unit.some(t=>t.subject.termType==="BlankNode"||t.object.termType==="BlankNode"))throw new Error("Cannot delete response-local blank node labels.");
    const line=unit.map(t=>`${term(t.subject)} ${term(t.predicate)} ${term(t.object)} .`).join("\n"),bytes=encoder.encode(line).byteLength;
    if(overhead+bytes>limit)throw new Error(`Managed RDF update exceeds atomic SPARQL limit (${overhead+bytes} UTF-8 bytes; maximum ${limit}).`);
    if(size+bytes+(lines.length?1:0)>limit)flush();
    size+=bytes+(lines.length?1:0);lines.push(line);
  }
  flush();return updates;
}
/** Exported pure planning surface for regression tests. */
export function managedSeedUpdates(plan:SeedPlan,graph:string,rows:PersonalRows){
  const desired=desiredSeedIndex(plan,graph),delta=managedSeedDelta(desired,parseSeedDefinitions(rows,desired));
  return planDeltaUpdates(graph,delta);
}
function planDeltaUpdates(graph:string,delta:SeedDelta){
  const groundDeletes=seedDataUpdates(graph,"DELETE",delta.groundDeletes.map(t=>[t]));
  const blankDeletes=delta.blankDeletes.map(slot=>`DELETE { GRAPH ${iri(graph)} { ${iri(slot.s.value)} ${iri(slot.p.value)} ?o } } WHERE { GRAPH ${iri(graph)} { ${iri(slot.s.value)} ${iri(slot.p.value)} ?o } FILTER(isBlank(?o)) }`);
  const inserts=seedDataUpdates(graph,"INSERT",delta.insertUnits);
  return {deletes:[...groundDeletes,...blankDeletes],inserts};
}
/** Initialization is already serialized by withSessionInitializationLock.
 * Never reuse another attempt's Promise: its AbortSignal belongs to a
 * different login/restore generation and may already be cancelled. */
export async function seedPersonalGraphs(signal?:AbortSignal,prepared?:SeedPlan,initialRows?:PersonalRows):Promise<SeedResult> {
  if (!signal) throw new Error("Graph seed requires its personal-initialization XState signal.");
  signal.throwIfAborted();
  const ctx=await personalContext();
  signal?.throwIfAborted();
  const plan=prepared??await preparePersonalSeed(ctx.session.graphPrefix,signal);
  if(plan.base!==ctx.base)throw new Error("Seed plan belongs to another personal graph.");
  const graphs=[...plan.desired.keys()];
  const rows=initialRows??await selectPersonal(plan.query,ctx,signal,seedSource,"personal-initialization");
  const existing=parseSeedDigests(rows,graphs);
  const changed=new Set(graphs.filter(graph=>existing.get(graph)!==plan.desired.get(graph)));
  const operations:Array<{graph:string;desired:SeedIndex;query:string;deletes:string[];inserts:string[]}>=[];
  // Validate complete evidence and all update sizes before the first write.
  for(const graph of changed){
    signal.throwIfAborted();
    const desired=desiredSeedIndex(plan,graph),query=seedDefinitionSelect(graph,desired);
    const actual=parseSeedDefinitions(await selectPersonal(query,ctx,signal,"GraphSeed:ReadDefinitions","personal-initialization"),desired);
    operations.push({graph,desired,query,...planDeltaUpdates(graph,managedSeedDelta(desired,actual))});
  }
  const write=(update:string)=>updatePersonal(update,signal,undefined,"GraphSeed:Synchronize",ctx.session,"personal-initialization");
  for(const {graph,desired,query,deletes,inserts} of operations){
    signal.throwIfAborted();
    // Invalidate a previous completion marker only when it actually exists.
    // A failed partial update is recovered from actual RDF on the next attempt.
    const previous=existing.get(graph);
    if(previous)await write(`DELETE DATA { GRAPH ${iri(graph)} { ${iri(graph)} ${iri(seedPredicate)} "${previous}" . } }`);
    for(const update of deletes)await write(update);
    for(const update of inserts)await write(update);
    // The complete pre-read already proves equality when no data changes are
    // necessary. Otherwise verify the whole managed definition delta again.
    if(deletes.length||inserts.length){
      const actual=parseSeedDefinitions(await selectPersonal(query,ctx,signal,"GraphSeed:VerifyDefinitions","personal-initialization"),desired);
      if(!deltaEmpty(managedSeedDelta(desired,actual)))throw new Error(`Seeded graph definition verification failed: ${graph}`);
    }
    await write(`INSERT DATA { GRAPH ${iri(graph)} { ${iri(graph)} ${iri(seedPredicate)} "${plan.desired.get(graph)}" . } }`);
  }
  if(changed.size){
    const verified=parseSeedDigests(await selectPersonal(plan.query,ctx,signal,"GraphSeed:VerifyDigests","personal-initialization"),graphs);
    if(graphs.some(graph=>verified.get(graph)!==plan.desired.get(graph)))throw new Error("Graph seed digest verification failed.");
    invalidateClientStatusMachines();
  }
  signal?.throwIfAborted();
  return {revision:plan.revision,changedGraphs:[...changed]};
}


/** Seed only the Tensor graph when an approved Tensor provider first requests
 * its registry. Login/startup never runs this provider-owned synchronization. */
export async function ensurePersonalTensorSeed(
  signal: AbortSignal,
  scope?: unknown,
): Promise<void> {
  signal.throwIfAborted();
  const ctx = await personalContext();
  signal.throwIfAborted();
  const plan = await preparePersonalSeed(ctx.session.graphPrefix, signal);
  const graph = resolveGraph(GRAPH.TENSOR, plan.base);
  const documents = plan.documents.filter(document => document.graph === graph);
  if (!documents.length) throw new Error("No managed Tensor seed documents are available.");
  const desiredDigest = await destinationSeedDigest(
    documents.map(document => ({ file: document.entry.file, digest: document.digest })),
    "managed-definition-slots-v1",
  );
  const desired = new Map([[graph, desiredDigest]]);
  const revision = await destinationSeedDigest([{ file: graph, digest: desiredDigest }]);
  const tensorPlan: SeedPlan = {
    ...plan, documents, desired, revision, query: seedDigestSelect([graph]),
  };
  // The provider host has already authorized this scope before requesting
  // the registry; retain the argument in this boundary for that contract.
  void scope;
  await seedPersonalGraphs(signal, tensorPlan);
}
