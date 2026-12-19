"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders } from "@/lib/client-personal-request";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, ODS_BRIEFCASE_HOME_PATH, WEBDAV_RDF_GRAPH_PROPERTY, WEBDAV_RDF_SPONGER_PROPERTY, WEBDAV_RDF_SPONGER_OFF, GRAPH_SEED_DIGEST_HEADER, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";


export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportOdsStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}
export type OdsBriefcaseOperation =
  | "briefcase.list" | "briefcase.resource.delete"
  | "briefcase.collection.info" | "briefcase.collection.create"
  | "briefcase.property.set" | "briefcase.property.get" | "briefcase.resource.store";
export async function callOdsBriefcaseOperation<T=unknown>(
  session:PersonalAuthSession,operation:OdsBriefcaseOperation,parameters:Record<string,string>,signal?:AbortSignal
):Promise<T>{
  if(typeof session.username!=="string"||!session.username)throw new Error("An authenticated Personal GS username is required.");
  const headers=await personalRequestHeaders(session);
  const response=await observeProxyFetch("/proxy/api/service",{method:"POST",cache:"no-store",credentials:"same-origin",signal,
    headers:{"Content-Type":"application/json",...headers},body:JSON.stringify({service:"odsBriefcase",operationId:operation,payload:parameters})});
  const data=await response.json() as {xml?:string;error?:string};
  if(!response.ok)throw new Error(data.error??`ODS Briefcase HTTP ${response.status}`);
  const resultCode=data.xml?.match(/<code>\s*(-?\d+)\s*<\/code>/i)?.[1];
  if(resultCode!==undefined&&Number(resultCode)<0)throw new Error("ODS Briefcase "+operation+" failed ("+resultCode+"): "+(data.xml?.match(/<message>([\s\S]*?)<\/message>/i)?.[1]??""));
  return data as T;
}
import { extractGraphTarGzip } from "@/lib/graph-seed-tar";
function digestFromXml(xml:string|undefined):string{
  const value=xml?.trim()??"";
  return value.match(/^(sha256:[a-f0-9]{64})$/i)?.[1]??value.match(/<(?:value|property_value)[^>]*>\s*(sha256:[a-f0-9]{64})\s*<\/(?:value|property_value)>/i)?.[1]??"";
}


function xmlDecode(value:string):string{return value.replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">");}
function listedResourcePaths(xml:string,folder:string):string[]{
  const paths:string[]=[];
  for(const match of xml.matchAll(/<item\b[^>]*\bpath=["']([^"']+)["'][^>]*>/gi)){
    const path=xmlDecode(match[1]);
    if(!path.startsWith(folder+"/"))throw new Error("Briefcase listing returned a resource outside the RDF Sink folder.");
    const relative=path.slice(folder.length+1);
    if(!relative||relative.includes("/")||relative==="."||relative===".."||/[\\\x00-\x1f]/.test(relative))throw new Error("Briefcase listing returned an invalid RDF Sink resource path.");
    paths.push(path);
  }
  if(/<item\b/i.test(xml)&&!paths.length)throw new Error("Could not safely parse the Briefcase RDF Sink listing.");
  return [...new Set(paths)];
}
async function listRdfSinkResources(session:PersonalAuthSession,folder:string,signal?:AbortSignal):Promise<string[]>{
  const listing=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.list",{path:folder},signal);
  const xml=listing.xml??"";
  if(!xml)throw new Error("ODS Briefcase returned no RDF Sink listing.");
  return listedResourcePaths(xml,folder);
}
/** Maestro exclusively owns each sink: remove every direct resource, without
 * filename filtering, and verify both the DAV folder and target graph are empty. */
/** Maestro exclusively owns each sink. Briefcase list is bounded, so drain
 * every page by deleting the returned resources until the folder is empty. */
async function clearRdfSinkFolder(session:PersonalAuthSession,folder:string,signal?:AbortSignal):Promise<void>{
  const deleted=new Set<string>();
  for(let batch=0;batch<1000;batch++){
    const paths=await listRdfSinkResources(session,folder,signal);
    if(!paths.length)return;
    if(paths.some(path=>deleted.has(path)))
      throw new Error(`RDF Sink resource remained after deletion: ${folder}`);
    for(const path of paths){
      signal?.throwIfAborted();
      await callOdsBriefcaseOperation(session,"briefcase.resource.delete",{path},signal);
      deleted.add(path);
    }
  }
  throw new Error(`RDF Sink folder could not be completely cleared: ${folder}`);
}
async function graphTripleCount(session:PersonalAuthSession,graph:string,signal:AbortSignal|undefined,source:string):Promise<number>{
  const ctx=await personalContext();
  if(ctx.session.username!==session.username||ctx.session.graphPrefix!==session.graphPrefix)
    throw new Error("Personal session changed during RDF Sink ingestion.");
  const rows=await selectPersonal(`SELECT (COUNT(*) AS ?count) WHERE { GRAPH <${graph}> { ?s ?p ?o } }`,ctx,signal,source,"personal-initialization");
  const count=Number(rows[0]?.count?.value??"0");
  if(!Number.isSafeInteger(count)||count<0)throw new Error(`Invalid RDF graph count returned for ${graph}.`);
  return count;
}
async function waitForGraphTripleCount(session:PersonalAuthSession,graph:string,signal:AbortSignal|undefined,source:string,empty:boolean):Promise<number>{
  const deadline=Date.now()+30_000;
  for(;;){
    signal?.throwIfAborted();
    const count=await graphTripleCount(session,graph,signal,source);
    if(empty?count===0:count>0)return count;
    if(Date.now()>=deadline)throw new Error(empty
      ?`RDF Sink graph was not empty after clearing: ${graph}`
      :`RDF Sink ingestion did not populate graph ${graph} before the verification deadline.`);
    await new Promise<void>(resolve=>setTimeout(resolve,500));
  }
}

/** Provision seven sinks, then independently reconcile each graph archive.
 * Archives are transport only: each extracted RDF resource is stored separately. */
export async function provisionGraphSeedSinks(session:PersonalAuthSession,signal?:AbortSignal):Promise<string[]>{
  reportOdsStatus("checking");
  try{
    const base=graphForPrefix(session.graphPrefix);
    const username=session.username;
    if(typeof username!=="string"||!username)throw new Error("An authenticated Personal GS username is required.");
    const home=`${ODS_BRIEFCASE_HOME_PATH}/${encodeURIComponent(username)}`;
    for(const sink of GRAPH_SEED_SINKS){
      signal?.throwIfAborted();
      const folder=`${home}/${sink.folder}`;
      try{await callOdsBriefcaseOperation(session,"briefcase.collection.info",{path:folder},signal);}
      catch(error){if(!(error instanceof Error)||!/(?:\(-1\)|HTTP 404)/i.test(error.message))throw error;await callOdsBriefcaseOperation(session,"briefcase.collection.create",{path:folder},signal);}
      await callOdsBriefcaseOperation(session,"briefcase.property.set",{path:folder,property:WEBDAV_RDF_GRAPH_PROPERTY,value:resolveGraph(sink.graph,base)},signal);
      await callOdsBriefcaseOperation(session,"briefcase.property.set",{path:folder,property:WEBDAV_RDF_SPONGER_PROPERTY,value:WEBDAV_RDF_SPONGER_OFF},signal);
      const [gp,sp]=await Promise.all([callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:folder,property:WEBDAV_RDF_GRAPH_PROPERTY},signal),callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:folder,property:WEBDAV_RDF_SPONGER_PROPERTY},signal)]);
      if(!gp.xml?.includes(resolveGraph(sink.graph,base))||!sp.xml?.includes(WEBDAV_RDF_SPONGER_OFF))throw new Error(`RDF Sink properties could not be verified for ${folder}.`);
    }
    const changedGraphs:string[]=[];
    for(const sink of GRAPH_SEED_SINKS){
      signal?.throwIfAborted();
      const folder=`${home}/${sink.folder}`;
      let currentDigest="";
      try{
        const current=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:folder,property:"maestro:sha256"},signal);
        currentDigest=digestFromXml(current.xml);
      }catch(error){if(!(error instanceof Error)||!/(?:\(-11\)|HTTP 404)/i.test(error.message))throw error;}
      const headers=new Headers(await personalRequestHeaders(session));
      if(/^sha256:[a-f0-9]{64}$/.test(currentDigest))headers.set("If-None-Match",`"sha256-${currentDigest.slice(7)}"`);
      let response=await observeProxyFetch("/graph/"+sink.archive.split("/").map(encodeURIComponent).join("/"),
        {method:"GET",cache:"no-store",credentials:"same-origin",signal,headers});
      if(response.status===304){
        const [existingResources,existingTriples]=await Promise.all([
          listRdfSinkResources(session,folder,signal),
          graphTripleCount(session,resolveGraph(sink.graph,base),signal,"RdfSink:VerifyExistingIngestion"),
        ]);
        if(existingResources.length>0&&existingTriples>0)continue;
        headers.delete("If-None-Match");
        response=await observeProxyFetch("/graph/"+sink.archive.split("/").map(encodeURIComponent).join("/"),
          {method:"GET",cache:"no-store",credentials:"same-origin",signal,headers});
      }
      if(!response.ok)throw new Error(`Graph seed archive request failed for ${sink.graph}: HTTP ${response.status}`);
      const digest=response.headers.get(GRAPH_SEED_DIGEST_HEADER)??"";
      if(!/^sha256:[a-f0-9]{64}$/.test(digest))throw new Error(`Invalid graph seed digest for ${sink.graph}.`);
      const files=extractGraphTarGzip(new Uint8Array(await response.arrayBuffer()));
      // Changed graph: clear the whole owned sink, then store each RDF source
      // as UTF-8 content using the documented Briefcase resource.store contract.
      await clearRdfSinkFolder(session,folder,signal);
      await waitForGraphTripleCount(session,resolveGraph(sink.graph,base),signal,"RdfSink:VerifyEmpty",true);
      for(const file of files){
        signal?.throwIfAborted();
        const content=new TextDecoder("utf-8",{fatal:true}).decode(file.bytes);
        await callOdsBriefcaseOperation(session,"briefcase.resource.store",{
          path:folder+"/"+file.name,content,type:file.type
        },signal);
      }
      const uploaded=await listRdfSinkResources(session,folder,signal);
      if(uploaded.length!==files.length)throw new Error(`RDF Sink resource verification failed for ${folder}: expected ${files.length}, found ${uploaded.length}.`);
      await waitForGraphTripleCount(session,resolveGraph(sink.graph,base),signal,"RdfSink:VerifyIngestion",false);
      await callOdsBriefcaseOperation(session,"briefcase.property.set",{path:folder,property:"maestro:sha256",value:digest},signal);
      const recorded=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:folder,property:"maestro:sha256"},signal);
      if(digestFromXml(recorded.xml)!==digest)throw new Error(`RDF Sink digest could not be verified for ${folder}.`);
      changedGraphs.push(sink.graph);
    }
    reportOdsStatus("ready");
    return changedGraphs;
  }catch(error){reportOdsStatus("failed",error instanceof Error?error.message:String(error));throw error;}
}
