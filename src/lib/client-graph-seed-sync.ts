"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalContext, selectPersonal, updatePersonal } from "@/lib/client-personal-sparql";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";
import { clientRdfInsertBatches, parseClientRdf, type ClientRdfTriple } from "@/lib/client-rdf-ingest";
import { extractGraphTarGzip } from "@/lib/graph-seed-tar";

export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportGraphSeedSyncStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}

/** Read the destination graph count after a seed update and verify the expected state. */
async function waitForGraphTripleCount(
  session:PersonalAuthSession,
  graph:string,
  signal:AbortSignal,
  requestSource:string,
  expectEmpty:boolean,
):Promise<number>{
  signal.throwIfAborted();
  const ctx=await personalContext();
  if(ctx.session!==session)throw new Error("Personal user session changed during graph seed provisioning.");
  const rows=await selectPersonal(
    `SELECT (COUNT(*) AS ?count) WHERE { GRAPH <${graph}> { ?s ?p ?o } }`,
    ctx,signal,requestSource,"personal-initialization",
  );
  const raw=rows[0]?.count?.value;
  const count=typeof raw==="string"?Number(raw):NaN;
  if(!Number.isSafeInteger(count)||count<0)
    throw new Error(`Personal SPARQL returned an invalid triple count for ${graph}.`);
  if(expectEmpty?count!==0:count===0)
    throw new Error(expectEmpty
      ? `Graph ${graph} was not empty after CLEAR (reported ${count} triples).`
      : `Graph ${graph} contains no triples after seed ingestion.`);
  return count;
}

export type GraphSeedProvisioningResult = {
  changedGraphs:string[];
  failedSinks:{graph:string;archive:string;error:string}[];
};

/** Revalidate each archive by HTTP ETag; skip RDF writes when its successfully provisioned ETag is unchanged. */
export async function provisionGraphSeedSinks(session:PersonalAuthSession,signal?:AbortSignal):Promise<GraphSeedProvisioningResult>{
  reportGraphSeedSyncStatus("checking");
  try{
    if(!signal)throw new Error("Graph seed provisioning requires its XState cancellation signal.");
    const base=graphForPrefix(session.graphPrefix);
    if(!session.username)throw new Error("An authenticated Personal GS username is required.");
    const changedGraphs:string[]=[];
    const failedSinks:GraphSeedProvisioningResult["failedSinks"]=[];
    for(const sink of GRAPH_SEED_SINKS){
      signal.throwIfAborted();
      try{
        const targetGraph=resolveGraph(sink.graph,base);
        const archiveUrl="/graph/"+sink.archive.split("/").map(encodeURIComponent).join("/");
        const response=await observeProxyFetch(archiveUrl,{
          method:"GET",cache:"no-cache",credentials:"same-origin",signal,
        });
        const etag=response.headers.get("ETag");
        const etagStorageKey=`maestro:graph-seed-etag:${targetGraph}:${sink.archive}`;
        let appliedEtag:string|null=null;
        try{appliedEtag=window.localStorage.getItem(etagStorageKey);}catch{/* Storage may be unavailable; proceed without the optimization. */}
        // The browser handles If-None-Match and normally exposes a validated
        // cached representation as HTTP 200. Compare its standard ETag with
        // the last ETag successfully applied to this destination graph.
        if(etag&&appliedEtag===etag){
          console.info("[Maestro] Graph seed unchanged; skipping RDF synchronization.",{graph:sink.graph,disposition:"etag-unchanged"});
          continue;
        }
        if(response.status===304){
          if(etag&&appliedEtag===etag)continue;
          throw new Error(`Graph seed archive returned 304 without a matching locally applied ETag for ${sink.graph}.`);
        }
        if(!response.ok)throw new Error(`Graph seed archive request failed for ${sink.graph}: HTTP ${response.status}`);
        if(!etag)throw new Error(`Graph seed archive response omitted its ETag for ${sink.graph}; refusing to synchronize an unverified representation.`);
        const compressed=new Uint8Array(await response.arrayBuffer());
        // This is the diversion point: unpack the same .tar.gz archive that
        // previously fed Briefcase resource.store, without touching ODS/WebDAV.
        const files=extractGraphTarGzip(compressed).filter(file=>
          !["graphs/graphserver-seed.ttl","eu-data/endpoints.ttl"].includes(file.path));
        if(!files.length)throw new Error(`Graph archive contains no RDF documents for ${sink.graph}.`);
        await updatePersonal(`CLEAR SILENT GRAPH <${targetGraph}>`,signal,undefined,"GraphSeed:ClearGraph",session,"personal-initialization");
        await waitForGraphTripleCount(session,targetGraph,signal,"GraphSeed:VerifyEmpty",true);
        let insertedDocuments=0;
        const graphTriples:ClientRdfTriple[]=[];
        for(const [fileIndex,file] of files.entries()){
          signal.throwIfAborted();
          const extension=file.path.slice(file.path.lastIndexOf(".")).toLowerCase();
          const document=new TextDecoder("utf-8",{fatal:true}).decode(file.bytes);
          const triples=await parseClientRdf(document,extension,"https://seed.maestro.invalid/base");
          if(!triples.length)continue;
          // Blank-node labels are document-scoped in RDF. Prefix them before
          // combining files so equal parser labels in separate files stay distinct.
          for(const triple of triples){
            const scope=(term:ClientRdfTriple["subject"]):ClientRdfTriple["subject"]=>
              term.termType==="BlankNode"?{...term,value:`${fileIndex}:${term.value}`}:term;
            graphTriples.push({subject:scope(triple.subject),predicate:triple.predicate,object:scope(triple.object)});
          }
          insertedDocuments++;
        }
        if(!graphTriples.length)throw new Error(`No RDF triples were found in the graph archive for ${sink.graph}.`);
        // One consolidated graph ingestion: every source document is parsed
        // first, then the complete graph is inserted in 1,000-triple batches.
        for(const update of clientRdfInsertBatches(targetGraph,graphTriples)){
          signal.throwIfAborted();
          await updatePersonal(update,signal,undefined,"GraphSeed:Synchronize",session,"personal-initialization");
        }
        const loadedTriples=await waitForGraphTripleCount(session,targetGraph,signal,"GraphSeed:VerifyIngestion",false);
        try{window.localStorage.setItem(etagStorageKey,etag);}catch{/* A later run can safely repeat provisioning if storage is unavailable. */}
        console.info("[Maestro] Graph seed loaded",{
          graph:sink.graph,sourceFiles:insertedDocuments,triples:loadedTriples,disposition:"sparql-insert",
        });
        changedGraphs.push(sink.graph);
      }catch(error){
        if(signal.aborted||(error instanceof Error&&error.name==="AbortError"))throw error;
        const message=error instanceof Error?error.message:(typeof error==="string"?error:JSON.stringify(error)??String(error));
        failedSinks.push({graph:sink.graph,archive:sink.archive,error:message});
        console.error("[Maestro] Graph seed SPARQL insertion failed; continuing with remaining graphs.",{
          graph:sink.graph,archive:sink.archive,error,
        });
      }
    }
    if(failedSinks.length){
      reportGraphSeedSyncStatus("failed",failedSinks.length+" of "+GRAPH_SEED_SINKS.length+" graph seed insertion(s) failed: "+failedSinks.map(item=>item.graph).join(", "));
    }else{
      reportGraphSeedSyncStatus("ready");
    }
    return {changedGraphs,failedSinks};
  }catch(error){
    reportGraphSeedSyncStatus("failed",error instanceof Error?error.message:String(error));
    throw error;
  }
}
