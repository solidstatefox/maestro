import { createHash } from "node:crypto";
import { currentProxyClient } from "./maestro-proxy-client-preferences";
import { weightMaestroQuery, type QueryPriority } from "./graph-server-query-scheduler";
import { withGraphServerSlot } from "./server-query-scheduler";
import { traceVirtuosoDispatch } from "./proxy-query-events";
import { withUpstreamTransport } from "./upstream-error";
import { checkGraphServerDestination } from "./graph-server-target";
import { withTlsExceptionDispatcher, withVirtuosoReadDispatcher } from "./virtuoso-read-transport";
import { hasTlsException } from "./tls-exception-server";
import { endpointCooldownResponse, recordEndpointRead } from "./endpoint-cooldown";
import { buildGraphServerRequestUrl } from "./personal-sparql";

export type GraphServerSparqlRequest = {
  endpoint: string;
  query: string;
  method?: "GET" | "POST";
  headers?: HeadersInit;
  queryParameters?: Readonly<Record<string, string>>;
  fetcher?: typeof fetch;
  readResponseBody?: boolean;
  accept?: string;
  timeoutMs?: number;
  urlParameterTimeoutMs?: number;
  urlParameterOverrides?: Readonly<Record<string, string>>;
  signal?: AbortSignal;
  priority?: QueryPriority;
  request?: Request;
  authorization?: string;
  writing?: boolean;
  rawQuery?: boolean;
  contentType?: string;
  maxResponseBytes?: number;
  localTimeout?: boolean;
  coalesce?: boolean;
};

export type GraphServerSparqlResponse = {
  response: Response;
  responseText: string | null;
  url: string;
};

const inFlight = new Map<string, Promise<GraphServerSparqlResponse>>();
const DEFAULT_ACCEPT = "application/sparql-results+json, application/json;q=0.9";

async function readBoundedResponse(response: Response, maxBytes: number): Promise<string | null> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  const chunks: string[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join("");
  } finally {
    reader.releaseLock();
  }
}

/** The sole owner of SPARQL graph-server HTTP transactions. */
export async function executeGraphServerSparql(input: GraphServerSparqlRequest): Promise<GraphServerSparqlResponse> {
  const timeoutMs = input.timeoutMs ?? 20000;
  const url = await buildGraphServerRequestUrl(input.endpoint, input.urlParameterTimeoutMs, input.urlParameterOverrides);
  const priority = input.priority ??
    (input.request?.headers.get("x-maestro-query-priority") === "restored-view" ? "restored-view" :
      /\bCOUNT\s*\(|\bGROUP BY\b/i.test(input.query) ? "count" : "interactive");
  const method = input.method ?? "POST";
  if (input.writing && method !== "POST") throw new Error("SPARQL updates require POST.");
  const contentType = input.contentType ??
    (input.writing ? "application/sparql-update" :
      input.rawQuery ? "application/sparql-query" : "application/x-www-form-urlencoded; charset=UTF-8");
  const accept = input.accept ?? (input.writing ? "text/plain, application/json;q=0.9" : DEFAULT_ACCEPT);
  const body = input.writing || input.rawQuery
    ? input.query
    : new URLSearchParams({ query: input.query }).toString();
  if (method === "GET") {
    url.searchParams.set("query", input.query);
    for (const [name, value] of Object.entries(input.queryParameters ?? {})) url.searchParams.set(name, value);
  }
  const headers = new Headers(input.headers);
  headers.set("Accept", accept);
  if (!headers.has("User-Agent")) headers.set("User-Agent", "Maestro (https://github.com/solidstatefox/maestro)");
  if (method === "POST") headers.set("Content-Type", contentType);
  if (input.authorization) headers.set("Authorization", input.authorization);

  const deadline = input.localTimeout && timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
  const signal = input.signal && deadline ? AbortSignal.any([input.signal, deadline]) : input.signal ?? deadline;
  signal?.throwIfAborted();
  await checkGraphServerDestination(url.toString());

  const coalesce = input.coalesce !== false && !input.signal && !input.authorization && !input.writing;
  const tlsException = hasTlsException(url.toString());
  const pendingKey = createHash("sha256").update([
    currentProxyClient(), String(tlsException), url.toString(), method, contentType, accept, String(timeoutMs), body,
  ].join("\0")).digest("hex");
  const pending = coalesce ? inFlight.get(pendingKey) : undefined;
  if (pending) return pending;

  const requestPromise = withGraphServerSlot(
    input.endpoint, priority, signal,
    () => traceVirtuosoDispatch(() => withUpstreamTransport(async () => {
      const init: RequestInit = {
        method, headers,
        ...(method === "POST" ? { body } : {}),
        cache: "no-store", redirect: "manual",
        ...(signal ? { signal } : {}),
      };
      const fetcher = input.fetcher ?? fetch;
      let response: Response;
      if (input.writing) {
        response = await fetcher(url, tlsException ? withTlsExceptionDispatcher(init) : init);
      } else {
        const readStartedAt = Date.now();
        const cooldownResponse = endpointCooldownResponse(url.toString(), init, readStartedAt);
        if (cooldownResponse) {
          response = cooldownResponse;
        } else {
          response = await fetcher(url, tlsException ? withTlsExceptionDispatcher(init) : withVirtuosoReadDispatcher(init));
          recordEndpointRead(url.toString(), init, response, readStartedAt);
        }
      }
      const responseText = input.readResponseBody === false
        ? null
        : input.maxResponseBytes === undefined
          ? await response.text()
          : await readBoundedResponse(response, input.maxResponseBytes);
      return { response, responseText, url: url.toString() };
    }, signal)),
    weightMaestroQuery(input.query, priority),
  );

  if (coalesce) inFlight.set(pendingKey, requestPromise);
  try {
    return await requestPromise;
  } finally {
    if (coalesce && inFlight.get(pendingKey) === requestPromise) inFlight.delete(pendingKey);
  }
}
