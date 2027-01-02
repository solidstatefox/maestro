/** Per-request, per-origin TLS certificate exceptions that the browser user approved.
 * Certificate validity and trust chain are not enforced for those origins only; the
 * certificate must still name the host. Nothing here changes process-wide TLS settings. */
import { AsyncLocalStorage } from "node:async_hooks";
import * as tls from "node:tls";
import { buildConnector } from "undici";

export const TLS_EXCEPTION_COOKIE = "maestro_tls_exceptions";
const context = new AsyncLocalStorage<ReadonlySet<string>>();

export function originOf(value: string): string | null {
  try { const url = new URL(value); return url.protocol === "https:" ? url.origin : null; } catch { return null; }
}

export function withTlsExceptions<T>(request: Request, execute: () => T): T {
  const raw = request.headers.get("cookie")?.match(/(?:^|;\s*)maestro_tls_exceptions=([^;]*)/)?.[1] ?? "";
  let listed: string[] = [];
  try { listed = decodeURIComponent(raw).split(" "); } catch { /* A malformed cookie grants nothing. */ }
  const origins = listed.slice(0, 20).map(originOf).filter((item): item is string => !!item);
  return context.run(new Set(origins), execute);
}

export function hasTlsException(url: string): boolean {
  const origin = originOf(url.slice(url.lastIndexOf("@") + 1));
  return !!origin && !!context.getStore()?.has(origin);
}

/** Connector for excepted origins only: skips validity/chain checks, keeps the host name check. */
export function tlsExceptionConnector(): ReturnType<typeof buildConnector> {
  // No session reuse: a resumed session has no peer certificate to check.
  const connect = buildConnector({ rejectUnauthorized: false, maxCachedSessions: 0 });
  return (options, callback) => connect(options, (error, socket) => {
    if (error || !socket) return callback(error ?? new Error("TLS connection failed"), null);
    const certificate = (socket as tls.TLSSocket).getPeerCertificate?.();
    const host = options.hostname.replace(/^\[|\]$/g, "");
    const mismatch = certificate ? tls.checkServerIdentity(host, certificate) : new Error("No server certificate");
    if (mismatch) { socket.destroy(); return callback(mismatch, null); }
    callback(null, socket);
  });
}
