/** Server-side request correlation using the shared Pino logger. */
import { proxyLog } from "./maestro-logger";

const GRAPH_METADATA_INDEXEDDB_DIAGNOSTIC = "STATE OF THE INDEXDB GRAPHMETADATA";

type ProxyCallerFallback = { source?: unknown; component?: unknown; requestId?: unknown };

export async function logProxyCaller(
  request: Request,
  route: string,
  fallback?: ProxyCallerFallback,
): Promise<void> {
  const source = request.headers.get("x-maestro-debug-source") ?? (typeof fallback?.source === "string" ? fallback.source : "");
  const component = request.headers.get("x-maestro-debug-component") ?? (typeof fallback?.component === "string" ? fallback.component : "");
  const requestId = request.headers.get("x-maestro-debug-request") ?? (typeof fallback?.requestId === "string" ? fallback.requestId : "");

  // GraphServerMetadata requests are cache diagnostics: expose the exact lookup
  // identity and metadata query immediately before the ordinary proxy.request log.
  // Do not log request bodies for any other component.
  if (component === "GraphServerMetadata" || source.endsWith(":GraphServerMetadata")) {
    const body = await request.clone().json().catch(() => null) as
      | { addr?: unknown; query?: unknown; graphServerMetadataIndexedDbValue?: unknown; graphServerMetadataIndexedDbReadError?: unknown }
      | null;
    const rawAddress = typeof body?.addr === "string" ? body.addr.trim().replace(/^@/, "") : "";
    let endpoint = rawAddress;
    try {
      const parsed = new URL(rawAddress);
      parsed.username = "";
      parsed.password = "";
      endpoint = parsed.toString();
    } catch { /* Keep the supplied address visible when it is not an absolute URL. */ }
    const storageKey = rawAddress
      ? "maestro-graph-server-metadata-v4:" + encodeURIComponent(rawAddress)
      : null;
    proxyLog("info", GRAPH_METADATA_INDEXEDDB_DIAGNOSTIC, {
      route, source, component, requestId, endpoint, indexedDbKey: storageKey,
    });
    proxyLog("info", "proxy.request.graph-server-metadata", {
      route, source, component, requestId,
      endpoint,
      indexedDbKey: storageKey,
      indexedDbValue: typeof body?.graphServerMetadataIndexedDbValue === "string"
        ? body.graphServerMetadataIndexedDbValue : body?.graphServerMetadataIndexedDbValue ?? null,
      indexedDbReadError: typeof body?.graphServerMetadataIndexedDbReadError === "string"
        ? body.graphServerMetadataIndexedDbReadError : null,
      query: typeof body?.query === "string" ? body.query : null,
    });
  }

  proxyLog("info", "proxy.request", { route, source, component, requestId, method: request.method });
}
