"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createGraphServerHealthController } from "@/lib/app-lifecycle/graph-server-health-actor";
import { graphServerUrlMatches } from "@/lib/graph-server-health";
import { createGraphServerSelectionController } from "@/lib/app-lifecycle/graph-server-selection-actor";
import { initializeMaestroStorage } from "@/lib/maestro-storage";
import { collectSharedGraphServer, flattenGraphServerDirectory, readGraphServerDirectory, validGraphServerUrl } from "@/lib/graph-server-directory";
import type { EndpointOption, EndpointStatus } from "@/canvas/top/appbar";
import type { GraphServerMetadata, GraphServerSoftware } from "@/lib/server-metadata";

const MAESTRO_SPARQL_QUERY = "gttp://ggg.maestro.ecosys/ns/maestro#sparqlQuery";

function withDefaultHydraParameters(
  current: EndpointOption["urlParameters"],
  fallback: EndpointOption["urlParameters"],
  targetUrl: string,
): EndpointOption["urlParameters"] {
  if (!fallback) return current;
  if (!current) {
    const base = fallback.template.split("{?")[0];
    return { ...fallback, template: fallback.template.replace(base, targetUrl) };
  }
  const existingVariables = new Set(current.mappings.map(mapping => mapping.variable));
  const existingProperties = new Set(current.mappings.map(mapping => mapping.property));
  const missing = fallback.mappings.filter(mapping =>
    !existingVariables.has(mapping.variable) && !existingProperties.has(mapping.property));
  if (!missing.length) return current;
  const base = current.template.split("{?")[0];
  const variables = current.template.match(/\{\?([^}]+)\}/)?.[1]?.split(",") ?? [];
  for (const mapping of missing) if (!variables.includes(mapping.variable)) variables.push(mapping.variable);
  return {
    ...current,
    template: `${base}{?${variables.join(",")}}`,
    mappings: [...current.mappings, ...missing],
  };
}

/** State owned by the graph-servers subsystem. Query-tree mutations still use the authoritative FCT store. */
export function useGraphServersState() {
  const [endpointReloadRevision, setEndpointReloadRevision] = useState(0);
  const [queryRefreshRevision, setQueryRefreshRevision] = useState(0);
  // Courtesy entries and user-owned Shared entries are separate. A courtesy
  // digest refresh can never delete or overwrite a Shared server.
  const [courtesyEndpoints, setFctEndpoints] = useState<EndpointOption[]>([]);
  const [managedEndpoints, setManagedEndpoints] = useState<EndpointOption[]>([]);
  const [sharedEndpoints, setSharedEndpoints] = useState<EndpointOption[]>([]);
  const graphServerMetadataByUrlRef = useRef(new Map<string, GraphServerMetadata>());
  const graphServerSoftwareByUrlRef = useRef(new Map<string, GraphServerSoftware>());
  const graphServerMetadataStatusByUrlRef = useRef(new Map<string, {status: NonNullable<EndpointOption["metadataStatus"]>; error?: string}>());
  const [graphServerMetadataRevision, setGraphServerMetadataRevision] = useState(0);
  const [graphServerDirectoryHydrated, setGraphServerDirectoryHydrated] = useState(false);
  const fctEndpoints = useMemo(() => {
    const seen = new Set<string>();
    const defaultProfile = courtesyEndpoints.find(entry =>
      entry.urlParameters?.mappings.length === 2 &&
      entry.urlParameters?.mappings.some(mapping => mapping.property === MAESTRO_SPARQL_QUERY) &&
      entry.editorUrlParameters?.mappings.length === 1 &&
      entry.editorUrlParameters?.mappings.some(mapping => mapping.variable === "qtxt" && mapping.property === MAESTRO_SPARQL_QUERY));
    return [...managedEndpoints, ...courtesyEndpoints, ...sharedEndpoints].map(rawEntry => {
      const editorUrl = rawEntry.editorUrl ?? rawEntry.url;
      const entry: EndpointOption = {
        ...rawEntry,
        editorUrl,
        ...(defaultProfile ? {
          urlParameters: withDefaultHydraParameters(rawEntry.urlParameters, defaultProfile.urlParameters, rawEntry.url),
          editorUrlParameters: withDefaultHydraParameters(rawEntry.editorUrlParameters, defaultProfile.editorUrlParameters, editorUrl),
        } : {}),
      };
      const metadata = [...graphServerMetadataByUrlRef.current.entries()].find(([url]) =>
        graphServerUrlMatches(entry.url, url, entry.schemeInferred))?.[1];
      const software = [...graphServerSoftwareByUrlRef.current.entries()].find(([url]) =>
        graphServerUrlMatches(entry.url, url, entry.schemeInferred))?.[1];
      const metadataStatus = [...graphServerMetadataStatusByUrlRef.current.entries()].find(([url]) =>
        graphServerUrlMatches(entry.url, url, entry.schemeInferred))?.[1];
      return {
        ...entry,
        ...(software ? { software } : {}),
        ...(metadata ? { metadata } : {}),
        ...(metadataStatus ? { metadataStatus: metadataStatus.status, ...(metadataStatus.error ? {metadataError: metadataStatus.error} : {}) } : {}),
      };
    }).filter((entry) => {
      if (seen.has(entry.url)) return false;
      seen.add(entry.url); return true;
    });
  }, [sharedEndpoints, courtesyEndpoints, managedEndpoints, graphServerMetadataRevision]);
  useEffect(() => {
    let live = true;
    void initializeMaestroStorage().then(() => {
      if (live) setSharedEndpoints(readGraphServerDirectory().groups.Shared);
    }).catch(() => {
      // The menu still becomes interactive when persistent storage is blocked.
    }).finally(() => {
      // Directory hydration (including a failed IndexedDB read) is separate
      // from an FCT query having a selected execution address.
      if (live) setGraphServerDirectoryHydrated(true);
    });
    return () => { live = false; };
  }, []);
  const [selectionController] = useState(createGraphServerSelectionController);
  const selection = useSyncExternalStore(selectionController.subscribe, selectionController.getSnapshot, selectionController.getSnapshot);
  const selectedEndpointId = selection.selectedId;
  useLayoutEffect(() => { selectionController.start(); return () => selectionController.stop(); }, [selectionController]);
  useLayoutEffect(() => { selectionController.updateRegistry(fctEndpoints); }, [selectionController, fctEndpoints]);
  const observeAndCollectGraphServerQuery = useCallback((url: string) => {
    selectionController.observeQuery(url);
    const normalized = validGraphServerUrl(url);
    if (!normalized) return;
    const shared: EndpointOption = { id: `shared:${encodeURIComponent(normalized)}`,
      url: normalized, label: normalized, group: "Shared" };
    setSharedEndpoints((current) => current.some((entry) => entry.url === normalized) ? current : [...current, shared]);
    void initializeMaestroStorage().then(() => {
      const directory = collectSharedGraphServer(normalized);
      setSharedEndpoints(directory.groups.Shared);
    });
  }, [selectionController]);
  const observeGraphServerQuery = observeAndCollectGraphServerQuery;
  /** Publish a terminal or in-progress metadata lifecycle independently of query queue activity. */
  const updateEndpointMetadataStatus = useCallback((url: string, status: NonNullable<EndpointOption["metadataStatus"]>, error = "") => {
    graphServerMetadataStatusByUrlRef.current.set(url, {status, ...(error ? {error} : {})});
    setGraphServerMetadataRevision(value => value + 1);
  }, []);
  /** Publish the software/version probe immediately, before potentially lengthy BIF enumeration. */
  const updateEndpointSoftware = useCallback((url: string, software: GraphServerSoftware) => {
    graphServerMetadataStatusByUrlRef.current.set(url, {status:"loading"});
    // Keep first-touch identity even if the endpoint's Shared directory row
    // has not been registered yet. URL hydration and directory hydration race
    // independently; the later row must inherit this already-resolved result.
    graphServerSoftwareByUrlRef.current.set(url, software);
    setGraphServerMetadataRevision(value => value + 1);
    const update = (rows: EndpointOption[]) => rows.map(row =>
      row.url === url || graphServerUrlMatches(row.url, url, row.schemeInferred) ? { ...row, software } : row);
    setManagedEndpoints(update);
    setFctEndpoints(update);
    setSharedEndpoints(update);
  }, []);
  /** Attach first-touch metadata to the existing endpoint objects; endpoint URL remains identity. */
  const updateEndpointMetadata = useCallback((url: string, metadata: GraphServerMetadata) => {
    graphServerMetadataByUrlRef.current.set(url, metadata);
    graphServerSoftwareByUrlRef.current.set(url, metadata.software);
    graphServerMetadataStatusByUrlRef.current.set(url, {status:"ready"});
    setGraphServerMetadataRevision(value => value + 1);
    const update = (rows: EndpointOption[]) => rows.map(row =>
      row.url === url || graphServerUrlMatches(row.url, url, row.schemeInferred) ? { ...row, software: metadata.software, metadata } : row);
    setManagedEndpoints(update);
    setFctEndpoints(update);
    setSharedEndpoints(update);
  }, []);

  // No direct menu-preference setter: the controller observes the committed
  // FCT execution address. A saved preference is read by query initialization,
  // never installed as a parallel menu-selected source of truth.
  // The health actor, not an independent React reducer, owns statuses.
  const [healthController] = useState(createGraphServerHealthController);
  const endpointStatuses = useSyncExternalStore(healthController.subscribe, healthController.getSnapshot, healthController.getSnapshot);
  useLayoutEffect(() => { healthController.start(); return () => healthController.stop(); }, [healthController]);
  const setEndpointStatuses = useCallback((next: Record<string, EndpointStatus> | ((current: Record<string, EndpointStatus>) => Record<string, EndpointStatus>)) =>
    healthController.replace(next), [healthController]);
  const reportGraphHealthFailure = useCallback((id: string, endpointUrl: string, diagnostic: string, at = Date.now()) =>
    healthController.send({ type: "TRANSPORT_FAILED", id, endpointUrl, diagnostic, at }), [healthController]);
  const reportGraphQuery = useCallback((id:string,endpointUrl:string,operation:string,sequence:number,scope:number,status:number|null,timeout?:boolean,diagnostic?:string,cooldownUntil?:number,cooldownOriginStatus?:number)=>healthController.send({type:"QUERY_REPORTED",id,endpointUrl,operation,sequence,scope,status,timeout,diagnostic,cooldownUntil,cooldownOriginStatus}),[healthController]);
  const reportGraphHealthProbe = useCallback((status: EndpointStatus, startedAt: number) =>
    healthController.reportProbe(status, startedAt), [healthController]);
  const isCheckingEndpoints=useSyncExternalStore(healthController.subscribe,healthController.getChecking,healthController.getChecking);
  const checkingEndpointIds=useSyncExternalStore(healthController.subscribe,healthController.getCheckingIds,healthController.getCheckingIds);
  const setIsCheckingEndpoints=useCallback((value:boolean)=>healthController.setChecking(value),[healthController]);
  const setCheckingEndpointIds=useCallback((value:Record<string,boolean>|((current:Record<string,boolean>)=>Record<string,boolean>))=>healthController.setCheckingIds(value),[healthController]);
  const [endpointChecksCompleted, setEndpointChecksCompleted] = useState(0);
  const [endpointChecksTotal, setEndpointChecksTotal] = useState(0);
  const [endpointMenuError, setEndpointMenuError] = useState("");
  const [endpointHealthToast, setEndpointHealthToast] = useState<{ endpointId: string; message: string } | null>(null);
  const [isRefreshingFailedEndpoint, setIsRefreshingFailedEndpoint] = useState(false);

  return {
    managedEndpoints, setManagedEndpoints,
    endpointReloadRevision,
    setEndpointReloadRevision,
    queryRefreshRevision,
    setQueryRefreshRevision,
    fctEndpoints,
    graphServerDirectoryHydrated,
    setFctEndpoints,
    selectedEndpointId,
    observeGraphServerQuery,
    updateEndpointMetadata,
    updateEndpointMetadataStatus,
    updateEndpointSoftware,
    endpointStatuses,
    subscribeEndpointStatuses: healthController.subscribe,
    subscribeEndpointCooldownExpiry: healthController.subscribeCooldownExpiry,
    getEndpointStatuses: healthController.getSnapshot,
    setEndpointStatuses,
    reportGraphHealthFailure,
    reportGraphQuery,
    reportGraphHealthProbe,
    isCheckingEndpoints,
    setIsCheckingEndpoints,
    checkingEndpointIds,
    setCheckingEndpointIds,
    endpointChecksCompleted,
    setEndpointChecksCompleted,
    endpointChecksTotal,
    setEndpointChecksTotal,
    endpointMenuError,
    setEndpointMenuError,
    endpointHealthToast,
    setEndpointHealthToast,
    isRefreshingFailedEndpoint,
    setIsRefreshingFailedEndpoint,
  };
}
