"use client";
import { ungzip } from "pako";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders } from "@/lib/client-personal-request";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, ODS_BRIEFCASE_HOME_PATH, WEBDAV_RDF_GRAPH_PROPERTY, WEBDAV_RDF_SPONGER_PROPERTY, WEBDAV_RDF_SPONGER_OFF, GRAPH_SEED_DIGEST_HEADER, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";

export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportOdsStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}
export type OdsBriefcaseOperation =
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
type ExtractedRdfFile={name:string;bytes:Uint8Array;type:string};
const RDF_EXT=/\.(?:ttl|nt|n3|trig|nq|n4|rdf|rdfs|owl|xml)$/i;
function flattenedName(path:string):string{
  const parts=path.split("/").filter(Boolean);
  if(!parts.length||parts.some(part=>part==="."||part===".."||!/[A-Za-z0-9_.-]+/.test(part)))throw new Error("Unsafe path in graph archive.");
  return parts.join("__");
}
function contentType(name:string):string{
  const ext=name.slice(name.lastIndexOf(".")).toLowerCase();
  return ext===".rdf"||ext===".rdfs"||ext===".owl"||ext===".xml"?"application/rdf+xml":
    ext===".nt"||ext===".nq"?"application/n-quads":ext===".trig"?"application/trig":
    ext===".n3"?"text/n3":"text/turtle";
}
function octal(header:Uint8Array,start:number,length:number):number{
  const raw=new TextDecoder().decode(header.subarray(start,start+length)).replace(/\0.*$/,"").trim();
  if(!raw)return 0;
  if(!/^[0-7]+$/.test(raw))throw new Error("Invalid size in graph archive.");
  return Number.parseInt(raw,8);
}
function extractGraphTarGzip(compressed:Uint8Array):ExtractedRdfFile[]{
  const tar=ungzip(compressed);
  const files:ExtractedRdfFile[]=[];
  const names=new Set<string>();
  let offset=0;
  while(offset+512<=tar.length){
    const header=tar.subarray(offset,offset+512);
    if(header.every(byte=>byte===0))break;
    const nameEnd=header.indexOf(0,0);
    const path=new TextDecoder().decode(header.subarray(0,nameEnd<0?100:nameEnd));
    const size=octal(header,124,12);
    const type=header[156];
    offset+=512;
    if(size<0||offset+size>tar.length)throw new Error("Truncated graph archive.");
    if(type===0||type===48){
      if(!RDF_EXT.test(path))throw new Error("Graph archive contains a non-RDF resource.");
      const name=flattenedName(path);
      if(names.has(name))throw new Error("Graph archive contains duplicate flattened resource names.");
      names.add(name);
      files.push({name,bytes:tar.slice(offset,offset+size),type:contentType(name)});
    }
    offset+=Math.ceil(size/512)*512;
  }
  if(!files.length)throw new Error("Graph archive contained no RDF resources.");
  return files;
}
function toBase64(bytes:Uint8Array):string{
  let binary="";
  for(let offset=0;offset<bytes.length;offset+=0x8000)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+0x8000,bytes.length)));
  return btoa(binary);
}
function digestFromXml(xml:string|undefined):string{
  return xml?.match(/<(?:value|property_value)[^>]*>\s*(sha256:[a-f0-9]{64})\s*<\/(?:value|property_value)>/i)?.[1]??"";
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
