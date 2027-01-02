"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalContext, selectPersonal, updatePersonal } from "@/lib/client-personal-sparql";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, graphSeedArchiveName, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";
import { clientRdfInsertBatches, parseClientRdf, type ClientRdfTriple } from "@/lib/client-rdf-ingest";
import { extractGraphTarGzip } from "@/lib/graph-seed-tar";
import { createSparqlBuilder } from "@/lib/sparql-builder";

export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportGraphSeedSyncStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}

const SEED_STATE_PREDICATE="urn:maestro:graph-seed:applied-etag";
const inFlightLocks=new Map<string,Promise<unknown>>();
function seedStateIdentity(graph:string,archive:string){
  const stateGraph=graph+"#maestro-seed-state";
  const subject="urn:maestro:graph-seed:"+encodeURIComponent(graph)+":"+encodeURIComponent(archive);
  return {stateGraph,subject};
}

/** Serialize provisioning across tabs where Web Locks are available, and
 * across concurrent calls in this tab everywhere else. */
async function withGraphSeedLock<T>(name:string,task:()=>Promise<T>):Promise<T>{
  const locks=typeof navigator!=="undefined"?navigator.locks:undefined;
  if(locks?.request)return locks.request(name,{mode:"exclusive"},task);
  const prior=inFlightLocks.get(name)??Promise.resolve();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const tail=prior.then(()=>gate);
  inFlightLocks.set(name,tail);
  await prior;
  try{return await task();}
  finally{release();if(inFlightLocks.get(name)===tail)inFlightLocks.delete(name);}
}

async function readAppliedMarker(session:PersonalAuthSession,stateGraph:string,subject:string,signal:AbortSignal):Promise<string|null>{
  const ctx=await personalContext();
  if(ctx.session!==session)throw new Error("Personal user session changed during graph seed provisioning.");
  const query=createSparqlBuilder().buildQuery({kind:"select",projections:["?etag"],where:[`GRAPH <${stateGraph}> { <${subject}> <${SEED_STATE_PREDICATE}> ?etag }`],limit:1});
  const rows=await selectPersonal(
    query,
    ctx,signal,"GraphSeed:CheckRecoveryMarker","personal-initialization",
  );
  const value=rows[0]?.etag?.value;
  return typeof value==="string"?value:null;
}

export type GraphSeedProvisioningResult = {
  changedGraphs:string[];
  failedSinks:{graph:string;archive:string;error:string}[];
};

/** Conditional GET plus a transactionally co-written recovery marker makes a
 * completed seed discoverable even when the browser loses the final response. */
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
      const archive=graphSeedArchiveName(sink.graph);
      const targetGraph=resolveGraph(sink.graph,base);
      try{
        await withGraphSeedLock(`maestro-graph-seed:${session.graphStore}:${session.graphPrefix}:${session.username}:${targetGraph}:${archive}`,async()=>{
          signal.throwIfAborted();
          const archiveUrl="/graph/"+archive.split("/").map(encodeURIComponent).join("/");
          const etagStorageKey=`maestro:graph-seed-etag:${targetGraph}:${archive}`;
          let appliedEtag:string|null=null;
          try{appliedEtag=window.localStorage.getItem(etagStorageKey);}catch{/* Marker recovery remains available without localStorage. */}
          // Fetch forbids application code from setting If-None-Match. Send the
          // last successfully applied representation in Maestro's same-origin
          // validator header so the archive route can return a real HTTP 304.
          const headers=appliedEtag?{"X-Maestro-If-None-Match":appliedEtag}:undefined;
          let response=await observeProxyFetch(archiveUrl,{
            method:"GET",cache:"no-cache",credentials:"same-origin",signal,headers,
          });
          const {stateGraph,subject}=seedStateIdentity(targetGraph,archive);
          let etag=response.headers.get("ETag");
          if(response.status===304){
            if(etag && await readAppliedMarker(session,stateGraph,subject,signal)===etag){
              try{window.localStorage.setItem(etagStorageKey,etag);}catch{/* Server marker is authoritative. */}
              console.info("[Maestro] Graph seed unchanged; server confirmed HTTP 304.",{graph:sink.graph,disposition:"not-modified"});
              return;
            }
            // A browser ETag is only a cache validator, not proof that this
            // user's destination graph contains the representation. If the
            // server-side applied marker does not confirm it, retry without
            // any cache validator and obtain the archive body for synchronization.
            response=await observeProxyFetch(archiveUrl,{
              method:"GET",cache:"no-store",credentials:"same-origin",signal,
            });
            etag=response.headers.get("ETag");
          }
          if(!etag)throw new Error(`Graph seed archive response omitted its ETag for ${sink.graph}; refusing to synchronize an unverified representation.`);
          if(response.status===304)throw new Error(`Graph seed archive remained not-modified after an unconditional retry for ${sink.graph}; refusing to treat an unverified graph as synchronized.`);
          if(!response.ok)throw new Error(`Graph seed archive request failed for ${sink.graph}: HTTP ${response.status}`);
          // This marker is written in the same INSERT DATA operation as the
          // final RDF batch. If the HTTP response is lost after server commit,
          // Retry can prove the archive was fully applied without re-ingesting.
          if(await readAppliedMarker(session,stateGraph,subject,signal)===etag){
            try{window.localStorage.setItem(etagStorageKey,etag);}catch{/* Server marker is authoritative. */}
            console.info("[Maestro] Graph seed recovered from its server marker; skipping RDF synchronization.",{graph:sink.graph,disposition:"recovered-marker"});
            return;
          }
          const compressed=new Uint8Array(await response.arrayBuffer());
          const files=extractGraphTarGzip(compressed).filter(file=>
            !["graphs/graphserver-seed.ttl","eu-data/endpoints.ttl"].includes(file.path));
          if(!files.length)throw new Error(`Graph archive contains no RDF documents for ${sink.graph}.`);
          // Parse and validate the entire representation before clearing the
          // destination. A malformed archive must never destroy a good graph.
          let insertedDocuments=0;
          const graphTriples:ClientRdfTriple[]=[];
          const sourceDiagnostics:{member:string;bytes:number;lines:number;triples:number}[]=[];
          for(const [fileIndex,file] of files.entries()){
            signal.throwIfAborted();
            const extension=file.path.slice(file.path.lastIndexOf(".")).toLowerCase();
            const document=new TextDecoder("utf-8",{fatal:true}).decode(file.bytes);
            let triples:ClientRdfTriple[];
            try{
              triples=await parseClientRdf(document,extension,"https://seed.maestro.invalid/base");
            }catch(parseError){
              const error=parseError instanceof Error?parseError:new Error(String(parseError));
              const lineMatch=error.message.match(/\bline\s+(\d+)\b/i);
              const lineNumber=lineMatch?Number(lineMatch[1]):null;
              const errorFields=error as Error & Record<string,unknown>;
              const rawColumn=errorFields.column??errorFields.columnNumber??errorFields.col;
              const columnNumber=typeof rawColumn==="number"?rawColumn:null;
              const lines=document.split(/\r?\n/);
              const firstLine=lineNumber&&lineNumber>0?Math.max(1,lineNumber-2):1;
              const excerpt=lineNumber&&lineNumber>0
                ?lines.slice(firstLine-1,Math.min(lines.length,lineNumber+2))
                  .map((text,index)=>String(firstLine+index).padStart(6," ")+(firstLine+index===lineNumber?" >>> ":"     ")+text)
                  .join("\n")
                :"";
              const parserDetails=Object.fromEntries(Object.entries(errorFields)
                .filter(([key])=>!["name","message","stack"].includes(key)));
              const detail=[
                "SHACL graph seed RDF parse failed.",
                "Archive: "+archive,
                "Graph key: "+sink.graph,
                "Target graph: "+targetGraph,
                "Archive member: "+file.path,
                "RDF format: "+extension,
                "Member bytes: "+file.bytes.byteLength,
                "Decoded characters: "+document.length,
                "Parser: "+error.name,
                "Parser error: "+error.message,
                "Parser line: "+(lineNumber??"not reported"),
                "Parser column: "+(columnNumber??"not reported"),
                "Parser metadata: "+JSON.stringify(parserDetails),
                excerpt?"Source context:\n"+excerpt:"",
                error.stack?"Parser stack:\n"+error.stack:"",
              ].filter(Boolean).join("\n");
              console.error("[Maestro] SHACL seed RDF parse diagnostic",JSON.stringify({
                archive:archive,graph:sink.graph,targetGraph,member:file.path,extension,
                memberBytes:file.bytes.byteLength,decodedCharacters:document.length,
                parserName:error.name,parserMessage:error.message,parserLine:lineNumber,parserColumn:columnNumber,
                parserMetadata:parserDetails,sourceContext:excerpt,parserStack:error.stack,
              }));
              throw new Error(detail,{cause:parseError});
            }
            sourceDiagnostics.push({member:file.path,bytes:file.bytes.byteLength,lines:document.split(/\r?\n/).length,triples:triples.length});
            if(!triples.length)continue;
            for(const triple of triples){
              const scope=(term:ClientRdfTriple["subject"]):ClientRdfTriple["subject"]=>
                term.termType==="BlankNode"?{...term,value:`${fileIndex}:${term.value}`}:term;
              graphTriples.push({subject:scope(triple.subject),predicate:triple.predicate,object:scope(triple.object)});
            }
            insertedDocuments++;
          }
          if(!graphTriples.length)throw new Error(`No RDF triples were found in the graph archive for ${sink.graph}.`);
          const runSeedUpdate=async(operation:string,stage:string,batchIndex?:number,batchCount?:number):Promise<void>=>{
            signal.throwIfAborted();
            try{
              await updatePersonal(operation,signal,undefined,stage,session,"personal-initialization");
            }catch(updateError){
              const cause=updateError instanceof Error?updateError:new Error(String(updateError));
              const diagnostic=[
                "SHACL graph seed SPARQL update failed.",
                "Archive: "+archive,
                "Graph key: "+sink.graph,
                "Target graph: "+targetGraph,
                "Stage: "+stage,
                "Batch: "+(batchIndex===undefined?"not applicable":(batchIndex+1)+" of "+batchCount),
                "Source members: "+JSON.stringify(sourceDiagnostics),
                "Parsed documents: "+insertedDocuments,
                "Total triples: "+graphTriples.length,
                "Update characters: "+operation.length,
                "Original error: "+cause.message,
                "Generated SPARQL operation (seed data only; no credentials):\n"+operation,
                cause.stack?"Error stack:\n"+cause.stack:"",
              ].filter(Boolean).join("\n");
              console.error("[Maestro] SHACL graph seed SPARQL update diagnostic",{
                archive:archive,graph:sink.graph,targetGraph,stage,batchIndex,batchCount,
                sourceMembers:sourceDiagnostics,parsedDocuments:insertedDocuments,totalTriples:graphTriples.length,
                updateCharacters:operation.length,generatedSparql:operation,errorName:cause.name,
                errorMessage:cause.message,errorStack:cause.stack,
              });
              throw new Error(diagnostic,{cause:updateError});
            }
          };
          // Invalidate any marker for the previous representation before
          // changing the destination; its ETag can no longer certify this graph.
          const clearMarker=createSparqlBuilder().buildQuery({kind:"update",delete:`GRAPH <${stateGraph}> { <${subject}> <${SEED_STATE_PREDICATE}> ?oldEtag }`,where:[`GRAPH <${stateGraph}> { <${subject}> <${SEED_STATE_PREDICATE}> ?oldEtag }`]});
          await runSeedUpdate(clearMarker,"GraphSeed:ClearRecoveryMarker");
          const clearGraph=createSparqlBuilder().buildQuery({kind:"update",clearGraph:`<${targetGraph}>`,clearSilent:true,where:[]});
          await runSeedUpdate(clearGraph,"GraphSeed:ClearGraph");
          let updates:string[];
          try{
            updates=clientRdfInsertBatches(targetGraph,graphTriples,`GRAPH <${stateGraph}> { <${subject}> <${SEED_STATE_PREDICATE}> ${JSON.stringify(etag)} . }`);
          }catch(batchError){
            const cause=batchError instanceof Error?batchError:new Error(String(batchError));
            throw new Error("Failed to generate graph-seed INSERT DATA batches. Archive: "+archive+"; graph: "+targetGraph+"; source members: "+JSON.stringify(sourceDiagnostics)+"; triples: "+graphTriples.length+"; cause: "+cause.message,{cause:batchError});
          }
          const finalIndex=updates.length-1;
          for(const [batchIndex,update] of updates.entries()){
            await runSeedUpdate(update,"GraphSeed:Synchronize",batchIndex,updates.length);
          }
          // If this read fails after the atomic final batch committed, the
          // next attempt will find the marker above and avoid duplicate writes.
          if(await readAppliedMarker(session,stateGraph,subject,signal)!==etag)
            throw new Error(`Graph seed recovery marker was not persisted for ${sink.graph}.`);
          try{window.localStorage.setItem(etagStorageKey,etag);}catch{/* Server marker remains authoritative. */}
          console.info("[Maestro] Graph seed loaded",{
            graph:sink.graph,sourceFiles:insertedDocuments,triples:graphTriples.length,disposition:"sparql-insert",
          });
          changedGraphs.push(sink.graph);
        });
      }catch(error){
        if(signal.aborted||(error instanceof Error&&error.name==="AbortError"))throw error;
        const message=error instanceof Error?error.message:(typeof error==="string"?error:JSON.stringify(error)??String(error));
        failedSinks.push({graph:targetGraph,archive:archive,error:message});
        console.error("[Maestro] Graph seed SPARQL insertion failed; continuing with remaining graphs.",JSON.stringify({
          graph:targetGraph,archive:archive,errorName:error instanceof Error?error.name:"UnknownError",
          errorMessage:message,errorCause:error instanceof Error?String(error.cause??""):"",
        }));
      }
    }
    if(failedSinks.length){
      reportGraphSeedSyncStatus("failed",failedSinks.length+" of "+GRAPH_SEED_SINKS.length+" graph seed insertion(s) failed:\n\n"+failedSinks.map(item=>item.archive+" -> "+item.graph+":\n"+item.error.split("\nParser stack:")[0]).join("\n\n"));
    }else reportGraphSeedSyncStatus("ready");
    return {changedGraphs,failedSinks};
  }catch(error){
    reportGraphSeedSyncStatus("failed",error instanceof Error?error.message:String(error));
    throw error;
  }
}
