"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders } from "@/lib/client-personal-request";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, ODS_BRIEFCASE_HOME_PATH, WEBDAV_RDF_GRAPH_PROPERTY, WEBDAV_RDF_SPONGER_PROPERTY, WEBDAV_RDF_SPONGER_OFF, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";

/** ODS password_hash is derived and persisted with the authenticated session;
 * it is distinct from SPARQL Digest HA1 and the original password is discarded. */
export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportOdsStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}

export type OdsBriefcaseOperation =
  | "briefcase.collection.create"
  | "briefcase.property.set"
  | "briefcase.property.get"
  | "briefcase.resource.store";
export async function callOdsBriefcaseOperation<T=unknown>(
  session:PersonalAuthSession,operation:OdsBriefcaseOperation,
  parameters:Record<string,string>,signal?:AbortSignal
):Promise<T>{
  if(!session.username) throw new Error("An authenticated Personal GS username is required.");
  const headers=await personalRequestHeaders(session);
  const response=await observeProxyFetch("/proxy/api/service",{
    method:"POST",cache:"no-store",credentials:"same-origin",signal,
    headers:{"Content-Type":"application/json",...headers},
    body:JSON.stringify({service:"odsBriefcase",operationId:operation,payload:parameters}),
  });
  const data=await response.json() as {xml?:string;error?:string};
  if(!response.ok)throw new Error(data.error??`ODS Briefcase HTTP ${response.status}`);
  return data as T;
}

/** Idempotently provision the seven managed graph destinations in the user's Briefcase.
 * Existing collections are inspected first; each sink is bound to its canonical graph
 * and Sponger is disabled so uploaded seed files are not externally reprocessed. */
export async function provisionGraphSeedSinks(session:PersonalAuthSession,signal?:AbortSignal):Promise<void>{
  reportOdsStatus("checking");
  try {
  const base=graphForPrefix(session.graphPrefix);
  const home=`${ODS_BRIEFCASE_HOME_PATH}/${encodeURIComponent(session.username)}`;
  for(const sink of GRAPH_SEED_SINKS){
    signal?.throwIfAborted();
    const path=`${home}/${sink.folder}`;
    try{
      await callOdsBriefcaseOperation(session,"briefcase.collection.info",{path},signal);
    }catch{
      await callOdsBriefcaseOperation(session,"briefcase.collection.create",{path},signal);
    }
    await callOdsBriefcaseOperation(session,"briefcase.property.set",{
      path,property:WEBDAV_RDF_GRAPH_PROPERTY,value:resolveGraph(sink.graph,base)
    },signal);
    await callOdsBriefcaseOperation(session,"briefcase.property.set",{
      path,property:WEBDAV_RDF_SPONGER_PROPERTY,value:WEBDAV_RDF_SPONGER_OFF
    },signal);
  }
  reportOdsStatus("ready");
  } catch(error) { reportOdsStatus("failed",error instanceof Error?error.message:String(error)); throw error; }
}
