"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders } from "@/lib/client-personal-request";
import { personalContext, selectPersonal, updatePersonal } from "@/lib/client-personal-sparql";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, ODS_BRIEFCASE_HOME_PATH, WEBDAV_RDF_GRAPH_PROPERTY, WEBDAV_RDF_SPONGER_PROPERTY, WEBDAV_RDF_SPONGER_OFF, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";
import { clientRdfInsertBatches, parseClientRdf, type ClientRdfTriple } from "@/lib/client-rdf-ingest";


export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportOdsStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}
export type OdsBriefcaseOperation =
  | "briefcase.list" | "briefcase.resource.delete"
  | "briefcase.collection.info" | "briefcase.collection.create"
  | "briefcase.property.set" | "briefcase.property.remove" | "briefcase.property.get" | "briefcase.resource.store";
function briefcaseResponseSummary(value:string):string{
  const summary=value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1")
    .replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">")
    .replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'")
    .replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
  return summary.slice(0,600);
}
/** Build canonical ODS Briefcase paths from one authenticated home.
 * Collection controllers use the slashless collection identifier; DAV
 * collection/property/list operations use the trailing-slash URI; resources
 * are addressed as direct children of that canonical collection URI. */
function createBriefcasePathFactory(home:string){
  const trimTrailingSlashes=(value:string)=>{let end=value.length;while(end>0&&value[end-1]==="/")end--;return value.slice(0,end);};
  const trimRelativeSlashes=(value:string)=>{let start=0,end=value.length;while(value[start]==="/")start++;while(end>start&&value[end-1]==="/")end--;return value.slice(start,end);};
  return {
    sinkFolder:(folder:string)=>`${trimTrailingSlashes(home)}/${trimRelativeSlashes(folder)}`,
    collection:(folder:string)=>`${trimTrailingSlashes(folder)}/`,
    collectionLookup:(folder:string)=>trimTrailingSlashes(folder),
    resource:(folder:string,name:string)=>`${trimTrailingSlashes(folder)}/${name}`,
  };
}
export class OdsBriefcaseError extends Error {
  constructor(message:string,readonly status:number,readonly davCode:string|null=null,
    readonly operation?:OdsBriefcaseOperation,readonly path?:string,readonly upstreamStatus?:number,
    readonly responseSummary?:string){
    super(message);this.name="OdsBriefcaseError";
  }
}
/** ODS maps a missing collection lookup to HTTP 409 / "ODS409 Invalid path"
 * rather than HTTP 404. Only that exact response from collection.info means
 * "create this collection"; other conflicts and invalid paths remain errors. */
function isMissingRdfSinkCollection(error:unknown):boolean{
  if(!(error instanceof OdsBriefcaseError)||error.operation!=="briefcase.collection.info")return false;
  if(error.status===404||error.upstreamStatus===404)
    return error.davCode===null||["-1","-11"].includes(error.davCode);
  return error.upstreamStatus===409&&/\bODS409\s+Invalid path\b/i.test(error.responseSummary??"");
}
/** DAV_PROP_SET creates or updates an existing property; no remove call is needed.
 * Avoid the separate remove controller, which is not exposed by every ODS deployment. */
async function setBriefcaseProperty(session:PersonalAuthSession,path:string,name:string,value:string,signal?:AbortSignal):Promise<void>{
  await callOdsBriefcaseOperation(session,"briefcase.property.set",{path,name,value},signal);
}
export async function callOdsBriefcaseOperation<T=unknown>(
  session:PersonalAuthSession,operation:OdsBriefcaseOperation,parameters:Record<string,string>,signal?:AbortSignal
):Promise<T>{
  if(typeof session.username!=="string"||!session.username)throw new Error("An authenticated Personal GS username is required.");
  const headers=await personalRequestHeaders(session);
  const response=await observeProxyFetch("/proxy/api/service",{method:"POST",cache:"no-store",credentials:"same-origin",signal,
    headers:{"Content-Type":"application/json",...headers},body:JSON.stringify({service:"odsBriefcase",operationId:operation,parameters})});
  const data=await response.json() as {xml?:string;error?:string;davCode?:string|null;response?:string;upstreamStatus?:number};
  if(!response.ok){
    const path=parameters.path??"(path not supplied)";
    const summary=data.response?briefcaseResponseSummary(data.response):"";
    const details=[
      `operation=${operation}`,
      `path=${path}`,
      data.upstreamStatus!==undefined?`upstream HTTP ${data.upstreamStatus}`: `proxy HTTP ${response.status}`,
      data.davCode?`DAV code ${data.davCode}`:"",
      summary?`Briefcase response: ${summary}`:"",
    ].filter(Boolean).join("; ");
    throw new OdsBriefcaseError(`${data.error??"ODS Briefcase request failed"} [${details}]`,
      response.status,data.davCode??null,operation,path,data.upstreamStatus,summary);
  }
  const resultCode=data.xml?.match(/<code>\s*(-?\d+)\s*<\/code>/i)?.[1];
  if(resultCode!==undefined&&Number(resultCode)<0)throw new Error("ODS Briefcase "+operation+" failed ("+resultCode+"): "+(data.xml?.match(/<message>([\s\S]*?)<\/message>/i)?.[1]??""));
  return data as T;
}
