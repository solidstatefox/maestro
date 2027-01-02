/** Browser record of graph servers with certificate problems, and the user's decision.
 * Persisted in IndexedDB; dropped as soon as the certificate verifies again. */
import { maestroStorageGetPersistent, maestroStorageSetPersistent } from "@/lib/maestro-storage";

export type TlsRecord = { code: string; accepted: boolean };
type State = Readonly<Record<string, TlsRecord>>;
const KEY = "maestro.graph-server-tls.v1";
const EMPTY: State = {};
let state: State = EMPTY;
let loading: Promise<void> | undefined;
const listeners = new Set<() => void>();

// Host-name mismatches are left out on purpose: they cannot be excepted.
export const isTlsCertificateError = (error: string) =>
  /\b(?:CERT_[A-Z_]+|[A-Z_]*SELF_SIGNED[A-Z_]*|UNABLE_TO_(?:VERIFY|GET)_[A-Z_]+)\b/.test(error);
const ALLOW_EVENT = "maestro:tls-allow-request";
/** Raised only by the "Allow anyway..." control on an error popover. */
export function requestTlsException(error: string) { window.dispatchEvent(new CustomEvent(ALLOW_EVENT, { detail: error })); }
export function onTlsExceptionRequest(handle: (error: string) => void) {
  const listener = (event: Event) => handle(String((event as CustomEvent).detail ?? ""));
  window.addEventListener(ALLOW_EVENT, listener);
  return () => window.removeEventListener(ALLOW_EVENT, listener);
}

export function tlsOrigin(value: string): string | null {
  try { const url = new URL(value.slice(value.lastIndexOf("@") + 1)); return url.protocol === "https:" ? url.origin : null; }
  catch { return null; }
}
export const subscribeTlsState = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const tlsStateSnapshot = () => state;
export const emptyTlsState = () => EMPTY;

function apply(next: State, persist: boolean) {
  state = next;
  // The proxy reads approvals from this same-site session cookie.
  const approved = Object.keys(next).filter(origin => next[origin].accepted).join(" ");
  document.cookie = "maestro_tls_exceptions=" + encodeURIComponent(approved) + "; Path=/; SameSite=Strict" +
    (location.protocol === "https:" ? "; Secure" : "") + (approved ? "" : "; Max-Age=0");
  if (persist) void maestroStorageSetPersistent(KEY, JSON.stringify(next), true);
  listeners.forEach(listener => listener());
}

export function loadTlsState(): Promise<void> {
  return loading ??= (async () => {
    try { apply(JSON.parse(await maestroStorageGetPersistent(KEY, true) ?? "{}"), false); } catch { apply(EMPTY, false); }
  })();
}

export async function checkTls(endpoint: string): Promise<void> {
  const origin = tlsOrigin(endpoint);
  if (!origin) return;
  await loadTlsState();
  try {
    const response = await fetch("/proxy/api/tls-status?endpoint=" + encodeURIComponent(origin), { cache: "no-store" });
    if (!response.ok) return;
    const result = await response.json() as { status: string; code: string };
    if (result.status === "invalid") apply({ ...state, [origin]: { code: result.code, accepted: !!state[origin]?.accepted } }, true);
    else if (result.status === "valid" && state[origin]) {
      const next = { ...state }; delete next[origin]; apply(next, true);
    }
  } catch { /* Unreachable says nothing about the certificate: keep what is known. */ }
}

export function acceptTlsRisk(origin: string) {
  if (state[origin]) apply({ ...state, [origin]: { ...state[origin], accepted: true } }, true);
}
export function revokeTlsRisk(origin: string) {
  if (state[origin]) apply({ ...state, [origin]: { ...state[origin], accepted: false } }, true);
}
