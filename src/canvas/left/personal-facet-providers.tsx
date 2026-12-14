"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useFacetProviderQueue } from "@/canvas/diagnostics/facet-provider-progress";
import { discoverClientFacetProviders, facetProviderDiscoveryProperties } from "@/lib/client-facet-providers";
import {
  createMaestroProviderDiscoveryController,
  facetProviderApplicabilityKey,
  selectProviderMatches,
  type TagProviderMatch,
  type FacetDiscoveryQuery,
} from "@/lib/app-lifecycle/providers";
import type { FacetProviderActivity } from "@/lib/app-lifecycle/facet-provider-progress";

/** Generic SHACL/approval-backed discovery for Personal facet widgets. */
export function usePersonalFacetProviders(
  properties: string[],
  queryXml = "",
  options: {
    enabled?: boolean;
    approvalRevision?: number;
    refreshRevision?: number;
    sessionKey?: string;
    provenanceQueryXml?: string;
  } = {},
): {
  providers: Map<string, TagProviderMatch[]>;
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
  const applicabilityKey = useMemo(
    () => enabled && discoveryProperties.length
      ? JSON.stringify([
          options.sessionKey ?? "",
          options.approvalRevision ?? 0,
          discoveryProperties,
          facetProviderApplicabilityKey(queryXml, discoveryProperties),
        ])
      : "",
    [enabled, propertiesKey, queryXml, options.sessionKey, options.approvalRevision],
  );
  const requestKey = enabled && applicabilityKey
    ? JSON.stringify([applicabilityKey, queryXml, options.refreshRevision ?? 0])
    : "";
  const [registry] = useState(createMaestroProviderDiscoveryController);
  const snapshot = useSyncExternalStore(registry.subscribe, registry.getSnapshot, registry.getSnapshot);
  const { attempt, queued, watch } = useFacetProviderQueue(requestKey);
  const provenance = useRef(options.provenanceQueryXml ?? queryXml);
  useEffect(() => { provenance.current = options.provenanceQueryXml ?? queryXml; }, [options.provenanceQueryXml, queryXml]);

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
    registry.send({ type: "DISCOVERY_STARTED", requestKey, applicabilityKey, evidenceKey: "{}" });
    const reportQuery = (query: FacetDiscoveryQuery) => {
      if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_QUERY", requestKey, query });
    };
    void discoverClientFacetProviders(
      { properties: discoveryProperties, queryXml: provenance.current, namespaceQueryXml: queryXml },
      controller.signal,
      matches => {
        if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_TAGS_RESOLVED", requestKey, tags: matches.tags });
      },
      undefined,
      undefined,
      undefined,
      error => {
        if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_DIAGNOSTIC", requestKey, error });
      },
      reportQuery,
    ).then(matches => {
      if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_RESOLVED", requestKey, matches, evidenceKey: "{}" });
    }).catch(error => {
      if (!controller.signal.aborted) registry.send({
        type: "DISCOVERY_FAILED",
        requestKey,
        error: error instanceof Error ? error.message : "Facet provider discovery failed",
      });
    });
    return () => { controller.abort(); close(); };
  }, [registry, requestKey, applicabilityKey, propertiesKey, queryXml, options.provenanceQueryXml, watch]);

  const selected = selectProviderMatches(snapshot, requestKey, applicabilityKey, "{}");
  const providers = useMemo(() => {
    const grouped = new Map<string, TagProviderMatch[]>();
    for (const provider of selected.tags) {
      const current = grouped.get(provider.property) ?? [];
      current.push(provider);
      grouped.set(provider.property, current);
    }
    return grouped;
  }, [selected.tags]);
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
