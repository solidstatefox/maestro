"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFacetProviderQueue } from "@/canvas/diagnostics/facet-provider-progress";
import { discoverClientFacetProviders, facetProviderDiscoveryProperties } from "@/lib/client-facet-providers";
import {
  createMaestroProviderDiscoveryController,
  facetProviderApplicabilityKey,
  selectProviderMatches,
  type FacetProviderMatch,
  type FacetDiscoveryQuery,
} from "@/lib/app-lifecycle/providers";
import type { FacetProviderActivity } from "@/lib/app-lifecycle/facet-provider-progress";

/** Shared Personal facet provider discovery using each facet's datatype metadata. */
export function usePersonalFacetProviders(
  properties: string[],
  queryXml = "",
  options: {
    enabled?: boolean;
    approvalRevision?: number;
    refreshRevision?: number;
    sessionKey?: string;
    provenanceQueryXml?: string;
    populations?: Array<{property:string;addr?:string;datatypeEvidence?:string[]}>;
  } = {},
): {
  providers: Map<string, FacetProviderMatch[]>;
  phase: string;
  error: string;
  activity: FacetProviderActivity;
  participating: ReadonlySet<string>;
  potential: ReadonlySet<string>;
  providersResolved: boolean;
  discoveryQueries: readonly FacetDiscoveryQuery[];
} {
  const propertiesKey = [...new Set(properties)].sort().join("\n");
  const discoveryProperties = facetProviderDiscoveryProperties(
    propertiesKey ? propertiesKey.split("\n") : [],
    queryXml,
  );
  const enabled = options.enabled !== false && Boolean(options.sessionKey ?? "local");
  const populations = options.populations ?? [];
  const datatypeKey = JSON.stringify(populations.map(item => [item.property,item.addr ?? "",item.datatypeEvidence ?? []]));
  const applicabilityKey = useMemo(
    () => enabled && discoveryProperties.length
      ? JSON.stringify([
          options.sessionKey ?? "",
          options.approvalRevision ?? 0,
          discoveryProperties,
          facetProviderApplicabilityKey(queryXml, discoveryProperties),
          datatypeKey,
        ])
      : "",
    [enabled, propertiesKey, queryXml, options.sessionKey, options.approvalRevision, datatypeKey],
  );
  // Selected values are intentionally absent: applicabilityKey has already
  // normalized them out for the participating facet properties.
  const requestKey = enabled && applicabilityKey
    ? JSON.stringify([applicabilityKey, options.refreshRevision ?? 0])
    : "";
  const queryXmlRef = useRef(queryXml);
  queryXmlRef.current = queryXml;
  const provenanceXmlRef = useRef(options.provenanceQueryXml ?? queryXml);
  provenanceXmlRef.current = options.provenanceQueryXml ?? queryXml;
  const [registry] = useState(createMaestroProviderDiscoveryController);
  const snapshot = useSyncExternalStore(registry.subscribe, registry.getSnapshot, registry.getSnapshot);
  const { attempt, queued, watch } = useFacetProviderQueue(requestKey);
   useEffect(() => {
    registry.start();
    return () => registry.stop();
  }, [registry]);

  useEffect(() => {
    if (!requestKey) {
      registry.send({ type: "DISCOVERY_INACTIVE" });
      return;
    }
    const controller = new AbortController();
    const close = watch(controller.signal);
    registry.send({ type: "DISCOVERY_STARTED", requestKey, applicabilityKey, datatypeKey });
    const reportQuery = (query: FacetDiscoveryQuery) => {
      if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_QUERY", requestKey, query });
    };
    void discoverClientFacetProviders(
      { properties: discoveryProperties, queryXml: provenanceXmlRef.current, namespaceQueryXml: queryXmlRef.current, populations },
      controller.signal,
      matches => {
        if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_PROVIDERS_RESOLVED", requestKey, providers: matches });
      },
      error => {
        if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_DIAGNOSTIC", requestKey, error });
      },
      reportQuery,
    ).then(matches => {
      if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_RESOLVED", requestKey, matches, datatypeKey });
    }).catch(error => {
      if (!controller.signal.aborted) {
        registry.send({
          type: "DISCOVERY_FAILED",
          requestKey,
          error: error instanceof Error ? error.message : "Facet provider discovery failed",
        });
      }
    });
    return () => { controller.abort(); close(); };
  }, [registry, requestKey, applicabilityKey, propertiesKey, watch, datatypeKey]);

  const selected = selectProviderMatches(snapshot, requestKey, applicabilityKey, datatypeKey);
  const providers = useMemo(() => {
    const grouped = new Map<string, FacetProviderMatch[]>();
    for (const provider of selected.providers) {
      const current = grouped.get(provider.property) ?? [];
      current.push(provider);
      grouped.set(provider.property, current);
    }
    return grouped;
  }, [selected.providers]);
  const participating = useMemo(() => new Set(discoveryProperties), [propertiesKey, queryXml]);
  return {
    providers,
    phase: selected.phase,
    error: selected.error,
    activity: { attempt, queued, discovering: selected.phase === "discovering" },
    participating,
    potential: new Set(snapshot.context.requestKey === requestKey ? snapshot.context.positiveProperties : []),
    providersResolved: snapshot.context.requestKey === requestKey && snapshot.context.providersResolved,
    discoveryQueries: requestKey && snapshot.context.requestKey === requestKey ? snapshot.context.discoveryQueries : [],
  };
}
