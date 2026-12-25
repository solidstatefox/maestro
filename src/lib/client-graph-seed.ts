"use client";
/** Build-time archives remain available to browser-local RDF consumers.
 * Authenticated graph ingestion is handled by ODS Briefcase RDF Sinks. */
import { GRAPH, GRAPH_SEED_SINKS, GRAPH_SEED_ETAG_PREFIX, graphSeedArchiveName } from "../constants";
import type { GraphKey } from "@/constants";
import { extractGraphTarGzip } from "@/lib/graph-seed-tar";
import { parseClientRdf } from "@/lib/client-rdf-ingest";
import type { SeedTerm as Term, SeedTriple as Triple } from "./seed-rdf-types";
export type { SeedTerm, SeedTriple } from "./seed-rdf-types";
type Asset = {file:string; destination:string; digest:string; triples:Triple[]};
type Entry = {file:string;destination:string};
type GraphSeedDigestManifest = {version:number;archives:Record<string,{graph:string;file:string;digest:string}>};
const BASE_PLACEHOLDER="https://seed.maestro.invalid/base";
async function sha256(data:Uint8Array):Promise<string>{
  const bytes=new Uint8Array(data);
  const hash=await crypto.subtle.digest("SHA-256",bytes.buffer);
  return "sha256:"+Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,"0")).join("");
}
let browserManifest:Promise<GraphSeedDigestManifest>|null=null;
const browserAssets=new Map<GraphKey,Promise<Array<{entry:Entry;asset:Asset}>>>();
function graphSeedManifest():Promise<GraphSeedDigestManifest> {
  if(browserManifest)return browserManifest;
  browserManifest=(async()=>{
    const response=await fetch("/graph/manifest.json",{cache:"no-cache",credentials:"same-origin",signal:AbortSignal.timeout(15_000)});
    if(!response.ok)throw new Error(`Graph seed manifest request failed (HTTP ${response.status}).`);
    const manifest=await response.json() as GraphSeedDigestManifest;
    if(manifest.version!==1||!manifest.archives||typeof manifest.archives!=="object")
      throw new Error("Graph seed manifest is invalid.");
    return manifest;
  })().catch(error=>{browserManifest=null;throw error;});
  return browserManifest;
}
function browserGraphAssets(sink:typeof GRAPH_SEED_SINKS[number]):Promise<Array<{entry:Entry;asset:Asset}>> {
  const cached=browserAssets.get(sink.graph);
  if(cached)return cached;
  const pending=(async()=>{
    const manifest=await graphSeedManifest();
    const archiveName=graphSeedArchiveName(sink.graph);
    const archive=manifest.archives[archiveName];
    if(!archive||archive.graph!==sink.graph||archive.file!==archiveName||!/^sha256:[a-f0-9]{64}$/.test(archive.digest))
      throw new Error(`Graph seed manifest entry is missing or invalid for ${sink.graph}.`);
    const url=`/graph/${archiveName}`;
    const signal=AbortSignal.timeout(30_000);
    let response:Response;
    try { response=await fetch(url,{cache:"default",credentials:"same-origin",signal}); }
    catch(error) {
      throw new Error(`Graph archive request failed for ${url}: ${error instanceof Error?error.name+": "+error.message:String(error)}`,{cause:error});
    }
    if(!response.ok)throw new Error(`Missing graph archive ${url} (HTTP ${response.status}). Run predev or prebuild.`);
    const compressed=new Uint8Array(await response.arrayBuffer());
    const expectedEtag='"'+GRAPH_SEED_ETAG_PREFIX+archive.digest.slice("sha256:".length)+'"';
    const etag=response.headers.get("ETag");
    const actual=await sha256(compressed);
    if(!etag||etag!==expectedEtag||actual!==archive.digest)
      throw new Error(`Graph archive verification failed for ${url}; expected ETag ${expectedEtag}, response ${etag??"missing"}, actual digest ${actual}.`);
    const files=extractGraphTarGzip(compressed);
    const loaded:Array<{entry:Entry;asset:Asset}>=[];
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
    return loaded;
  })().catch(error=>{browserAssets.delete(sink.graph);throw error;});
  browserAssets.set(sink.graph,pending);
  return pending;
}
/** Startup preloads non-Tensor browser assets only; Resemblance requests Tensor on demand. */
export async function initializeBrowserGraphAssets():Promise<void>{
  await Promise.all(GRAPH_SEED_SINKS.filter(sink=>sink.graph!==GRAPH.TENSOR).map(browserGraphAssets));
}
/** Shared already-loaded asset snapshot. Blank node labels are scoped to their source document. */
export async function readBrowserSeedTriples(destination:GraphKey,signal?:AbortSignal):Promise<Triple[]> {
  signal?.throwIfAborted();
  const sink=GRAPH_SEED_SINKS.find(candidate=>candidate.graph===destination);
  if(!sink)return [];
  const assets=await browserGraphAssets(sink); signal?.throwIfAborted();
  return assets.flatMap(({entry,asset})=>{
    const copy=(t:Term):Term=>({...t,value:t.termType==="BlankNode"?`${entry.file}:${t.value}`:t.value,...(t.datatype?{datatype:{...t.datatype}}:{})});
    return asset.triples.map(t=>({subject:copy(t.subject),predicate:copy(t.predicate),object:copy(t.object)}));
  });
}