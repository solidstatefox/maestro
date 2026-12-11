"use client";

import { HistoryTransferControls } from "@/canvas/sheet/history-transfer-controls";
import { MaestroSelect } from "@/components/ui/maestro-select";
import { MaestroDebugSettings } from "@/canvas/sheet/debug-settings";
import { ProviderProperties } from "@/canvas/sheet/provider-properties";
import { RESULTS_BATCH_SIZE_OPTIONS, LEFT_WIDGET_LIMIT_KEYS, LEFT_WIDGET_LIMIT_OPTIONS, LEFT_WIDGET_LIMIT_LABELS, CENTER_PANEL_LIMIT_STORAGE_KEY, CENTER_GROUP_LIMIT_STORAGE_KEY, RIGHT_PANEL_DESCRIBE_LIMIT_STORAGE_KEY, RIGHT_PANEL_PAGE_LIMIT_STORAGE_KEY, RIGHT_PANEL_DESCRIBE_LIMIT_OPTIONS, RIGHT_PANEL_PAGE_LIMIT_OPTIONS } from "@/canvas/sheet/settings";

import { getLocalStorageUsageBytes, formatStorageBytes } from "@/canvas/sheet/settings";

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
import { useEffect, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { selectMaestroCapabilities } from "@/lib/app-lifecycle/access";

// SPARQL shares enough query syntax with SQL for useful keyword/string highlighting.

const MAESTRO_ALPHABET_LANGUAGES = maestroLanguages;
const blankNodeLimitDraftFrom = (value: BlankNodeRecordLimits) => ({
  window: String(value.window), rows: String(value.rows), responseMiB: String(value.responseMiB),
});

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
  return (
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
              <SheetTitle>Maestro controls</SheetTitle>
              <SheetDescription>Query behavior, appearance, and graph server settings.</SheetDescription>
              {workspace.accessCapabilities.canUsePersonalStore && authSession && <p className="mt-1 break-all text-xs text-muted-foreground">Using personal: <span className="font-medium text-foreground">{personalSparqlEndpoint || "Not configured"}</span></p>}
            </SheetHeader>
            <div className="flex flex-col gap-4 px-4 pb-4">
              <BrowsePaneOrderControl />
              <MaestroDebugSettings active={controlsSheetOpen} />
              <ProviderProperties active={controlsSheetOpen} />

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
                  <Button type="button" variant="outline" disabled={isDeletingHistory} onClick={() => void deleteBookmarks()}>{isDeletingHistory ? "Deleting…" : "Delete Bookmarks"}</Button>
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
                <div>
                  <Label htmlFor="fct-query-inference">Inference rule set</Label>
                  <MaestroSelect id="fct-query-inference" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={!queryTree.attributes.inference || ["urn:rdfs:subclass:subproperty:inference:rules","urn:owl:equivalent:class:inference:rules","urn:relationships:ontology:inference:rules","urn:class:inf","http://www.w3.org/2002/07/owl#","skos-trans","facets","b3s","b3sifp","eqinf","ldp","oplweb","virtrdf-label","virtrdf-ifp","virtrdf-url","virtrdf-hashtag","virtrdf-meta-entity-class","virtrdf-eturtle-containers","virtpivot-rules","urn:det:rdf:label","cciso","ActivityStreamsMap","asEquivalent","rel-me-auth","urn:analytics:acqof:rule","urn:com.openlinksw.outarde:inference","http://linkeddata.uriburner.com/dataspace","urn:why-the-triple-is-the-wrong-grain:equivalent-class-rules"].includes(queryTree.attributes.inference ?? "") || queryTree.attributes.inference === "none" ? (queryTree.attributes.inference || "urn:rdfs:subclass:subproperty:inference:rules") : "__custom__"}
                    onChange={(event) => {
                      const value = event.target.value;
                      setQueryAttribute("inference", value === "__custom__" ? (queryTree.attributes.inference && queryTree.attributes.inference !== "none" && !["urn:rdfs:subclass:subproperty:inference:rules","urn:owl:equivalent:class:inference:rules","urn:relationships:ontology:inference:rules","urn:class:inf","http://www.w3.org/2002/07/owl#","skos-trans","facets","b3s","b3sifp","eqinf","ldp","oplweb","virtrdf-label","virtrdf-ifp","virtrdf-url","virtrdf-hashtag","virtrdf-meta-entity-class","virtrdf-eturtle-containers","virtpivot-rules","urn:det:rdf:label","cciso","ActivityStreamsMap","asEquivalent","rel-me-auth","urn:analytics:acqof:rule","urn:com.openlinksw.outarde:inference","http://linkeddata.uriburner.com/dataspace","urn:why-the-triple-is-the-wrong-grain:equivalent-class-rules"].includes(queryTree.attributes.inference) ? queryTree.attributes.inference : " ") : value);
                    }}>
                    <option value="urn:rdfs:subclass:subproperty:inference:rules">Auto — RDFS subclass/subproperty (URIBurner)</option>
                    <option value="none">None</option>
                    <option value="urn:owl:equivalent:class:inference:rules">OWL equivalent classes</option>
                    <option value="urn:relationships:ontology:inference:rules">Relationships ontology</option>
                    <option value="urn:class:inf">Class inference</option>
                    <option value="http://www.w3.org/2002/07/owl#">OWL</option>
                    <option value="skos-trans">SKOS transitive</option>
                    <option value="facets">Facets</option>
                    <option value="b3s">B3S</option>
                    <option value="b3sifp">B3S IFP</option>
                    <option value="eqinf">Equivalent inference</option>
                    <option value="ldp">LDP</option>
                    <option value="oplweb">OpenLink Web</option>
                    <option value="virtrdf-label">Virtuoso RDF labels</option>
                    <option value="virtrdf-ifp">Virtuoso IFP</option>
                    <option value="virtrdf-url">Virtuoso URL</option>
                    <option value="virtrdf-hashtag">Virtuoso hashtag</option>
                    <option value="virtrdf-meta-entity-class">Virtuoso meta entity class</option>
                    <option value="virtrdf-eturtle-containers">Virtuoso eTurtle containers</option>
                    <option value="virtpivot-rules">Virtuoso Pivot</option>
                    <option value="urn:det:rdf:label">RDF label detection</option>
                    <option value="cciso">CC ISO</option>
                    <option value="ActivityStreamsMap">ActivityStreams</option>
                    <option value="asEquivalent">ActivityStreams equivalence</option>
                    <option value="rel-me-auth">rel-me authentication</option>
                    <option value="urn:analytics:acqof:rule">Analytics acquisition</option>
                    <option value="urn:com.openlinksw.outarde:inference">Outarde</option>
                    <option value="http://linkeddata.uriburner.com/dataspace">URIBurner dataspace</option>
                    <option value="urn:why-the-triple-is-the-wrong-grain:equivalent-class-rules">Equivalent class rules</option>
                    <option value="__custom__">Other rule set…</option>
                  </MaestroSelect>
                  {!!queryTree.attributes.inference && !["urn:rdfs:subclass:subproperty:inference:rules","urn:owl:equivalent:class:inference:rules","urn:relationships:ontology:inference:rules","urn:class:inf","http://www.w3.org/2002/07/owl#","skos-trans","facets","b3s","b3sifp","eqinf","ldp","oplweb","virtrdf-label","virtrdf-ifp","virtrdf-url","virtrdf-hashtag","virtrdf-meta-entity-class","virtrdf-eturtle-containers","virtpivot-rules","urn:det:rdf:label","cciso","ActivityStreamsMap","asEquivalent","rel-me-auth","urn:analytics:acqof:rule","urn:com.openlinksw.outarde:inference","http://linkeddata.uriburner.com/dataspace","urn:why-the-triple-is-the-wrong-grain:equivalent-class-rules"].includes(queryTree.attributes.inference ?? "") && queryTree.attributes.inference !== "none" && <Input className="mt-2" aria-label="Custom inference rule set" placeholder="as listed in DB.DBA.SYS_RDF_SCHEMA"
                    value={queryTree.attributes.inference?.trim() && !["urn:rdfs:subclass:subproperty:inference:rules","urn:owl:equivalent:class:inference:rules","urn:relationships:ontology:inference:rules","urn:class:inf","http://www.w3.org/2002/07/owl#","skos-trans","facets","b3s","b3sifp","eqinf","ldp","oplweb","virtrdf-label","virtrdf-ifp","virtrdf-url","virtrdf-hashtag","virtrdf-meta-entity-class","virtrdf-eturtle-containers","virtpivot-rules","urn:det:rdf:label","cciso","ActivityStreamsMap","asEquivalent","rel-me-auth","urn:analytics:acqof:rule","urn:com.openlinksw.outarde:inference","http://linkeddata.uriburner.com/dataspace","urn:why-the-triple-is-the-wrong-grain:equivalent-class-rules"].includes(queryTree.attributes.inference) ? queryTree.attributes.inference : ""}
                    onChange={(event) => setQueryAttribute("inference", event.currentTarget.value)} />}
                  <p className="mt-1 text-xs text-muted-foreground">Select a Virtuoso inference rule set or enter a custom name from DB.DBA.SYS_RDF_SCHEMA.</p>
                </div>
                <div>
                  <Label htmlFor="fct-query-same-as">Same As</Label>
                  <MaestroSelect id="fct-query-same-as" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={queryTree.attributes["same-as"] || "SAME_AS_OFF"}
                    onChange={(event) => setQueryAttribute("same-as", event.target.value)}>
                    <option value="SAME_AS_OFF">Disabled (fastest)</option>
                    <option value="SAME_AS_S">Subjects only</option>
                    <option value="SAME_AS_O">Objects only</option>
                    <option value="SAME_AS_S_O">Subjects + objects (recommended)</option>
                    <option value="SAME_AS">Subjects + objects + predicates (not recommended on large datasets)</option>
                    <option value="SAME_AS_P">Predicates only (special use cases)</option>
                  </MaestroSelect>
                </div>
                <div>
                  <Label htmlFor="fct-query-ifp">Inverse functional properties</Label>
                  <MaestroSelect id="fct-query-ifp" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={queryTree.attributes.ifp || "IFP_OFF"} onChange={(event) => setQueryAttribute("ifp", event.target.value)}>
                    <option value="IFP_OFF">Disabled</option>
                    <option value="IFP_S">Subjects only</option>
                    <option value="IFP_O">Objects only</option>
                    <option value="IFP">Subjects + objects</option>
                  </MaestroSelect>
                </div>
                <div>
                  <Label htmlFor="fct-query-sponger">Sponger</Label>
                  <MaestroSelect id="fct-query-sponger" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={queryTree.attributes.sponger || "off"} onChange={(event) => setQueryAttribute("sponger", event.target.value)}>
                    <option value="off">Off — use only data already in the store</option>
                    <option value="soft">Fetch missing source documents (get:soft "soft")</option>
                    <option value="replace">Re-fetch source documents (get:soft "replace")</option>
                    <option value="grab-all">Fetch all missing data that might be useful</option>
                    <option value="grab-seealso">Fetch useful data, including rdfs:seeAlso / foaf:seeAlso references</option>
                    <option value="grab-everything">Try to fetch every referenced resource (slow)</option>
                  </MaestroSelect>
                </div>
                <div>
                  <Label htmlFor="fct-query-sponger-on">Sponger on</Label>
                  <MaestroSelect id="fct-query-sponger-on" className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
                    value={queryTree.attributes["sponger-on"] || "describe"} onChange={(event) => setQueryAttribute("sponger-on", event.target.value)}>
                    <option value="describe">Entity descriptions only (recommended)</option>
                    <option value="all">Every query (lists, facets and counts too)</option>
                  </MaestroSelect>
                  <p className="mt-1 text-xs text-muted-foreground">Description-only mode does not sponge facet, list, or count queries.</p>
                </div>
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
  );
}
