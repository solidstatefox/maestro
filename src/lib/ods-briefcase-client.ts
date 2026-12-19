"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders } from "@/lib/client-personal-request";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { GRAPH_SEED_SINKS, ODS_BRIEFCASE_HOME_PATH, WEBDAV_RDF_GRAPH_PROPERTY, WEBDAV_RDF_SPONGER_PROPERTY, WEBDAV_RDF_SPONGER_OFF, GRAPH_SEED_DIGEST_HEADER, GRAPH_SEED_ARCHIVE_CONTENT_TYPE, resolveGraph } from "@/constants";
import { graphForPrefix } from "@/lib/personal-auth";

/** ODS password_hash is derived and persisted with the authenticated session;
 * it is distinct from SPARQL Digest HA1 and the original password is discarded. */
export const ODS_BRIEFCASE_STATUS_EVENT = "maestro:ods-briefcase-status";
function reportOdsStatus(status:"checking"|"ready"|"failed",message=""):void{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(ODS_BRIEFCASE_STATUS_EVENT,{detail:{status,message}}));
}

export type OdsBriefcaseOperation =
  | "briefcase.collection.info"
  | "briefcase.collection.create"
  | "briefcase.property.set"
  | "briefcase.property.get"
  | "briefcase.resource.store";
export async function callOdsBriefcaseOperation<T=unknown>(
  session:PersonalAuthSession,operation:OdsBriefcaseOperation,
  parameters:Record<string,string>,signal?:AbortSignal
):Promise<T>{
  const username = session.username;
  if(typeof username !== "string" || !username) throw new Error("An authenticated Personal GS username is required.");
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
  const username = session.username;
  if(typeof username !== "string" || !username) throw new Error("An authenticated Personal GS username is required.");
  const home=`${ODS_BRIEFCASE_HOME_PATH}/${encodeURIComponent(username)}`;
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

  // Compare the stored digest first. If it matches, the archive endpoint
  // answers 304 and no gzip bytes cross the network.
  for (const sink of GRAPH_SEED_SINKS) {
    signal?.throwIfAborted();
    const resourcePath = home + "/" + sink.folder + "/" + sink.archive;
    let currentDigest = "";
    try {
      const current = await callOdsBriefcaseOperation<{xml?:string}>(
        session, "briefcase.property.get", {path:resourcePath, property:"maestro:sha256"}, signal
      );
      const match = current.xml?.match(/<(?:value|property_value)[^>]*>\s*(sha256:[a-f0-9]{64})\s*<\/(?:value|property_value)>/i);
      currentDigest = match?.[1] ?? "";
    } catch (error) {
      if (!(error instanceof Error) || !/HTTP 404/.test(error.message)) throw error;
    }
    const requestHeaders = new Headers(await personalRequestHeaders(session));
    if (/^sha256:[a-f0-9]{64}$/.test(currentDigest)) {
      const hex = currentDigest.slice("sha256:".length);
      const etag = String.fromCharCode(34) + "sha256-" + hex + String.fromCharCode(34);
      requestHeaders.set("If-None-Match", etag);
    }
    const response = await observeProxyFetch(
      "/proxy/api/graph-seed?graph=" + encodeURIComponent(sink.graph),
      {method:"GET",cache:"no-store",credentials:"same-origin",signal,headers:requestHeaders}
    );
    if (response.status === 304) continue;
    if (!response.ok) throw new Error("Graph seed archive request failed for " + sink.graph + ": HTTP " + response.status);
    const digest = response.headers.get(GRAPH_SEED_DIGEST_HEADER) ?? "";
    if (!/^sha256:[a-f0-9]{64}$/.test(digest)) throw new Error("Invalid graph seed digest for " + sink.graph + ".");
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
    }
    const content = btoa(binary);
    await callOdsBriefcaseOperation(session, "briefcase.resource.store", {
      path:resourcePath, content, type:GRAPH_SEED_ARCHIVE_CONTENT_TYPE
    }, signal);
    await callOdsBriefcaseOperation(session, "briefcase.property.set", {
      path:resourcePath, property:"maestro:sha256", value:digest
    }, signal);
  }
  reportOdsStatus("ready");
  } catch(error) { reportOdsStatus("failed",error instanceof Error?error.message:String(error)); throw error; }
}
