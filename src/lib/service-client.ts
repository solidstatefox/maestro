"use client";
import { observeProxyFetch } from "./proxy-transport-observation";

/** OpenAPI identity = registered service (or its server URL) + operationId.
 * The host resolves servers/paths/method from its allowlisted OAS registry;
 * browser owns input, policy, and transformation logic. */
import {readIteraComputeKey} from "@/lib/iteracompute-credential";
import {validateOpenAiChatPayload} from "@/lib/openai-chat-completions";
export async function callOpenApiService<T>(service:string,operationId:string,parameters:Record<string,string>={},signal?:AbortSignal):Promise<T>{
  const response=await observeProxyFetch("/proxy/api/service",{
    method:"POST",cache:"no-store",credentials:"same-origin",signal,
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({service,operationId,parameters}),
  });
  if(!response.ok)throw new Error(`OpenAPI ${service}/${operationId}: HTTP ${response.status}`);
  return response.json() as Promise<T>;
}

export type SeedManifestCheck={notModified:boolean;etag:string};
/** Conditional validation of the build-published seed manifest through the
 * registered Maestro OpenAPI operation. The service returns 304 without
 * reading or contacting any personal graph store. */
export async function checkOpenApiSeedManifest(etag:string|undefined,signal?:AbortSignal):Promise<SeedManifestCheck>{
  const response=await observeProxyFetch("/proxy/api/service",{
    method:"POST",cache:"no-store",credentials:"same-origin",signal,
    headers:{"Content-Type":"application/json","x-maestro-debug-source":"urn:maestro:component:SeedManifest","x-maestro-debug-component":"SeedManifest",...(etag?{"If-None-Match":etag}:{})},
    body:JSON.stringify({service:"maestroTransport",operationId:"seedManifest",parameters:{}}),
  });
  const current=response.headers.get("ETag")??"";
  if(response.status===304){
    if(!etag)throw new Error("Seed manifest returned 304 without a client validator.");
    if(current&&current!==etag)throw new Error("Seed manifest 304 returned a different ETag.");
    return {notModified:true,etag:current||etag};
  }
  if(!response.ok)throw new Error(`OpenAPI maestroTransport/seedManifest: HTTP ${response.status}`);
  const data=await response.json() as {revision?:unknown};
  if(typeof data.revision!=="string"||!/^"sha256-[0-9a-f]{64}"$/.test(data.revision)||current!==data.revision)
    throw new Error("Seed manifest service returned an invalid ETag.");
  return {notModified:false,etag:current};
}
export async function callOpenAiChatCompletions(payload:Record<string,unknown>,signal?:AbortSignal):Promise<Response>{
  const invalid=validateOpenAiChatPayload(payload);if(invalid)throw new Error(invalid);
  const key=await readIteraComputeKey();
  if(!key)throw new Error("Configure an IteraCompute API key in Sheet → Maestro controls.");
  const body=JSON.stringify({service:"iteracompute",operationId:"createChatCompletion",payload});
  if(body.length>600_000)throw new Error("Chat request exceeds size limit.");
  return observeProxyFetch("/proxy/api/service",{
    method:"POST",cache:"no-store",credentials:"same-origin",
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(180_000)]):AbortSignal.timeout(180_000),
    headers:{"Content-Type":"application/json","x-maestro-iteracompute-key":key},body,
  });
}
