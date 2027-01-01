"use client";

import { HistoryTransferControls } from "@/canvas/sheet/history-transfer-controls";
import { MaestroSelect } from "@/components/ui/maestro-select";
import { MaestroDebugSettings } from "@/canvas/sheet/debug-settings";
import { ProviderProperties } from "@/canvas/sheet/provider-properties";
import { RESULTS_BATCH_SIZE_OPTIONS, LEFT_WIDGET_LIMIT_KEYS, LEFT_WIDGET_LIMIT_OPTIONS, LEFT_WIDGET_LIMIT_LABELS, CENTER_PANEL_LIMIT_STORAGE_KEY, CENTER_GROUP_LIMIT_STORAGE_KEY, RIGHT_PANEL_DESCRIBE_LIMIT_STORAGE_KEY, RIGHT_PANEL_PAGE_LIMIT_STORAGE_KEY, RIGHT_PANEL_DESCRIBE_LIMIT_OPTIONS, RIGHT_PANEL_PAGE_LIMIT_OPTIONS } from "@/canvas/sheet/settings";

import { getLocalStorageUsageBytes, formatStorageBytes, useBrowserLifecycleDetailsSettings, useBrowserTimerSettings, useAskBeforeRunningScriptsSettings } from "@/canvas/sheet/settings";
import { DEFAULT_TENSOR_EVIDENCE_LIMIT, TENSOR_EVIDENCE_LIMIT_OPTIONS, TENSOR_EVIDENCE_LIMIT_STORAGE_KEY, readTensorEvidenceLimit } from "@/lib/tensor/evidence-limits";

import { FACET_ADD_COUNTS_STORAGE_KEY, FACET_AUTOFILL_STORAGE_KEY, AUTO_CONFIGURED_FACETS_STORAGE_KEY, FACET_EXCLUDE_STORAGE_KEY } from "@/canvas/left/configure";

import maestroLanguages from "@/data/maestro-languages.json";

import { ThemeToggle } from "@/components/theme-toggle";
import { BrowsePaneOrderControl } from "@/canvas/sheet/browse-pane-order-control";
import { type BrowserLogLevel } from "@/lib/maestro-client-logging";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

import { toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Label } from "@/components/ui/label";
import { ChevronsDownUp, ChevronsUpDown, Settings, Download, Upload } from "lucide-react";

import { MAESTRO_TIMEOUT_CATEGORIES, writeMaestroWidgetTimeouts } from "@/lib/maestro-query-timeouts";
import { clearMaestroRecordFormatCache, maestroRecordFormatCacheStats } from "@/lib/maestro-xslt";
import { readUriAutocompleteSettings, writeUriAutocompleteSettings } from "@/lib/uri-autocomplete-settings";
import { readRootHoverDelayMs, writeRootHoverDelayMs } from "@/lib/root-breadcrumb-settings";

import { initializeMaestroStorage, maestroStorageGet, maestroStorageSet } from "@/lib/maestro-storage";
import { readIteraComputeKey, writeIteraComputeKey } from "@/lib/iteracompute-credential";
import { RIBBON_DISCOVERY_OPTIONS } from "@/lib/ribbon-discovery-limits";
import { readRecordGraphDiscoveryLimits, writeRecordGraphDiscoveryLimits, RECORD_GRAPH_CANDIDATE_OPTIONS, RECORD_GRAPH_RESULT_OPTIONS } from "@/lib/record-graph-limits";

import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import { readBlankNodeRecordLimits, writeBlankNodeRecordLimits, validBlankNodeRecordLimit, type BlankNodeRecordLimits } from "@/lib/bnode/limits";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { createMaestroOperationClock, type MaestroOperationClock } from "@/lib/maestro-query-execution-clock";
import { loadGraphServerMetadata, probeGraphServerOptionalCapabilities, type GraphServerMetadata, type GraphServerIdentityResponse } from "@/lib/server-metadata";
import { getCachedGraphServerCompilerProfile, getGraphServerCompilerProfileRevision, subscribeGraphServerCompilerProfileCache } from "@/lib/graph-server-compiler-profile-cache";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { selectMaestroCapabilities } from "@/lib/app-lifecycle/access";
import { createMaestroViewDiscoveryController } from "@/lib/app-lifecycle/view-discovery";
import { graphServerUrlMatches } from "@/lib/graph-server-health";
import { ErrorDetails } from "@/components/ui/error-details";
import { ConfirmAction } from "@/components/ui/confirm-action";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// SPARQL shares enough query syntax with SQL for useful keyword/string highlighting.

const MAESTRO_ALPHABET_LANGUAGES = maestroLanguages;
const blankNodeLimitDraftFrom = (value: BlankNodeRecordLimits) => ({
  window: String(value.window), rows: String(value.rows), responseMiB: String(value.responseMiB),
});

/** Download the complete BIF registry diagnostics without expanding the Settings sheet. */
function downloadBifCatalogDiagnostics(bif: NonNullable<GraphServerMetadata["bif"]>, endpoint: string): void {
  const summary = bif.registryFunctionCount === undefined
    ? "BIF catalog could not be fully enumerated; no registry count was available."
    : `BIF catalog is partial: ${bif.functionCount} of ${bif.registryFunctionCount} registry entries are available.`;
  const lines = [
    "Maestro BIF catalog diagnostics",
    `Graph server: ${endpoint || "Unknown"}`,
    `Available functions: ${bif.functionCount}`,
    `Registry entries: ${bif.registryFunctionCount ?? "not reported"}`,
    "",
    summary,
    "Invalid or unreadable entries were excluded; discovered reasoning and Sponger capabilities remain usable.",
    "",
    "Issues:",
    ...(bif.issues ?? []).map(issue => `- ${issue.index >= 0 ? `#${issue.index}: ` : ""}${issue.name || "Registry batch"} — ${issue.reason}`),
  ];
  const blob = new Blob([lines.join("\n") + "\n"], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "maestro-bif-catalog-diagnostics.txt";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/*
const sampleResults = [
  { uri: "https://example.org/alice", title: "Alice Smith" },
  { uri: "https://example.org/bob", title: "Bob Jones" },
  { uri: "https://example.org/carol", title: "Carol White" },
  { uri: "https://example.org/company", title: "Example Organization" },
];

const sampleRecords: Record<string, { property: string; value: string }[]> = {
  "https://example.org/alice": [
    { property: "rdf:type", value: "Person" },
    { property: "foaf:name", value: "Alice Smith" },
    { property: "foaf:mbox", value: "alice@example.org" },
  ],
  "https://example.org/bob": [
    { property: "rdf:type", value: "Person" },
    { property: "foaf:name", value: "Bob Jones" },
  ],
  "https://example.org/carol": [
    { property: "rdf:type", value: "Person" },
    { property: "foaf:name", value: "Carol White" },
  ],
  "https://example.org/company": [
    { property: "rdf:type", value: "Organization" },
    { property: "foaf:name", value: "Example Organization" },
  ],
};
*/

const facets = {
  Properties: [],
  Classes: [],
  Roles: [],
  Graphs: [],
};

/** Single inter-item gap used by all left-pane facet lists, including tree branches. */
const FACET_ITEM_GAP_CLASS = "space-y-0.5";
const PROPERTY_ROLE_ITEM_GAP_CLASS = "space-y-0";
/** Row window for the Categories tree query (type="classes" tree="yes"): one row per class/parent edge. */
const CATEGORY_TREE_QUERY_LIMIT = 500;


import type { SettingsPaneWorkspace } from "@/canvas/controllers/workspace-interfaces";

/** Full Settings sheet, independent of the application header. */
export function SettingsPane({ workspace }: { workspace: SettingsPaneWorkspace }) {
  // The live FCT query address is authoritative. selectedEndpointId is a
  // navigation-menu selection and can lag a restored/imported query; never
  // let that stale ID make another endpoint's metadata appear current.
  const liveGraphServerUrl = (workspace.queryTree.attributes.addr ?? "").split("@").slice(1).join("@").trim();
  const selectedGraphServer = liveGraphServerUrl
    ? workspace.fctEndpoints.find(endpoint => endpoint.id === liveGraphServerUrl ||
        graphServerUrlMatches(endpoint.url, liveGraphServerUrl, endpoint.schemeInferred)) ?? null
    : workspace.fctEndpoints.find(endpoint => endpoint.id === workspace.selectedEndpointId) ?? null;
  const graphMetadataEndpoint = liveGraphServerUrl || selectedGraphServer?.url?.trim() || "";
  const { timersEnabled, setTimersEnabled } = useBrowserTimerSettings();
  const { lifecycleDetailsEnabled, setLifecycleDetailsEnabled } = useBrowserLifecycleDetailsSettings();
  const { askBeforeRunningScripts, setAskBeforeRunningScripts } = useAskBeforeRunningScriptsSettings();
  const [discoveredGraphMetadata, setDiscoveredGraphMetadata] = useState<GraphServerMetadata | null>(null);
  const [graphMetadataStatus, setGraphMetadataStatus] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [graphMetadataPhase, setGraphMetadataPhase] = useState("Preparing metadata discovery");
  const [graphMetadataError, setGraphMetadataError] = useState("");
  const [graphMetadataClock, setGraphMetadataClock] = useState<MaestroOperationClock | null>(null);
  const [graphMetadataRetry, setGraphMetadataRetry] = useState(0);
  const [optionalProbeBusy, setOptionalProbeBusy] = useState(false);
  const [optionalProbeError, setOptionalProbeError] = useState("");
  const [identityResponseLog, setIdentityResponseLog] = useState<GraphServerIdentityResponse[]>([]);
  const [graphMetadataActor] = useState(() => createMaestroViewDiscoveryController<GraphServerMetadata>("maestro-graph-server-metadata", "graph-server-metadata"));
  const graphMetadataSnapshot = useSyncExternalStore(graphMetadataActor.subscribe, graphMetadataActor.getSnapshot, graphMetadataActor.getSnapshot);
  useEffect(() => { graphMetadataActor.start(); return () => graphMetadataActor.stop(); }, [graphMetadataActor]);
  useEffect(() => {
    const endpoint = graphMetadataEndpoint;
    setIdentityResponseLog([]);
    if (!endpoint) { graphMetadataActor.inactive(); setDiscoveredGraphMetadata(null); setGraphMetadataStatus("idle"); setGraphMetadataError(""); setGraphMetadataClock(null); return; }
    const discoveryKey = endpoint + "#retry:" + graphMetadataRetry;
    const clock = createMaestroOperationClock();
    setDiscoveredGraphMetadata(null); setGraphMetadataStatus("loading"); setGraphMetadataPhase("Checking saved graph-server metadata"); setGraphMetadataError(""); setGraphMetadataClock(clock);
    graphMetadataActor.discover(discoveryKey, async signal => {
      const transport = (input: RequestInfo | URL, init: RequestInit) => {
        const headers = new Headers(init.headers);
        headers.set("X-Maestro-Operation-Clock", clock.id);
        headers.set("X-Maestro-Workspace-Id", workspace.queryWorkspaceId);
        return maestroQueryFetch(input, { ...init, headers });
      };
      const metadata = await loadGraphServerMetadata(endpoint, signal, transport,
        software => setGraphMetadataPhase(software.product === "Generic SPARQL Server" ? "Checking generic SPARQL server capabilities" : /qlever/i.test(software.product) ? "Identified QLever from its QLever-specific result format" : /graphdb/i.test(software.product) ? "Reading Ontotext GraphDB SYSINFO and capabilities" : `Probing ${software.product} reasoning and Sponger options`),
        progress => setGraphMetadataPhase(`Reading BIF catalog: ${progress.completedCount} of ${progress.functionCount} functions`),
        failure => setGraphMetadataPhase(`BIF catalog ${failure.phase} batch ${failure.start}–${failure.end} reported an error`),
        0, { tab: "view", ribbon: "perspectives" },
        phase => { setGraphMetadataPhase(phase); graphMetadataActor.stage(discoveryKey, phase, signal); },
        entry => setIdentityResponseLog(previous => [...previous, entry]));
      signal.throwIfAborted(); setDiscoveredGraphMetadata(metadata); setGraphMetadataStatus("ready"); setGraphMetadataPhase("Metadata discovery complete");
      return [metadata];
    });
    return () => { clock.dispose(); };
  }, [graphMetadataEndpoint, selectedGraphServer?.metadata?.metadataDigest, graphMetadataRetry, graphMetadataActor, workspace.queryWorkspaceId]);
  useEffect(() => {
    if (graphMetadataSnapshot.matches("failed") || graphMetadataSnapshot.matches("timedOut")) {
      setGraphMetadataStatus("failed"); setGraphMetadataError(graphMetadataSnapshot.context.error || "Graph-server capability discovery failed."); setGraphMetadataPhase("Metadata discovery failed");
    } else if (graphMetadataSnapshot.matches("ready") || graphMetadataSnapshot.matches("partial")) {
      setGraphMetadataStatus("ready"); setGraphMetadataError(graphMetadataSnapshot.context.error);
    }
  }, [graphMetadataSnapshot]);
  // Never display capabilities from a different endpoint during selection
  // changes or while an older metadata object is being hydrated.
  const effectiveGraphMetadata =
    (discoveredGraphMetadata?.endpoint === graphMetadataEndpoint ? discoveredGraphMetadata : null) ??
    (selectedGraphServer && selectedGraphServer.metadata?.schemaVersion === 5 && selectedGraphServer.metadata?.endpoint === graphMetadataEndpoint ? selectedGraphServer.metadata : null);
  const reasoningCapabilities = effectiveGraphMetadata?.reasoning ?? null;
  const compilerProfileRevision = useSyncExternalStore(subscribeGraphServerCompilerProfileCache,
    getGraphServerCompilerProfileRevision, getGraphServerCompilerProfileRevision);
  const [compilerProfileDelivery, setCompilerProfileDelivery] = useState<{endpointUrl:string;status:string;at:number}|null>(null);
  useEffect(() => {
    const onDelivery = (event: Event) => {
      const detail = (event as CustomEvent<{endpointUrl:string;status:string;at:number}>).detail;
      if (detail) setCompilerProfileDelivery(detail);
    };
    window.addEventListener("maestro-compiler-profile-delivery", onDelivery);
    return () => window.removeEventListener("maestro-compiler-profile-delivery", onDelivery);
  }, []);
  const compilerProfile = useMemo(() => graphMetadataEndpoint
    ? getCachedGraphServerCompilerProfile(graphMetadataEndpoint) : null,
    [graphMetadataEndpoint, compilerProfileRevision]);
  const isVirtuosoProfile = /virtuoso/i.test(effectiveGraphMetadata?.software.product ?? "");
  // An unprobed capability is unknown (amber), not unsupported (red).
  const compilerChecks: Partial<GraphServerMetadata["compilerCapabilities"]> | null = effectiveGraphMetadata ? {
    ...effectiveGraphMetadata.compilerCapabilities,
    ...Object.fromEntries((effectiveGraphMetadata.unprobedCompilerCapabilities ?? []).map(name => [name, undefined])),
  } : null;
  const compilerStatus = (ok: boolean | undefined): "green" | "red" | "amber" =>
    ok === true ? "green" : ok === false ? "red" : "amber";
  const compilerStatusClass = (status: "green" | "red" | "amber") =>
    status === "green" ? "bg-emerald-500" : status === "red" ? "bg-red-500" : "bg-amber-500";
  const compilerStatusLabel = (status: "green" | "red" | "amber") =>
    status === "green" ? "Verified" : status === "red" ? "Unavailable" : "Not checked";
  const {
    authSession,
    accessCapabilities, accessController,
    queryConcurrency,
    changeQueryConcurrency,
    bookmarkImportFileRef,
    browserLogLevel,
    browserLogging,
    changeWidgetTimeout,
    clearTutorialPreview,
    controlsSheetOpen,
    deleteBookmarks,
    deleteCurrentQueryHistory,
    exportBookmarks,
    groupBatchSize,
    historyBookmarkId,
    importBookmarks,
    isDeletingCurrentHistory,
    isDeletingHistory,
    isExportingBookmarks,
    isImportingBookmarks,
    isLoadingHistoryQuery,
    historyLoadingTarget,
    leftPanelLimit,
    leftWidgetLimits,
    setLeftWidgetLimit,
    loadHistoryQuery,
    localStorageUsageBytes,
    orderResults,
    panelLimitsOpen,
    pendingCenterBatchLimit,
    pendingGroupsBatchLimit,
    pendingLeftPanelLimit,
    pendingRecordDescriptionLimit,
    personalSparqlEndpoint,
    preferredAlphabetLanguage,
    languageOverride, addLanguageToShareUrl, removeLanguageFromShareUrl,
    prefixSource,
    prefixStatus,
    queryTree,
    queryTreeHeightDbRef,
    recordDescriptionPageSize,
    recordDescriptionQueryLimit,
    resultsBatchSize,
    ribbonDiscoveryLimits,setRibbonDiscoveryLimit,
    setAutoConfiguredFacetKeys,
    setBrowserLogLevel,
    setBrowserLogging,
    setClearCacheDialogOpen,
    setControlsSheetOpen,
    setDeleteHistoryDialogOpen,
    setFacetAutofillCandidates,
    setFacetUsageRevision,
    setIsRdfLoaderOpen,
    setLocalStorageUsageBytes,
    setOrderResults,
    setPanelLimitsOpen,
    setPendingCenterBatchLimit,
    setPendingGroupsBatchLimit,
    setPendingLeftPanelLimit,
    setPendingRecordDescriptionLimit,
    setPreferredAlphabetLanguage,
    setPrefixSource,
    setQueryAttribute,
    setRecordDescriptionPage,
    setRecordDescriptionPageSize,
    setTimeoutEditorOpen,
    setTutorialMode,
    setWidgetTimeouts,
    timeoutEditorOpen,
    tutorialMode,
    widgetTimeouts,
  } = workspace;

  const canClearNow = () => selectMaestroCapabilities(accessController.getSnapshot()).canClearCaches;
  const guardedClear = (action: () => void) => {
    if (!canClearNow()) { toast.add({ title: "Cache clearing unavailable", description: "Finish login and personal graph seeding first.", type: "warning" }); return; }
    action();
  };
  const [historyTransferBusy,setHistoryTransferBusy]=useState(false);
  const [iteraComputeKey, setIteraComputeKey] = useState("");
  const [iteraComputeKeyLoaded, setIteraComputeKeyLoaded] = useState(false);
  const [showIteraComputeKey, setShowIteraComputeKey] = useState(false);
  useEffect(() => {
    let live = true;
    void readIteraComputeKey().then((key) => {
      if (live) { setIteraComputeKey(key); setIteraComputeKeyLoaded(true); }
    }).catch(error => { if (live) { setIteraComputeKeyLoaded(true);
      toast.add({title:"Could not read IteraCompute settings",description:error instanceof Error ? error.message : String(error),type:"error"});
    } });
    return () => { live = false; };
  }, []);
  const [autocompleteSettings, setAutocompleteSettings] = useState(readUriAutocompleteSettings);
  const [rootHoverDelayMs, setRootHoverDelayMs] = useState(readRootHoverDelayMs);
  useEffect(() => {
    let live = true;
    void initializeMaestroStorage().then(() => { if (live) { setAutocompleteSettings(readUriAutocompleteSettings()); setRootHoverDelayMs(readRootHoverDelayMs()); } });
    return () => { live = false; };
  }, []);
  const updateAutocompleteSettings = (key: "limit" | "timeoutSeconds", value: number) => {
    const next = { ...autocompleteSettings, [key]: value };
    setAutocompleteSettings(next);
    writeUriAutocompleteSettings(next);
  };
  const [blankNodeLimits, setBlankNodeLimits] = useState(readBlankNodeRecordLimits);
  const [blankNodeLimitDraft, setBlankNodeLimitDraft] = useState(() => blankNodeLimitDraftFrom(readBlankNodeRecordLimits()));
  const [blankNodeLimitsReady, setBlankNodeLimitsReady] = useState(false);
  useEffect(() => {
    if (!controlsSheetOpen) return;
    let active = true;
    setBlankNodeLimitsReady(false);
    void initializeMaestroStorage().then(() => {
      if (!active) return;
      const saved = readBlankNodeRecordLimits();
      setBlankNodeLimits(saved);
      setBlankNodeLimitDraft(blankNodeLimitDraftFrom(saved));
      setBlankNodeLimitsReady(true);
    });
    return () => { active = false; };
  }, [controlsSheetOpen]);
  const parsedBlankNodeLimits: BlankNodeRecordLimits = {
    window: Number(blankNodeLimitDraft.window), rows: Number(blankNodeLimitDraft.rows), responseMiB: Number(blankNodeLimitDraft.responseMiB),
  };
  const blankNodeLimitsValid = (Object.keys(parsedBlankNodeLimits) as (keyof BlankNodeRecordLimits)[]).every(key =>
    /^\d+$/.test(blankNodeLimitDraft[key]) && validBlankNodeRecordLimit(key, parsedBlankNodeLimits[key]));
  const blankNodeLimitsDirty = (Object.keys(parsedBlankNodeLimits) as (keyof BlankNodeRecordLimits)[]).some(key => parsedBlankNodeLimits[key] !== blankNodeLimits[key]);
  const applyBlankNodeLimits = (value: BlankNodeRecordLimits) => {
    writeBlankNodeRecordLimits(value);
    setBlankNodeLimits(value);
    setBlankNodeLimitDraft(blankNodeLimitDraftFrom(value));
  };
  const [masterTimeoutEnabled, setMasterTimeoutEnabled] = useState(false);
  const [masterTimeout, setMasterTimeout] = useState(0);
  const [masterLimit, setMasterLimit] = useState("none");
  const [recordDiscoveryLimits, setRecordDiscoveryLimits] = useState(readRecordGraphDiscoveryLimits);
  const [tensorEvidenceLimit, setTensorEvidenceLimit] = useState(DEFAULT_TENSOR_EVIDENCE_LIMIT);
  const [tensorEvidenceCustomLimits, setTensorEvidenceCustomLimits] = useState<number[]>([]);
  const [tensorEvidenceOtherOpen, setTensorEvidenceOtherOpen] = useState(false);
  const [tensorEvidenceCustomDraft, setTensorEvidenceCustomDraft] = useState(String(DEFAULT_TENSOR_EVIDENCE_LIMIT));
  const [deleteBookmarksDialogOpen, setDeleteBookmarksDialogOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void initializeMaestroStorage().then(() => {
      if (active) {
        const storedLimit = readTensorEvidenceLimit(maestroStorageGet(TENSOR_EVIDENCE_LIMIT_STORAGE_KEY));
        setTensorEvidenceLimit(storedLimit);
        if (!TENSOR_EVIDENCE_LIMIT_OPTIONS.some(limit => limit === storedLimit)) setTensorEvidenceCustomLimits([storedLimit]);
      }
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void initializeMaestroStorage().then(() => {
      if (active) setRecordDiscoveryLimits(readRecordGraphDiscoveryLimits());
    });
    return () => { active = false; };
  }, []);
  function updateRecordDiscoveryLimit(key: "candidates" | "graphs", value: number) {
    const next = { ...recordDiscoveryLimits, [key]: value };
    setRecordDiscoveryLimits(next);
    writeRecordGraphDiscoveryLimits(next);
  }
  const applyMasterTimeout = (value: number) => {
    setMasterTimeout(value);
    const next = Object.fromEntries(MAESTRO_TIMEOUT_CATEGORIES.map(({ key }) => [key, value])) as typeof widgetTimeouts;
    setWidgetTimeouts(next);
    writeMaestroWidgetTimeouts(next);
    // Autocomplete participates in the same master timeout operation as all
    // other query categories, with one persisted, observable source of truth.
    const effectiveAutocompleteTimeout = value > 0 ? value : 5;
    setAutocompleteSettings(previous => {
      const updated = { ...previous, timeoutSeconds: effectiveAutocompleteTimeout };
      writeUriAutocompleteSettings(updated);
      return updated;
    });
  };
  const applyMasterLimit = (value: string) => {
    setMasterLimit(value);
    if (value === "none") return;
    const limit = Number(value);
    if (![100, 500, 1000].includes(limit)) return;
    for (const key of LEFT_WIDGET_LIMIT_KEYS) setLeftWidgetLimit(key, limit);
    setRibbonDiscoveryLimit("perspectives",limit);
    setRibbonDiscoveryLimit("analysis",limit);
    maestroStorageSet(CENTER_PANEL_LIMIT_STORAGE_KEY, String(limit));
    setPendingCenterBatchLimit(limit);
    maestroStorageSet(CENTER_GROUP_LIMIT_STORAGE_KEY, String(limit));
    setPendingGroupsBatchLimit(limit);
    maestroStorageSet(RIGHT_PANEL_DESCRIBE_LIMIT_STORAGE_KEY, String(limit));
    setPendingRecordDescriptionLimit(limit);
    applyBlankNodeLimits({ ...readBlankNodeRecordLimits(), window: limit, rows: limit });
  };
  const runOptionalCapabilityProbe = async () => {
    if (!graphMetadataEndpoint || optionalProbeBusy) return;
    const controller = new AbortController();
    const clock = createMaestroOperationClock();
    setOptionalProbeBusy(true);
    setOptionalProbeError("");
    setGraphMetadataPhase("Probing inference, Same As, IFP and Sponger options");
    try {
      const transport = (input: RequestInfo | URL, init: RequestInit) => {
        const headers = new Headers(init.headers);
        headers.set("X-Maestro-Operation-Clock", clock.id);
        headers.set("X-Maestro-Workspace-Id", workspace.queryWorkspaceId);
        return maestroQueryFetch(input, { ...init, headers });
      };
      const metadata = await probeGraphServerOptionalCapabilities(graphMetadataEndpoint, controller.signal,
        transport, { tab: "view", ribbon: "perspectives" });
      setDiscoveredGraphMetadata(metadata);
      setGraphMetadataPhase("Optional capability probing complete");
    } catch (error) {
      if (!controller.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error);
        setOptionalProbeError(message);
        setGraphMetadataPhase("Optional capability probing failed");
      }
    } finally {
      clock.dispose();
      setOptionalProbeBusy(false);
    }
  };
  return (
    <>
<Sheet open={controlsSheetOpen} onOpenChange={(open) => {
          if (open) {
            // Each Sheet opening begins with both settings groups collapsed.
            setTimeoutEditorOpen(false);
            setPanelLimitsOpen(false);
          }
          setControlsSheetOpen(open);
        }}>
          <SheetTrigger
            render={
              <Button variant="outline" className="inline-flex shrink-0 items-center gap-2 text-muted-foreground hover:text-foreground" aria-label="Open controls">
                <Settings className="size-4" aria-hidden="true" />
              </Button>
            }
          />
          <SheetContent side="right" className="w-[min(92vw,28rem)] overflow-y-auto sm:max-w-md">
            <SheetHeader>
              <SheetTitle>Control Panel</SheetTitle>
              <SheetDescription>Query behavior, appearance, and graph server settings.</SheetDescription>
              {workspace.accessCapabilities.canUsePersonalStore && authSession && <p className="mt-1 break-all text-xs text-muted-foreground">Using personal: <span className="font-medium text-foreground">{personalSparqlEndpoint || "Not configured"}</span></p>}
            </SheetHeader>
            <div className="flex flex-col gap-4 px-4 pb-4">
              <BrowsePaneOrderControl />
              <MaestroDebugSettings active={controlsSheetOpen} />
              <ProviderProperties active={controlsSheetOpen} />
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <Label htmlFor="maestro-ask-before-running-scripts">Ask before running scripts</Label>
                  <p className="mt-1 text-xs text-muted-foreground">When enabled, Maestro checks the provider's current implementation permission before running its scripts. When disabled, the script-permission lookup and prompt are bypassed.</p>
                </div>
                <Switch
                  id="maestro-ask-before-running-scripts"
                  checked={askBeforeRunningScripts}
                  onCheckedChange={setAskBeforeRunningScripts}
                  aria-label="Ask before running scripts"
                />
              </div>

              {workspace.accessCapabilities.canUsePersonalStore && authSession && (
              <div className="flex flex-col gap-3 rounded-md border p-3">
                <Label>History</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Tooltip>
                    <TooltipTrigger render={<Button type="button" variant="outline" disabled={isLoadingHistoryQuery} onClick={() => void loadHistoryQuery()}>{historyLoadingTarget === "history" ? "Loading…" : "Show"}</Button>} />
                    <TooltipContent className="z-[100]">History — show Query History Visit records</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger render={<Button type="button" variant="outline" disabled={isLoadingHistoryQuery} onClick={() => void loadHistoryQuery(true)}>{historyLoadingTarget === "bookmarks" ? "Loading…" : "Show Bookmarks"}</Button>} />
                    <TooltipContent className="z-[100]">Bookmarks — show Bookmark records with a schema:identifier hash</TooltipContent>
                  </Tooltip>
                  <Button type="button" variant="outline" disabled={!historyBookmarkId || isDeletingCurrentHistory || isDeletingHistory || historyTransferBusy} onClick={() => void deleteCurrentQueryHistory()}>{isDeletingCurrentHistory ? "Deleting…" : "Delete"}</Button>
                  <Button type="button" variant="outline" disabled={isDeletingHistory} onClick={() => setDeleteBookmarksDialogOpen(true)}>{isDeletingHistory ? "Deleting…" : "Delete Bookmarks"}</Button>
                  <Button type="button" variant="outline" disabled={isExportingBookmarks || isImportingBookmarks} onClick={() => void exportBookmarks()}><Download className="mr-1 size-4" aria-hidden="true" />{isExportingBookmarks ? "Exporting…" : "Export Bookmarks"}</Button>
                  <Button type="button" variant="outline" disabled={isImportingBookmarks || isExportingBookmarks} onClick={() => bookmarkImportFileRef.current?.click()}><Upload className="mr-1 size-4" aria-hidden="true" />{isImportingBookmarks ? "Importing…" : "Import Bookmarks"}</Button>
                  <input ref={bookmarkImportFileRef} type="file" accept=".json,application/json" className="hidden" aria-label="Choose Bookmarks JSON export" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importBookmarks(file); event.target.value = ""; }} />
                  <HistoryTransferControls key={JSON.stringify([authSession.graphPrefix,authSession.graphStore,authSession.userName??authSession.username??""])} disabled={isDeletingCurrentHistory||isDeletingHistory||isImportingBookmarks||isExportingBookmarks} onImported={workspace.refreshImportedHistory} onBusyChange={setHistoryTransferBusy}/>
                  <Button type="button" variant="destructive" disabled={isDeletingCurrentHistory || isDeletingHistory || historyTransferBusy} onClick={() => setDeleteHistoryDialogOpen(true)}>Delete All</Button>
                </div>
              </div>
              )}

              <div className="flex flex-col gap-2 rounded-md border p-3">
                <Label htmlFor="maestro-iteracompute-key">IteraCompute API key</Label>
                <div className="flex gap-2">
                  <input id="maestro-iteracompute-key" type={showIteraComputeKey ? "text" : "password"} autoComplete="off" spellCheck={false}
                    value={iteraComputeKey} disabled={!iteraComputeKeyLoaded} placeholder="Enter IteraCompute API key"
                    onChange={(event) => setIteraComputeKey(event.target.value)}
                    onBlur={() => { if (iteraComputeKeyLoaded) { try { writeIteraComputeKey(iteraComputeKey); } catch (error) { toast.add({ title: "Invalid IteraCompute API key", description: error instanceof Error ? error.message : String(error), type: "error" }); } } }}
                    className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2 text-sm" />
                  <Button type="button" variant="outline" onClick={() => setShowIteraComputeKey((v) => !v)}>{showIteraComputeKey ? "Hide" : "Show"}</Button>
                  <Button type="button" variant="outline" disabled={!iteraComputeKeyLoaded} onClick={() => {
                    setIteraComputeKey(""); writeIteraComputeKey("");
                  }}>Clear</Button>
                </div>
                <p className="text-xs text-muted-foreground">Saved in this browser’s IndexedDB. Used for chat and OTC surveys; not included in share links. Browser storage is not encrypted and can be read by scripts running on this origin. Changes save when you leave the field.</p>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <Label htmlFor="maestro-tutorial-mode">Tutorial mode</Label>
                  <p className="mt-1 text-xs text-muted-foreground">Preview facets and records on hover without changing the query.</p>
                </div>
                <Switch id="maestro-tutorial-mode" checked={tutorialMode} onCheckedChange={(enabled) => { setTutorialMode(enabled); if (!enabled) clearTutorialPreview(); }} aria-label="Tutorial mode" />
              </div>
              <div className="flex flex-col gap-3 rounded-md border p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label htmlFor="maestro-browser-logging">Logging</Label>
                    <p className="mt-1 text-xs text-muted-foreground">Send proxy requests, responses and diagnostic errors to the browser Console.</p>
                  </div>
                  <Switch id="maestro-browser-logging" checked={browserLogging} onCheckedChange={setBrowserLogging} aria-label="Browser Console logging" />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label htmlFor="maestro-timers-enabled">Timer</Label>
                    <p className="mt-1 text-xs text-muted-foreground">Show elapsed execution time and query budget.</p>
                  </div>
                  <Switch id="maestro-timers-enabled" checked={timersEnabled} onCheckedChange={setTimersEnabled} aria-label="Execution timer" />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <Label htmlFor="maestro-lifecycle-details-enabled">Lifecycle details</Label>
                    <p className="mt-1 text-xs text-muted-foreground">Show the current execution phase, such as queued or dispatched.</p>
                  </div>
                  <Switch id="maestro-lifecycle-details-enabled" checked={lifecycleDetailsEnabled} onCheckedChange={setLifecycleDetailsEnabled} aria-label="Lifecycle details" />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="maestro-browser-log-level">Log level</Label>
                  <MaestroSelect id="maestro-browser-log-level" value={browserLogLevel} disabled={!browserLogging}
                    className="rounded-md border bg-background px-2 py-1.5 text-sm disabled:opacity-50"
                    onChange={(event) => setBrowserLogLevel(event.target.value as BrowserLogLevel)}>
                    {(["trace", "debug", "info", "warn", "error", "fatal"] as BrowserLogLevel[]).map((level) =>
                      <option key={level} value={level}>{level[0].toUpperCase() + level.slice(1)}</option>
                    )}
                  </MaestroSelect>
                </div>
              </div>
              <div className="flex flex-col gap-2 rounded-md border p-3">
                {languageOverride !== null && <div className="flex items-center justify-between gap-2 rounded-md bg-accent/50 px-3 py-2" aria-label="Language override from share URL">
                  <div className="min-w-0 text-xs"><div className="font-medium">Share URL language override</div><div className="break-words">{languageOverride}</div></div>
                  <Button type="button" size="sm" variant="outline" onClick={removeLanguageFromShareUrl}>Remove</Button>
                </div>}
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="maestro-alphabet-language">Preferred language</Label>
                  <Button type="button" size="sm" variant="outline" onClick={addLanguageToShareUrl} disabled={languageOverride !== null}>Add to Share URL</Button>
                </div>
                <MaestroSelect id="maestro-alphabet-language" className="rounded-md border bg-background px-2 py-1.5 text-sm" value={preferredAlphabetLanguage}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (!(next === "all" || MAESTRO_ALPHABET_LANGUAGES.some((option) => option.code === next))) return;
                    setPreferredAlphabetLanguage(next);
                    if (languageOverride === null) void maestroStorageSet("maestro-alphabet-preferred-language", next);
                  }}>
                  <option value="all">All languages</option>
                  {MAESTRO_ALPHABET_LANGUAGES.map(({ code, name }) => <option key={code} value={code}>{name} ({code})</option>)}
                </MaestroSelect>
                <p className="text-xs text-muted-foreground">The effective language applies to FCT Results, facets, counts and Alphabet. A Share URL override takes precedence until removed; it is not saved to Sheet preferences.</p>
              </div>
              <div className="flex flex-col gap-2 rounded-md border p-3">
                <Label htmlFor="maestro-prefix-source">Namespace prefixes (CURIEs shown for IRIs without labels)</Label>
                <MaestroSelect id="maestro-prefix-source" className="rounded-md border bg-background px-2 py-1.5 text-sm" value={prefixSource}
                  onChange={(event) => {
                    const next = event.target.value as "prefixcc" | "zazuko" | "builtin";
                    setPrefixSource(next);
                    void maestroStorageSet("maestro-namespace-prefix-source", next);
                  }}>
                  <option value="prefixcc">prefix.cc community list (falls back to built-in)</option>
                  <option value="zazuko">Zazuko curated list</option>
                  <option value="builtin">Built-in list only</option>
                </MaestroSelect>
                <p className="text-xs text-muted-foreground">{prefixStatus}</p>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <Label>Appearance</Label>
                <ThemeToggle />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/40 p-3">
                <div className="min-w-0">
                  <Label>Clear cache</Label>
                  <p className="mt-1 text-xs text-muted-foreground">Remove all localStorage data saved by this site and reload Maestro.</p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    Estimated localStorage usage: <span className="font-medium text-foreground">{localStorageUsageBytes === null ? "Unavailable" : formatStorageBytes(localStorageUsageBytes)}</span>
                    <span className="block">Approximate key/value size; browser storage overhead is not included.</span>
                  </p>
                </div>
                <div className="flex shrink-0 flex-col gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      try {
                        setLocalStorageUsageBytes(getLocalStorageUsageBytes());
                      } catch {
                        setLocalStorageUsageBytes(null);
                      }
                    }}
                  >Refresh size</Button>
                  <Button
                    type="button"
                    variant="destructive"
                    className="shrink-0"
                    disabled={!accessCapabilities.canClearCaches}
                    title={!accessCapabilities.canClearCaches ? "Cache clearing is disabled during login or graph seeding" : "Clear Maestro cache"}
                    onClick={() => guardedClear(() => setClearCacheDialogOpen(true))}
                  >Clear Cache</Button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <Label>Clear format cache</Label>
                  <p className="mt-1 text-xs text-muted-foreground">Empty the separate in-memory cache of XSLT-formatted Record HTML. RDF data and other caches are unchanged.</p>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={!accessCapabilities.canClearCaches} title={!accessCapabilities.canClearCaches ? "Login or graph seeding is active" : "Clear format cache"} onClick={() => guardedClear(() => {
                  const { entries } = maestroRecordFormatCacheStats();
                  clearMaestroRecordFormatCache();
                  toast.add({ title: "Record format cache cleared", description: `${entries} formatted Records discarded.` });
                })}>Clear format cache</Button>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <Label>Auto-configure</Label>
                  <p className="mt-1 text-xs text-muted-foreground">Clear learned facet usage, recorded exclude flags, and saved candidates.</p>
                </div>
                <Tooltip><TooltipTrigger render={<button
                  type="button"
                  disabled={!accessCapabilities.canClearCaches}
                  onClick={() => guardedClear(() => {
                    try {
                      window.localStorage.removeItem(FACET_ADD_COUNTS_STORAGE_KEY);
                      window.localStorage.removeItem(FACET_AUTOFILL_STORAGE_KEY);
                      window.localStorage.removeItem(AUTO_CONFIGURED_FACETS_STORAGE_KEY);
                      window.localStorage.removeItem(FACET_EXCLUDE_STORAGE_KEY);
                      setAutoConfiguredFacetKeys(new Set());
                      setFacetAutofillCandidates({ property: [], "property-in": [] });
                      setFacetUsageRevision((revision) => revision + 1);
                      toast.add({ title: "Auto-configure reset", description: "Learned facet usage and saved candidates were cleared.", type: "success" });
                    } catch (error) {
                      toast.add({ title: "Auto-configure could not be reset", description: error instanceof Error ? error.message : String(error), type: "error" });
                    }
                  })}
                  className="shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-accent"
                >Reset Auto</button>} /><TooltipContent>{"Reset Auto-configure learning history and saved candidates"}</TooltipContent></Tooltip>
              </div>
              <div className="rounded-md border p-3 space-y-3">
                <Label>Query concurrency</Label>
                <p className="text-xs text-muted-foreground">Proxy connections limit the number of simultaneous browser requests, including requests waiting inside the proxy. Queries per graph server is a total ceiling, not a guaranteed dispatch count. Heavy queries (including COUNT, DISTINCT and GROUP BY) have their own smaller concurrent limit. The proxy reports actual Virtuoso dispatch times; changes take effect without reloading.</p>
                {([
                  ["proxyConnections", "Proxy connections", 1, 16],
                  ["lightPerServer", "Queries per graph server", 1, 16],
                  ["heavyPerServer", "Heavy queries per graph server", 1, 8],
                ] as const).map(([key, label, min, max]) => (
                  <div key={key} className="flex items-center justify-between gap-3">
                    <Label htmlFor={`query-concurrency-${key}`} className="text-xs">{label}</Label>
                    <MaestroSelect id={`query-concurrency-${key}`} value={queryConcurrency[key]}
                      onChange={(event) => changeQueryConcurrency({ ...queryConcurrency, [key]: Number(event.currentTarget.value) })}
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {Array.from({ length: max - min + 1 }, (_, i) => i + min)
                        .filter((n) => key !== "heavyPerServer" || n <= queryConcurrency.lightPerServer)
                        .map((n) => <option key={n} value={n}>{n}</option>)}
                    </MaestroSelect>
                  </div>
                ))}
              </div>
              <Collapsible open={timeoutEditorOpen} onOpenChange={setTimeoutEditorOpen} className="rounded-md border">
                <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left hover:bg-accent/40">
                  <Label className="cursor-pointer">Query timeouts</Label>
                  {timeoutEditorOpen ? <ChevronsDownUp className="size-4 text-muted-foreground" /> : <ChevronsUpDown className="size-4 text-muted-foreground" />}
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-4 border-t px-3 pb-4 pt-3">
                  <p className="text-xs text-muted-foreground">Per-widget upstream time limits. 0 uses the existing query/server default. Saved in IndexedDB.</p>
                  <InputGroup>
                    <InputGroupAddon align="block-start" className="justify-between">
                      <Label htmlFor="set-all-timeouts" className="text-sm">Set all:</Label>
                      <Switch id="set-all-timeouts" aria-label="Enable master timeout" checked={masterTimeoutEnabled}
                        onCheckedChange={(on) => { setMasterTimeoutEnabled(on); if (on) applyMasterTimeout(masterTimeout); }} />
                    </InputGroupAddon>
                    {masterTimeoutEnabled && <div className="w-full min-w-0 space-y-2 px-4 py-3">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>Master timeout</span><output>{masterTimeout ? `${masterTimeout}s` : "Default"}</output></div>
                      <Slider aria-label="Set all query timeouts in seconds" min={0} max={120} step={5}
                        value={[masterTimeout]} onValueChange={(values) => applyMasterTimeout(values[0] ?? 0)} />
                    </div>}
                  </InputGroup>
                  <fieldset disabled={masterTimeoutEnabled} aria-label="Individual query timeouts"
                    className="min-w-0 space-y-2 disabled:opacity-50">
                  <div className="space-y-2 border-t pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="maestro-uri-complete-timeout" className="text-xs">Root URI autocomplete timeout</Label>
                      <output htmlFor="maestro-uri-complete-timeout" className="text-xs tabular-nums text-muted-foreground">{autocompleteSettings.timeoutSeconds}s</output>
                    </div>
                    <Slider id="maestro-uri-complete-timeout" aria-label="Root URI autocomplete timeout in seconds"
                      min={1} max={120} step={1} disabled={masterTimeoutEnabled}
                      value={[autocompleteSettings.timeoutSeconds]}
                      onValueChange={(values) => updateAutocompleteSettings("timeoutSeconds", values[0] ?? 5)} />
                    <p className="text-xs text-muted-foreground">Follows Set all while master timeout is enabled; default 5s.</p>
                  </div>
                  </fieldset>
                  <div className="space-y-2 border-t pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="maestro-root-hover-delay" className="text-xs">Root breadcrumb editor hover</Label>
                      <output htmlFor="maestro-root-hover-delay" className="text-xs tabular-nums text-muted-foreground">{(rootHoverDelayMs / 1000).toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}s</output>
                    </div>
                    <Slider id="maestro-root-hover-delay" aria-label="Root breadcrumb editor hover delay in seconds"
                      min={250} max={3000} step={250} value={[rootHoverDelayMs]}
                      onValueChange={(values) => {
                        const value = values[0] ?? 2000;
                        setRootHoverDelayMs(value);
                        writeRootHoverDelayMs(value);
                      }} />
                  </div>
                  <fieldset disabled={masterTimeoutEnabled} aria-label="Individual widget query timeouts"
                    className="min-w-0 space-y-2 disabled:opacity-50">
                  {MAESTRO_TIMEOUT_CATEGORIES.map(({ key, label }) => (
                    <div key={key} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`widget-timeout-${key}`} className="text-xs">{label}</Label>
                        <output htmlFor={`widget-timeout-${key}`} className="text-xs tabular-nums text-muted-foreground">{widgetTimeouts[key] ? `${widgetTimeouts[key]}s` : "Default"}</output>
                      </div>
                      <Slider id={`widget-timeout-${key}`} aria-label={`${label} query timeout in seconds`} min={0} max={120} step={5}
                        value={[widgetTimeouts[key]]} disabled={masterTimeoutEnabled}
                        onValueChange={(values) => setWidgetTimeouts((current) => ({ ...current, [key]: values[0] ?? 0 }))}
                        onValueCommit={(values) => changeWidgetTimeout(key, values[0] ?? 0)} />
                      {key === "serverMetadata" && <p className="text-xs text-muted-foreground">Applied separately to each Graph Server identification, BIF discovery, and BIF detail request. It does not limit total catalog loading time; timed-out batches are logged and the remaining batches continue. 0 uses the normal request default.</p>}
                    </div>
                  ))}
                  </fieldset>
                </CollapsibleContent>
              </Collapsible>
              <Collapsible open={panelLimitsOpen} onOpenChange={setPanelLimitsOpen} className="rounded-md border">
                <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left hover:bg-accent/40">
                  <Label className="cursor-pointer">Panel limits</Label>
                  {panelLimitsOpen ? <ChevronsDownUp className="size-4 text-muted-foreground" /> : <ChevronsUpDown className="size-4 text-muted-foreground" />}
                </CollapsibleTrigger>
                <CollapsibleContent className="space-y-4 border-t px-3 pb-4 pt-3">
                  <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                    <Label htmlFor="set-all-limits">Set all:</Label>
                    <MaestroSelect id="set-all-limits" aria-label="Set all query LIMITs" value={masterLimit}
                      onChange={(event) => applyMasterLimit(event.currentTarget.value)}
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      <option value="none">none</option>
                      {[100, 500, 1000].map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                    </MaestroSelect>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t pt-3">
                    <Label htmlFor="maestro-uri-complete-limit" className="text-xs">Autocomplete</Label>
                    <MaestroSelect id="maestro-uri-complete-limit" value={autocompleteSettings.limit}
                      onChange={(event) => updateAutocompleteSettings("limit", Number(event.target.value))}
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {[5, 10].map(limit => <option key={limit} value={limit}>{limit} suggestions</option>)}
                    </MaestroSelect>
                  </div>
                  <section className="space-y-3">
                    <h3 className="text-xs font-semibold text-muted-foreground">Filtering and Configuration</h3>
              <p className="text-xs text-muted-foreground">Maximum items requested from each widget's query. Display pagination remains ten items per page.</p>
              {LEFT_WIDGET_LIMIT_KEYS.map((key) => (
                <div key={key} className="flex items-center justify-between gap-3 rounded-md border p-3">
                  <Label htmlFor={`left-limit-${key}`}>{LEFT_WIDGET_LIMIT_LABELS[key]}</Label>
                  <MaestroSelect id={`left-limit-${key}`} aria-label={`${LEFT_WIDGET_LIMIT_LABELS[key]} query LIMIT`}
                    value={leftWidgetLimits[key]}
                    onChange={(event) => setLeftWidgetLimit(key, Number(event.currentTarget.value))}
                    className="h-9 shrink-0 rounded-md border border-input bg-background px-2 text-sm">
                    {LEFT_WIDGET_LIMIT_OPTIONS.map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                  </MaestroSelect>
                </div>
              ))}
                  </section>
                  <section className="space-y-3 border-t pt-3">
                    <h3 className="text-xs font-semibold text-muted-foreground">Ribbon</h3>
                    <p className="text-xs text-muted-foreground">Candidate rows per discovery SELECT. View &gt; Providers catalogs use the Center Results batch limit below.</p>
                    {(["perspectives","analysis"] as const).map(key=><div key={key} className="flex items-center justify-between gap-3">
                      <Label htmlFor={`ribbon-limit-${key}`}>{key==="perspectives"?"View > Perspectives":"Analyze > Analysis"}</Label>
                      <MaestroSelect id={`ribbon-limit-${key}`} value={ribbonDiscoveryLimits[key]} onChange={event=>setRibbonDiscoveryLimit(key,Number(event.currentTarget.value))} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                        {RIBBON_DISCOVERY_OPTIONS.map(n=><option key={n} value={n}>{n.toLocaleString()}</option>)}
                      </MaestroSelect>
                    </div>)}
                  </section>
                  <section className="space-y-3 border-t pt-3">
                    <h3 className="text-xs font-semibold text-muted-foreground">Record graph discovery</h3>
                    <p className="text-xs text-muted-foreground">Limits for the graph-provenance query on blank-node Records. Smaller values reduce peak server work but can omit some graphs or sibling nodes. They do not limit Record Properties or Roles.</p>
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="record-discovery-candidates">FCT-bound blank-node candidates</Label>
                      <MaestroSelect id="record-discovery-candidates" className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                        value={recordDiscoveryLimits.candidates} onChange={(event) => updateRecordDiscoveryLimit("candidates", Number(event.currentTarget.value))}>
                        {RECORD_GRAPH_CANDIDATE_OPTIONS.map((n) => <option key={n} value={n}>{n.toLocaleString()}</option>)}
                      </MaestroSelect>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <Label htmlFor="record-discovery-graphs">Distinct discovered graphs</Label>
                      <MaestroSelect id="record-discovery-graphs" className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                        value={recordDiscoveryLimits.graphs} onChange={(event) => updateRecordDiscoveryLimit("graphs", Number(event.currentTarget.value))}>
                        {RECORD_GRAPH_RESULT_OPTIONS.map((n) => <option key={n} value={n}>{n.toLocaleString()}</option>)}
                      </MaestroSelect>
                    </div>
                  </section>
                  <section className="space-y-3 border-t pt-3">
                    <h3 className="text-xs font-semibold text-muted-foreground">Results</h3>

                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="center-results-limit">Results batch LIMIT</Label>
                    <MaestroSelect id="center-results-limit" aria-label="Center Results server batch limit" value={pendingCenterBatchLimit ?? resultsBatchSize}
                      onChange={(event) => {
                        const limit = Number(event.currentTarget.value);
                        if (!RESULTS_BATCH_SIZE_OPTIONS.some((size) => size === limit)) return;
                        maestroStorageSet(CENTER_PANEL_LIMIT_STORAGE_KEY, String(limit));
                        setPendingCenterBatchLimit(limit);
                      }} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {RESULTS_BATCH_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                    </MaestroSelect>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="tensor-evidence-limit">Tensor evidence row budget</Label>
                    <MaestroSelect id="tensor-evidence-limit" aria-label="Tensor evidence row budget" value={tensorEvidenceLimit}
                      onChange={(event) => {
                        if (event.currentTarget.value === "other") {
                          setTensorEvidenceCustomDraft(String(tensorEvidenceLimit));
                          setTensorEvidenceOtherOpen(true);
                          return;
                        }
                        const limit = Number(event.currentTarget.value);
                        if (!TENSOR_EVIDENCE_LIMIT_OPTIONS.some(size => size === limit)) return;
                        setTensorEvidenceLimit(limit);
                        maestroStorageSet(TENSOR_EVIDENCE_LIMIT_STORAGE_KEY, String(limit));
                      }} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {TENSOR_EVIDENCE_LIMIT_OPTIONS.map(size => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                      {tensorEvidenceCustomLimits.map(size => <option key={`custom-${size}`} value={size}>{size.toLocaleString()}</option>)}
                      <option value="other">Other…</option>
                    </MaestroSelect>
                  </div>
                  <p className="text-xs text-muted-foreground">Maximum complete Tensor evidence rows per Sheet execution. The compiler retrieves one extra row as a truncation witness; exceeding this budget fails closed instead of publishing a partial ranking. Independent of Results pagination. Saved in IndexedDB.</p>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="center-group-limit">Groups batch LIMIT</Label>
                    <MaestroSelect id="center-group-limit" aria-label="Center Groups server batch limit" value={pendingGroupsBatchLimit ?? groupBatchSize}
                      onChange={(event) => {
                        const limit = Number(event.currentTarget.value);
                        if (!RESULTS_BATCH_SIZE_OPTIONS.some((size) => size === limit)) return;
                        maestroStorageSet(CENTER_GROUP_LIMIT_STORAGE_KEY, String(limit));
                        setPendingGroupsBatchLimit(limit);
                      }} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {RESULTS_BATCH_SIZE_OPTIONS.map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                    </MaestroSelect>
                  </div>
                  <p className="text-xs text-muted-foreground">Server-side LIMITs; the Results and Groups page-size selector still controls visible pages. Saved in IndexedDB.</p>
                  </section>
                  <section className="space-y-3 border-t pt-3">
                    <h3 className="text-xs font-semibold text-muted-foreground">Record</h3>

                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="right-describe-limit">URI / literal Record SELECT LIMIT</Label>
                    <MaestroSelect id="right-describe-limit" aria-label="Right Record DESCRIBE query limit" value={pendingRecordDescriptionLimit ?? recordDescriptionQueryLimit}
                      onChange={(event) => {
                        const limit = Number(event.currentTarget.value);
                        if (!RIGHT_PANEL_DESCRIBE_LIMIT_OPTIONS.some((size) => size === limit)) return;
                        maestroStorageSet(RIGHT_PANEL_DESCRIBE_LIMIT_STORAGE_KEY, String(limit));
                        setPendingRecordDescriptionLimit(limit);
                      }} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {RIGHT_PANEL_DESCRIBE_LIMIT_OPTIONS.map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                    </MaestroSelect>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="right-record-page-limit">Record properties per page</Label>
                    <MaestroSelect id="right-record-page-limit" aria-label="Right Record table properties per page" value={recordDescriptionPageSize}
                      onChange={(event) => {
                        const limit = Number(event.currentTarget.value);
                        if (!RIGHT_PANEL_PAGE_LIMIT_OPTIONS.some((size) => size === limit)) return;
                        maestroStorageSet(RIGHT_PANEL_PAGE_LIMIT_STORAGE_KEY, String(limit));
                        setRecordDescriptionPageSize(limit); setRecordDescriptionPage(0);
                      }} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                      {RIGHT_PANEL_PAGE_LIMIT_OPTIONS.map((size) => <option key={size} value={size}>{size.toLocaleString()}</option>)}
                    </MaestroSelect>
                  </div>
                  <p className="text-xs text-muted-foreground">SELECT controls the shared Default/formatter snapshot for URI and literal Records. Blank-node limits are separate. Table paging is local. Saved in IndexedDB.</p>
                  </section>
                  <section className="space-y-3 border-t pt-3">
                    <h3 className="text-xs font-semibold text-muted-foreground">Blank Node</h3>
                    {([ ["window", "Candidate / sibling window LIMIT"], ["rows", "SELECT Limit"], ["responseMiB", "Response size limit (MiB)"] ] as const).map(([key, label]) => (
                      <div key={key} className="flex items-center justify-between gap-3">
                        <Label htmlFor={`blank-node-limit-${key}`}>{label}</Label>
                        <Input id={`blank-node-limit-${key}`} type="number" min={1} step={1}
                          className="w-28 shrink-0" disabled={!blankNodeLimitsReady} value={blankNodeLimitDraft[key]}
                          aria-invalid={!/^\d+$/.test(blankNodeLimitDraft[key]) || !validBlankNodeRecordLimit(key, parsedBlankNodeLimits[key])}
                          onChange={event => { const value = event.currentTarget.value; setBlankNodeLimitDraft(previous => ({ ...previous, [key]: value })); }} />
                      </div>
                    ))}
                    <Button type="button" variant="outline" size="sm" disabled={!blankNodeLimitsReady || !blankNodeLimitsValid || !blankNodeLimitsDirty}
                      onClick={() => applyBlankNodeLimits(parsedBlankNodeLimits)}>Apply blank-node limits</Button>
                    {!blankNodeLimitsValid && <p className="text-xs text-destructive" role="alert">Enter positive whole numbers with a safely representable byte count.</p>}
                    <p className="text-xs text-muted-foreground">Saved in IndexedDB. Applies to subsequent blank-node requests in Browse and fullscreen; does not reload open Records. Initial candidates stay within the original Results page. The row limit also bounds the candidate/sibling window. Large values may increase memory use and query time.</p>
                  </section>
                </CollapsibleContent>
              </Collapsible>
              <section className="space-y-3 rounded-md border p-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold">Inference and Sponger</h3>
                  <p className="text-xs text-muted-foreground">Options are limited to capabilities probed on {(selectedGraphServer?.label ?? graphMetadataEndpoint) || "the selected graph server"}.</p>
                  {isVirtuosoProfile && <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                    <div className="min-w-0">
                      <Label htmlFor="fct-enable-void-variable-checking">Enable strict checking of void variables</Label>
                      <p className="mt-1 text-xs text-muted-foreground">Require Virtuoso to reject queries containing variables it determines cannot be bound. Adds DEFINE sql:signal-void-variables 1 when enabled.</p>
                    </div>
                    <Switch id="fct-enable-void-variable-checking"
                      checked={queryTree.attributes["strict-void-variable-checking"] !== "no" && queryTree.attributes["disable-void-variable-checking"] !== "yes"}
                      onCheckedChange={(checked) => {
                        setQueryAttribute("strict-void-variable-checking", checked ? null : "no");
                        setQueryAttribute("disable-void-variable-checking", null);
                      }}
                      aria-label="Enable strict checking of void variables"/>
                  </div>}
                  {effectiveGraphMetadata?.software && isVirtuosoProfile && reasoningCapabilities && !reasoningCapabilities.complete && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button type="button" size="sm" variant="outline" disabled={optionalProbeBusy || graphMetadataStatus !== "ready"}
                        onClick={() => void runOptionalCapabilityProbe()}>
                        {optionalProbeBusy ? "Probing capabilities…" : "Probe Capabilities"}
                      </Button>
                      <span className="text-xs text-muted-foreground">Inference, Same As, IFP and Sponger have not been probed.</span>
                    </div>
                  )}
                  {optionalProbeError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{optionalProbeError}</p>}
                </div>
                {reasoningCapabilities && <>
                {reasoningCapabilities.inferenceRuleSets.length > 0 && <div>
                  <Label htmlFor="fct-query-inference">Inference rule set</Label>
                  <MaestroSelect id="fct-query-inference" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={queryTree.attributes.inference === "none" ? "none" : reasoningCapabilities.inferenceRuleSets.includes(queryTree.attributes.inference ?? "") ? queryTree.attributes.inference! : "__custom__"}
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setQueryAttribute("inference", value === "__custom__" ? (queryTree.attributes.inference && !reasoningCapabilities.inferenceRuleSets.includes(queryTree.attributes.inference) && queryTree.attributes.inference !== "none" ? queryTree.attributes.inference : "") : value);
                    }}>
                    <option value="none">None</option>
                    {reasoningCapabilities.inferenceRuleSets.map((rule) => <option key={rule} value={rule}>{rule === "urn:rdfs:subclass:subproperty:inference:rules" ? "Auto — RDFS subclass/subproperty" : rule}</option>)}
                    {reasoningCapabilities.customInferenceRuleSets && <option value="__custom__">Other rule set…</option>}
                  </MaestroSelect>
                  {(!queryTree.attributes.inference || queryTree.attributes.inference !== "none") && !reasoningCapabilities.inferenceRuleSets.includes(queryTree.attributes.inference ?? "") && reasoningCapabilities.customInferenceRuleSets &&
                    <Input className="mt-2" aria-label="Custom inference rule set" placeholder="Rule set name from DB.DBA.SYS_RDF_SCHEMA"
                      value={queryTree.attributes.inference ?? ""}
                      onChange={(event) => setQueryAttribute("inference", event.currentTarget.value)} />}
                </div>}
                {reasoningCapabilities.sameAsValues.length > 0 && <div>
                  <Label htmlFor="fct-query-same-as">Same As</Label>
                  <MaestroSelect id="fct-query-same-as" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={reasoningCapabilities.sameAsValues.includes(queryTree.attributes["same-as"] || "SAME_AS_OFF") ? (queryTree.attributes["same-as"] || "SAME_AS_OFF") : reasoningCapabilities.sameAsValues[0]}
                    onChange={(event) => setQueryAttribute("same-as", event.currentTarget.value)}>
                    {reasoningCapabilities.sameAsValues.map((value) => <option key={value} value={value}>{{SAME_AS_OFF:"Disabled (fastest)",SAME_AS_S:"Subjects only",SAME_AS_O:"Objects only",SAME_AS_S_O:"Subjects + objects",SAME_AS:"Subjects + objects + predicates",SAME_AS_P:"Predicates only"}[value] ?? value}</option>)}
                  </MaestroSelect>
                  {queryTree.attributes["same-as"] && !reasoningCapabilities.sameAsValues.includes(queryTree.attributes["same-as"]) && <p className="mt-1 text-xs text-muted-foreground">Saved value “{queryTree.attributes["same-as"]}” is not supported by this endpoint; it remains in the query until changed.</p>}
                </div>}
                {reasoningCapabilities.ifpValues.length > 0 && <div>
                  <Label htmlFor="fct-query-ifp">Inverse functional properties</Label>
                  <MaestroSelect id="fct-query-ifp" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={reasoningCapabilities.ifpValues.includes(queryTree.attributes.ifp || "IFP_OFF") ? (queryTree.attributes.ifp || "IFP_OFF") : reasoningCapabilities.ifpValues[0]}
                    onChange={(event) => setQueryAttribute("ifp", event.currentTarget.value)}>
                    {reasoningCapabilities.ifpValues.map((value) => <option key={value} value={value}>{{IFP_OFF:"Disabled",IFP_S:"Subjects only",IFP_O:"Objects only",IFP:"Subjects + objects"}[value] ?? value}</option>)}
                  </MaestroSelect>
                  {queryTree.attributes.ifp && !reasoningCapabilities.ifpValues.includes(queryTree.attributes.ifp) && <p className="mt-1 text-xs text-muted-foreground">Saved value “{queryTree.attributes.ifp}” is not supported by this endpoint; it remains in the query until changed.</p>}
                </div>}
                {reasoningCapabilities.spongerModes.length > 0 && <div>
                  <Label htmlFor="fct-query-sponger">Sponger</Label>
                  <MaestroSelect id="fct-query-sponger" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={reasoningCapabilities.spongerModes.includes(queryTree.attributes.sponger || "off") || (queryTree.attributes.sponger || "off") === "off" ? (queryTree.attributes.sponger || "off") : "off"}
                    onChange={(event) => setQueryAttribute("sponger", event.currentTarget.value)}>
                    <option value="off">Off — use only data already in the store</option>
                    {reasoningCapabilities.spongerModes.map((mode) => <option key={mode} value={mode}>{{soft:'Fetch missing source documents (soft)',replace:'Re-fetch source documents (replace)',"grab-all":"Fetch missing data that might be useful","grab-seealso":"Follow rdfs:seeAlso / foaf:seeAlso references","grab-everything":"Fetch all referenced resources"}[mode] ?? mode}</option>)}
                  </MaestroSelect>
                  {queryTree.attributes.sponger && queryTree.attributes.sponger !== "off" && !reasoningCapabilities.spongerModes.includes(queryTree.attributes.sponger) && <p className="mt-1 text-xs text-muted-foreground">Saved Sponger mode “{queryTree.attributes.sponger}” is not supported by this endpoint; it remains in the query until changed.</p>}
                </div>}
                {reasoningCapabilities.spongerOnModes.length > 0 && <div>
                  <Label htmlFor="fct-query-sponger-on">Sponger on</Label>
                  <MaestroSelect id="fct-query-sponger-on" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={reasoningCapabilities.spongerOnModes.includes(queryTree.attributes["sponger-on"] || "describe") ? (queryTree.attributes["sponger-on"] || "describe") : reasoningCapabilities.spongerOnModes[0]}
                    onChange={(event) => setQueryAttribute("sponger-on", event.currentTarget.value)}>
                    {reasoningCapabilities.spongerOnModes.map((mode) => <option key={mode} value={mode}>{mode === "describe" ? "Entity descriptions only" : "Every query (lists, facets and counts too)"}</option>)}
                  </MaestroSelect>
                  <p className="mt-1 text-xs text-muted-foreground">Description-only mode does not sponge facet, list, or count queries.</p>
                  {queryTree.attributes["sponger-on"] && !reasoningCapabilities.spongerOnModes.includes(queryTree.attributes["sponger-on"]) && <p className="mt-1 text-xs text-muted-foreground">Saved value “{queryTree.attributes["sponger-on"]}” is not supported by this endpoint; it remains in the query until changed.</p>}
                </div>}
                {queryTree.attributes.inference && queryTree.attributes.inference !== "none" && !reasoningCapabilities.inferenceRuleSets.includes(queryTree.attributes.inference) && !reasoningCapabilities.customInferenceRuleSets &&
                  <p className="text-xs text-muted-foreground">The saved inference rule set is not supported by this graph server; its saved query attribute has been retained.</p>}
                </>}
                {isVirtuosoProfile && reasoningCapabilities && !reasoningCapabilities.complete && <p className="text-xs text-muted-foreground">Optional reasoning and Sponger capabilities have not been probed.</p>}
                {!reasoningCapabilities && graphMetadataStatus === "loading" && <div role="status" className="text-xs text-muted-foreground"><ElapsedStatus label={graphMetadataPhase} category="other" operationClock={graphMetadataClock ?? undefined} /></div>}
                {!reasoningCapabilities && graphMetadataStatus === "failed" && <div className="space-y-2">
                  <div className="flex items-center"><ErrorDetails prefix="Graph-server capability discovery" error={graphMetadataError} /></div>
                  <div className="flex items-center gap-2 text-xs"><span className="text-muted-foreground">Capability discovery could not be completed.</span><Button type="button" size="sm" variant="outline" onClick={() => setGraphMetadataRetry(value => value + 1)}>Retry</Button></div>
                </div>}
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">{identityResponseLog.length} server identity/version response{identityResponseLog.length === 1 ? "" : "s"} captured.</p>
                  <Button type="button" size="sm" variant="outline" disabled={identityResponseLog.length === 0}
                    onClick={() => {
                      const content = identityResponseLog.map((entry, index) =>
                        [`=== Response ${index + 1}: ${entry.probe} ===`, `Endpoint: ${entry.endpoint}`,
                          entry.request, entry.response].join("\n\n")).join("\n\n");
                      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
                      const url = URL.createObjectURL(blob);
                      const anchor = document.createElement("a");
                      anchor.href = url; anchor.download = "graph-server-identity-responses.txt";
                      anchor.click(); URL.revokeObjectURL(url);
                    }}>Download profiling responses (.txt)</Button>
                </div>
                {effectiveGraphMetadata?.software && <p className="text-xs text-muted-foreground">
                  Identified graph server: <strong>{effectiveGraphMetadata.software.product}</strong>
                  {effectiveGraphMetadata.software.version ? ` · version ${effectiveGraphMetadata.software.version}` : " · version not reported"}
                  {effectiveGraphMetadata.software.build ? ` · build ${effectiveGraphMetadata.software.build}` : ""}
                </p>}
                {effectiveGraphMetadata?.software && isVirtuosoProfile && <div className="space-y-2 rounded-md border p-2.5" aria-label="Virtuoso SPARQL compiler readiness">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium">SPARQL compiler readiness</span>
                    <span className="text-[11px] text-muted-foreground">{compilerProfileDelivery?.endpointUrl === graphMetadataEndpoint
                      ? compilerProfileDelivery.status === "accepted" ? "Compiler received profile"
                        : compilerProfileDelivery.status === "endpoint-mismatch" ? "Profile endpoint mismatch"
                        : compilerProfileDelivery.status === "invalid" ? "Compiler rejected malformed profile"
                        : "Compiler did not receive profile"
                      : compilerProfile?.endpoint === graphMetadataEndpoint ? "Profile attached; awaiting compiler acknowledgement" : "Compiler profile not attached"}</span>
                  </div>
                  {([
                    ["Virtuoso identity/version", true],
                    ["bif:contains full-text matching", compilerChecks?.bifContains],
                    ["bif:vector", compilerChecks?.bifVector],
                    ["bif:search_excerpt", compilerChecks?.bifSearchExcerpt],
                    ["Compiler received profile", compilerProfile?.endpoint === graphMetadataEndpoint
                      ? compilerProfileDelivery?.endpointUrl === graphMetadataEndpoint
                        ? compilerProfileDelivery.status === "accepted" : undefined
                      : false],
                  ] as const).map(([label, value]) => {
                    const status = label === "Virtuoso identity/version" ? "green"
                      : label === "bif:vector" || label === "bif:search_excerpt"
                        ? value === true ? "green" : "amber"
                        : compilerStatus(value);
                    return <div key={label} className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex min-w-0 items-center gap-2"><span className={`size-2 shrink-0 rounded-full ${compilerStatusClass(status)}`} aria-hidden="true"/>{label}</span>
                      <span className="shrink-0 text-muted-foreground">{label === "bif:vector" || label === "bif:search_excerpt"
                        ? (status === "green" ? "Available" : status === "red" ? "Not required for matching" : "Not checked")
                        : compilerStatusLabel(status)}</span>
                    </div>;
                  })}
                  {compilerChecks?.bifContains === false && <p className="text-xs text-red-600 dark:text-red-400">Virtuoso full-text matching was not verified. Maestro will compile portable SPARQL substring filters.</p>}
                  {compilerProfileDelivery?.endpointUrl === graphMetadataEndpoint && compilerProfileDelivery.status === "endpoint-mismatch" &&
                    <p className="text-xs text-red-600 dark:text-red-400">The attached capability profile identifies a different endpoint than the FCT query address. Maestro discarded it and compiled without vendor extensions.</p>}
                  {compilerProfileDelivery?.endpointUrl === graphMetadataEndpoint && compilerProfileDelivery.status === "invalid" &&
                    <p className="text-xs text-red-600 dark:text-red-400">The proxy received a compiler-profile header but rejected its structure. Check metadata serialization and capability fields.</p>}
                  {compilerProfileDelivery?.endpointUrl === graphMetadataEndpoint && compilerProfileDelivery.status === "missing" &&
                    <p className="text-xs text-red-600 dark:text-red-400">No usable compiler profile reached the FCT compiler. The query used portable SPARQL.</p>}
                  {compilerChecks?.bifContains === true && compilerProfile?.endpoint !== graphMetadataEndpoint && <p className="text-xs text-red-600 dark:text-red-400">The server supports bif:contains, but the browser has no matching compiler profile to attach to FCT requests.</p>}
                  {compilerChecks?.bifContains === true && compilerProfile?.endpoint === graphMetadataEndpoint && <p className="text-xs text-muted-foreground">Full-text matching is enabled independently of vector/excerpt support. Missing excerpt capabilities do not disable bif:contains.</p>}
                </div>}
                {effectiveGraphMetadata?.bif && !effectiveGraphMetadata.bif.complete && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>BIF catalog is partial: {effectiveGraphMetadata.bif.functionCount} of {effectiveGraphMetadata.bif.registryFunctionCount ?? "unknown"} registry entries are available.</span>
                  {!!effectiveGraphMetadata.bif.issues?.length && <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5" onClick={() => downloadBifCatalogDiagnostics(effectiveGraphMetadata.bif!, graphMetadataEndpoint)}>
                    <Download className="size-3.5" /> Download diagnostics (.txt)
                  </Button>}
                </div>}
                {!reasoningCapabilities && graphMetadataStatus === "idle" && <p className="text-xs text-muted-foreground">Select a graph server to discover its reasoning and Sponger capabilities.</p>}
                {reasoningCapabilities?.spongerPermissionDenied && <p className="text-xs text-muted-foreground">Sponger is not available to the current endpoint identity: Virtuoso denied permission to execute DB.DBA.RDF_GRAB. Other reasoning capabilities were probed independently.</p>}
                {reasoningCapabilities?.complete && !(reasoningCapabilities.inferenceRuleSets.length > 0 || reasoningCapabilities.customInferenceRuleSets || reasoningCapabilities.sameAsValues.length > 0 || reasoningCapabilities.ifpValues.length > 0 || reasoningCapabilities.spongerModes.length > 0) &&
                  <p className="text-xs text-muted-foreground">{effectiveGraphMetadata?.software.product === "Generic SPARQL Server"
                     ? "This endpoint was positively identified as a generic SPARQL server; Virtuoso reasoning and Sponger controls are not applicable."
                     : /graphdb/i.test(effectiveGraphMetadata?.software.product ?? "")
                       ? "Ontotext GraphDB was identified. Virtuoso-specific reasoning and Sponger controls are not applicable; GraphDB-specific reasoning capabilities have not been probed."
                       : !effectiveGraphMetadata?.software.product || effectiveGraphMetadata.software.product === "Unknown"
                         ? "The endpoint's software identity remains unknown. The tested capability probes returned no supported options; this does not establish that the endpoint is non-Virtuoso."
                         : `Capability discovery completed for ${effectiveGraphMetadata.software.product}, but it did not accept any of the tested reasoning or Sponger options.`}</p>}
              </section>
              <div className="flex items-center justify-between gap-3 rounded-md border p-3">
                <div className="min-w-0">
                  <Label htmlFor="fct-query-order-results">Order results</Label>
                  <p className="mt-1 text-xs text-muted-foreground">Add ORDER clause to queries. Note: Turning this on will increase query time.</p>
                </div>
                <Switch
                  id="fct-query-order-results"
                  checked={orderResults}
                  onCheckedChange={(checked) => {
                    setOrderResults(checked);
                    maestroStorageSet("maestro-order-results", checked ? "yes" : "no");
                    if (queryTreeHeightDbRef.current) {
                      try {
                        const tx = queryTreeHeightDbRef.current.transaction("preferences", "readwrite");
                        tx.objectStore("preferences").put(checked, "order-results-enabled");
                      } catch { /* non-fatal */ }
                    }
                    setQueryAttribute("order", checked ? "yes" : "no");
                  }}
                  aria-label="Order results"
                />
              </div>
              {workspace.accessCapabilities.canUsePersonalStore && authSession && (
              <button
                type="button"
                onClick={() => {
                  setIsRdfLoaderOpen(true);
                    setControlsSheetOpen(false);
                }}
                className="rounded-md border px-3 py-2 text-sm font-medium hover:bg-accent"
              >RDF Loader</button>
              )}

            </div>
          </SheetContent>
        </Sheet>
        <Dialog open={tensorEvidenceOtherOpen} onOpenChange={setTensorEvidenceOtherOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Custom Tensor evidence row budget</DialogTitle>
              <DialogDescription>Enter a positive whole-number row limit. There is no configured maximum; larger values may require substantial memory and network transfer.</DialogDescription>
            </DialogHeader>
            <Label htmlFor="tensor-evidence-custom-limit">Rows</Label>
            <Input id="tensor-evidence-custom-limit" type="number" min="1" step="1" inputMode="numeric" value={tensorEvidenceCustomDraft}
              onChange={event => setTensorEvidenceCustomDraft(event.currentTarget.value)}/>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTensorEvidenceOtherOpen(false)}>Cancel</Button>
              <Button type="button" disabled={!/^\d+$/.test(tensorEvidenceCustomDraft) || !Number.isSafeInteger(Number(tensorEvidenceCustomDraft)) || Number(tensorEvidenceCustomDraft) < 1}
                onClick={() => {
                  const limit = Number(tensorEvidenceCustomDraft);
                  if (!Number.isSafeInteger(limit) || limit < 1) return;
                  setTensorEvidenceCustomLimits(current => current.includes(limit) ? current : [...current, limit]);
                  setTensorEvidenceLimit(limit);
                  maestroStorageSet(TENSOR_EVIDENCE_LIMIT_STORAGE_KEY, String(limit));
                  setTensorEvidenceOtherOpen(false);
                }}>Apply</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <ConfirmAction open={deleteBookmarksDialogOpen} onClose={() => setDeleteBookmarksDialogOpen(false)}
          onConfirm={() => void deleteBookmarks()} title="Delete all Bookmarks?"
          description="Permanently delete all saved Bookmarks and their linked query data from your personal RDF store? This cannot be undone."
          action="Delete Bookmarks" requireText="delete"/>
    </>
  );
}
