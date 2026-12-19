"use client";
/** Build-time archives remain available to browser-local RDF consumers.
 * Authenticated graph ingestion is handled by ODS Briefcase RDF Sinks. */
import { GRAPH_SEED_SINKS, GRAPH_SEED_DIGEST_HEADER } from "../constants";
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
let browserAssets:Promise<Array<{entry:Entry;asset:Asset}>>|null=null;
function browserGraphAssets():Promise<Array<{entry:Entry;asset:Asset}>> {
  if(browserAssets)return browserAssets;
  browserAssets=(async()=>{
    // Revalidate the small manifest, then fetch archives by immutable content
    // revision. Unversioned no-cache archive requests would re-download every
    // seed on each page load even when the archive bytes had not changed.
    const manifestResponse=await fetch("/graph/manifest.json",{cache:"no-cache",credentials:"same-origin",signal:AbortSignal.timeout(15_000)});
    if(!manifestResponse.ok)throw new Error(`Graph seed manifest request failed (HTTP ${manifestResponse.status}).`);
    const manifest=await manifestResponse.json() as GraphSeedDigestManifest;
    if(manifest.version!==1||!manifest.archives||typeof manifest.archives!=="object")
      throw new Error("Graph seed manifest is invalid.");
    const loaded:Array<{entry:Entry;asset:Asset}>=[];
    let cursor=0;
    const worker=async()=>{
      for(;;){
        const index=cursor++;
        if(index>=GRAPH_SEED_SINKS.length)return;
        const sink=GRAPH_SEED_SINKS[index];
        const archive=manifest.archives[sink.archive];
        if(!archive||archive.graph!==sink.graph||archive.file!==sink.archive||!/^sha256:[a-f0-9]{64}$/.test(archive.digest))
          throw new Error(`Graph seed manifest entry is missing or invalid for ${sink.graph}.`);
        const url=`/graph/${sink.archive.split("/").map(encodeURIComponent).join("/")}?v=${archive.digest.slice(7)}`;
        const signal=AbortSignal.timeout(30_000);
        let response:Response;
        try { response=await fetch(url,{cache:"default",credentials:"same-origin",signal}); }
        catch(error) {
          throw new Error(`Graph archive request failed for ${url}: ${error instanceof Error?error.name+": "+error.message:String(error)}`,{cause:error});
        }
        if(!response.ok)throw new Error(`Missing graph archive ${url} (HTTP ${response.status}). Run predev or prebuild.`);
        const compressed=new Uint8Array(await response.arrayBuffer());
        const expected=response.headers.get(GRAPH_SEED_DIGEST_HEADER);
        const actual=await sha256(compressed);
        if(!expected||expected!==archive.digest||actual!==archive.digest)
          throw new Error(`Graph archive digest verification failed for ${url}; expected ${archive.digest}, response ${expected??"missing"}, actual ${actual}.`);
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