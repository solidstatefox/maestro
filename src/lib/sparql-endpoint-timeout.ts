/** Serialize the HTTP timeout parameter in the syntax expected by a SPARQL endpoint.
 * WDQS v2 requires an explicit duration unit; legacy WDQS and other endpoints
 * retain Maestro's existing millisecond integer convention.
 */
export function sparqlEndpointTimeoutValue(endpoint: string, timeoutMs: number): string {
  let hostname = "";
  try { hostname = new URL(endpoint).hostname.toLowerCase(); } catch { return String(timeoutMs); }
  if (hostname === "query-next.wikidata.org" || hostname === "query-scholarly-next.wikidata.org")
    return `${timeoutMs}ms`;
  return String(timeoutMs);
}
