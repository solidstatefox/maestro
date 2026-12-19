"use client";
/** Personal RDF reads and generic updates use the existing authenticated SPARQL
 * transport. Record observation and Status intents are compiled into SPARQL by the proxy. */
import { graphForPrefix, personalWriteEndpoint, loadPersonalAuthSession, type PersonalAuthSession } from "@/lib/personal-auth";
import { observeProxyFetch, observedUpstreamStatus } from "./proxy-transport-observation";
import { describeUpstreamError, sanitizeUpstreamDiagnostic } from "@/lib/upstream-error";
import { personalAuthenticatedFetch } from "@/lib/client-personal-request";
import { GRAPH, resolveGraph } from "@/constants";
import { inspectPersonalUpdateGraphs, personalUpdateLengthLimit } from "@/lib/personal-update-graph-guard";
import { getActorQueryAuthority } from "./app-lifecycle/actor-query-authority";
import type { MaestroQueryScope } from "./app-lifecycle/query-view-ownership";
import { catalogDrop, catalogUpsert, indexMutation, graphCountSelect } from "./personal-graph-index";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { browserLog } from "@/lib/maestro-client-logging";
/** Personal-store transport observations update the existing graph-server dropdown.
 * No credentials, query text, or response body is broadcast. */
export { PERSONAL_SPARQL_HEALTH_EVENT, signalPersonalHealth } from "./personal-sparql-health";
export type PersonalRows = Array<Record<string, {type?:string;value?:string;datatype?:string;"xml:lang"?:string}>>;
export type PersonalContext = {session:PersonalAuthSession;base:string;addr:string};
export type PersonalObservationOperation =
  | { type: "recordLocatedPage"; hash: string; uris: readonly string[]; executionTime: string }
  | { type: "setRecordStatus"; hash: string; uri: string; status: "Starred" | "Seen"; enabled: boolean }
  | { type: "setHidden"; uri: string; enabled: boolean }
  | { type: "recordGraphServerStatusBatch"; observations: readonly { id: string; endpoint: string; created: string; state: "ok" | "degraded" | "server-error" | "http-error" | "timeout" | "unreachable" | "probe-error"; status: number | null }[] };
/** Explicit caller authority. Initialization is owned by the session XState
 * actor, not a foreground Browse/View/Analyze query. It must carry that
 * actor's cancellation signal and may not borrow a view token. */
export type PersonalTransportAuthority = "view" | "personal-initialization";
export async function personalContext():Promise<PersonalContext> {
  const session = await loadPersonalAuthSession();
  if(!session?.graphStore||!session.graphPrefix)
    throw new Error("Log in to use the personal graph server.");
  const base=graphForPrefix(session.graphPrefix);
  const endpoint=personalWriteEndpoint(session);
  return {session,base,addr:`${base}@${endpoint}`};
}
/** Failure-only diagnostic for an explicitly opted-in personal operation. Do not capture
 * request headers: the same-origin Digest carrier contains authentication material.
 * The proxy already returns sanitized upstream diagnostics in its error body. */
function personalOperationDiagnostic(message:string, source:string, address:string, statement:string, writing:boolean, response:Response, body:string, data:Record<string,unknown>):string {
  const at=address.lastIndexOf("@");
  const redact=(value:string)=>sanitizeUpstreamDiagnostic(value,Infinity)
    .replace(/\bMaestroDigest\s+[^\s"'<>]+/gi,"MaestroDigest [REDACTED]")
    .replace(/\bDigest\s+(?=(?:username|realm|nonce|uri|response|algorithm|qop|nc|cnonce|opaque)\s*=)[^\r\n]+/gi,"Digest [REDACTED]")
    .replace(/(["']?(?:ha1|nonce|cnonce|opaque|digestResponse)["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi,"$1[REDACTED]");
  const metadata=["X-Maestro-Upstream-Status","X-Maestro-Upstream-Source","X-Maestro-Failure-Origin","X-Maestro-Incomplete","X-Maestro-Upstream-SQL-State","Content-Type"]
    .flatMap(name=>{const value=response.headers.get(name);return value===null?[]:[`${name}: ${redact(value)}`];});
  const upstream=data.upstream as {endpoint?:string;method?:string;requestHeaders?:Record<string,string>;requestBody?:string;status?:number;statusText?:string;responseHeaders?:Record<string,string>;responseBody?:string;digestAuth?:Record<string,unknown>}|undefined;
  const lines=[redact(message),"", "REQUEST",`Operation: ${source} (${writing?"SPARQL UPDATE":"SPARQL SELECT/ASK"})`,"Browser: POST /proxy/api/sparql", "Content-Type: application/json", "Accept: application/json", `X-Maestro-Debug-Component: ${source}`, "Authorization: [REDACTED]", "",JSON.stringify({addr:redact(address),...(writing?{personalWrite:true,update:redact(statement)}:{personalRead:true,query:redact(statement)})},null,2),"", "SPARQL statement:",redact(statement)];
  if(upstream && typeof upstream.endpoint==="string" && typeof upstream.requestBody==="string"){
    lines.push("", "UPSTREAM REQUEST (final attempt)", `POST ${redact(upstream.endpoint)}`, ...Object.entries(upstream.requestHeaders??{}).map(([key,value])=>`${key}: ${value}`),"Authorization: [REDACTED]","",upstream.requestBody);
    if(upstream.digestAuth) lines.push("", "DIGEST AUTHENTICATION FLOW (safe metadata; no credentials, nonce, opaque, or digest response)", JSON.stringify(upstream.digestAuth,null,2));
    lines.push("", "UPSTREAM RESPONSE",`HTTP ${upstream.status} ${upstream.statusText??""}`, ...Object.entries(upstream.responseHeaders??{}).map(([key,value])=>`${key}: ${value}`),"",upstream.responseBody??"(empty body)");
  }else lines.push("",`Graph-server endpoint: ${redact(at>=0?address.slice(at+1):address)}`,"No separate upstream request/response envelope was returned by the proxy.");
  lines.push("", "RESPONSE",`Maestro proxy HTTP ${response.status} ${response.statusText}`,...metadata);
  // For a structured upstream error the envelope above already includes the
  // complete response body. Avoid rendering that potentially large text twice.
  if(upstream) lines.push(JSON.stringify({error:typeof data.error==="string"?redact(data.error):redact(message),upstream:"Displayed above"},null,2));
  else if(body) {
    if(Object.keys(data).length) lines.push(JSON.stringify(data,(key,value)=>/^(?:authorization|proxy-authorization|cookie|set-cookie|password|ha1|nonce|cnonce|opaque|digestResponse|access_token|refresh_token|api_key)$/i.test(key)?"[REDACTED]":typeof value==="string"?redact(value):value,2));
    else lines.push(redact(body));
  }else lines.push("(empty body)");
  return lines.join("\n");
}
async function perform(input:{query?:string;update?:string;addr?:string;bookmarkQueryXml?:string;personalRead?:boolean;personalWrite?:boolean;observationOperation?:PersonalObservationOperation},signal:AbortSignal|undefined, requestSource:string, expectedSession?:PersonalAuthSession, authority:PersonalTransportAuthority="view", scope?: MaestroQueryScope, diagnostics=false, validate?: (data:Record<string,unknown>)=>void, onIncomplete?: (message:string)=>void, operationClockId?: string):Promise<Record<string,unknown>> {
  if (authority === "personal-initialization") {
    if (!signal) throw new Error("Personal initialization requires its XState cancellation signal.");
    signal.throwIfAborted();
    if (getActorQueryAuthority(signal) !== "personal-initialization") throw new Error("Personal initialization requires its live XState invocation.");
  }
  const ctx=await personalContext();
  if(expectedSession && ctx.session!==expectedSession)throw new Error("Personal user session changed.");
  const address=input.addr??ctx.addr;
  const requestBody=JSON.stringify({...input,addr:input.addr??ctx.addr});
  // Keep GraphSeed telemetry structured and bounded. Never log the request body:
  // it contains the complete RDF seed (including private graph data and SPARQL).
  if(requestSource==="GraphSeed:Synchronize" && input.personalWrite===true && typeof input.update==="string")
    browserLog.debug("graph.seed.update.request", {source:requestSource, updateBytes:new TextEncoder().encode(input.update).byteLength});
  let response:Response;
  try {
    response=await personalAuthenticatedFetch(ctx.session,"/proxy/api/sparql",{
      method:"POST",cache:"no-store",credentials:"same-origin",signal,
      headers:{"Content-Type":"application/json","Accept":"application/json",
        ...(scope ? {"x-maestro-view-tab":scope.tab,"x-maestro-view-ribbon":scope.ribbon} : {}),
        ...(operationClockId ? {"X-Maestro-Operation-Clock":operationClockId} : {}),
        ...(requestSource.startsWith("GraphManager") ? {"x-maestro-component-retry":"1"} : {}),
        ...{"x-maestro-debug-source":requestSource.startsWith("urn:") ? requestSource : `urn:maestro:component:${requestSource}`,"x-maestro-debug-component":requestSource}},
      body:requestBody,
    },authority === "personal-initialization" || !scope && requestSource.includes("graph-server-status-history") ? observeProxyFetch : maestroQueryFetch);
  } catch(error) {
    if(!(authority==="personal-initialization" && requestSource.startsWith("GraphSeed:")) || signal?.aborted) throw error;
    const at=address.lastIndexOf("@");
    const reason=signal?.reason;
    const reasonText=reason instanceof Error ? `${reason.name}: ${reason.message}` : reason===undefined ? "not aborted" : String(reason);
    const diagnostic=[
      "Graph seed request failed before Maestro received an HTTP response.",
      "",
      "REQUEST",
      `Operation: ${requestSource} (${input.personalWrite ? "SPARQL UPDATE" : "SPARQL SELECT/ASK"})`,
      "Browser route: POST /proxy/api/sparql",
      `Graph-server endpoint: ${sanitizeUpstreamDiagnostic(at>=0?address.slice(at+1):address,Infinity)}`,
      `Graph: ${sanitizeUpstreamDiagnostic(at>=0?address.slice(0,at):"",Infinity)}`,
      "Authorization: [REDACTED]",
      "",
      "SPARQL statement:",
      sanitizeUpstreamDiagnostic((input.update??input.query??"").trim(),Infinity),
      "",
      "TRANSPORT / CLIENT FAILURE",
      `Error: ${sanitizeUpstreamDiagnostic(error instanceof Error ? error.name : "Unknown error",Infinity)}`,
      `Detail: ${describeUpstreamError(error)}`,
      `Initialization signal: ${signal?.aborted ? "aborted" : "active"}`,
      `Initialization signal reason: ${sanitizeUpstreamDiagnostic(reasonText,Infinity)}`,
      "",
      "No HTTP status, response headers, or graph-server response body were received by the browser. The failure may have occurred while waiting for the Digest/session lock, preparing the authenticated request, or waiting for the proxy/upstream response. Check the matching proxy/server log using the operation source above."
    ].join("\n");
    throw new Error(diagnostic,{cause:error});
  }
  // A successful personal SELECT/UPDATE is fresh evidence of availability;
  // a gateway 5xx contradicts a previously green probe. Ordinary query
  // errors (4xx) do not imply the endpoint itself is unavailable.
  const upstreamStatus=observedUpstreamStatus(response);
  // The shared authenticated transport emits canonical health evidence.
  const upstreamTransport=response.headers.get("X-Maestro-Failure-Origin")==="upstream-transport";
  const origin=upstreamTransport ? "Personal SPARQL transport" : upstreamStatus===null ? "Maestro proxy" : "Personal SPARQL";
  const raw=await response.text();let data:Record<string,unknown>={};
  const failure=(error:Error):Error=>(diagnostics || authority==="personal-initialization" && requestSource.startsWith("GraphSeed:")) && !signal?.aborted
    ? new Error(personalOperationDiagnostic(error.message,requestSource,address,(input.update??input.query??"").trim(),input.personalWrite===true,response,raw,data),{cause:error})
    : error;
  if(raw){try{data=JSON.parse(raw) as Record<string,unknown>;}catch(error){
    // Preserve ODS account-authentication behavior (401 is a separate issue).
    if(response.status===401)throw failure(new Error(`${origin} returned HTTP ${response.status}: ${sanitizeUpstreamDiagnostic(raw, Infinity)}`));
    const upstream = sanitizeUpstreamDiagnostic(raw, Infinity);
    if(!response.ok)throw failure(new Error(`${origin} returned HTTP ${response.status} ${response.statusText}: ${upstream} (JSON parse: ${describeUpstreamError(error)})`, {cause:error}));
    throw failure(new Error(`${origin} returned invalid JSON: ${describeUpstreamError(error)}; upstream body: ${upstream}`, {cause:error}));
  }}
  if(!response.ok) {
    if(response.status===401)throw failure(new Error(typeof data.error==="string"?data.error:`${origin} HTTP ${response.status}`));
    const upstream = [typeof data.error==="string" ? data.error : typeof data.message==="string" ? data.message : raw, typeof data.details==="string" ? data.details : ""].filter(Boolean).join("\n\n");
    throw failure(new Error(`${origin} returned HTTP ${response.status} ${response.statusText}: ${sanitizeUpstreamDiagnostic(upstream, Infinity)}`));
  }
  if(data.incomplete===true||response.status===206||response.headers.get("X-Maestro-Incomplete")==="true"||response.headers.get("X-Maestro-Upstream-SQL-State")==="S1TAT"){
    const message="Personal SPARQL query returned an incomplete result.";
    if (!onIncomplete || data.error || input.personalWrite || authority==="personal-initialization" || !Array.isArray((data.results as {bindings?:unknown}|undefined)?.bindings)) throw failure(new Error(message));
    signal?.throwIfAborted();onIncomplete(response.headers.get("X-Maestro-Upstream-SQL-Message") || message);
  }
  if(validate){try{validate(data);}catch(error){throw failure(error instanceof Error?error:new Error(String(error)));}}
  return data;
}
export async function selectPersonal(query:string,ctx:PersonalContext,signal:AbortSignal|undefined, requestSource:string,authority:PersonalTransportAuthority="view", scope?: MaestroQueryScope, validateRows?: (rows:PersonalRows)=>void,onIncomplete?:(message:string)=>void,operationClockId?:string):Promise<PersonalRows>{
  if(!query||query.length>100_000)throw new Error("Invalid personal SPARQL SELECT length.");
  // Explicitly select the authenticated personal READ transport. Generic
  // graph-server queries do not carry a login's Authorization header.
  const data=await perform({addr:ctx.addr,query,personalRead:true},signal,requestSource,ctx.session,authority,scope,Boolean(validateRows),validateRows ? result=>{
    const rows=(result.results as {bindings?:unknown}|undefined)?.bindings;
    if(!Array.isArray(rows))throw new Error("Personal SPARQL did not return SELECT bindings.");
    validateRows(rows as PersonalRows);
  } : undefined,onIncomplete,operationClockId);
  if(!Array.isArray((data.results as {bindings?:unknown}|undefined)?.bindings))
    throw new Error("Personal SPARQL did not return SELECT bindings.");
  return (data.results as {bindings:PersonalRows}).bindings;
}
export async function askPersonal(query:string,ctx:PersonalContext,signal:AbortSignal,requestSource:string,scope:MaestroQueryScope):Promise<boolean>{
  if(!/^\s*ASK\b/i.test(query)||query.length>100000)throw new Error("Invalid personal SPARQL ASK.");
  const data=await perform({addr:ctx.addr,query,personalRead:true},signal,requestSource,ctx.session,"view",scope,true,result=>{if(typeof result.boolean!=="boolean")throw new Error("Personal SPARQL did not return a boolean.");});
  return data.boolean===true;
}
/** Send a typed Record observation/status intent. The proxy owns RDF query
 * construction, state-machine evaluation and SPARQL UPDATE execution. */
export async function writePersonalObservationOperation(
  operation: PersonalObservationOperation,
  signal: AbortSignal | undefined,
  bookmarkQueryXml: string | undefined,
  requestSource: string,
  operationClockId?: string,
  expectedSession?: PersonalAuthSession,
  scope: MaestroQueryScope | null = { tab: "personal", ribbon: "session" },
): Promise<void> {
  const ctx = await personalContext();
  if (expectedSession && ctx.session !== expectedSession) throw new Error("Personal user session changed.");
  if (operation.type === "setRecordStatus" || operation.type === "setHidden") {
    if (!bookmarkQueryXml) throw new Error("Bookmark the live FCT query before modifying Status.");
    const { isClientQueryBookmarked } = await import("@/lib/client-provider-provenance");
    if (!await isClientQueryBookmarked(bookmarkQueryXml, signal))
      throw new Error("Bookmark the live FCT query before modifying Status.");
  }
  await perform({
    addr: ctx.addr,
    personalWrite: true,
    observationOperation: operation,
    ...(bookmarkQueryXml ? { bookmarkQueryXml } : {}),
  }, signal, requestSource, expectedSession, "view", scope ?? undefined,
  false, undefined, undefined, operationClockId);
}

export async function updatePersonal(update:string,signal:AbortSignal|undefined,bookmarkQueryXml:string|undefined,requestSource:string,expectedSession?:PersonalAuthSession,authority:PersonalTransportAuthority="view",scope?:MaestroQueryScope,diagnostics=false,operationClockId?:string,maintainGraphIndex=true):Promise<void>{
  const ctx=await personalContext();
  const max=personalUpdateLengthLimit(update,resolveGraph(GRAPH.BOOKMARKS,ctx.base));
  const updateBytes=new TextEncoder().encode(update).byteLength;
  if(!update||updateBytes>max)throw new Error(`Invalid personal SPARQL update length (${updateBytes} UTF-8 bytes; maximum ${max}).`);
  if(expectedSession && ctx.session!==expectedSession)throw new Error("Personal user session changed.");
  const graphs=inspectPersonalUpdateGraphs(update).graphs;
  if(graphs.includes(resolveGraph(GRAPH.STATUS,ctx.base))){
    const {isClientQueryBookmarked}=await import("@/lib/client-provider-provenance");
    if(!bookmarkQueryXml || !await isClientQueryBookmarked(bookmarkQueryXml,signal))throw new Error("Bookmark the live FCT query before modifying Status.");
  }
  signal?.throwIfAborted();
  if((await personalContext()).session!==ctx.session)throw new Error("Personal user session changed.");
  await perform({addr:ctx.addr,update,personalWrite:true,...(bookmarkQueryXml?{bookmarkQueryXml}:{})},signal,requestSource,ctx.session,authority,scope,diagnostics,undefined,undefined,operationClockId);
  // Startup graph-seed synchronization defers catalog population until Graph Manager is first visited.
  if(!maintainGraphIndex)return;
  const mutation=indexMutation(ctx.base,update);
  if(mutation){
    try{
      signal?.throwIfAborted();
      // SILENT allows deletion/clearing of metadata-only (physically absent)
      // graphs. Do not unlink the index entry on a silently failed operation.
      if(/^\s*(?:CLEAR|DROP)\s+SILENT\b/i.test(update)){
        await selectPersonal(graphCountSelect(ctx.base,mutation.targets[0]),ctx,signal,`${requestSource}:VerifyEmpty`,authority,scope,rows=>{
          const n=rows[0]?.n;
          if(rows.length!==1||!n||!['literal','typed-literal'].includes(n.type??'')||!/^\+?0+$/.test(n.value??'')||n['xml:lang'])throw new Error('Could not verify that the target graph is empty after the operation.');
        });
      }
      const metadata=mutation.mode==='drop'?catalogDrop(ctx.base,mutation.targets[0]):await catalogUpsert(ctx.base,mutation.targets,mutation.mode);
      if(metadata)await perform({addr:ctx.addr,update:metadata,personalWrite:true},signal,`${requestSource}:GraphIndex`,ctx.session,authority,scope,true,undefined,undefined,operationClockId);
    }catch(error){throw new Error(`Graph update returned success, but verification or index maintenance did not complete. Refresh or repair its metadata before retrying. ${error instanceof Error?error.message:String(error)}`,{cause:error});}
  }
}
export async function personalExists(pattern:string,ctx:PersonalContext,signal:AbortSignal|undefined,requestSource:string,scope?:MaestroQueryScope,operationClockId?:string):Promise<boolean>{
  const rows=await selectPersonal(`SELECT ?match WHERE { ${pattern} BIND(true AS ?match) } LIMIT 1`,ctx,signal,requestSource,"view",scope,undefined,undefined,operationClockId);
  return rows.length>0;
}
