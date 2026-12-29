/** Observations of the browser-to-proxy hop, not of the RDF endpoint. */
import { readMaestroConcurrency } from "./maestro-concurrency";
import { maestroLanguageHeader } from "./maestro-language";
import { configuredTimeoutMs } from "./maestro-query-timeouts";
import { proxyDebugHeaders } from "./proxy-debug";

export const PROXY_TRANSPORT_EVENT = "maestro:proxy-transport-observed";
export type ProxyTransportObservation = { state: "reachable" | "unavailable"; at: number };
let latest: ProxyTransportObservation | null = null;
// Per-document abort generation; never persisted or broadcast to another tab.
let queryGeneration = new AbortController();
export function stopProxyQueryGeneration(): void { queryGeneration.abort(); }
export function resumeProxyQueryGeneration(): void {
  if (queryGeneration.signal.aborted) queryGeneration = new AbortController();
}
export function proxyQuerySignal(signal?: AbortSignal | null): AbortSignal {
  const generation = queryGeneration.signal;
  generation.throwIfAborted();
  return signal ? AbortSignal.any([signal, generation]) : generation;
}
export const lastProxyTransportObservation = () => latest;
function publish(state: ProxyTransportObservation["state"]) {
  latest = { state, at: Date.now() };
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PROXY_TRANSPORT_EVENT));
}
export async function observeProxyFetch(input: RequestInfo | URL, init?: RequestInit, transport: typeof fetch = fetch): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!/\/proxy\/api\//.test(url)) return transport(input, init);
  if (/\/proxy\/api\/sparql(?:[/?]|$)/.test(url)) {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has("x-maestro-debug-source") || !headers.has("x-maestro-debug-component") ||
        !headers.has("x-maestro-debug-request")) {
      const generatedDebug = proxyDebugHeaders("sparql-proxy", "SparqlProxy");
      for (const [name, value] of Object.entries(generatedDebug)) {
        const key = name.toLowerCase();
        if (!headers.has(key)) headers.set(key, value);
      }
    }
    if (!headers.has("x-maestro-concurrency"))
      headers.set("x-maestro-concurrency", JSON.stringify(readMaestroConcurrency()));
    if (!headers.has("x-maestro-language"))
      headers.set("x-maestro-language", maestroLanguageHeader());
    const source = headers.get("x-maestro-debug-source") ?? "";
    const timeoutMs = configuredTimeoutMs([source, headers.get("x-maestro-debug-component") ?? ""].join(" "));
    if (!headers.has("x-maestro-query-timeout-ms"))
      headers.set("x-maestro-query-timeout-ms", String(timeoutMs || 20000));
    if (!headers.has("x-maestro-url-parameter-timeout-ms"))
      headers.set("x-maestro-url-parameter-timeout-ms", String(timeoutMs));
    // Empty values explicitly identify requests that have no operation clock
    // or foreground view scope; caller-provided values are always preserved.
    for (const name of ["x-maestro-operation-clock", "x-maestro-view-ribbon", "x-maestro-view-tab"]) {
      if (!headers.has(name)) headers.set(name, "");
    }
    init = { ...init, headers };
  }
  // The signal remains attached through response body consumption. Cancellation
  // is not inferred from the pending-query display or an upstream HTTP status.
  if (/^\/proxy\/api\/(?:fct|sparql)(?:[/?]|$)/.test(url)) {
    const signal = proxyQuerySignal(init?.signal);
    init = { ...init, signal };
  }
  try {
    const response = await transport(input, init);
    init?.signal?.throwIfAborted();
    if (!init?.signal?.aborted) publish("reachable");
    return response;
  } catch (error) {
    if (init?.signal?.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
    publish("unavailable");
    throw new Error(`Maestro proxy unavailable (${url.split("?")[0]}): ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
/** No upstream status is inferred from the proxy's response status. */
export function observedUpstreamStatus(response: Response): number | null {
  if (response.headers.get("X-Maestro-Upstream-Source") !== "network") return null;
  const raw = response.headers.get("X-Maestro-Upstream-Status");
  if (!raw || !/^\d{3}$/.test(raw)) return null;
  const status = Number(raw);
  return status >= 100 && status <= 599 ? status : null;
}
