/** A protected Digest endpoint is a transport address, not a separate registered server. */
export const PERSONAL_SPARQL_HEALTH_EVENT = "maestro:personal-sparql-health";
export function signalPersonalHealth(endpointUrl: string, status: number): void {
  if (typeof window === "undefined" || !/^https?:\/\//i.test(endpointUrl)) return;
  // The caller excludes status-history requests to avoid feedback loops.
  if (!Number.isInteger(status) || status<100 || status>599) return;
  window.dispatchEvent(new CustomEvent(PERSONAL_SPARQL_HEALTH_EVENT, { detail: { endpointUrl, status, at: Date.now() } }));
}
