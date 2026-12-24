"use client";

/** Provider-neutral execution of XSLT-generated queries. The existing FCT and
 * SPARQL proxy/dispatch/cancellation pipeline remains authoritative; there is
 * no second queue, revision token or domain-specific lookup here.
 */
import { cachedFetchFct, maestroQueryFetch } from "@/lib/client-query-cache";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";
import { sanitizeUpstreamDiagnostic } from "@/lib/upstream-error";
import {loadPersonalAuthSession} from "./personal-auth";
import {providerEvidenceSession} from "./provider-evidence-auth";
import {personalAuthenticatedFetch} from "./client-personal-request";
import {personalAuthenticatedFctFetch} from "./client-personal-request";
import { FCT_VIEW_TYPES } from "@/lib/fct-view-types";
import {inheritQueryQueueObservation} from "./query-queue-observation";
import {inheritActorQueryAuthority} from "./app-lifecycle/actor-query-authority";
import { sparqlBindingsToXml } from "@/lib/sparql-results-xml";

export class ProviderFctExecutionError extends Error {
  constructor(message: string, readonly responseXml: string, readonly status: number) {
    super(message);
    this.name = "ProviderFctExecutionError";
  }
}

export type ProviderQueryRequest =
  | { kind: "fct"; queryXml: string; requireComplete?: boolean }
  | { kind: "sparql"; addr: string; sparql: string; label?: string };

export { sparqlBindingsToXml } from "@/lib/sparql-results-xml";
export async function executeProviderDerivedQuery(query: ProviderQueryRequest, signal?: AbortSignal, scope?: MaestroQueryScope): Promise<string> {
  if (!scope) throw new DOMException("Provider has no owning XState view", "AbortError");
  if (query.kind === "fct") {
    if (!query.queryXml || query.queryXml.length > 200000) throw new Error("A bounded derived FCT query is required.");
    const init: RequestInit = {
      method: "POST", cache: "no-store", signal,
      headers: {"x-maestro-view-tab": scope.tab, "x-maestro-view-ribbon": scope.ribbon, "x-maestro-debug-source":"urn:maestro:component:FacetShaclValidation", "x-maestro-debug-component":"FacetShaclValidation", "Content-Type": "text/xml; charset=utf-8", "X-Maestro-Query-Label": "XSLTProvider" },
      body: query.queryXml,
    };
    const validationDocument = new DOMParser().parseFromString(query.queryXml, "application/xml");
    const validationViewType = Array.from(validationDocument.getElementsByTagName("*")).find(node => node.localName === "view")?.getAttribute("type");
    const validationView = validationViewType === FCT_VIEW_TYPES.VALIDATE || validationViewType === FCT_VIEW_TYPES.VALIDATE_DATA;
    const session = validationView ? await loadPersonalAuthSession() : null;
    const response = session
      ? await personalAuthenticatedFctFetch(session, "/proxy/api/fct", init, cachedFetchFct)
      : await cachedFetchFct("/proxy/api/fct", init);
    const xml = await response.text();
    if (!response.ok || (query.requireComplete && (response.status !== 200 || response.headers.get("X-Maestro-Incomplete") === "true"))) {
      throw new ProviderFctExecutionError(
        `Provider FCT query failed (HTTP ${response.status}): ${sanitizeUpstreamDiagnostic(xml, Infinity)}`,
        xml, response.status,
      );
    }
    return xml;
  }
  if (!query.addr || !query.sparql || query.sparql.length > 250000) throw new Error("A graph address and bounded SPARQL query are required.");
  const response = await maestroQueryFetch("/proxy/api/sparql", {
    method: "POST", cache: "no-store", signal, headers: {"x-maestro-view-tab": scope.tab, "x-maestro-view-ribbon": scope.ribbon, "x-maestro-debug-source":"urn:maestro:component:ProviderQueryExecutor","x-maestro-debug-component":"ProviderQueryExecutor", "Content-Type": "application/json" },
    body: JSON.stringify({ addr: query.addr, resultsQuery: { sparql: query.sparql } }),
  });
  const result = await response.json() as {
    head?: { vars?: string[] }; boolean?: boolean;
    results?: { bindings?: Record<string, { type?: string; value?: string; datatype?: string; "xml:lang"?: string }>[] };
    error?: string;
  };
  if (!response.ok) throw new Error(result.error ?? `Provider SPARQL query failed (HTTP ${response.status})`);
  return sparqlBindingsToXml(result);
}

/** Complete response evidence for approved consumers, using the existing
 * generic request-scoped SELECT path. No Results c1 alias, lossy XML adapter,
 * or implicit retry. Preserve upstream status and Anytime evidence. */
export async function executeProviderEvidenceQuery(query: {addr:string; sparql:string; timeoutMs:number; label?:string; maxResponseBytes?:number; deliveryTimeoutMs?:number; allowPartial?:boolean}, signal:AbortSignal, scope:MaestroQueryScope, operationClockId?:string) {
  signal.throwIfAborted();
  if (!scope || !query.addr || !query.sparql || query.sparql.length > 100000 || (query.maxResponseBytes !== undefined && (!Number.isSafeInteger(query.maxResponseBytes) || query.maxResponseBytes < 1))) throw new Error("Invalid provider evidence query.");
  const session=providerEvidenceSession(query.addr,await loadPersonalAuthSession());
  signal.throwIfAborted();
  const delivery=query.deliveryTimeoutMs;
  if(delivery!==undefined&&(!Number.isSafeInteger(delivery)||delivery<1||delivery>2147483647))throw new Error("Invalid provider delivery deadline.");
  const transportSignal=delivery===undefined?signal:AbortSignal.any([signal,AbortSignal.timeout(delivery)]);
  if(transportSignal!==signal){inheritActorQueryAuthority(signal,transportSignal);inheritQueryQueueObservation(signal,transportSignal);}
  const init = {
    method:"POST", cache:"no-store", signal:transportSignal,
    headers:{"x-maestro-view-tab":scope.tab,"x-maestro-view-ribbon":scope.ribbon,"x-maestro-debug-source":"urn:maestro:component:ProviderEvidence","x-maestro-debug-component":"ProviderEvidence","Content-Type":"application/json", ...(operationClockId?{"X-Maestro-Operation-Clock":operationClockId}:{}), "x-maestro-query-timeout-ms":String(query.timeoutMs)},
    body:JSON.stringify({addr:query.addr,query:query.sparql,responseScope:"request",maxResponseBytes:query.maxResponseBytes,...(session?{personalRead:true}:{})}),
  } satisfies RequestInit;
  const response=session
    ? await personalAuthenticatedFetch(session,"/proxy/api/sparql",init,maestroQueryFetch)
    : await maestroQueryFetch("/proxy/api/sparql", {
        ...init,
        headers: {...init.headers, "x-maestro-view-tab":scope.tab, "x-maestro-view-ribbon":scope.ribbon},
      });
  if (!response.ok) throw new Error(`Provider evidence HTTP ${response.status}: ${sanitizeUpstreamDiagnostic(await response.text(), Infinity)}`);
  signal.throwIfAborted();
  const status = Number(response.headers.get("X-Maestro-Upstream-Status"));
  const partial = response.status !== 200 || status !== 200 || response.headers.get("X-Maestro-Incomplete") === "true" || response.headers.get("X-Maestro-Upstream-SQL-State") === "S1TAT";
  const anytime = response.status === 206 || status === 206 || response.headers.get("X-Maestro-Incomplete") === "true" || response.headers.get("X-Maestro-Upstream-SQL-State")?.trim().toUpperCase() === "S1TAT";
  if (partial && !(query.allowPartial && anytime)) {
    const raw = await response.text();
    signal.throwIfAborted();
    throw new Error(`Incomplete or unverified provider evidence (HTTP ${status || response.status}): ${response.headers.get("X-Maestro-Upstream-SQL-Message") ?? "complete upstream evidence is required"}\n${sanitizeUpstreamDiagnostic(raw, Infinity)}`);
  }
  // Transfer bytes, not a main-thread JSON parse/structured clone of the evidence tree.
  const bytes = await response.arrayBuffer(); transportSignal.throwIfAborted();
  if (query.maxResponseBytes !== undefined && bytes.byteLength > query.maxResponseBytes) throw new Error("Provider evidence exceeds response byte budget.");
  return {status,partial,scope:crypto.randomUUID(),bytes,message:partial?(response.headers.get("X-Maestro-Upstream-SQL-Message") ?? "Virtuoso Anytime returned incomplete results."):""};
}
