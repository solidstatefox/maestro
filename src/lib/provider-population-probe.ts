"use client";

import { compileProviderXsltQuery } from "@/lib/provider-xslt-query";
import { splitCompiledSelect } from "@/lib/provider-fct-context";
import { snapshotFctQueryXml, fctQueryExecutionAddress } from "@/lib/fct-query-clone";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { isBoundedReadOnlySparql } from "@/lib/sparql-read-guard";
import { browserLog } from "@/lib/maestro-client-logging";
import { canonicalQueryIdentityXml } from "@/lib/query-identity";
import { personalContext } from "@/lib/client-personal-sparql";
import { personalShaclCacheScope } from "@/lib/shacl-prepared-cache";

/** A shape-authored runtime must have at least one matching focus resource.
 * The same provider query stylesheet supplies the WHERE constraints as its
 * actual renderer. Discard ordering, paging and grouping presentation; do
 * not move the live view or change its graph. The bounded existence SELECT
 * uses the generic read-only SPARQL transport; this is not a Results-pane
 * query and must not be subjected to the Results-only ?c1 request contract.
 * No coordinates or provider identifiers are hardcoded in the host. */
async function probeProviderPopulationUncached(
  queryXml: string, shapeUri: string, stylesheet: string, providerUri: string, signal?: AbortSignal, operationClockId?: string,
): Promise<boolean> {
  try {
    signal?.throwIfAborted();
    const snapshot = snapshotFctQueryXml(queryXml, "data");
    const addr = fctQueryExecutionAddress(snapshot);
    if (!addr) return false;
    const compiled = await compileProviderXsltQuery(snapshot, shapeUri, stylesheet, signal);
    const { prefix, where } = splitCompiledSelect(compiled.sparql);
    // The provider's selection is expressed in WHERE (the query-template
    // contract); the projection, DISTINCT ordering and pagination are not
    // needed to prove that at least one such resource exists.
    const sparql = `${prefix}SELECT (1 AS ?c1) WHERE {\n${where}\n} LIMIT 1`;
    if (!isBoundedReadOnlySparql(sparql, 100000)) return false;
    const response = await maestroQueryFetch("/proxy/api/sparql", {
      method: "POST", cache: "no-store", signal,
      headers: {"x-maestro-view-tab": "view", "x-maestro-view-ribbon": `perspectives:${providerUri}`,  "Content-Type": "application/json", ...(operationClockId ? {"X-Maestro-Operation-Clock":operationClockId} : {}), ...proxyDebugHeaders("view-discover", `PerspectiveEligibility:${providerUri}`),
        "X-Maestro-Query-Timeout-Ms": String(Math.min(5000, Math.max(1000, compiled.timeoutMs || 5000))) },
      body: JSON.stringify({ addr, query: sparql }),
    });
    signal?.throwIfAborted();
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 2000);
      throw new Error(`Perspective eligibility HTTP ${response.status}: ${detail || response.statusText}`);
    }
    const result = await response.json() as { results?: { bindings?: Array<{ c1?: { value?: string } }> }; incomplete?: boolean };
    signal?.throwIfAborted();
    // A returned witness proves existence even if the endpoint reports
    // Anytime; an empty incomplete result does not prove absence or permit
    // admission. Failed probes likewise cannot authorize a ribbon entry.
    return Array.isArray(result.results?.bindings) && result.results.bindings.some(row => row.c1?.value === "1");
  } catch (error) {
    if (signal?.aborted) throw error;
    browserLog.warn("perspective.eligibility.failed", { providerUri, error: error instanceof Error ? error.message : String(error) });
    return false;
  }
}


type PopulationProbeCacheEntry = { value: boolean; expiresAt: number };
const populationProbeCache = new Map<string, PopulationProbeCacheEntry>();
const POPULATION_PROBE_CACHE_LIMIT = 64;

/** Reuse a completed provider applicability probe only for the same personal
 * graph/session, canonical FCT query, provider, shape and executable template.
 * Positive witnesses live for one minute; negative results are short-lived
 * because remote graph contents can change independently of the FCT document. */
export async function probeProviderPopulation(
  queryXml: string, shapeUri: string, stylesheet: string, providerUri: string, signal?: AbortSignal, operationClockId?: string,
): Promise<boolean> {
  signal?.throwIfAborted();
  const snapshot = snapshotFctQueryXml(queryXml, "data");
  const addr = fctQueryExecutionAddress(snapshot);
  if (!addr) return false;
  const personal = await personalContext();
  const key = JSON.stringify([
    personalShaclCacheScope(personal), personal.addr, addr,
    canonicalQueryIdentityXml(queryXml), providerUri, shapeUri, stylesheet,
  ]);
  const now = Date.now();
  const cached = populationProbeCache.get(key);
  if (cached && cached.expiresAt > now) {
    populationProbeCache.delete(key);
    populationProbeCache.set(key, cached);
    return cached.value;
  }
  if (cached) populationProbeCache.delete(key);
  const value = await probeProviderPopulationUncached(queryXml, shapeUri, stylesheet, providerUri, signal, operationClockId);
  signal?.throwIfAborted();
  populationProbeCache.set(key, { value, expiresAt: now + (value ? 60_000 : 5_000) });
  while (populationProbeCache.size > POPULATION_PROBE_CACHE_LIMIT)
    populationProbeCache.delete(populationProbeCache.keys().next().value!);
  return value;
}

function clearPopulationProbeCache() { populationProbeCache.clear(); }
if (typeof window !== "undefined") {
  window.addEventListener("maestro:personal-session-cleared", clearPopulationProbeCache);
  window.addEventListener("maestro:auth-bootstrap-updated", clearPopulationProbeCache);
}
