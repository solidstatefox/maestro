import { upstreamRequestDiagnostic } from "@/lib/endpoint-cooldown";
import { facetCountProjection } from "@/lib/facet-count-projection";
import { restoredDigestRecord, restoredDigestAuthorization, initialDigestIdentity, initialDigestRecord, staleDigestRecord, digestRecordAuthorization, digestChallengeDiagnostics, digestAuthorizationDiagnostics } from "@/lib/digest-auth";
import { digestEndpoint } from "@/lib/digest-session-record";
import { GRAPH, resolveGraph } from "@/constants";
import { currentProxyClient, withProxyClient } from "@/lib/maestro-proxy-client-preferences";
import { weightMaestroQuery, type QueryPriority } from "@/lib/graph-server-query-scheduler";
import { withProxyQueryTelemetry } from "@/lib/proxy-query-telemetry";
import { traceVirtuosoDispatch } from "@/lib/proxy-query-events";
import { logProxyCaller } from "@/lib/proxy-debug-server";
import { NextResponse } from "next/server";
import { withGraphServerSlot } from "@/lib/server-query-scheduler";
import { virtuosoRankFailure } from "@/lib/virtuoso-query-fallbacks";
import { getQueryCache, queryCacheKey, setQueryCache } from "@/lib/query-cache";
import { normalizeGraphServerUri, resolveFctEndpointFromAddr, fctAddrFromXml } from "@/lib/personal-sparql";
import { permittedGraphServerTarget, checkGraphServerDestination } from "@/lib/graph-server-target";
import { describeUpstreamError, sanitizeUpstreamDiagnostic, withUpstreamTransport } from "@/lib/upstream-error";
import { proxyFailure, proxyLog } from "@/lib/maestro-logger";
import { isVirtuosoAnytime, virtuosoAnytimeMessage, anytimeResponseHeaders } from "@/lib/virtuoso-anytime";
import { fetchVirtuosoRead } from "@/lib/virtuoso-read-transport";
import { inspectPersonalUpdateGraphs, hasExplicitPersonalUpdateTemplates, explicitPersonalGraphDropTarget, personalUpdateLengthLimit } from "@/lib/personal-update-graph-guard";
import { isBoundedReadOnlySparql } from "@/lib/sparql-read-guard";
import { discoverLinkedDataCategoryProperties, fetchLinkedDataDescription, type LinkedDataDescription } from "@/lib/linked-data-description";
import { normalizeRdfBinding, rdfTripleIdentity, rdfTripleSetDifference } from "@/lib/rdf-term-identity";
import { compileStatusMachines, machineForTarget, statusMachineRows, statusMachineSelect, transitionStatusTo, STATUS_MUI, STATUS_RDFS } from "@/lib/status-machine-runtime";
import { statusTransitionUpdate } from "@/lib/status-machine-sparql";
import { MUI_LAST_LOCATED_AT, MUI_NS, MUI_STATUS } from "@/lib/personal-status-vocabulary";

const privateUpstreamDiagnosticHeader = /^(?:set-cookie|set-cookie2|authorization|proxy-authorization|proxy-authenticate|www-authenticate|x-api-key|x-auth-token|x-access-token|x-maestro-iteracompute-key|connection|transfer-encoding|keep-alive|trailer|upgrade)$/i;

function upstreamResultDocument(response: Response, body: string, query: string) {
  const safeBody = sanitizeUpstreamDiagnostic(body, Infinity);
  const headers = Object.fromEntries([...response.headers.entries()]
    .filter(([name]) => !privateUpstreamDiagnosticHeader.test(name))
    .map(([name, value]) => [name, sanitizeUpstreamDiagnostic(value, Infinity)]));
  return {
    query,
    upstreamRequest: upstreamRequestDiagnostic(response),
    upstreamResponse: {
      url: sanitizeUpstreamDiagnostic(response.url, Infinity),
      redirected: response.redirected,
      status: response.status,
      statusText: response.statusText,
      headers,
      body: safeBody,
      bodyBase64: Buffer.from(safeBody, "utf8").toString("base64"),
    },
  };
}

function isSafeIri(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 4096 &&
    !/[<>"{}|^`\\\u0000-\u0020]/.test(value);
}

type RecordSelectTerm = { iri?: unknown; termType?: unknown; datatype?: unknown; lang?: unknown };

function safeRecordSelectTerm(term: RecordSelectTerm): string | null {
  const { iri, termType = "uri", lang } = term;
  const datatype = term.datatype === "string" ? undefined : term.datatype;
  if (termType === "uri") return isSafeIri(iri) ? `<${iri}>` : null;
  if (termType !== "literal" || typeof iri !== "string" || iri.length > 4096 ||
      /[\u0000-\u001f]/.test(iri) || (datatype !== undefined && !isSafeIri(datatype)) ||
      (lang !== undefined && (typeof lang !== "string" || !/^[A-Za-z]+(?:-[A-Za-z0-9]+)*$/.test(lang))) ||
      (datatype && lang)) return null;
  const lexical = JSON.stringify(iri);
  return lang ? `${lexical}@${lang}` : datatype ? `${lexical}^^<${datatype}>` : lexical;
}

function uniqueIris(value: unknown, max: number): string[] | null {
  if (!Array.isArray(value) || value.length > max || !value.every(isSafeIri)) return null;
  return [...new Set(value)];
}

function iriList(values: string[]): string {
  return values.map((value) => `<${value}>`).join(" ");
}

function buildFacetIntersectionQuery(sourceQuery: string, candidates: string[]): { query: string; variable: string } | null {
  const sparql = decodeSparqlHtmlEntities(sourceQuery).trim();
  if (!sparql || sparql.length > 100_000 || !/\bSELECT\b/i.test(sparql)) return null;
  // This route only accepts the read-only SELECT generated by the FCT facet widget.
  if (/\b(?:SERVICE|LOAD|INSERT|DELETE|CLEAR|CREATE|DROP|MOVE|COPY|ADD|WITH)\b/i.test(sparql)) return null;

  const selectMatch = sparql.match(/\bSELECT\s+(?:(?:DISTINCT|REDUCED)\s+)?([\s\S]*?)(?:\bWHERE\s*)?\{/i);
  if (!selectMatch) return null;
  const variableMatch = selectMatch[1].match(/\?([A-Za-z_][A-Za-z0-9_]*)/);
  if (!variableMatch) return null;
  const variable = variableMatch[1];

  // Insert a VALUES restriction into the original query's outer WHERE group. This
  // preserves the generated query's graph patterns and computes the actual set
  // intersection at the SPARQL endpoint, rather than intersecting in the browser.
  const selectEnd = selectMatch.index ?? 0;
  const whereMatch = /\bWHERE\s*\{/ig;
  whereMatch.lastIndex = selectEnd;
  const explicitWhere = whereMatch.exec(sparql);
  let openBrace = -1;
  if (explicitWhere) {
    openBrace = explicitWhere.index + explicitWhere[0].lastIndexOf("{");
  } else {
    const brace = sparql.indexOf("{", selectEnd);
    openBrace = brace;
  }
  if (openBrace < 0) return null;

  const values = `\n  VALUES ?${variable} { ${iriList(candidates)} }\n`;
  return {
    query: `${sparql.slice(0, openBrace + 1)}${values}${sparql.slice(openBrace + 1)}`,
    variable,
  };
}

/**
 * Build a temporary aggregate query from the scope-correct SPARQL generated by
 * the FCT text view. FCT's generated SELECT projects the current result resource
 * first (normally ?s1); counting distinct values of that variable gives the
 * number of resources matching the current Properties/Roles scope.
 *
 * This is intentionally a narrow translator for read-only FCT-generated SELECT
 * queries, not a general SPARQL query rewriter. Native FCT list-count should
 * replace this workaround once the local /sparql endpoint is fixed.
 */
function decodeSparqlHtmlEntities(sourceQuery: string): string {
  return sourceQuery
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

/** Diagnostic headers exposed to Chrome for this proxy's upstream SPARQL request. */
function upstreamDiagnosticHeaders(response: Response): Record<string, string> {
  if (response.headers.has("x-maestro-endpoint-cooldown")) return {"X-Maestro-Failure-Origin":"endpoint-cooldown","X-Maestro-Upstream-Source":"cooldown","Retry-After":response.headers.get("retry-after")??"0"};
  if (response.headers.get("x-maestro-cache-hit") === "true") {
    // A cached body has no current upstream HTTP status or execution metadata.
    return { "X-Maestro-Upstream-Source": "cache" };
  }
  const headers: Record<string, string> = {
    "X-Maestro-Upstream-Source": "network",
    "X-Maestro-Upstream-Status": String(response.status),
  };
  for (const [upstream, diagnostic] of [
    ["x-sql-state", "X-Maestro-Upstream-SQL-State"],
    ["x-sql-message", "X-Maestro-Upstream-SQL-Message"],
    ["x-exec-milliseconds", "X-Maestro-Upstream-Exec-Milliseconds"],
    ["x-exec-db-activity", "X-Maestro-Upstream-DB-Activity"],
    ["x-sparql-anytime", "X-Maestro-Upstream-SPARQL-Anytime"],
  ] as const) {
    const value = response.headers.get(upstream);
    if (value) headers[diagnostic] = value;
  }
  return headers;
}

function sparqlResponseHeaders(response: Response, incomplete: boolean): Record<string, string> {
  return { ...anytimeResponseHeaders(response, incomplete), ...upstreamDiagnosticHeaders(response) };
}

type SparqlQueryResult = { responseText: string; response: Response; key: string };
const inFlightSparqlRequests = new Map<string, Promise<SparqlQueryResult>>();

function parseSparqlResults(responseText: string): {
  head: { vars: string[] };
  results: { bindings: Record<string, { type?: string; value?: string; datatype?: string }>[] };
} | null {
  try {
    const parsed: unknown = JSON.parse(responseText);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as {
      head?: { vars?: unknown };
      results?: { bindings?: unknown };
    };
    if (!value.head || !Array.isArray(value.head.vars) ||
        !value.head.vars.every((item) => typeof item === "string") ||
        !value.results || !Array.isArray(value.results.bindings)) return null;
    for (const binding of value.results.bindings) {
      if (!binding || typeof binding !== "object" || Array.isArray(binding)) return null;
      for (const term of Object.values(binding as Record<string, unknown>)) {
        if (!term || typeof term !== "object" || Array.isArray(term) ||
            typeof (term as { value?: unknown }).value !== "string" ||
            typeof (term as { type?: unknown }).type !== "string") return null;
      }
    }
    return value as {
      head: { vars: string[] };
      results: { bindings: Record<string, { type?: string; value?: string; datatype?: string }>[] };
    };
  } catch {
    return null;
  }
}

/** Only remove the top-level IRI rank sort on a verified Virtuoso sort failure.
 * Never rewrite arbitrary user SPARQL or remove a different ORDER BY clause. */
function unorderedIriRankFallback(query: string, error: string): string | null {
  if (!virtuosoRankFailure(error)) return null;
  // The FCT-derived blank-node Record SELECT nests the ranked Results SELECT.
  // Remove only the exact generated rank-only ORDER BY, including inside a
  // subquery; never remove a user's unrelated sort or its scope constraints.
  const ranking = /\bORDER\s+BY\s+DESC\s*\(\s*<LONG::IRI_RANK>\s*\(\s*\?[A-Za-z][A-Za-z0-9_]*\s*\)\s*\)\s*(?=(?:LIMIT|OFFSET|\}|$))/gi;
  const fallback = query.replace(ranking, " ");
  return fallback === query ? null : fallback;
}

async function readBoundedSparqlResponse(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  const parts: string[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) { await reader.cancel().catch(() => undefined); return null; }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join("");
  } finally { reader.releaseLock(); }
}

async function querySparqlTransport(endpoint: string, query: string, configuredTimeoutMs?: number,
  requestSignal?: AbortSignal, priorityOverride?: QueryPriority, bypassCache = false,
  personalRequest?: Request, authorization?: string, writing = false, maxResponseBytes?: number, accept = "application/sparql-results+json, application/json;q=0.9"): Promise<SparqlQueryResult> {
  const timeoutMs = configuredTimeoutMs ?? 20000;
  const effectivePriority = priorityOverride ?? (personalRequest?.headers.get("x-maestro-query-priority") === "restored-view" ? "restored-view" : undefined);
  // A read has no local delivery deadline; writes retain their separate safety policy.
  const sparqlUrl = endpoint;
  const key = queryCacheKey("sparql", sparqlUrl.toString(), `${timeoutMs}\u0000${accept}\u0000${query}`);
  const pendingKey = `${currentProxyClient()}:${key}:${timeoutMs}`;
  const cached = bypassCache || authorization ? undefined : getQueryCache<string>(key);
  if (cached !== undefined) {
    return {
      responseText: cached,
      response: new Response(cached, {
        status: 200,
        headers: { "Content-Type": "application/sparql-results+json; charset=utf-8", "X-Maestro-Cache-Hit": "true" },
      }),
      key,
    };
  }

  // Coalesce identical upstream requests, but never cache here: the caller must
  // validate the operation-specific result before it becomes shared cache data.
  const pending = requestSignal || authorization ? undefined : inFlightSparqlRequests.get(pendingKey);
  if (pending) return pending;

  const requestPromise = (async () => {
    await checkGraphServerDestination(sparqlUrl);
    const result = await withGraphServerSlot(
      sparqlUrl, effectivePriority ?? (/\bCOUNT\s*\(|\bGROUP BY\b/i.test(query) ? "count" : "interactive"), requestSignal,
      () => traceVirtuosoDispatch(() => withUpstreamTransport(async () => {
      const writeDeadline = writing ? AbortSignal.timeout(timeoutMs) : undefined;
      const response = await (writing ? fetch : fetchVirtuosoRead)(sparqlUrl, {
      method: "POST",
      headers: {
        "Content-Type": writing ? "application/sparql-update" : "application/x-www-form-urlencoded; charset=UTF-8",
        Accept: writing ? "text/plain, application/json;q=0.9" : accept,
        "User-Agent": "Maestro (https://github.com/OpenLinkSoftware/ai-agent-skills/tree/main/sparql-faceted-browser)",
        ...(authorization ? { Authorization: authorization } : {}),
      },
      body: writing ? query : new URLSearchParams({ query, ...(timeoutMs >= 1000 && !new URL(sparqlUrl).searchParams.has("timeout") ? { timeout: String(timeoutMs) } : {}) }).toString(),
      cache: "no-store",
      redirect: "manual",
      signal: writeDeadline ? (requestSignal ? AbortSignal.any([requestSignal, writeDeadline]) : writeDeadline) : requestSignal,
    });
      const responseText = maxResponseBytes === undefined ? await response.text() : await readBoundedSparqlResponse(response, maxResponseBytes);
      if (responseText === null) {
        const message = "Request-scoped SPARQL response exceeded the requested transport byte limit.";
        return { responseText: message, response: new Response(message, { status: 413, headers: { "X-Maestro-Response-Limit": "exceeded" } }), key };
      }
      return { responseText, response, key };
    }, requestSignal)), weightMaestroQuery(query, effectivePriority ?? (/\bCOUNT\s*\(|\bGROUP BY\b/i.test(query) ? "count" : "interactive")));
    return result;
  })();
  if (!requestSignal && !authorization) inFlightSparqlRequests.set(pendingKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (!requestSignal && inFlightSparqlRequests.get(pendingKey) === requestPromise) inFlightSparqlRequests.delete(pendingKey);
  }
}

/** Expand Node/Undici fetch errors, whose top-level message is often only "fetch failed". */
function describeProxyError(error: unknown, depth = 0): Record<string, unknown> {
  if (!(error instanceof Error)) {
    if (error && typeof error === "object") {
      const record = error as Record<string, unknown>;
      return Object.fromEntries(Object.entries(record).map(([key, value]) => [
        key,
        value instanceof Error ? describeProxyError(value, depth + 1) : value,
      ]));
    }
    return { value: String(error) };
  }
  const detail: Record<string, unknown> = { name: error.name, message: error.message };
  if (error.stack) detail.stack = error.stack;
  const nodeError = error as Error & { code?: unknown; errno?: unknown; syscall?: unknown; hostname?: unknown; address?: unknown; port?: unknown; cause?: unknown };
  for (const key of ["code", "errno", "syscall", "hostname", "address", "port"] as const) {
    if (nodeError[key] !== undefined) detail[key] = nodeError[key];
  }
  if (nodeError.cause !== undefined && depth < 4) {
    detail.cause = nodeError.cause instanceof Error
      ? describeProxyError(nodeError.cause, depth + 1)
      : String(nodeError.cause);
  }
  return detail;
}

function safeEndpointForDiagnostics(endpoint: string): string {
  try {
    const url = new URL(endpoint);
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return endpoint;
  }
}

async function handlePost(request: Request) {
  await logProxyCaller(request, "sparql.POST");
  let diagnosticEndpoint = "";
  let diagnosticOperation = "parse request";
  let diagnosticQuery = "";
  // Browser preferences are bounded and only control this request's execution time.
  const requestedMs = Number(request.headers.get("x-maestro-query-timeout-ms"));
  const queryTimeoutMs = Number.isInteger(requestedMs) && requestedMs >= 1000 && requestedMs <= 120000 ? requestedMs : undefined;
  try {
    const body = await request.json().catch(() => null);
    // Ordinary anonymous SPARQL execution only.
    const querySparql = (endpoint:string, query:string, timeout?:number,
      signal?:AbortSignal, priority?:QueryPriority, bypass=false, maxResponseBytes?:number, accept?:string) =>
      querySparqlTransport(endpoint,query,timeout,signal,priority,bypass,request,undefined,false,maxResponseBytes,accept);
    // Connect's first request obtains the challenge only. The SPA sends the
    // same authenticated seed digest SELECT through the ordinary personal READ path.
    if (body?.operation === "auth-probe" && typeof body?.update !== "string") {
      const reply=(payload:unknown,status:number)=>NextResponse.json(payload,{status,headers:{"Cache-Control":"no-store"}});
      const identity=initialDigestIdentity(request);
      if(!identity)return reply({error:"Invalid personal Digest credentials."},400);
      const endpoint=digestEndpoint(identity);
      if(!permittedGraphServerTarget(endpoint) || typeof body.query!=="string" || !isBoundedReadOnlySparql(body.query,100000))
        return reply({error:"Expected a valid personal SELECT/ASK."},400);
      const first=await querySparqlTransport(endpoint,body.query.trim(),queryTimeoutMs,request.signal,"initialization",true,request);
      if(first.response.status!==401)return reply({error:`Expected a Digest challenge; received HTTP ${first.response.status}.`},first.response.status>=400?first.response.status:502);
      const record=initialDigestRecord(identity,first.response.headers.get("www-authenticate"));
      if(!record)return reply({error:"Expected SPARQL realm, MD5 Digest and qop=auth."},401);
      // Return challenge metadata, not credentials, only to the same-origin caller.
      return reply({realm:record.realm,algorithm:record.algorithm,qop:record.qop,nonce:record.nonce,
        cnonce:record.cnonce,opaque:record.opaque,nc:record.nc},401);
    }
    // Typed Record observations and Status intents are compiled here, not in the browser.
    if (body?.observationOperation !== undefined) {
      const reject = (error: string, status = 400) =>
        NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
      if (body.personalWrite !== true || body.personalRead === true || body.query !== undefined || body.update !== undefined)
        return reject("Observation operations require the authenticated personal-write transport.");
      const address = typeof body.addr === "string" ? body.addr : "";
      const at = address.lastIndexOf("@");
      const endpoint = at >= 0 ? address.slice(at + 1) : "";
      if (!endpoint || !permittedGraphServerTarget(endpoint))
        return reject("Observation operations require a valid personal graph-server address.");
      const record = restoredDigestRecord(request);
      if (!record || digestEndpoint(record) !== endpoint)
        return reject("No valid restored personal user session.", 401);
      const authorization = restoredDigestAuthorization(request, endpoint);
      if (!authorization) return reject("No valid restored personal user session.", 401);
      const base = record.graphPrefix.replace(/\/+$/, "") + "/query";
      if (!body.observationOperation || typeof body.observationOperation !== "object" || Array.isArray(body.observationOperation))
        return reject("Invalid personal observation operation.");
      const operation = body.observationOperation as Record<string, unknown>;
      const validIri = (value: unknown): value is string =>
        typeof value === "string" && value.length <= 4096 &&
        /^[a-z][a-z\d+.-]*:[^\s<>"{}|^\x60\\]+$/i.test(value);
      const iri = (value: string) => {
        if (!validIri(value)) throw new Error("Invalid observation or status IRI.");
        return "<" + value + ">";
      };
      let update = "";
      if (operation.type === "recordLocatedPage") {
        const hash = typeof operation.hash === "string" ? operation.hash : "";
        const executionTime = typeof operation.executionTime === "string" ? operation.executionTime : "";
        const uris = Array.isArray(operation.uris) ? operation.uris : [];
        if (!/^sha256:[0-9a-f]{64}$/.test(hash) ||
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(executionTime) ||
            !Number.isFinite(Date.parse(executionTime)) || uris.length > 150 ||
            uris.some(uri => !validIri(uri)))
          return reject("Invalid located-page observation payload.");
        const unique = [...new Set(uris as string[])];
        if (!unique.length) return NextResponse.json({ ok: true, noop: true }, { headers: { "Cache-Control": "no-store" } });
        const graph = resolveGraph(GRAPH.STATUS, base) + "/" + hash;
        const g = iri(graph);
        const typeDate = iri("http://www.w3.org/2001/XMLSchema#dateTime");
        const locatedPredicate = iri(MUI_LAST_LOCATED_AT);
        const description = "Maestro's per-query resource observation and status bus. Each Results page adds distinct located resources and refreshes lastLocatedAt; Seen, Unseen, and Starred belong to those resource IRIs. Page size and offset do not change this graph's identity.";
        update = "DELETE { GRAPH " + g + " { ?s " + locatedPredicate + " ?old } } " +
          "INSERT { GRAPH " + g + " { ?s " + locatedPredicate + " " + JSON.stringify(executionTime) + "^^" + typeDate + " . " +
          g + " a " + iri(MUI_NS + "UtilityGraph") + " ; " +
          "<http://www.w3.org/2000/01/rdf-schema#label> \"query hash graph\" ; " +
          "<http://purl.org/dc/terms/description> " + JSON.stringify(description) + " . } } " +
          "WHERE { VALUES ?s { " + unique.map(iri).join(" ") + " } " +
          "OPTIONAL { GRAPH " + g + " { ?s " + locatedPredicate + " ?old } } }";
      } else if (operation.type === "setRecordStatus" || operation.type === "setHidden") {
        const resource = typeof operation.uri === "string" ? operation.uri : "";
        if (!validIri(resource)) return reject("Invalid status resource IRI.");
        if (typeof body.bookmarkQueryXml !== "string" || !body.bookmarkQueryXml)
          return reject("Bookmark the live FCT query before modifying Status.", 409);
        let target: string;
        if (operation.type === "setRecordStatus") {
          const hash = typeof operation.hash === "string" ? operation.hash : "";
          if (!/^sha256:[0-9a-f]{64}$/.test(hash) ||
              (operation.status !== "Starred" && operation.status !== "Seen") ||
              typeof operation.enabled !== "boolean")
            return reject("Invalid Record status operation.");
          const state = operation.status === "Starred"
            ? (operation.enabled ? "Starred" : "Unstarred")
            : (operation.enabled ? "Seen" : "Unseen");
          target = STATUS_MUI + state;
        } else {
          if (typeof operation.enabled !== "boolean") return reject("Invalid Hidden status operation.");
          target = STATUS_MUI + (operation.enabled ? "Hidden" : "Visible");
        }
        const graph = resolveGraph(GRAPH.STATUS, base);
        const readPersonalBindings = async (query: string) => {
          let result = await querySparqlTransport(endpoint, query, queryTimeoutMs, request.signal,
            undefined, true, request, authorization, false);
          if (result.response.status === 401) {
            const renewed = staleDigestRecord(request, endpoint, result.response.headers.get("www-authenticate"));
            const retryAuthorization = renewed && digestRecordAuthorization(renewed, endpoint);
            if (retryAuthorization) result = await querySparqlTransport(endpoint, query, queryTimeoutMs,
              request.signal, undefined, true, request, retryAuthorization, false);
          }
          if (!result.response.ok || result.response.status !== 200 || isVirtuosoAnytime(result.response, result.responseText))
            throw new Error("Personal Status preflight failed with HTTP " + result.response.status + ".");
          const parsed = parseSparqlResults(result.responseText);
          if (!parsed || !Array.isArray(parsed.results?.bindings))
            throw new Error("Personal Status preflight returned invalid SPARQL Results.");
          return parsed.results.bindings;
        };
        const machineBindings = await readPersonalBindings(statusMachineSelect(resolveGraph(GRAPH.STATE_MACHINES, base)));
        const machines = compileStatusMachines(statusMachineRows(machineBindings));
        const machine = machineForTarget(machines, STATUS_RDFS + "Resource");
        const assertionQuery = "SELECT DISTINCT ?status WHERE { GRAPH " + iri(graph) + " { " +
          iri(resource) + " " + iri(MUI_STATUS) + " ?status } }";
        const assertionBindings = await readPersonalBindings(assertionQuery);
        const assertions = assertionBindings.map(row => row.status?.value ?? "").filter(Boolean);
        const transition = transitionStatusTo(machine, assertions, target);
        if (!transition) return NextResponse.json({ ok: true, noop: true }, { headers: { "Cache-Control": "no-store" } });
        update = statusTransitionUpdate({ machine, transition, assertions, graph, resource, predicate: MUI_STATUS });
      } else if (operation.type === "recordGraphServerStatusBatch") {
        const rows = Array.isArray(operation.observations) ? operation.observations : [];
        const states = ["ok", "degraded", "server-error", "http-error", "timeout", "unreachable", "probe-error"];
        if (!rows.length || rows.length > 100) return reject("Graph-server status batch must contain 1–100 observations.");
        const statusVocabulary = "gttp://ggg.maestro.ecosys/ns/ui#";
        const observationType = statusVocabulary + "GraphServerHealthObservation";
        const endpointPredicate = statusVocabulary + "observedEndpoint";
        const statePredicate = statusVocabulary + "healthState";
        const noHttpPredicate = statusVocabulary + "noHttpResponse";
        const codePredicate = statusVocabulary + "httpStatus";
        const createdPredicate = "http://purl.org/dc/terms/created";
        const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
        const rdfsClass = "http://www.w3.org/2000/01/rdf-schema#Class";
        const rdfProperty = "http://www.w3.org/1999/02/22-rdf-syntax-ns#Property";
        const xsdDateTime = "http://www.w3.org/2001/XMLSchema#dateTime";
        const xsdInteger = "http://www.w3.org/2001/XMLSchema#integer";
        const graph = resolveGraph(GRAPH.SERVER_STATUS, base);
        const triples = [
          iri(observationType) + " " + iri(rdfType) + " " + iri(rdfsClass) + " .",
          iri(endpointPredicate) + " " + iri(rdfType) + " " + iri(rdfProperty) + " .",
          iri(statePredicate) + " " + iri(rdfType) + " " + iri(rdfProperty) + " .",
          iri(codePredicate) + " " + iri(rdfType) + " " + iri(rdfProperty) + " .",
          iri(noHttpPredicate) + " " + iri(rdfType) + " " + iri(rdfProperty) + " .",
        ];
        for (const value of rows) {
          if (!value || typeof value !== "object") return reject("Invalid graph-server status observation.");
          const row = value as Record<string, unknown>;
          const id = typeof row.id === "string" ? row.id : "";
          const endpointValue = typeof row.endpoint === "string" ? row.endpoint : "";
          const created = typeof row.created === "string" ? row.created : "";
          const state = typeof row.state === "string" ? row.state : "";
          const status = row.status;
          let normalizedEndpoint = "";
          try {
            const parsedEndpoint = new URL(endpointValue);
            if (["http:", "https:"].includes(parsedEndpoint.protocol) && !parsedEndpoint.username &&
                !parsedEndpoint.password && !parsedEndpoint.hash && parsedEndpoint.href === endpointValue)
              normalizedEndpoint = parsedEndpoint.href;
          } catch { /* invalid endpoint is rejected below */ }
          if (!/^[a-f0-9-]{36}$/i.test(id) || !normalizedEndpoint ||
              !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(created) ||
              !Number.isFinite(Date.parse(created)) || !states.includes(state) ||
              !(status === null || Number.isInteger(status) && Number(status) >= 100 && Number(status) <= 599))
            return reject("Invalid graph-server status observation fields.");
          const subject = iri(graph + "#observation-" + id);
          const httpEvidence = status === null
            ? iri(noHttpPredicate) + " true"
            : iri(codePredicate) + " " + JSON.stringify(String(status)) + "^^" + iri(xsdInteger);
          triples.push(subject + " " + iri(rdfType) + " " + iri(observationType) + " ; " +
            iri(endpointPredicate) + " " + iri(normalizedEndpoint) + " ; " +
            iri(statePredicate) + " " + JSON.stringify(state) + " ; " +
            iri(createdPredicate) + " " + JSON.stringify(created) + "^^" + iri(xsdDateTime) + " ; " +
            httpEvidence + " .");
        }
        update = "INSERT DATA { GRAPH " + iri(graph) + " { " + triples.join("\n") + " } }";
      } else {
        return reject("Unknown personal observation operation.");
      }
      body.update = update;
      delete body.observationOperation;
    }

    // The same scoped Digest transport handles personal reads and writes.
    if (typeof body?.update === "string" && body?.personalWrite !== true)
      return NextResponse.json({error:"Authenticated personal SPARQL update required."},{status:401,headers:{"Cache-Control":"no-store"}});
    if(body?.personalRead===true || body?.personalWrite===true){
      const writing=body.personalWrite===true;
      const statement=writing?body.update:body.query;
      const address=typeof body.addr==="string"?body.addr:"";
      const at=address.lastIndexOf("@");
      const endpoint=at>=0?address.slice(at+1):"";
      if(!endpoint || !permittedGraphServerTarget(endpoint) || typeof statement!=="string" ||
        (writing ? body.query!==undefined || body.personalRead===true : body.update!==undefined || !isBoundedReadOnlySparql(statement,100000)))
        return NextResponse.json({error:"Expected a valid personal SPARQL operation."},{status:400,headers:{"Cache-Control":"no-store"}});
      if(writing){
        const record=restoredDigestRecord(request);
        if(!record || digestEndpoint(record)!==endpoint)return NextResponse.json({error:"No valid restored personal user session."},{status:401});
        const base=`${record.graphPrefix.replace(/\/+$/, "")}/query`;
        const graph=address.slice(0,at);
        const within=(iri:string)=>iri===base || iri.startsWith(`${base}/`) || iri.startsWith(`${base}#`);
        const update=statement.trim(), {graphs,hasImplicitGraph,clean,structure}=inspectPersonalUpdateGraphs(update);
        const max=personalUpdateLengthLimit(update,resolveGraph(GRAPH.BOOKMARKS,base));
        const load=/^LOAD\s+<([^<>]+)>\s+INTO\s+GRAPH\s+<([^<>]+)>$/i.exec(update);
        const safeLoad=Boolean(load && graphs.length===1 && graphs[0]===load[2] && load[1].length<=4096 && permittedGraphServerTarget(load[1]));
        const dropTarget=explicitPersonalGraphDropTarget(update);
        const safeDrop=isSafeIri(dropTarget) && graphs.length===1 && graphs[0]===dropTarget;
        const safeTemplates=hasExplicitPersonalUpdateTemplates(structure) && !/\\[uU]/.test(clean) &&
          !/\b(?:SERVICE|LOAD|CREATE|DROP|MOVE|COPY|ADD|WITH|USING|FROM|DEFINE|BASE)\b/i.test(clean) &&
          /^(?:INSERT|DELETE|CLEAR)\b/i.test(update) && !/\bCLEAR\s+(?:SILENT\s+)?(?:ALL|DEFAULT|NAMED)\b/i.test(clean);
        if(!within(graph) || !update || new TextEncoder().encode(statement).byteLength>max || hasImplicitGraph || !graphs.length || !graphs.every(within) || !(safeTemplates || safeLoad || safeDrop))
          return NextResponse.json({error:"SPARQL Update requires explicit personal named graphs."},{status:400,headers:{"Cache-Control":"no-store"}});
        if(graphs.includes(resolveGraph(GRAPH.INDEX,base)) && (safeDrop || /^CLEAR\b/i.test(update)))
          return NextResponse.json({error:"The personal graph index is protected."},{status:409,headers:{"Cache-Control":"no-store"}});
        if(safeLoad && load)await checkGraphServerDestination(load[1]);
        if(graphs.includes(resolveGraph(GRAPH.STATUS,base)) && (typeof body.bookmarkQueryXml!=="string" || !body.bookmarkQueryXml))
          return NextResponse.json({error:"Bookmark the live FCT query before modifying Status."},{status:409,headers:{"Cache-Control":"no-store"}});
      }
      const authorization=restoredDigestAuthorization(request,endpoint);
      if(!authorization)return NextResponse.json({error:"No valid restored personal user session."},{status:401,headers:{"Cache-Control":"no-store"}});
      // Personal request-scoped evidence retains the same byte budget as the
      // anonymous branch, including a stale-nonce retry. Ordinary personal
      // initialization SELECT/UPDATE behavior is unchanged.
      const maxResponseBytes=!writing && body.responseScope==="request" ? body.maxResponseBytes : undefined;
      if(maxResponseBytes !== undefined && (typeof maxResponseBytes!=="number" || !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes<1))
        return NextResponse.json({error:"If supplied, maxResponseBytes must be a positive integer."},{status:400,headers:{"Cache-Control":"no-store"}});
      // Only validated personal operations may request this scheduling hint.
      // It grants no credentials or graph permissions; admission remains bounded.
      const priority: QueryPriority | undefined = request.headers.get("x-maestro-query-priority") === "initialization" ? "initialization" : undefined;
      let {response,responseText}=await querySparqlTransport(endpoint,statement.trim(),queryTimeoutMs,request.signal,priority,true,request,authorization,writing,maxResponseBytes);
      const headers:Record<string,string>={"Cache-Control":"no-store"};
      // Retain the complete challenge/retry decision for failed seed synchronization.
      // Challenge diagnostics intentionally exclude nonce, opaque, and Digest response.
      const digestRecord = restoredDigestRecord(request);
      const digestAuthDiagnostic = {
        requestMethod: "POST",
        requestEndpoint: safeEndpointForDiagnostics(endpoint),
        requestTarget: (() => { try { const url = new URL(endpoint); return url.pathname + url.search; } catch { return null; } })(),
        authorizationSent: Boolean(authorization),
        firstAuthorization: digestAuthorizationDiagnostics(authorization,digestRecord,endpoint),
        firstResponseStatus: response.status,
        firstChallenge: digestChallengeDiagnostics(response.headers.get("www-authenticate")),
        retryDecision: "not-required" as string,
        retryAuthorizationCreated: false,
        retryAuthorization: null as ReturnType<typeof digestAuthorizationDiagnostics>|null,
        retryAttempted: false,
        retryResponseStatus: null as number|null,
        retryChallenge: null as ReturnType<typeof digestChallengeDiagnostics>|null,
        finalResponseStatus: null as number|null,
      };
      if(response.status===401){
        const firstChallenge=response.headers.get("www-authenticate");
        const challenge=digestAuthDiagnostic.firstChallenge;
        if(!challenge.present) digestAuthDiagnostic.retryDecision="401-without-challenge";
        else if(challenge.scheme?.toLowerCase()!=="digest") digestAuthDiagnostic.retryDecision="non-digest-challenge";
        else if(challenge.stale!==true) digestAuthDiagnostic.retryDecision="digest-challenge-not-stale";
        const renewed=staleDigestRecord(request,endpoint,firstChallenge);
        const retry=renewed&&digestRecordAuthorization(renewed,endpoint);
        if(renewed && retry){
          digestAuthDiagnostic.retryAuthorizationCreated=true;
          digestAuthDiagnostic.retryAuthorization = digestAuthorizationDiagnostics(retry,renewed,endpoint);
          digestAuthDiagnostic.retryDecision="stale-digest-challenge-retried";
          digestAuthDiagnostic.retryAttempted=true;
          ({response,responseText}=await querySparqlTransport(endpoint,statement.trim(),queryTimeoutMs,request.signal,priority,true,request,retry,writing,maxResponseBytes));
          digestAuthDiagnostic.retryResponseStatus=response.status;
          digestAuthDiagnostic.retryChallenge=digestChallengeDiagnostics(response.headers.get("www-authenticate"));
          if(response.ok)headers["x-maestro-digest-refresh"]=encodeURIComponent(JSON.stringify({realm:renewed.realm,algorithm:renewed.algorithm,qop:renewed.qop,nonce:renewed.nonce,cnonce:renewed.cnonce,opaque:renewed.opaque,nc:renewed.nc}));
        } else if(challenge.stale===true) {
          digestAuthDiagnostic.retryDecision="stale-digest-challenge-but-no-new-authorization";
        }
      }
      digestAuthDiagnostic.finalResponseStatus=response.status;
      Object.assign(headers, upstreamDiagnosticHeaders(response));
      const incomplete=response.status===206 || isVirtuosoAnytime(response,responseText);
      const seedOperation = (request.headers.get("x-maestro-debug-component") ?? "").startsWith("GraphSeed:");
      const inventoryOperation = request.headers.get("x-maestro-debug-component") === "GraphManager";
      if(incomplete)Object.assign(headers,anytimeResponseHeaders(response,true));
      // Initialization must never consume partial evidence. Retain upstream
      // status, body and SQL diagnostics for incomplete/invalid responses too.
      const seedSelect = (seedOperation || inventoryOperation) && !writing && /^\s*(?:(?:PREFIX\s+[^\n]+)\s*)?SELECT\b/i.test(statement);
      const seedParsed = seedSelect && (response.ok || incomplete) ? parseSparqlResults(responseText) : undefined;
      if((seedOperation || inventoryOperation) && (!response.ok || incomplete || (seedSelect && !seedParsed) || (inventoryOperation && seedSelect))){
          const redact = (value:string) => sanitizeUpstreamDiagnostic(value, Infinity)
            .replace(/\bMaestroDigest\s+[^\s"'<>]+/gi,"MaestroDigest [REDACTED]")
            .replace(/\bDigest\s+(?=(?:username|realm|nonce|uri|response|algorithm|qop|nc|cnonce|opaque)\s*=)[^\r\n]+/gi,"Digest [REDACTED]")
            .replace(/(["']?(?:ha1|nonce|cnonce|opaque|digestResponse)["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi,"$1[REDACTED]");
          const upstreamHeaders:Record<string,string>={};
          // Explicit allowlist: never return challenge, cookie or Digest refresh headers.
          for(const name of ["content-type","content-length","date","server","connection","x-served-by","x-sparql-default-graph","x-sql-state","x-sql-message","x-exec-milliseconds","retry-after"]){
            const value=response.headers.get(name);if(value!==null)upstreamHeaders[name]=redact(value);
          }
          const timeout=queryTimeoutMs??20000;
          const error=incomplete?"Incomplete personal SPARQL result.":!response.ok?`Personal SPARQL HTTP ${response.status}`:"Invalid personal SPARQL results.";
          const upstream={
            endpoint:safeEndpointForDiagnostics(endpoint),method:"POST",
            requestHeaders:{"Content-Type":writing?"application/sparql-update":"application/x-www-form-urlencoded; charset=UTF-8",Accept:writing?"text/plain, application/json;q=0.9":"application/sparql-results+json, application/json;q=0.9"},
            requestBody:writing?redact(statement.trim()):new URLSearchParams({query:redact(statement.trim()),...(timeout>=1000?{timeout:String(timeout)}:{})}).toString(),
            status:response.status,statusText:response.statusText,responseHeaders:upstreamHeaders,responseBody:redact(responseText),
            ...(writing ? {digestAuth:digestAuthDiagnostic} : {})
          };
          // Graph Manager validates successful result bindings client-side. Retain
          // the exact sanitized upstream evidence so a malformed witness is diagnosable.
          if(inventoryOperation && !seedOperation && seedParsed && (response.ok || incomplete))return NextResponse.json({...seedParsed,incomplete,upstream},{headers});
          return NextResponse.json({error,incomplete,upstream},{status:incomplete?502:response.status>=400?response.status:502,headers});
      }
      if(!response.ok&&!incomplete){
        return NextResponse.json({error:`Personal SPARQL HTTP ${response.status}${responseText.trim()?`: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}`:""}`,upstreamRequest:upstreamRequestDiagnostic(response)},{status:response.status>=400?response.status:502,headers});
      }
      if(incomplete&&writing)return NextResponse.json({error:"Incomplete personal SPARQL update.",incomplete:true},{status:502,headers});
      if(writing)return new Response(null,{status:204,headers});
      if(/^\s*(?:(?:PREFIX\s+[^\n]+)\s*)?ASK\b/i.test(body.query.trim())) {
        try { const result=JSON.parse(responseText); if(typeof result.boolean==="boolean")return NextResponse.json({...result,incomplete},{headers}); } catch {}
      }
      const parsed=seedParsed??parseSparqlResults(responseText);
      if(!parsed)return NextResponse.json({error:incomplete?"Incomplete personal SPARQL result with no usable bindings.":"Invalid personal SPARQL results.",incomplete},{status:502,headers});
      return NextResponse.json({...parsed,incomplete},{headers});
    }
    // Every SPARQL request carries the address of its originating FCT query.
    const nested = body?.recordSelect ?? body?.facetValueCount;
    const explicitAddr = (typeof nested?.addr === "string" ? nested.addr : "") ||
      (typeof body?.addr === "string" ? body.addr : "") ||
      fctAddrFromXml(nested?.queryXml ?? body?.queryXml);
    const selectedEndpoint = resolveFctEndpointFromAddr([], explicitAddr);
    const fctEndpoint = selectedEndpoint?.url;
    diagnosticEndpoint = fctEndpoint ?? "";
    if (!fctEndpoint) {
      return NextResponse.json({ error: "SPARQL operation requires a valid graph server in query addr." }, { status: 400 });
    }

    // GraphDB exposes system metadata through its documented SYSINFO DESCRIBE.
    // Keep this narrowly scoped: no general DESCRIBE or arbitrary RDF response
    // negotiation is exposed by this route.
    if (body?.graphDbSysInfo === true) {
      const query = typeof body.query === "string" ? body.query.trim().replace(/\s+/g, " ") : "";
      const expected = "DESCRIBE <http://www.ontotext.com/SYSINFO> FROM <http://www.ontotext.com/SYSINFO>";
      if (query !== expected)
        return NextResponse.json({error:"GraphDB SYSINFO probe requires the exact documented DESCRIBE query."},{status:400,headers:{"Cache-Control":"no-store"}});
      const {responseText,response} = await querySparqlTransport(fctEndpoint, expected, queryTimeoutMs, request.signal,
        "initialization", true, request, undefined, false, 128_000, "text/turtle, application/rdf+xml;q=0.9");
      const headers = {"Cache-Control":"no-store", ...sparqlResponseHeaders(response, false)};
      if (!response.ok) return NextResponse.json({error:"GraphDB SYSINFO HTTP "+response.status,details:sanitizeUpstreamDiagnostic(responseText,Infinity)}, {status:response.status,headers});
      return NextResponse.json({graphResult:responseText,contentType:response.headers.get("content-type") ?? ""},{headers});
    }
    // QLever identity is established by its documented, QLever-specific
    // result media type. WDQS v2 proxies expose this on the /sparql route;
    // cmd=stats is not part of that proxy API.
    if (body?.qleverProbe === true) {
      const query = typeof body.query === "string" ? body.query.trim() : "";
      const expected = "SELECT * WHERE { ?s ?p ?o } LIMIT 1";
      if (query !== expected || body.update !== undefined)
        return NextResponse.json({error:"QLever identity probe requires the exact bounded read-only SELECT."},{status:400,headers:{"Cache-Control":"no-store"}});
      const probeUrl = new URL(fctEndpoint);
      const credentialQuery = [...probeUrl.searchParams.keys()].some(key => /^(?:access_token|token|api[_-]?key|key)$/i.test(key));
      if (probeUrl.username || probeUrl.password || credentialQuery)
        return NextResponse.json({error:"QLever identity probing does not forward endpoint credentials or access tokens."},{status:400,headers:{"Cache-Control":"no-store"}});
      await checkGraphServerDestination(probeUrl.toString());
      const deadline = AbortSignal.timeout(10000); const signal = request.signal ? AbortSignal.any([request.signal, deadline]) : deadline;
      const result = await withGraphServerSlot(probeUrl.toString(), "initialization", signal, () => withUpstreamTransport(async () => {
        const response = await fetch(probeUrl, { method:"POST",
          headers:{"Content-Type":"application/sparql-query",Accept:"application/qlever-results+json","User-Agent":"Maestro (https://github.com/solidstatefox/maestro)"},
          body:expected, cache:"no-store", redirect:"manual", signal });
        const responseText = await readBoundedSparqlResponse(response, 64 * 1024); return {responseText,response};
      }, signal));
      if (result.responseText === null) return NextResponse.json({error:"QLever identity response exceeded the 64 KiB probe limit."},{status:413,headers:{"Cache-Control":"no-store"}});
      const headers = {"Cache-Control":"no-store", ...sparqlResponseHeaders(result.response,false)};
      if (!result.response.ok) return NextResponse.json({error:`QLever probe HTTP ${result.response.status}`,details:sanitizeUpstreamDiagnostic(result.responseText,4000)},{status:result.response.status,headers});
      return NextResponse.json({qleverResult:result.responseText,contentType:result.response.headers.get("content-type") ?? ""},{headers});
    }

    // Generic read-only SPARQL transport. Used for diagnostics that cannot be
    // represented by an RDF property (e.g. Virtuoso sys_stat) and graph-server
    // service-description metadata. No feature-specific JSON API is needed.
    if (typeof body?.query === "string") {
      const query = body.query.trim();
      const maximumQueryLength = 100000;
      if (query.length > maximumQueryLength) {
        return NextResponse.json({ error: `Read-only SPARQL query exceeds the ${maximumQueryLength}-character gateway limit (${query.length} characters).` }, { status: 413 });
      }
      if (!isBoundedReadOnlySparql(query, maximumQueryLength)) {
        return NextResponse.json({ error: "Expected a bounded read-only SELECT/ASK query" }, { status: 400 });
      }
      // Scheduler-only priority hint, not a Maestro domain query operation.
      // An untrusted client cannot mark an arbitrary expensive SELECT as urgent.
      const autocomplete = body?.requestClass === "autocomplete";
      // Request-scoped RDF identities must not enter shared response caches.
      // The caller owns parsing and domain semantics.
      const requestScoped = body?.responseScope === "request";
      // Generic request-scoped transport budget supplied by the browser. No
      // Maestro feature defaults or domain policy belong in this proxy.
      const maxResponseBytes = requestScoped ? body.maxResponseBytes : undefined;
      if (maxResponseBytes !== undefined && (typeof maxResponseBytes !== "number" || !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1)) {
        return NextResponse.json({ error: "If supplied, maxResponseBytes must be a positive integer." }, { status: 400 });
      }
      // Priority autocomplete is a bounded resource lookup. Its ordering must
      // match the selected Sheet profile: verified Virtuoso rank or portable
      // SPARQL 1.1 lexical order. Only the inner top N URIs are type-enriched.
      const candidateLimits = [...query.matchAll(/\bLIMIT\s+(\d+)\b/gi)].map(match => Number(match[1]));
      const mergedAutocompleteShape = /^SELECT\s+\?uri\s+\?label\s+\?type\s+WHERE\s*\{\s*\{\s*SELECT\s+\?uri\s+\(SAMPLE\(\?matchedLabel\)\s+AS\s+\?label\)/i.test(query) &&
        /FILTER\s*\(\s*LCASE\(STR\(\?matchedLabel\)\)\s*=\s*/i.test(query) &&
        /OPTIONAL\s*\{[\s\S]*\?uri\s+<http:\/\/www\.w3\.org\/1999\/02\/22-rdf-syntax-ns#type>\s+\?type/i.test(query) &&
        /FILTER\s+NOT\s+EXISTS\s*\{/i.test(query) &&
        /<http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#subClassOf>\+\s+\?type/i.test(query);
      const mergedRankedAutocomplete = mergedAutocompleteShape &&
        /GROUP\s+BY\s+\?uri\s+ORDER\s+BY\s+DESC\s*\(\s*<LONG::IRI_RANK>\s*\(\?uri\)\s*\)/i.test(query) &&
        /\?matchedLabel\s+bif:contains\s+/i.test(query) &&
        /ORDER\s+BY\s+DESC\s*\(\s*<LONG::IRI_RANK>\s*\(\?uri\)\s*\)[\s\S]*$/.test(query);
      const mergedPortableAutocomplete = mergedAutocompleteShape &&
        /GROUP\s+BY\s+\?uri\s+ORDER\s+BY\s+ASC\s*\(\s*STR\(\?uri\)\s*\)/i.test(query) &&
        /FILTER\s*\(\s*CONTAINS\s*\(\s*LCASE\(STR\(\?matchedLabel\)\)\s*,/i.test(query) &&
        /ORDER\s+BY\s+ASC\s*\(\s*STR\(\?uri\)\s*\)/i.test(query) &&
        !/\bbif:|LONG::IRI_RANK/i.test(query);
      if (autocomplete && (query.length > 4000 || !(mergedRankedAutocomplete || mergedPortableAutocomplete) ||
          candidateLimits.length !== 1 || candidateLimits[0] < 1 || candidateLimits[0] > 10 ||
          /\b(?:SERVICE|UNION|VALUES|CONSTRUCT|DESCRIBE|INSERT|DELETE|LOAD|CLEAR|DROP|CREATE)\b/i.test(query))) {
        return NextResponse.json({error:"Autocomplete priority requires a bounded metadata-appropriate URI lookup with optional class enrichment."},{status:400});
      }
      diagnosticOperation = autocomplete ? "priority URI autocomplete" : "generic read-only SPARQL";
      diagnosticQuery = query;
      const { responseText, response, key } = await querySparql(fctEndpoint, query, autocomplete ? Math.min(120000, Math.max(1000, queryTimeoutMs || 5000)) : queryTimeoutMs, request.signal, autocomplete ? "autocomplete" : undefined, requestScoped || request.headers.get("x-maestro-component-retry") === "1", maxResponseBytes);
      const incomplete = response.status === 206 || isVirtuosoAnytime(response, responseText);
      const headers = { "Cache-Control": "no-store", ...sparqlResponseHeaders(response, incomplete) };
      if (!response.ok && !incomplete) return NextResponse.json({ error: `SPARQL HTTP ${response.status}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response), ...(response.headers.get("X-Maestro-Response-Limit") === "exceeded" ? { code: "RESPONSE_LIMIT_EXCEEDED" } : {}) }, { status: response.status, headers });
      if (requestScoped) {
        // No parse/re-encode or persistence of response-local identities.
        return new Response(responseText, { status: 200, headers: { ...headers, "Content-Type": "application/sparql-results+json; charset=utf-8" } });
      }
      let parsed: ReturnType<typeof parseSparqlResults> | { boolean: boolean } = parseSparqlResults(responseText);
      // Generic ASK is a legitimate SPARQL Results JSON document too.
      if (!parsed) {
        try { const value = JSON.parse(responseText); if (typeof value.boolean === "boolean") parsed = { boolean: value.boolean }; } catch { /* invalid result */ }
      }
      if (!parsed) return NextResponse.json({ error: "No usable SPARQL result document was delivered.", incomplete }, { status: 502, headers });
      if (response.status === 200 && !incomplete) setQueryCache(key, responseText);
      return NextResponse.json({ ...parsed, incomplete }, { headers });
    }

    // One authoritative, language-filtered Record snapshot. This query does not
    // join labels: URI display names are enriched asynchronously and are not
    // Record triples. Filter inside WHERE, BEFORE LIMIT, so the limit counts
    // eligible triples rather than multilingual values that will be discarded.
    if (body?.recordSelect && typeof body.recordSelect === "object") {
      const { iri, termType = "uri", datatype, lang, limit, graphs, focusPredicate, typeFilter, includeLinkedData, preferredLanguage, queryXml } = body.recordSelect as RecordSelectTerm & { limit?: unknown; graphs?: unknown; focusPredicate?: unknown; typeFilter?: unknown; includeLinkedData?: unknown; preferredLanguage?: unknown; queryXml?: unknown };
      // The Record uses the graph server in the originating FCT query.
      let recordEndpoint = fctEndpoint;
      if (typeof queryXml === "string" && queryXml.trim()) {
        const rootTag = queryXml.match(/<query\b([^>]*)>/i)?.[1] ?? "";
        const addr = rootTag.match(/\baddr\s*=\s*(["'])(.*?)\1/i)?.[2]?.replace(/&amp;/g, "&") ?? "";
        const delimiter = addr.indexOf("@");
        const server = delimiter >= 0 ? normalizeGraphServerUri(addr.slice(delimiter + 1).trim()) : "";
        if (!server) return NextResponse.json({ error: "Record query has no graph server in addr." }, { status: 400 });
        if (!permittedGraphServerTarget(server))
          return NextResponse.json({ error: `Invalid or unsafe Record graph server: ${server}` }, { status: 400 });
        recordEndpoint = server;
      }
      diagnosticEndpoint = recordEndpoint;
      const namedGraphs = graphs === undefined ? [] : uniqueIris(graphs, 500);
      const record = safeRecordSelectTerm({ iri, termType, datatype, lang });
      if (!record || !Number.isInteger(limit) || typeof limit !== "number" || limit < 1 || limit > 10000 || !namedGraphs ||
          (focusPredicate !== undefined && !isSafeIri(focusPredicate)) ||
          (typeFilter !== undefined && (termType !== "uri" || !isSafeIri(typeFilter))) ||
          (includeLinkedData !== undefined && typeof includeLinkedData !== "boolean") ||
          (typeof preferredLanguage !== "string" || (preferredLanguage !== "all" && !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(preferredLanguage)))) {
        return NextResponse.json({ error: "A valid Record RDF term, preferred language, limit (1–10000), and optional graph IRI list are required." }, { status: 400 });
      }
      const graphPrefix = namedGraphs.length ? `VALUES ?recordGraph { ${iriList(namedGraphs)} } GRAPH ?recordGraph { ` : "";
      const graphSuffix = namedGraphs.length ? " }" : "";
      // Category selection scopes the discovered property vocabulary below; it
      // must not constrain the graph-server SELECT itself. A Record's rdf:type
      // can come from the dereferenced Linked Data union rather than the source
      // graph, so a WHERE-level FILTER EXISTS here could erase every local row.
      // Start Category dereferencing while the graph-server Record SELECT runs.
      // Its result is applied after the SELECT so a slow/unavailable LOD host
      // never delays or suppresses the local Record description.
      const categoryLinkedDataPromise: Promise<LinkedDataDescription> = typeof typeFilter === "string"
        ? fetchLinkedDataDescription(typeFilter, request.signal)
        : Promise.resolve({ status: "skipped", requestedUrl: "", triples: [] });
      const outgoingSchemaFilter = "";
      const incomingSchemaFilter = "";
      // JSON.stringify escapes the validated BCP-47 language for SPARQL.
      const allowedLiteral = `FILTER(${preferredLanguage === "all" ? "true" : `!isLiteral(?object) || DATATYPE(?object) != <http://www.w3.org/1999/02/22-rdf-syntax-ns#langString> || LANGMATCHES(LANG(?object), ${JSON.stringify(preferredLanguage)})`})`;
      // Literal focus nodes have only incoming roles. The object is the focus
      // literal itself, so no language filtering is applied to the focus term.
      let query = termType === "literal"
        ? `SELECT ?subject ?predicate ?object WHERE {
             { SELECT ?subject ?predicate WHERE {
                 ${graphPrefix}?subject ?predicate ${record} .${graphSuffix}
               } LIMIT ${limit} }
             BIND(${record} AS ?object)
           }`
        : `SELECT ?subject ?predicate ?object WHERE {
             ${graphPrefix}
               {
                 { ${record} ?predicate ?object . BIND(${record} AS ?subject) ${outgoingSchemaFilter} }
                 UNION
                 { ?subject ?predicate ${record} . BIND(${record} AS ?object) ${incomingSchemaFilter} }
               }
             ${graphSuffix}
             ${allowedLiteral}
           } LIMIT ${limit}`;
      diagnosticOperation = termType === "literal" ? "Literal Record incoming Roles" : "Language-filtered Record SELECT";
      diagnosticQuery = query;
      let result: SparqlQueryResult | undefined;
      let focusedFallback = false;
      let graphServerError = "";
      try {
        // Don't make the user wait a full 20 seconds for a global Roles scan
        // when the focus property already establishes a useful incoming role.
        const scanTimeout = termType === "literal" && focusPredicate
          ? Math.min(queryTimeoutMs ?? 20000, 5000) : queryTimeoutMs;
        result = await querySparql(recordEndpoint, query, scanTimeout, request.signal, undefined, request.headers.get("x-maestro-component-retry") === "1");
      } catch (error) {
        const timedOut = /timeout|abort|UND_ERR_CONNECT_TIMEOUT/i.test(String(error instanceof Error ? error.message + " " + String(error.cause) : error));
        if (termType === "literal" && focusPredicate && timedOut) {
          focusedFallback = true;
          query = `SELECT ?subject ?predicate ?object WHERE {
            { SELECT ?subject WHERE {
              ${graphPrefix}?subject <${focusPredicate}> ${record} .${graphSuffix}
            } LIMIT ${limit} }
            BIND(<${focusPredicate}> AS ?predicate)
            BIND(${record} AS ?object)
          }`;
          diagnosticQuery = query;
          try {
            result = await querySparql(recordEndpoint, query, queryTimeoutMs, request.signal, undefined, request.headers.get("x-maestro-component-retry") === "1");
          } catch (fallbackError) {
            graphServerError = describeUpstreamError(fallbackError);
          }
        } else {
          graphServerError = describeUpstreamError(error);
        }
      }
      const response = result?.response;
      const responseText = result?.responseText ?? "";
      const parsed = result ? parseSparqlResults(responseText) : null;
      const hasRecordColumns = Boolean(parsed && ["subject", "predicate", "object"].every(name => parsed.head.vars.includes(name)));
      const partialUpstream = Boolean(response && (response.status === 206 || isVirtuosoAnytime(response, responseText)));
      if (response && !response.ok && !partialUpstream) {
        graphServerError ||= `Virtuoso SPARQL endpoint returned HTTP ${response.status}: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}`;
      } else if (!hasRecordColumns) {
        graphServerError ||= "No usable Record SELECT result document with subject, predicate, and object columns was delivered.";
      }
      if (response?.status === 200 && !partialUpstream && parsed && hasRecordColumns) setQueryCache(result!.key, responseText);
      const localBindings = graphServerError ? [] : parsed?.results.bindings ?? [];

      // Linked Data dereferencing is an explicitly opted-in additive
      // source for URI Records; a dereference failure never discards the
      // graph-server-backed Record.
      const linkedDataPromise: Promise<LinkedDataDescription> = termType === "uri" && includeLinkedData === true
        ? fetchLinkedDataDescription(iri as string, request.signal)
        : Promise.resolve({ status: "skipped", requestedUrl: "", triples: [] });
      const [linkedData, categoryLinkedData] = await Promise.all([linkedDataPromise, categoryLinkedDataPromise]);
      const categoryProperties = typeof typeFilter === "string"
        ? discoverLinkedDataCategoryProperties(categoryLinkedData, typeFilter)
        : { outgoing: [] as string[], incoming: [] as string[] };
      const categoryOutgoing = new Set(categoryProperties.outgoing);
      const categoryIncoming = new Set(categoryProperties.incoming);
      const categoryPropertyFilterActive = categoryOutgoing.size > 0 || categoryIncoming.size > 0;
      type RecordBinding = { type: string; value: string; datatype?: string; "xml:lang"?: string };
      const merged = new Map<string, { subject: RecordBinding; predicate: RecordBinding; object: RecordBinding; sources: Set<string> }>();
      const graphServerTriples: Array<{subject:RecordBinding;predicate:RecordBinding;object:RecordBinding}> = [];
      const linkedDataTriples: Array<{subject:RecordBinding;predicate:RecordBinding;object:RecordBinding}> = [];
      const addTriple = (subject: RecordBinding, predicate: RecordBinding, object: RecordBinding, source: string) => {
        const normalizedSubject = normalizeRdfBinding(subject), normalizedPredicate = normalizeRdfBinding(predicate), normalizedObject = normalizeRdfBinding(object);
        const key = rdfTripleIdentity({subject:normalizedSubject,predicate:normalizedPredicate,object:normalizedObject});
        const existing = merged.get(key);
        if (existing) existing.sources.add(source);
        else merged.set(key,{subject:normalizedSubject,predicate:normalizedPredicate,object:normalizedObject,sources:new Set([source])});
      };
      for (const row of localBindings) {
        const subject = row.subject, predicate = row.predicate, object = row.object;
        if (!subject || !predicate || !object ||
            typeof subject.type !== "string" || typeof subject.value !== "string" ||
            typeof predicate.type !== "string" || typeof predicate.value !== "string" ||
            typeof object.type !== "string" || typeof object.value !== "string") continue;
        const triple = {subject:subject as RecordBinding,predicate:predicate as RecordBinding,object:object as RecordBinding};
        graphServerTriples.push(triple);
        addTriple(triple.subject,triple.predicate,triple.object,"graph-server");
      }
      const linkedTerm = (term: {termType:string;value:string;language?:string;datatype?:{value:string}}): RecordBinding => ({
        type: term.termType === "NamedNode" ? "uri" : term.termType === "BlankNode" ? "bnode" : "literal",
        value: term.termType === "BlankNode" ? `_:lod_${term.value.replace(/^_:/, "")}` : term.value,
        ...(term.datatype?.value ? {datatype:term.datatype.value} : {}),
        ...(term.language ? {"xml:lang":term.language} : {}),
      });
      for (const triple of linkedData.triples) {
        const imported = {subject:linkedTerm(triple.subject),predicate:linkedTerm(triple.predicate),object:linkedTerm(triple.object)};
        linkedDataTriples.push(imported);
        addTriple(imported.subject,imported.predicate,imported.object,"linked-data");
      }
      const linkedDataImportTriples = rdfTripleSetDifference(linkedDataTriples, graphServerTriples);
      const bindings = [...merged.values()]
        .filter(triple => {
          if (!categoryPropertyFilterActive) return true;
          const predicate = triple.predicate.value;
          // Keep the Record's type and label statements so the Category
          // selector and display title remain available after property filtering.
          if (predicate === "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" ||
              predicate === "http://www.w3.org/2000/01/rdf-schema#label") return true;
          if (triple.subject.type === "uri" && triple.subject.value === iri)
            return categoryOutgoing.has(predicate);
          if (triple.object.type === "uri" && triple.object.value === iri)
            return categoryIncoming.has(predicate);
          // Preserve nested blank-node statements belonging to an allowed
          // property value; only direct Record properties are category-filtered.
          return true;
        })
        .map(triple => ({
          subject:triple.subject,predicate:triple.predicate,object:triple.object,
          source:{type:"literal",value:[...triple.sources].sort().join(" ")},
        }));
      const fallbackHead = { vars: ["subject","predicate","object"] };
      const baseHead = hasRecordColumns && parsed ? parsed.head : fallbackHead;
      const baseResults = hasRecordColumns && parsed ? parsed.results : { bindings: [] };
      return NextResponse.json({
        ...(parsed ?? {head:fallbackHead,results:{bindings:[]}}),
        head:{...baseHead,vars:[...baseHead.vars,"source"]},
        results:{...baseResults,bindings},
        linkedDataImportTriples,
        incomplete:focusedFallback || partialUpstream || Boolean(graphServerError),
        query,
        graphServer:{status:graphServerError ? "failed" : partialUpstream ? "partial" : "complete",...(response ? {httpStatus:response.status} : {}),...(graphServerError ? {error:graphServerError} : {})},
        // Keep the response names aligned with RecordDescriptionLoader. The
        // previous linkedData/categoryLinkedData names were not read by the
        // client, which silently replaced the detailed failure with a generic fallback.
        dereferencedData:{status:linkedData.status,requestedUrl:linkedData.requestedUrl,finalUrl:linkedData.finalUrl,
          tripleCount:linkedData.triples.length,...(linkedData.error?{error:linkedData.error}:{})},
        // Retain the descriptive aliases for any existing diagnostics consumers.
        linkedData:{status:linkedData.status,requestedUrl:linkedData.requestedUrl,finalUrl:linkedData.finalUrl,
          tripleCount:linkedData.triples.length,...(linkedData.error?{error:linkedData.error}:{})},
        describeTriples:graphServerTriples,
        dereferencedTriples:linkedDataTriples,
        dereferencedTripleDelta:linkedDataImportTriples,
        categoryDereferencedData:{status:categoryLinkedData.status,requestedUrl:categoryLinkedData.requestedUrl,
          finalUrl:categoryLinkedData.finalUrl,outgoingPropertyCount:categoryProperties.outgoing.length,
          incomingPropertyCount:categoryProperties.incoming.length,...(categoryLinkedData.error?{error:categoryLinkedData.error}:{})},
        categoryLinkedData:{status:categoryLinkedData.status,requestedUrl:categoryLinkedData.requestedUrl,
          finalUrl:categoryLinkedData.finalUrl,outgoingPropertyCount:categoryProperties.outgoing.length,
          incomingPropertyCount:categoryProperties.incoming.length,...(categoryLinkedData.error?{error:categoryLinkedData.error}:{})},
        categoryProperties,
      }, {
        headers: { "Cache-Control": "no-store", ...(response ? sparqlResponseHeaders(response, partialUpstream || Boolean(graphServerError)) : {}) },
      });
    }

    // The Results pane compiles the authoritative FCT query tree to SPARQL on
    // the client and submits that SELECT here; unlike /fct, this path returns
    // the endpoint's SPARQL result bindings directly.
    if (body?.resultsQuery && typeof body.resultsQuery === "object") {
      const resultsQuery = body.resultsQuery.sparql;
      const selectSyntax = typeof resultsQuery === "string"
        ? resultsQuery.replace(/<[^>]*>|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, " ") : "";
      if (typeof resultsQuery !== "string" || !/^\s*(?:DEFINE\s+[^\n]+\s+)*SELECT\b/i.test(resultsQuery) ||
          !/\bAS\s+\?c1\b/i.test(resultsQuery) || /\b(?:INSERT|DELETE|CLEAR|LOAD|CREATE|DROP|MOVE|COPY|ADD)\b/i.test(selectSyntax)) {
        return NextResponse.json({ error: "A client-generated SELECT Results SPARQL query with ?c1 is required." }, { status: 400 });
      }
      diagnosticOperation = "Results SPARQL query";
      diagnosticQuery = resultsQuery;
      let actualQuery = resultsQuery;
      // A user-initiated component retry must not replay the proxy's previous
      // Results snapshot. It is still the same read-only cloned query, not a
      // Browse query mutation or new transport endpoint.
      const bypassComponentCache = request.headers.get("x-maestro-component-retry") === "1";
      let queryResult = await querySparql(fctEndpoint, actualQuery, queryTimeoutMs, request.signal, undefined, bypassComponentCache);
      if (!queryResult.response.ok && queryResult.response.status !== 206 &&
          !isVirtuosoAnytime(queryResult.response, queryResult.responseText)) {
        const fallback = unorderedIriRankFallback(resultsQuery, queryResult.responseText + " " +
          (queryResult.response.headers.get("X-SQL-Message") ?? ""));
        if (fallback) {
          actualQuery = fallback;
          queryResult = await querySparql(fctEndpoint, fallback, queryTimeoutMs, request.signal, undefined, bypassComponentCache);
        }
      }
      const { responseText, response, key } = queryResult;
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
        proxyLog("error", "sparql.upstream-http", { operation: diagnosticOperation, status: response.status, responseBody: responseText });
        return NextResponse.json(
          { error: `Virtuoso SPARQL endpoint returned HTTP ${response.status}${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response) },
          { status: response.status, headers: upstreamDiagnosticHeaders(response) },
        );
      }
      if (!contentType.toLowerCase().includes("json") && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
        return NextResponse.json(
          { error: `Virtuoso SPARQL endpoint did not return JSON results${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response) },
          { status: response.status, headers: upstreamDiagnosticHeaders(response) },
        );
      }
      const incomplete = response.status === 206 || isVirtuosoAnytime(response, responseText);
      if (incomplete) proxyLog("warn", "sparql.anytime", { operation: diagnosticOperation, message: virtuosoAnytimeMessage(response, responseText) });
      const parsed = parseSparqlResults(responseText);
      if (!parsed || !parsed.head.vars.includes("c1")) {
        return NextResponse.json({ error: "Virtuoso returned invalid Results SPARQL JSON (expected ?c1)." }, { status: 502, headers: upstreamDiagnosticHeaders(response) });
      }
      if (response.status === 200 && !incomplete) setQueryCache(key, responseText);
      return NextResponse.json({ ...parsed, query: actualQuery, incomplete,
        orderingFallback: actualQuery !== resultsQuery }, { headers: sparqlResponseHeaders(response, incomplete) });
    }

    if (body?.facetValueCount && typeof body.facetValueCount === "object") {
      const sourceQuery = body.facetValueCount.sparql;
      if (typeof sourceQuery !== "string") {
        return NextResponse.json({ error: "The client-generated scalar count SPARQL query is required." }, { status: 400 });
      }
      const numericDomain = body.facetValueCount.numericDomain === true;
      const temporalDomain = body.facetValueCount.temporalDomain === true;
      if (numericDomain && temporalDomain) return NextResponse.json({ error: "Conflicting facet domain types." }, { status: 400 });
      const projection = facetCountProjection(sourceQuery, numericDomain, temporalDomain);
      const countQuery = sourceQuery.trim();
      if (!projection) {
        return NextResponse.json({ error: numericDomain
          ? "Numeric facet requires one distinct population COUNT and MIN/MAX numeric domain projections with matching FCT aliases."
          : temporalDomain ? "Temporal facet requires COUNT(?ct), MIN(?facetLex) and MAX(?facetLex) projections."
          : "The client must provide a scalar COUNT(...) AS ?ct SPARQL query." }, { status: 400 });
      }

      // Count against the graph server named by the FCT query, not the shared
      // selection state (which can lag query restoration or server changes).
      const address = body.facetValueCount.addr;
      if (typeof address !== "string" || !address.includes("@")) {
        return NextResponse.json({ error: "Facet count requires the FCT query address." }, { status: 400 });
      }
      const serverUri = normalizeGraphServerUri(address.slice(address.indexOf("@") + 1));
      if (!permittedGraphServerTarget(serverUri)) {
        return NextResponse.json({ error: "Invalid or unsafe facet count graph server." }, { status: 400 });
      }
      diagnosticOperation = "facet value count SPARQL query";
      diagnosticQuery = countQuery;
      diagnosticEndpoint = serverUri;
      const { responseText, response, key } = await querySparql(serverUri, countQuery, queryTimeoutMs, request.signal);
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
        proxyLog("error", "sparql.upstream-http", { operation: diagnosticOperation, status: response.status, responseBody: responseText });
        return NextResponse.json(
          { error: `Virtuoso SPARQL endpoint returned HTTP ${response.status}${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response) },
          { status: response.status, headers: upstreamDiagnosticHeaders(response) },
        );
      }
      if (!contentType.toLowerCase().includes("json") && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
        return NextResponse.json(
          { error: `Virtuoso SPARQL endpoint did not return JSON results${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response) },
          { status: response.status, headers: upstreamDiagnosticHeaders(response) },
        );
      }
      const incomplete = response.status === 206 || isVirtuosoAnytime(response, responseText);
      if (incomplete) proxyLog("warn", "sparql.anytime", { operation: diagnosticOperation, message: virtuosoAnytimeMessage(response, responseText) });
      const parsed = parseSparqlResults(responseText);
      if (!parsed) return NextResponse.json({ error: "No usable SPARQL count result document was delivered." }, { status: 502, headers: upstreamDiagnosticHeaders(response) });
      const countValue = parsed?.results.bindings[0]?.[projection.count]?.value;
      const count = countValue !== undefined && /^\d+$/.test(countValue) ? Number(countValue) : NaN;
      if (!parsed || !parsed.head.vars.includes(projection.count) || parsed.results.bindings.length !== 1 ||
          !Number.isSafeInteger(count) || count < 0) {
        if (incomplete) return NextResponse.json({ incomplete: true, query: countQuery }, { headers: sparqlResponseHeaders(response, true) });
        return NextResponse.json({ error: "Virtuoso returned an invalid SPARQL count result." }, { status: 502, headers: upstreamDiagnosticHeaders(response) });
      }
      if (response.status === 200 && !incomplete) setQueryCache(key, responseText);
      if (numericDomain || temporalDomain) {
        const row = parsed.results.bindings[0];
        const min = projection.min ? row?.[projection.min]?.value ?? null : null;
        const max = projection.max ? row?.[projection.max]?.value ?? null : null;
        if (!projection.min || !projection.max || !parsed.head.vars.includes(projection.min) || !parsed.head.vars.includes(projection.max))
          return NextResponse.json({ error: "Virtuoso omitted facet domain projections." }, { status: 502 });
        return NextResponse.json({ count, min, max, query: countQuery, incomplete }, { headers: sparqlResponseHeaders(response, incomplete) });
      }
      return NextResponse.json({ count, query: countQuery, incomplete }, { headers: sparqlResponseHeaders(response, incomplete) });
    }

    if (body?.facetIntersection && typeof body.facetIntersection === "object") {
      const sourceQuery = body.facetIntersection.sparql;
      const candidates = uniqueIris(body.facetIntersection.candidates, 500);
      if (!candidates) {
        return NextResponse.json({ error: "Autoconfigure candidates must be valid IRIs (maximum 500)." }, { status: 400 });
      }
      if (!candidates.length) return NextResponse.json({ uris: [] });
      if (typeof sourceQuery !== "string") {
        return NextResponse.json({ error: "The generated facet SPARQL query is required." }, { status: 400 });
      }
      const built = buildFacetIntersectionQuery(sourceQuery, candidates);
      if (!built) {
        return NextResponse.json({ error: "Could not safely add the high-frequency facets to the generated SPARQL query." }, { status: 400 });
      }

      diagnosticOperation = "facet intersection SPARQL query";
      diagnosticQuery = built.query;
      const { responseText, response, key } = await querySparql(fctEndpoint, built.query, queryTimeoutMs, request.signal);
      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
        proxyLog("error", "sparql.upstream-http", { operation: diagnosticOperation, status: response.status, responseBody: responseText });
        return NextResponse.json(
          { error: `Virtuoso SPARQL endpoint returned HTTP ${response.status}${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response) },
          { status: response.status, headers: upstreamDiagnosticHeaders(response) },
        );
      }
      if (!contentType.toLowerCase().includes("json") && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
        return NextResponse.json(
          { error: `Virtuoso SPARQL endpoint did not return JSON results${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response) },
          { status: response.status, headers: upstreamDiagnosticHeaders(response) },
        );
      }
      const incomplete = response.status === 206 || isVirtuosoAnytime(response, responseText);
      if (incomplete) proxyLog("warn", "sparql.anytime", { operation: diagnosticOperation, message: virtuosoAnytimeMessage(response, responseText) });
      const parsed = parseSparqlResults(responseText);
      if (!parsed || !parsed.head.vars.includes(built.variable)) {
        return NextResponse.json({ error: "Virtuoso returned an invalid SPARQL facet-intersection result." }, { status: 502, headers: upstreamDiagnosticHeaders(response) });
      }
      const bindings = parsed.results.bindings;
      const uris = [...new Set(bindings
        .map((binding) => binding[built.variable]?.value)
        .filter((value): value is string => typeof value === "string" && value.length > 0))];
      if (response.status === 200 && !incomplete) setQueryCache(key, responseText);
      return NextResponse.json({ uris, incomplete }, { headers: sparqlResponseHeaders(response, incomplete) });
    }

    // Results enrichment is intentionally bounded to exact FCT result URIs and
    // the selected relationships, rather than accepting arbitrary SPARQL.
    const resources = uniqueIris(body?.resources, 100);
    const properties = uniqueIris(body?.properties ?? [], 100);
    const roles = uniqueIris(body?.roles ?? [], 100);
    if (!resources || resources.length === 0) {
      return NextResponse.json({ error: "One or more valid FCT result resource URIs are required." }, { status: 400 });
    }
    if (!properties || !roles) {
      return NextResponse.json({ error: "Selected property and role lists must contain valid IRIs (maximum 100 each)." }, { status: 400 });
    }
    if (properties.length + roles.length === 0) {
      return NextResponse.json({ head: { vars: [] }, results: { bindings: [] } });
    }

    const resourceValues = iriList(resources);
    const branches: string[] = [];
    if (properties.length) {
      branches.push(`{ VALUES ?resource { ${resourceValues} } VALUES ?property { ${iriList(properties)} } ?resource ?property ?value . BIND("forward" AS ?direction) }`);
    }
    if (roles.length) {
      branches.push(`{ VALUES ?resource { ${resourceValues} } VALUES ?property { ${iriList(roles)} } ?value ?property ?resource . BIND("reverse" AS ?direction) }`);
    }
    const query = `SELECT DISTINCT ?resource ?property ?direction ?value WHERE { ${branches.join(" UNION ")} }`;
    diagnosticOperation = "result relationship enrichment SPARQL query";
    diagnosticQuery = query;
    const { responseText, response, key } = await querySparql(fctEndpoint, query, queryTimeoutMs, request.signal);
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
      proxyLog("error", "sparql.upstream-http", { operation: diagnosticOperation, status: response.status, responseBody: responseText });
      return NextResponse.json(
        { error: `Virtuoso SPARQL endpoint returned HTTP ${response.status}${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`, details: sanitizeUpstreamDiagnostic(responseText, Infinity), upstreamRequest: upstreamRequestDiagnostic(response) },
        { status: response.status, headers: upstreamDiagnosticHeaders(response) },
      );
    }
    if (!contentType.toLowerCase().includes("json") && !(response.status === 206 || isVirtuosoAnytime(response, responseText))) {
      const upstream = upstreamResultDocument(response, responseText, diagnosticQuery);
      return NextResponse.json(
        { error: `Virtuoso SPARQL endpoint did not return JSON results${responseText.trim() ? `: ${sanitizeUpstreamDiagnostic(responseText.trim(), Infinity)}` : "."}`,
          details: sanitizeUpstreamDiagnostic(responseText, Infinity), ...upstream },
        { status: 502, headers: upstreamDiagnosticHeaders(response) },
      );
    }

    const incomplete = response.status === 206 || isVirtuosoAnytime(response, responseText);
    if (incomplete) proxyLog("warn", "sparql.anytime", { operation: diagnosticOperation, message: virtuosoAnytimeMessage(response, responseText) });
    const parsed = parseSparqlResults(responseText);
    if (!parsed) {
      const upstream = upstreamResultDocument(response, responseText, diagnosticQuery);
      return NextResponse.json({
        error: "No usable SPARQL result document was delivered.",
        details: sanitizeUpstreamDiagnostic(responseText, Infinity),
        incomplete,
        endpoint: sanitizeUpstreamDiagnostic(diagnosticEndpoint, Infinity),
        ...upstream,
      }, { status: 502, headers: upstreamDiagnosticHeaders(response) });
    }
    if (response.status === 200 && !incomplete) setQueryCache(key, responseText);
    return NextResponse.json({ ...parsed, incomplete }, {
      status: 200,
      headers: { "Cache-Control": "no-store", ...sparqlResponseHeaders(response, incomplete) },
    });
  } catch (error) {
    const diagnostics = {
      route: "sparql.POST",
      operation: diagnosticOperation,
      endpoint: diagnosticEndpoint ? safeEndpointForDiagnostics(diagnosticEndpoint) : null,
      query: diagnosticQuery || null,
      error: describeProxyError(error),
    };
    // proxyFailure records expected deadlines at debug level. Do not duplicate
    // a full stack/error payload for timeout or intentionally cancelled work.
    if (!request.signal.aborted && !/timed? out|aborted due to timeout/i.test(describeUpstreamError(error))) {
      proxyLog("error", "sparql.POST.failed", { operation: diagnosticOperation, endpoint: diagnostics.endpoint, error: diagnostics.error, err: error });
    }
    return proxyFailure(request, "sparql.POST", error, { operation: diagnosticOperation, endpoint: diagnostics.endpoint });
  }
}

export async function POST(request: Request): Promise<Response> {
  // Leave SPARQL's native response untouched; push telemetry on /events.
  return withProxyQueryTelemetry(request,
    () => withProxyClient(request, () => handlePost(request)));
}
