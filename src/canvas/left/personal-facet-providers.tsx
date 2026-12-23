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
import type { ProviderPopulationEvidence } from "@/lib/maestro-provider-xslt";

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
    populations?: Array<{property:string;nodeId?:string;addr?:string;queryXml?:string;evidence:ProviderPopulationEvidence}>;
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
  validationByProperty: Readonly<Record<string,{status:"validating"|"passed"|"violation"|"indeterminate";message:string}>>;
} {
  const propertiesKey = [...new Set(properties)].sort().join("\n");
  const discoveryProperties = facetProviderDiscoveryProperties(
    propertiesKey ? propertiesKey.split("\n") : [],
    queryXml,
  );
  const enabled = options.enabled !== false && Boolean(options.sessionKey ?? "local");
  const populations = options.populations ?? [];
  const evidenceKey = JSON.stringify(populations.map(item => [item.property,item.nodeId ?? "",item.addr ?? "",item.queryXml ?? "",item.evidence.scope,item.evidence.complete,item.evidence.items]));
  const applicabilityKey = useMemo(
    () => enabled && discoveryProperties.length
      ? JSON.stringify([
          options.sessionKey ?? "",
          options.approvalRevision ?? 0,
          discoveryProperties,
          facetProviderApplicabilityKey(queryXml, discoveryProperties),
          evidenceKey,
        ])
      : "",
    [enabled, propertiesKey, queryXml, options.sessionKey, options.approvalRevision, evidenceKey],
  );
  const requestKey = enabled && applicabilityKey
    ? JSON.stringify([applicabilityKey, queryXml, options.refreshRevision ?? 0])
    : "";
  const [validation, setValidation] = useState<{key:string;byProperty:Record<string,{status:"validating"|"passed"|"violation"|"indeterminate";message:string}>}>({key:"",byProperty:{}});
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
      setValidation({key:"",byProperty:{}});
      return;
    }
    const controller = new AbortController();
    const close = watch(controller.signal);
    setValidation({key:requestKey,byProperty:Object.fromEntries(discoveryProperties.map(property=>[property,{status:"validating" as const,message:""}]))});
    registry.send({ type: "DISCOVERY_STARTED", requestKey, applicabilityKey, evidenceKey });
    const reportQuery = (query: FacetDiscoveryQuery) => {
      if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_QUERY", requestKey, query });
    };
    void discoverClientFacetProviders(
      { properties: discoveryProperties, queryXml: provenance.current, namespaceQueryXml: queryXml, populations },
      controller.signal,
      matches => {
        if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_PROVIDERS_RESOLVED", requestKey, providers: matches });
      },
      error => {
        if (!controller.signal.aborted) {
          registry.send({ type: "DISCOVERY_DIAGNOSTIC", requestKey, error });
          setValidation(current => ({
            key: requestKey,
            byProperty: Object.fromEntries(Object.entries(current.key === requestKey ? current.byProperty : {})
              .map(([property,value]) => [property,value.status === "violation" ? value
                : {status:"indeterminate" as const,message:`Provider discovery did not complete: ${error}`} ])),
          }));
        }
      },
      reportQuery,
      result => {
        if (!controller.signal.aborted) {
          setValidation(current => ({
            key: requestKey,
            byProperty: { ...(current.key === requestKey ? current.byProperty : {}),
              [result.property]: { status: result.status, message: result.message } },
          }));
          reportQuery({
            type: "facet-validation", property: result.property,
            label: "SHACL Core validation report",
            query: "# Client-side SHACL Core validation report for the executed RDF population.",
            addr: result.addr, result: result.message,
          });
        }
      },
    ).then(matches => {
      if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_RESOLVED", requestKey, matches, evidenceKey });
    }).catch(error => {
      if (!controller.signal.aborted) {
        setValidation(current => current.key === requestKey
          ? {key:requestKey,byProperty:Object.fromEntries(Object.entries(current.byProperty).map(([property,value]) =>
              [property,value.status==="violation" ? value : {...value,status:"indeterminate" as const,message:error instanceof Error ? error.message : "Provider discovery did not complete."}]))}
          : current);
        registry.send({
          type: "DISCOVERY_FAILED",
          requestKey,
          error: error instanceof Error ? error.message : "Facet provider discovery failed",
        });
      }
    });
    return () => { controller.abort(); close(); };
  }, [registry, requestKey, applicabilityKey, propertiesKey, queryXml, options.provenanceQueryXml, watch, evidenceKey]);

  const selected = selectProviderMatches(snapshot, requestKey, applicabilityKey, evidenceKey);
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
    validationByProperty: validation.key === requestKey ? validation.byProperty : {},
  };
}
