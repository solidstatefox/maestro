"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders, personalAuthenticatedFetch, personalAuthenticatedAddr } from "@/lib/client-personal-request";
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
  return data as T;
}
import { extractGraphTarGzip } from "@/lib/graph-seed-tar";
function toBase64(bytes:Uint8Array):string{
  let binary="";
  for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
  return btoa(binary);
}
function digestFromXml(xml:string|undefined):string{
  return xml?.match(/<(?:value|property_value)[^>]*>\s*(sha256:[a-f0-9]{64})\s*<\/(?:value|property_value)>/i)?.[1]??"";
}


function xmlDecode(value:string):string{return value.replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">");}
function listedResourcePaths(xml:string,folder:string):string[]{
  const paths:string[]=[];
  for(const match of xml.matchAll(/<item\\b[^>]*\\bpath=["']([^"']+)["'][^>]*>/gi)){
    const path=xmlDecode(match[1]);
    if(!path.startsWith(folder+"/"))throw new Error("Briefcase listing returned a resource outside the RDF Sink folder.");
    const relative=path.slice(folder.length+1);
    if(!relative||relative.includes("/")||relative==="."||relative===".."||/[\\\\\\x00-\\x1f]/.test(relative))throw new Error("Briefcase listing returned an invalid RDF Sink resource path.");
    paths.push(path);
  }
  if(/<item\\b/i.test(xml)&&!paths.length)throw new Error("Could not safely parse the Briefcase RDF Sink listing.");
  return [...new Set(paths)];
}
async function clearPersonalGraph(session:PersonalAuthSession,graph:string,signal?:AbortSignal):Promise<void>{
  if(!/^[a-z][a-z\\d+.-]*:[^\\s<>"{}|^\\x60\\\\]+$/i.test(graph))throw new Error("Invalid RDF Sink graph IRI.");
  const response=await personalAuthenticatedFetch(session,"/proxy/api/sparql",{
    method:"POST",cache:"no-store",signal,
    headers:{"Content-Type":"application/json","x-maestro-debug-source":"urn:maestro:graph-seed-sync","x-maestro-debug-component":"ODS Briefcase graph synchronization"},
    body:JSON.stringify({update:`CLEAR SILENT GRAPH <${graph}>`,addr:personalAuthenticatedAddr(session),personalWrite:true})
  });
  if(!response.ok)throw new Error(`Could not clear Personal GS graph ${graph}: HTTP ${response.status}.`);
}
async function clearRdfSinkFolder(session:PersonalAuthSession,folder:string,signal?:AbortSignal):Promise<void>{
  const listing=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.list",{path:folder},signal);
  const xml=listing.xml??"";
  if(!xml)throw new Error("ODS Briefcase returned no RDF Sink listing.");
  for(const path of listedResourcePaths(xml,folder)){
    signal?.throwIfAborted();
    await callOdsBriefcaseOperation(session,"briefcase.resource.delete",{path},signal);
  }
}

/** Provision seven sinks, then independently reconcile each graph archive.
 * Archives are transport only: each extracted RDF resource is stored separately. */
export async function provisionGraphSeedSinks(session:PersonalAuthSession,signal?:AbortSignal):Promise<void>{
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
      catch{await callOdsBriefcaseOperation(session,"briefcase.collection.create",{path:folder},signal);}
      await callOdsBriefcaseOperation(session,"briefcase.property.set",{path:folder,property:WEBDAV_RDF_GRAPH_PROPERTY,value:resolveGraph(sink.graph,base)},signal);
      await callOdsBriefcaseOperation(session,"briefcase.property.set",{path:folder,property:WEBDAV_RDF_SPONGER_PROPERTY,value:WEBDAV_RDF_SPONGER_OFF},signal);
    }
    for(const sink of GRAPH_SEED_SINKS){
      signal?.throwIfAborted();
      const folder=`${home}/${sink.folder}`;
      let currentDigest="";
      try{
        const current=await callOdsBriefcaseOperation<{xml?:string}>(session,"briefcase.property.get",{path:folder,property:"maestro:sha256"},signal);
        currentDigest=digestFromXml(current.xml);
      }catch(error){if(!(error instanceof Error)||!/HTTP 404/.test(error.message))throw error;}
      const headers=new Headers(await personalRequestHeaders(session));
      if(/^sha256:[a-f0-9]{64}$/.test(currentDigest))headers.set("If-None-Match",`"sha256-${currentDigest.slice(7)}"`);
      const response=await observeProxyFetch("/proxy/api/graph-seed?graph="+encodeURIComponent(sink.graph),
        {method:"GET",cache:"no-store",credentials:"same-origin",signal,headers});
      if(response.status===304)continue;
      if(!response.ok)throw new Error(`Graph seed archive request failed for ${sink.graph}: HTTP ${response.status}`);
      const digest=response.headers.get(GRAPH_SEED_DIGEST_HEADER)??"";
      if(!/^sha256:[a-f0-9]{64}$/.test(digest))throw new Error(`Invalid graph seed digest for ${sink.graph}.`);
      const files=extractGraphTarGzip(new Uint8Array(await response.arrayBuffer()));
      // Changed graph: replace its graph and its mapped RDF Sink contents.
      await clearPersonalGraph(session,resolveGraph(sink.graph,base),signal);
      await clearRdfSinkFolder(session,folder,signal);
      for(const file of files){
        signal?.throwIfAborted();
        await callOdsBriefcaseOperation(session,"briefcase.resource.store",{
          path:folder+"/"+file.name,content:toBase64(file.bytes),type:file.type
        },signal);
      }
      await callOdsBriefcaseOperation(session,"briefcase.property.set",{path:folder,property:"maestro:sha256",value:digest},signal);
    }
    reportOdsStatus("ready");
  }catch(error){reportOdsStatus("failed",error instanceof Error?error.message:String(error));throw error;}
}
