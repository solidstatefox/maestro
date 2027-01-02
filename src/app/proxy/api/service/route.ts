import { withTlsExceptions } from "@/lib/tls-exception-server";
import { describeUpstreamError, sanitizeUpstreamDiagnostic } from "@/lib/upstream-error";
import { Buffer } from "node:buffer";
import { GRAPH_SEED_SINKS, ODS_BRIEFCASE_HOME_PATH } from "@/constants";
import { digestEndpoint } from "@/lib/digest-session-record";
import { NextResponse } from "next/server";
import { resolveOpenApiOperation } from "@/lib/openapi-registry";
import { validateOpenAiChatPayload } from "@/lib/openai-chat-completions";
import { getConfiguredFctEndpoints, getCourtesyGraphServerDigest, getCourtesyGraphServerSnapshot } from "@/lib/personal-sparql";
import { permittedGraphServerTarget, checkGraphServerDestination } from "@/lib/graph-server-target";
import { probeSparqlEndpoint } from "@/lib/sparql-health-probe";
import { openProxyQueryTelemetry } from "@/lib/proxy-query-telemetry";
import { proxyLog } from "@/lib/maestro-logger";
import { checkGraphServerTlsStatus } from "@/lib/graph-server-tls-status";

// OTC survey streams use the same approved service transport.
type OdsAuthenticatedSession = {sid:string;realm:string};
class OdsAuthenticationError extends Error{constructor(message:string,readonly status:number=401){super(message);this.name="OdsAuthenticationError";}}
function decodeOdsXml(value:string):string{return value.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'");}
async function authenticateOdsSession(origin:string,username:string,passwordHash:string,signal:AbortSignal):Promise<OdsAuthenticatedSession>{
  const url=new URL("/ods/api/user.authenticate",origin);
  url.search=new URLSearchParams({user_name:username,password_hash:passwordHash}).toString();
  const response=await fetch(url,{method:"GET",redirect:"manual",cache:"no-store",
    headers:{Accept:"application/xml,text/xml,text/plain"},
    signal:AbortSignal.any([signal,AbortSignal.timeout(30000)])});
  const body=await response.text();
  if(!response.ok||response.status>=300)throw new OdsAuthenticationError(`ODS authentication failed (HTTP ${response.status}).`,response.status===401||response.status===403?401:502);
  const sid=decodeOdsXml(body.match(/<sid>\s*([\s\S]*?)\s*<\/sid>/i)?.[1]??"").trim();
  const realm=decodeOdsXml(body.match(/<realm>\s*([\s\S]*?)\s*<\/realm>/i)?.[1]??"").trim();
  if(!/^[a-f0-9]{32}$/i.test(sid)||!/^[A-Za-z0-9_-]{1,64}$/.test(realm))
    throw new OdsAuthenticationError("ODS authentication returned an invalid session response.",502);
  return {sid:sid.toLowerCase(),realm};
}
function isRejectedOdsSession(status:number,body:string):boolean{
  return status===401||status===403||/<code>\s*-12\s*<\/code>/i.test(body);
}
const ODS_SESSION_COOKIE="maestro_ods_session";
function readOdsSessionCookie(request:Request,username:string,origin:string):OdsAuthenticatedSession|null{
  const raw=request.headers.get("cookie")?.split(";").map(part=>part.trim()).find(part=>part.startsWith(ODS_SESSION_COOKIE+"="))?.slice(ODS_SESSION_COOKIE.length+1);
  if(!raw)return null;
  try{
    const value=JSON.parse(decodeURIComponent(raw)) as {username?:unknown;origin?:unknown;sid?:unknown;realm?:unknown};
    if(value.username!==username||value.origin!==origin||typeof value.sid!=="string"||!/^[a-f0-9]{32}$/i.test(value.sid)||
        typeof value.realm!=="string"||!/^[A-Za-z0-9_-]{1,64}$/.test(value.realm))return null;
    return {sid:value.sid.toLowerCase(),realm:value.realm};
  }catch{return null;}
}
function odsSessionCookie(username:string,origin:string,session:OdsAuthenticatedSession):string{
  const value=encodeURIComponent(JSON.stringify({username,origin,sid:session.sid,realm:session.realm}));
  return `${ODS_SESSION_COOKIE}=${value}; Path=/proxy/api/service; HttpOnly; Secure; SameSite=Lax`;
}

/** OpenAPI-only allowlist router. The SPA selects a registered description
 * and operationId; this route dispatches reviewed operations only. Local
 * protocol metadata is served from build-published files, never graph stores. */
export async function POST(request: Request): Promise<Response> {
  return withTlsExceptions(request, () => handleServicePost(request));
}

async function handleServicePost(request: Request): Promise<Response> {
  if (new URL(request.url).searchParams.get("service") === "maestro")
    return NextResponse.json({error:"Maestro application operations now execute in the browser."},{status:410});
  try {
    // The personal key is supplied to the same-origin server, never to an arbitrary upstream URL.
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin)
      return NextResponse.json({ error: "Cross-origin service operation is not allowed." }, { status: 403 });
    if (Number(request.headers.get("content-length") ?? "0") > 10000000)
      return NextResponse.json({ error: "Service request too large" }, { status: 413 });
    const body = await request.json() as { service?: unknown; operationId?: unknown; parameters?: unknown; payload?: unknown };
    const operation = typeof body.service === "string" && typeof body.operationId === "string"
      ? resolveOpenApiOperation(body.service, body.operationId) : null;
    if (!operation) return NextResponse.json({ error: "Unknown OpenAPI operation" }, { status: 404 });
    const params = body.parameters ?? {};
    if (!params || typeof params !== "object" || Array.isArray(params))
      return NextResponse.json({ error: "Invalid service parameters" }, { status: 400 });
    const entries = Object.entries(params);
    // ODS Briefcase POST fields live in the OpenAPI requestBody, not
    // operation.parameters (which describes query parameters). Its dedicated
    // handler below validates the body against per-operation allowlists and
    // field-specific limits. Preserve generic validation for every other service.
    const isOdsBriefcase = operation.serviceKey === "odsBriefcase";
    const isTlsStatus = operation.serviceKey === "maestroTransport" && operation.operationId === "tlsStatus";
    if (entries.length > 16 || entries.some(([name, value]) =>
      (!isOdsBriefcase && !operation.parameters.includes(name)) ||
      typeof value !== "string" ||
      (!isOdsBriefcase && (value.length > (isTlsStatus ? 2048 : 250) || /[\x00-\x1f]/.test(value))) ||
      (isOdsBriefcase && name !== "content" && /[\x00-\x1f]/.test(value))
    ))
      return NextResponse.json({ error: "Parameters do not match the OpenAPI operation" }, { status: 400 });
    // ODS Briefcase uses the same-origin OpenAPI proxy. Its upstream origin
    // is derived from the authenticated Personal Graph Store, never caller input.
    if (operation.serviceKey === "odsBriefcase") {
      const { restoredDigestRecord } = await import("@/lib/digest-auth");
      const record = restoredDigestRecord(request);
      const suppliedHash = record?.odsPasswordHash ?? "";

      if (!record || !/^[a-f0-9]{40}$/i.test(suppliedHash))
        return NextResponse.json({error:"Connect to Personal GS with ODS credentials before using Briefcase."},{status:401});
      // ODS Briefcase parameters are carried in the shared OpenAPI
      // request envelope's top-level "parameters" field.
      const values = params as Record<string,unknown>;
      const home = ODS_BRIEFCASE_HOME_PATH + "/" + encodeURIComponent(record.username);
      const validPath = (value: unknown, allowResource: boolean, rdfResourceOnly=false, allowCollectionWithoutSlash=false): value is string => {
        if (typeof value !== "string" || !value.startsWith(home + "/") || value.includes("\\") || /[\x00-\x1f]/.test(value)) return false;
        // collection.info/create follow the ODS API's documented path form
        // (no trailing slash); list/property DAV collection paths use "/".
        const collectionPath = value.endsWith("/");
        const relativePath = value.slice(home.length + 1);
        const parts = relativePath.split("/");
        if (collectionPath) parts.pop();
        if (parts.some(part => !part || part === "." || part === "..")) return false;
        return GRAPH_SEED_SINKS.some(sink =>
          ((collectionPath || allowCollectionWithoutSlash) && parts.length === 1 && parts[0] === sink.folder) ||
          (!collectionPath && !allowCollectionWithoutSlash && allowResource && parts.length === 2 && parts[0] === sink.folder &&
            /^[A-Za-z0-9_.-]{1,180}$/.test(parts[1]) &&
            (!rdfResourceOnly || /\.(?:ttl|nt|n3|trig|nq|n4|rdf|rdfs|owl|xml)$/i.test(parts[1]))));
      };
      const allowed:Record<string,readonly string[]> = {
        "briefcase.list":["path"],
        "briefcase.resource.delete":["path"],
        "briefcase.collection.info":["path"],
        "briefcase.collection.create":["path","permissions"],
        "briefcase.property.set":["path","name","value"],
        "briefcase.property.get":["path","name"],
        "briefcase.resource.store":["path","content","type","permissions"],
      };
      const required:Record<string,readonly string[]> = {
        "briefcase.list":["path"],
        "briefcase.resource.delete":["path"],
        "briefcase.collection.info":["path"],
        "briefcase.collection.create":["path"],
        "briefcase.property.set":["path","name","value"],
        "briefcase.property.get":["path","name"],
        "briefcase.resource.store":["path","content"],
      };
      const fields=allowed[operation.operationId]??[];
      const resourceStore = operation.operationId === "briefcase.resource.store";
      const resourceDelete = operation.operationId === "briefcase.resource.delete";
      const allowResource = resourceStore || resourceDelete || operation.operationId === "briefcase.property.get" || operation.operationId === "briefcase.property.set";
      const allowCollectionWithoutSlash = operation.operationId === "briefcase.collection.info" || operation.operationId === "briefcase.collection.create";
      if (!fields.length || Object.keys(values).some(key=>!fields.includes(key)) ||
          required[operation.operationId].some(key=>typeof values[key]!=="string" || !(values[key] as string).length) ||
          !validPath(values.path, allowResource, resourceStore, allowCollectionWithoutSlash) ||
          Object.entries(values).some(([key,value]) => typeof value !== "string" || value.length > (key === "content" ? 9000000 : 2048)) ||
          (operation.operationId === "briefcase.property.set" && !["virt:rdf_graph","virt:rdf_sponger","virt:rdf_cartridges","virt:rdf_metaCartridges","maestro:sha256"].includes(String(values.name))) ||
          (operation.operationId === "briefcase.property.get" && !["virt:rdf_graph","virt:rdf_sponger","virt:rdf_cartridges","virt:rdf_metaCartridges","maestro:sha256"].includes(String(values.name))))
        return NextResponse.json({error:"ODS parameters do not match the registered Briefcase operation."},{status:400});
      const graphEndpoint = new URL(digestEndpoint(record));
      const endpoint = new URL("/ods/api/" + operation.operationId, graphEndpoint.origin);
      endpoint.search=""; endpoint.hash="";
      const makeRequest = (odsSession:OdsAuthenticatedSession):RequestInit & {url:URL} => {
        const url=new URL(endpoint);
        const sessionFields={sid:odsSession.sid,realm:odsSession.realm};
        url.search=new URLSearchParams(sessionFields).toString();
        if(operation.operationId==="briefcase.property.set"){
          const form=new URLSearchParams();
          for(const [key,value] of Object.entries(values))form.set(key,value as string);
          return {url,method:"POST",redirect:"manual",cache:"no-store",
            headers:{Accept:"application/xml,text/xml","Content-Type":"application/x-www-form-urlencoded"},
            body:form.toString(),
            signal:AbortSignal.any([request.signal,AbortSignal.timeout(30000)])};
        }
        if(resourceStore){
          const content=values.content as string;
          if(!content.length||Buffer.byteLength(content,"utf8")>6500000)
            throw new Error("Briefcase RDF resource exceeds the upload limit.");
          const form=new FormData();
          form.set("path",values.path as string);form.set("content",content);
          if(typeof values.type==="string")form.set("type",values.type);
          if(typeof values.permissions==="string")form.set("permissions",values.permissions);
          return {url,method:"POST",redirect:"manual",cache:"no-store",
            headers:{Accept:"application/xml,text/xml"},body:form,
            signal:AbortSignal.any([request.signal,AbortSignal.timeout(30000)])};
        }
        const query=new URLSearchParams(url.search);
        for(const [key,value] of Object.entries(values))query.set(key,value as string);
        url.search=query.toString();
        return {url,method:"GET",redirect:"manual",cache:"no-store",
          headers:{Accept:"application/xml,text/xml"},
          signal:AbortSignal.any([request.signal,AbortSignal.timeout(30000)])};
      };
      let odsSession:OdsAuthenticatedSession=readOdsSessionCookie(request,record.username,graphEndpoint.origin)??
        await authenticateOdsSession(graphEndpoint.origin,record.username,suppliedHash,request.signal);
      let upstream:Response;
      let xml:string;
      const send=async(session:OdsAuthenticatedSession):Promise<{response:Response;body:string}>=>{
        const init=makeRequest(session);
        const response=await fetch(init.url,init);
        return {response,body:await response.text()};
      };
      ({response:upstream,body:xml}=await send(odsSession));
      if(isRejectedOdsSession(upstream.status,xml)){
        odsSession=await authenticateOdsSession(graphEndpoint.origin,record.username,suppliedHash,request.signal);
        ({response:upstream,body:xml}=await send(odsSession));
      }
      const odsCookie=odsSessionCookie(record.username,graphEndpoint.origin,odsSession);
      if(xml.length>1000000)return NextResponse.json({error:"ODS Briefcase response too large."},{status:502,headers:{"Set-Cookie":odsCookie}});
      if(!upstream.ok||upstream.status>=300)return NextResponse.json({
        error:`ODS Briefcase upstream HTTP ${upstream.status}`,upstreamStatus:upstream.status,
        response:xml.slice(0,20000),operation:operation.operationId,
      },{status:502,headers:{"Set-Cookie":odsCookie}});
      const davCodeText=xml.match(/<code>\s*(-[1-9][0-9]*)\s*<\/code>/i)?.[1];
      if(/<failed(?:\s|>)/i.test(xml)||davCodeText)
        return NextResponse.json({
          error:davCodeText?`ODS Briefcase DAV error ${davCodeText}`:"ODS Briefcase controller reported a failure.",
          davCode:davCodeText??null,response:xml.slice(0,20000)
        },{status:davCodeText==="-1"||davCodeText==="-11"?404:davCodeText==="-12"?401:davCodeText==="-13"?403:502,headers:{"Set-Cookie":odsCookie}});
      return NextResponse.json({xml},{headers:{"Cache-Control":"no-store","Set-Cookie":odsCookie}});

    }
    // A registered local OpenAPI service is handled here; no user-specified
    // destination or credentials are forwarded to a third-party host.
    if (operation.serviceKey === "maestroTransport") {
      if (operation.operationId === "seedManifest") return NextResponse.json({error:"Seed manifest uses its registered GET operation."},{status:405});
      if (operation.operationId === "subscribeQueryEvents") {
        const id = (params as Record<string,string>).id ?? "";
        return openProxyQueryTelemetry(request, id);
      }
      if (operation.operationId === "tlsStatus") {
        const endpoint = (params as Record<string,string>).endpoint ?? "";
        try {
          const url = new URL(endpoint);
          if (url.protocol !== "https:" || !endpoint.trim() || endpoint.length > 2048)
            throw new Error("Invalid graph server.");
          const result = await checkGraphServerTlsStatus(url.toString());
          return NextResponse.json(result, {headers: {"Cache-Control":"no-store"}});
        } catch {
          return NextResponse.json({error:"Invalid graph server."}, {status:400, headers: {"Cache-Control":"no-store"}});
        }
      }
      if (operation.operationId === "health") {
        const value = body.payload;
        if (!value || typeof value !== "object" || Array.isArray(value))
          return NextResponse.json({error:"Invalid graph-server health request."},{status:400});
        if (Buffer.byteLength(JSON.stringify(value),"utf8") > (operation.maxRequestBytes ?? 4096))
          return NextResponse.json({error:"Graph-server health request too large."},{status:413});
        const input = value as {endpointId?:unknown;graphServerUrl?:unknown};
        if (Object.keys(value).some(key=>key!=="endpointId"&&key!=="graphServerUrl") ||
            (input.endpointId!==undefined && (typeof input.endpointId!=="string" || !input.endpointId.trim() || input.endpointId.length>250 || /[\x00-\x1f]/.test(input.endpointId))) ||
            (input.graphServerUrl!==undefined && (typeof input.graphServerUrl!=="string" || !input.graphServerUrl.trim() || input.graphServerUrl.length>2048 || /[\x00-\x1f]/.test(input.graphServerUrl))) ||
            (input.endpointId===undefined && input.graphServerUrl===undefined))
          return NextResponse.json({error:"Provide a valid endpointId or graphServerUrl."},{status:400});
        const endpointId = typeof input.endpointId==="string" ? input.endpointId.trim() : "";
        const preferredUrl = typeof input.graphServerUrl==="string" ? input.graphServerUrl.trim() : "";
        let endpoint: Awaited<ReturnType<typeof getConfiguredFctEndpoints>>[number] | undefined;
        if (preferredUrl) {
          if (!permittedGraphServerTarget(preferredUrl))
            return NextResponse.json({error:"Invalid graph server health-check URL."},{status:400});
          endpoint = {id:endpointId || `shared:${encodeURIComponent(preferredUrl)}`,
            url:preferredUrl,label:preferredUrl,group:"Shared"};
        } else {
          try { endpoint = (await getConfiguredFctEndpoints()).find(item=>item.id===endpointId); }
          catch (error) {
            return NextResponse.json({error:`Courtesy list unavailable: ${describeUpstreamError(error)}`},{status:503});
          }
        }
        if (!endpoint)
          return NextResponse.json({error:"Invalid graph server health-check address."},{status:400});
        const candidates = preferredUrl ? [preferredUrl] : [endpoint.url];
        if (!preferredUrl && endpoint.schemeInferred && endpoint.url.startsWith("https://"))
          candidates.push(endpoint.url.replace(/^https:\/\//,"http://"));
        let lastCheck: Awaited<ReturnType<typeof probeSparqlEndpoint>> | undefined;
        const attempts: NonNullable<typeof lastCheck>["attempts"] = [];
        for (const candidate of candidates) {
          // Only retry an inferred HTTPS endpoint over HTTP after an actual 404.
          if (candidate!==candidates[0] && lastCheck?.status!==404) break;
          await checkGraphServerDestination(candidate);
          const check = await probeSparqlEndpoint(candidate);
          attempts.push(...check.attempts);
          if (check.state==="ok")
            return NextResponse.json({check:{id:endpoint.id,...check,attempts}},{headers:{"Cache-Control":"no-store"}});
          lastCheck=check;
        }
        return NextResponse.json({check:{id:endpoint.id,...lastCheck,attempts}},{headers:{"Cache-Control":"no-store"}});
      }
      if (operation.operationId === "courtesyGraphServers") {
        const value = body.payload;
        if (!value || typeof value !== "object" || Array.isArray(value))
          return NextResponse.json({error:"Invalid courtesy action"},{status:400});
        const {action,digest} = value as {action?:unknown;digest?:unknown};
        if (action !== "sync")
          return NextResponse.json({error:"Unknown graph metadata synchronization action"},{status:400});
        if (typeof digest !== "string" || (digest !== "" && !/^sha256:[0-9a-f]{64}$/.test(digest)))
          return NextResponse.json({error:"Invalid graph metadata digest"},{status:400});
        const requestId = request.headers.get("X-Maestro-Graph-Metadata-Request") ?? "";
        if (requestId.length > 100 || (requestId && !/^[A-Za-z0-9._:-]+$/.test(requestId)))
          return NextResponse.json({error:"Invalid graph metadata request ID"},{status:400});
        proxyLog("info", "graph.metadata.proxy.sync", {
          requestId, stage:"proxy.sync.start", clientDigest:digest || null,
        });
        const current = await getCourtesyGraphServerDigest();
        proxyLog("info", "graph.metadata.proxy.sync", {
          requestId, stage:"proxy.digest.computed", proxyDigest:current,
          comparison: digest === current ? "equal" : "different",
        });
        if (digest === current) {
          proxyLog("info", "graph.metadata.proxy.sync", {
            requestId, stage:"proxy.sync.decision", decision:"unchanged",
            clientDigest:digest, proxyDigest:current, endpointCount:null,
          });
          return NextResponse.json({digest:current,changed:false},{headers:{"Cache-Control":"no-store"}});
        }
        const snapshot = await getCourtesyGraphServerSnapshot();
        proxyLog("info", "graph.metadata.proxy.sync", {
          requestId, stage:"proxy.sync.decision", decision:"updated",
          clientDigest:digest || null, proxyDigest:snapshot.digest,
          endpointCount:snapshot.endpoints.length,
        });
        return NextResponse.json({digest:snapshot.digest,changed:true,endpoints:snapshot.endpoints},
          {headers:{"Cache-Control":"no-store"}});
      }
      return NextResponse.json({error:"Unknown local OpenAPI operation"},{status:404});
    }
    // OpenAPI paths contain URI-template variables. Validate each requested
    // path parameter before substitution; query parameters remain allowlisted.
    let path=operation.path;
    for(const name of operation.pathParameters??[]){
      const value=(params as Record<string,string>)[name];
      if(!value || !/^[A-Za-z0-9_-]{1,100}$/.test(value))
        return NextResponse.json({error:`Invalid OpenAPI path parameter ${name}`},{status:400});
      path=path.replace(`{${name}}`,encodeURIComponent(value));
    }
    if(path.includes("{"))return NextResponse.json({error:"Missing OpenAPI path parameter"},{status:400});
    const url = new URL(path, operation.base);
    for (const [name, value] of entries)
      if(!(operation.pathParameters??[]).includes(name)) url.searchParams.set(name,value as string);
    // OpenAPI POST operations use a reviewed server-controlled destination.
    // A browser-supplied IteraCompute key is scoped to this one operation; the browser
    // can never specify the upstream URL, and Maestro never persists that key.
    if (operation.method === "POST") {
      const upstreamBody = JSON.stringify(body.payload ?? null);
      if (upstreamBody.length > (operation.maxRequestBytes ?? 0) || !body.payload || typeof body.payload !== "object" || Array.isArray(body.payload))
        return NextResponse.json({error:"Invalid OpenAPI request body"},{status:400});
      // Reviewed OpenAI-compatible text Chat Completions schema. Provider-specific
      // thinking extensions remain optional, while standard sampling and SSE
      // fields are now accepted. Never permit an arbitrary upstream URL.
      if (operation.serviceKey === "iteracompute") {
        const problem = validateOpenAiChatPayload(body.payload);
        if (problem) return NextResponse.json({ error: problem }, { status: 400 });
      }
      const suppliedKey = operation.serviceKey === "iteracompute" ? request.headers.get("x-maestro-iteracompute-key")?.trim() ?? "" : "";
      if (suppliedKey && (suppliedKey.length > 512 || /[\x00-\x1f\x7f]/.test(suppliedKey)))
        return NextResponse.json({ error: "Invalid IteraCompute credential." }, { status: 400 });
      const secret = suppliedKey;
      if (operation.serviceKey === "iteracompute" && !secret) return NextResponse.json({error:"Configure an IteraCompute API key in Sheet → Maestro controls."},{status:401});
      const response = await fetch(url, {
        method: "POST", redirect: "manual", cache: "no-store",
        headers: { "Content-Type": "application/json", Accept: operation.serviceKey === "iteracompute" && (body.payload as {stream?:boolean}).stream ? "text/event-stream" : "application/json",
          ...(secret ? {Authorization: `Bearer ${secret}`} : {}) },
        body: upstreamBody,
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(operation.timeoutMs ?? 30000)]),
      });
      // Forward OpenAI's streaming SSE unchanged, including usage deltas and
      // [DONE]. Cancel upstream on client disconnect; cap total streamed bytes.
      if (operation.serviceKey === "iteracompute" && (body.payload as {stream?:boolean}).stream && response.ok) {
        const mime = response.headers.get("content-type") ?? "";
        if (!mime.includes("text/event-stream") || !response.body)
          return NextResponse.json({ error: "Upstream did not return OpenAI SSE." }, { status: 502 });
        let size = 0;
        const limited = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > 2_000_000) throw new Error("OpenAI stream exceeded service limit.");
            controller.enqueue(chunk);
          },
        }));
        return new Response(limited, { status: 200, headers: {
          "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform",
          "X-Accel-Buffering": "no",
        } });
      }
      const text = await response.text();
      if (text.length > 1500000) return NextResponse.json({error:"Service response too large"},{status:502});
      let parsed: unknown;
      try { parsed = JSON.parse(text); }
      catch (error) { return NextResponse.json({error:`Service returned invalid JSON: ${describeUpstreamError(error)}`, upstreamStatus:response.status, upstreamMessage:sanitizeUpstreamDiagnostic(text)},{status:502}); }
      return NextResponse.json(parsed, {status: response.status >= 400 && response.status < 600 ? response.status : response.ok ? 200 : 502,
        headers: {"Cache-Control":"no-store"}});
    }
    const response = await fetch(url, {
      method: operation.method, redirect: "manual", cache: "no-store",
      headers: { Accept: "application/json", "User-Agent": "Maestro/1.0 (OpenAPI service transport)" },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(operation.timeoutMs ?? 10000)]),
    });
    if (!response.ok || response.status >= 300) return NextResponse.json({ error: `External service HTTP ${response.status}` }, { status: 502 });
    const mime = response.headers.get("content-type") ?? "";
    if (!/\b(?:json|javascript)\b|\+json/i.test(mime)) return NextResponse.json({ error: "Service returned non-JSON content" }, { status: 502 });
    if (Number(response.headers.get("content-length") ?? "0") > 1000000) return NextResponse.json({ error: "Service response too large" }, { status: 502 });
    const text = await response.text();
    if (text.length > 1000000) return NextResponse.json({ error: "Service response too large" }, { status: 502 });
    const data: unknown = JSON.parse(text);
    return NextResponse.json(data, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (error) {
    if(error instanceof OdsAuthenticationError)return NextResponse.json({error:error.message},{status:error.status,
      headers:{"Set-Cookie":`${ODS_SESSION_COOKIE}=; Path=/proxy/api/service; HttpOnly; Secure; SameSite=Lax; Max-Age=0`}});
    const requestId = request.headers.get("X-Maestro-Graph-Metadata-Request");
    if (requestId) proxyLog("error", "graph.metadata.proxy.sync.failed", {
      requestId, stage:"proxy.sync.failed",
      errorName:error instanceof Error ? error.name : "UnknownError", err:error,
    });
    return NextResponse.json({ error: describeUpstreamError(error, "Service call failed") }, { status: 502 });
  }
}

