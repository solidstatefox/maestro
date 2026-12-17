import { createHash } from "node:crypto";
import { currentProxyClient } from "./maestro-proxy-client-preferences";
import { weightMaestroQuery, type QueryPriority } from "./graph-server-query-scheduler";
import { withGraphServerSlot } from "./server-query-scheduler";
import { traceVirtuosoDispatch } from "./proxy-query-events";
import { withUpstreamTransport } from "./upstream-error";
import { checkGraphServerDestination } from "./graph-server-target";
import { fetchVirtuosoRead } from "./virtuoso-read-transport";
import { buildGraphServerRequestUrl } from "./personal-sparql";

export type GraphServerSparqlRequest = {
  endpoint: string;
  query: string;
  accept?: string;
  timeoutMs?: number;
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
  const url = await buildGraphServerRequestUrl(input.endpoint, timeoutMs);
  const priority = input.priority ??
    (input.request?.headers.get("x-maestro-query-priority") === "restored-view" ? "restored-view" :
      /\\bCOUNT\\s*\\(|\\bGROUP BY\\b/i.test(input.query) ? "count" : "interactive");
  const contentType = input.contentType ??
    (input.writing ? "application/sparql-update" :
      input.rawQuery ? "application/sparql-query" : "application/x-www-form-urlencoded; charset=UTF-8");
  const accept = input.accept ?? (input.writing ? "text/plain, application/json;q=0.9" : DEFAULT_ACCEPT);
  const body = input.writing || input.rawQuery
    ? input.query
    : new URLSearchParams({ query: input.query }).toString();
  const headers = new Headers({
    "Content-Type": contentType,
    Accept: accept,
    "User-Agent": "Maestro (https://github.com/solidstatefox/maestro)",
  });
  if (input.authorization) headers.set("Authorization", input.authorization);

  const deadline = input.localTimeout && timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
  const signal = input.signal && deadline ? AbortSignal.any([input.signal, deadline]) : input.signal ?? deadline;
  signal?.throwIfAborted();
  await checkGraphServerDestination(url.toString());

  const coalesce = input.coalesce !== false && !input.signal && !input.authorization && !input.writing;
  const pendingKey = createHash("sha256").update([
    currentProxyClient(), url.toString(), contentType, accept, String(timeoutMs), body,
  ].join("\\0")).digest("hex");
  const pending = coalesce ? inFlight.get(pendingKey) : undefined;
  if (pending) return pending;

  const requestPromise = withGraphServerSlot(
    url.toString(), priority, signal,
    () => traceVirtuosoDispatch(() => withUpstreamTransport(async () => {
      const init: RequestInit = {
        method: "POST", headers, body, cache: "no-store", redirect: "manual",
        ...(signal ? { signal } : {}),
      };
      const response = input.writing
        ? await fetch(url, init)
        : await fetchVirtuosoRead(url.toString(), init);
      const responseText = input.maxResponseBytes === undefined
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
