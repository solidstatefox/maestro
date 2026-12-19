"use client";
import type { PersonalAuthSession } from "@/lib/personal-auth";
import { personalRequestHeaders } from "@/lib/client-personal-request";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";

/** ODS password_hash is derived and persisted with the authenticated session;
 * it is distinct from SPARQL Digest HA1 and the original password is discarded. */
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
