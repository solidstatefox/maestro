"use client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ErrorDetails } from "@/components/ui/error-details";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { Ban, ArrowDownAZ, ArrowDownZA, ArrowDownWideNarrow, ArrowDownNarrowWide } from "lucide-react";
import { useEffect, useState } from "react";
import { parseAlphabetSelections, toggleAlphabetSelection } from "@/lib/alphabet-selections";
import { createBreadcrumbRenderers } from "@/canvas/top/breadcrumb-renderers";
import { BrowseQueryTreeCanvas, BrowseGroupsCanvas, BrowseChatCanvas, BrowseResultsCanvas } from "@/canvas/tab/browse/page";
import { ResultsPageNavigation } from "./results-page-navigation";
import { QueryTreeResizeHandle } from "./query-tree-resize-handle";
import { ViewTabCanvas } from "@/canvas/tab/view/page";
import { AnalyzeTabCanvas } from "@/canvas/tab/analyze/page";

import { RESULTS_PAGE_SIZE_STORAGE_KEY } from "@/canvas/sheet/settings";

import { IncompleteWidgetIndicator, CombinedIncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";


import maestroLanguages from "@/data/maestro-languages.json";

import { ButtonGroup } from "@/components/ui/button-group";

import { Separator } from "@/components/ui/separator";

import { Toggle } from "@/components/ui/toggle";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { Code2, Tag, Tags, ListTree, X } from "lucide-react";
import { shortenCount } from "@/lib/utils";
import { formatPagePosition } from "@/canvas/utils/pagination";

import { maestroStorageSet } from "@/lib/maestro-storage";

import { CenterPaneFrame, CenterPaneBody } from "@/canvas/workspace-pane-shells";
import { CodeBlock } from "@/components/ui/code-block";
import { isRibbonQueryFormat, RIBBON_QUERY_FORMATS, PROVIDER_QUERY_KINDS, ribbonQuerySource } from "@/lib/ribbon-query-source";
import type { ProviderKind } from "@/lib/provider-catalog-xslt";
import { ValidationNotice } from "@/components/ui/validation-notice";

import xmlFormat from "xml-formatter";

// SPARQL shares enough query syntax with SQL for useful keyword/string highlighting.

const MAESTRO_ALPHABET_LANGUAGES = maestroLanguages;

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
const RDFS_LABEL_URI = "http://www.w3.org/2000/01/rdf-schema#label";

/** Common RDF vocabulary properties used as human-readable names or labels. */
const TEXT_SEARCH_NAME_PROPERTIES = [
  { label: "rdfs:label", description: "RDF Schema label", uri: RDFS_LABEL_URI },
  { label: "skos:prefLabel", description: "Preferred label", uri: "http://www.w3.org/2004/02/skos/core#prefLabel" },
  { label: "foaf:name", description: "FOAF name", uri: "http://xmlns.com/foaf/0.1/name" },
  { label: "schema:name", description: "Schema.org name", uri: "https://schema.org/name" },
  { label: "dcterms:title", description: "Dublin Core title", uri: "http://purl.org/dc/terms/title" },
  { label: "dc:title", description: "Dublin Core title (legacy)", uri: "http://purl.org/dc/elements/1.1/title" },
  { label: "vcard:fn", description: "Formatted name", uri: "http://www.w3.org/2006/vcard/ns#fn" },
  { label: "foaf:nick", description: "Nickname", uri: "http://xmlns.com/foaf/0.1/nick" },
  { label: "schema:alternateName", description: "Alternative name", uri: "https://schema.org/alternateName" },
  { label: "skos:altLabel", description: "Alternative label", uri: "http://www.w3.org/2004/02/skos/core#altLabel" },
  { label: "skos:hiddenLabel", description: "Hidden label", uri: "http://www.w3.org/2004/02/skos/core#hiddenLabel" },
  { label: "schema:name (HTTP)", description: "Schema.org HTTP namespace", uri: "http://schema.org/name" },
  { label: "schema:alternateName (HTTP)", description: "Schema.org HTTP namespace", uri: "http://schema.org/alternateName" },
] as const;

import type { WorkspaceController } from "@/canvas/utils/workspace-controller";

/** Shared query-context diagnostic furniture, including existing dismissal behavior. */
export function QueryContextValidationNotice({ workspace }: { workspace: WorkspaceController }) {
  const [dismissedQueryValidation, setDismissedQueryValidation] = useState("");
  const contextReportKey = `${workspace.queryXml}::${workspace.historyBookmarkId ?? ""}`;
  const showingContextValidation = workspace.workspaceTab === "analyze" ||
    (workspace.workspaceTab === "view" && workspace.viewPanel !== "providers");
  const contextValidation = showingContextValidation ? workspace.queryContextReport : null;
  const contextValidationPending = showingContextValidation && workspace.queryContextLoading;
  const contextValidationProblem = showingContextValidation ? workspace.queryContextError : "";
  return showingContextValidation ? <div className="shrink-0 px-4 pb-2">
    {contextValidationPending && <p role="status" className="py-2 text-xs text-muted-foreground"><ElapsedStatus label="Validating query context" category="other" operationClock={workspace.queryContextClock} /></p>}
    {contextValidationProblem && <ErrorDetails prefix="Query SHACL validation" error={contextValidationProblem} />}
    {contextReportKey !== dismissedQueryValidation &&
      <ValidationNotice report={contextValidation} onDismiss={() => setDismissedQueryValidation(contextReportKey)} />}
  </div> : null;
}

/** UI owned by CenterCanvasPanel. State and commands come from the shared workspace controller. */
export function CenterCanvasPanel({ workspace }: { workspace: WorkspaceController }) {
  const [inspectorProviderKind, setInspectorProviderKind] = useState<ProviderKind>("policies");
  const [ribbonInspectorXml,setRibbonInspectorXml]=useState(false);
  const [liveQueryXmlEditing, setLiveQueryXmlEditing] = useState(false);
  const [liveQueryXmlDraft, setLiveQueryXmlDraft] = useState("");
  const [liveQueryXmlError, setLiveQueryXmlError] = useState("");
  const {
    activeBreadcrumbIndex,
    activeLeafId,
    activeQueryIdentityRef,
    alphabetCounts,
    alphabetError,
    alphabetIndex,
    alphabetLabelUris,
    alphabetQueryXml,
    alphabetSparql,
    analysisColumnWidths,
    analysisError,
    analysisLoading,
    analysisRowKeys,
    analysisSelectedKeys,
    analysisSelectionPageKey,
    analysisTable,
    analysisValuesError,
    analyzeBreadcrumbTrail,
    analyzeHistogram,
    analyzeTableHeaderNodes,
    assistantPendingPrompt,
    assistantPromptDraft,
    assistantPromptIdRef,
    authSession,
    availableCompareFacets,
    centralPaneRef,
    centralTab,
    changeResultsPage,
    checkSelectedGraphServer,
    checkingEndpointIds,
    chooseFctEndpoint,
    discoveredViews,
    effectiveCompareFacet,
    effectivePageSize,
    effectiveResultsTotalCount,
    endpointReadyForQuery,
    expandedUris,
    facetHoverPreview,
    fctEndpoints,
    groupBatchSize,
    groupByBeforeCodeViewRef,
    groupByOptions,
    groupByPropertyUri,
    groupCardRefs,
    groupHasMoreBatches,
    groupMembers,
    groupUiPage,
    groupValues,
    groupValuesError,
    groupValuesLoading,
    histogramColumns,
    initialBrowseTriggered,
    isCompareAnalysis,
    isLoadingAlphabet,
    isRootView,
    isSearching,
    liveQueryHasText,
    navigateResultBadge,
    personalSparqlEndpoint,
    preferredAlphabetLanguage,
    prettyQueryXml,
    querySourceFormat,
    queryTree,
    queryTreeHeightPercent,
    queryTreeOpen,
    readyAnalysisValues,
    renderQueryNode,
    resetQuery,
    results,
    resultsBatchRequestPending,
    resultsBatchSize,
    resultsListValuesSparql,
    resultsListValuesXml,
    resultsLoadedQueryIdentityRef,
    resultsPageComplete,
    resultsPageSize,
    resultsPageSizeOptions,
    resultsRawResponse,
    resultsUiPage,
    search,
    searchError,
    searchNode,
    selectedAnalysisUri,
    selectedEndpointId,
    selectedGroupByOption,
    selectedNamePropertyUris,
    selectedUri,
    selectedView,
    selectedViewUri,
    setAnalysisSelection,
    setAssistantPendingPrompt,
    setAssistantPromptDraft,
    setCentralTab,
    setCompareFacet,
    setExpandedUris,
    setGroupBatchOffset,
    setGroupBatchSize,
    setGroupByPropertyUri,
    setGroupHasMoreBatches,
    setGroupUiPage,
    setGroupValues,
    setNodeAttribute,
    setPropertyValue,
    setQuerySourceFormat,
    setQueryTreeHeightPercent,
    setQueryTreeOpen,
    setResults,
    setResultsPage,
    setResultsPageSize,
    setResultsUiPage,
    setRoleValue,
    setSearch,
    setSearchPipelineRun,
    setSelectedUri,
    setSelectedViewUri,
    setShowResultBadges,
    setWorkspaceTab,
    showResultBadges,
    sourceSparql,
    sparqlExecutionAddr,
    toggleAnalysisRow,
    tutorialMode,
    uriNode,
    urlStateInitialized,
    viewDiscoveryError,
    viewDiscoveryLoading,
    viewProvider,
    viewProviderCount,
    viewProviderError,
    viewProviderHtml,
    viewProviderLoading,
    viewHtml,
    viewRenderError,
    visibleGroupValues,
    visibleResultsPage,
    workspaceTab,
  } = workspace;
  const ribbonSource = centralTab === "view-query" && isRibbonQueryFormat(querySourceFormat)
    ? ribbonQuerySource({ format: querySourceFormat, session: workspace.authSession, tree: workspace.queryTree,
        endpoints: workspace.fctEndpoints, batchSize: workspace.resultsBatchSize, limits: workspace.ribbonDiscoveryLimits, providerKind: inspectorProviderKind,
        analysisClasses: workspace.ribbonInspectorAnalysisClasses, contextualProviders: workspace.ribbonInspectorProviders })
    : null;
  const isLiveBrowseQueryXml = workspaceTab === "browse" && centralTab === "view-query" &&
    querySourceFormat === "xml" && !ribbonSource;
  const findBrowseView = (nodes: typeof queryTree.children): (typeof queryTree.children)[number] | null => {
    for (const node of nodes) {
      if (node.name === "view") return node;
      const nested = findBrowseView(node.children);
      if (nested) return nested;
    }
    return null;
  };
  const browseView = findBrowseView(queryTree.children);
  const browseRootId = queryTree.attributes.id ?? "a";
  const rankSortExpression = `<LONG::IRI_RANK>(?${browseRootId})`;
  const rootPropertyNodeIds = new Map(queryTree.children
    .filter(node => node.name === "property" && node.attributes.iri && node.attributes.useAsLabel === "true")
    .map(node => [node.attributes.iri, node.id] as const));
  const selectedRootLabelNodeIds = selectedNamePropertyUris
    .map(uri => rootPropertyNodeIds.get(uri)).filter((id): id is string => Boolean(id));
  const labelSortExpression = selectedRootLabelNodeIds.length
    ? `ROOT_LABEL(?${browseRootId}, ${selectedRootLabelNodeIds.map(id => `?${id}`).join(", ")})`
    : "";
  const browseSortAsc = browseView?.attributes["sort-asc"]?.trim() ?? "";
  const browseSortDesc = browseView?.attributes["sort-desc"]?.trim() ?? "";
  const activeBrowseSort = browseSortDesc === rankSortExpression ? "rank-desc"
    : browseSortAsc === rankSortExpression ? "rank-asc"
    : browseSortDesc === labelSortExpression && labelSortExpression ? "label-desc"
    : browseSortAsc === labelSortExpression && labelSortExpression ? "label-asc" : "";
  useEffect(() => {
    if (workspaceTab !== "browse" || centralTab !== "results" || !browseView ||
        browseSortAsc || browseSortDesc) return;
    workspace.setBrowseSort(rankSortExpression, true);
  }, [workspaceTab, centralTab, queryTree, browseView, browseSortAsc, browseSortDesc, rankSortExpression, workspace.setBrowseSort]);

  useEffect(() => {
    if (workspaceTab !== "browse" || centralTab !== "results" || !browseView) return;
    const descendingLabel = browseSortDesc.startsWith("ROOT_LABEL(");
    const ascendingLabel = browseSortAsc.startsWith("ROOT_LABEL(");
    if (!descendingLabel && !ascendingLabel) return;
    // Keep label sorting tied to the properties currently selected in the
    // root breadcrumb; if none remain resolvable, return to the rank default.
    if (!labelSortExpression) {
      workspace.setBrowseSort(rankSortExpression, true);
      return;
    }
    const current = descendingLabel ? browseSortDesc : browseSortAsc;
    if (current !== labelSortExpression)
      workspace.setBrowseSort(labelSortExpression, descendingLabel);
  }, [workspaceTab, centralTab, browseView, browseSortAsc, browseSortDesc, labelSortExpression, rankSortExpression, workspace.setBrowseSort]);

  const { renderScopeValueBadge, renderRootBreadcrumb, renderPathBreadcrumb } = createBreadcrumbRenderers(workspace);
  return (
<CenterPaneFrame defaultSize={workspaceTab === "browse" ? 45 : 75}>
            <CenterPaneBody paneRef={centralPaneRef}>
              <div className={`group/header shrink-0 border-b px-3 pb-3 pt-0 ${centralTab === "chat" || workspaceTab !== "browse" ? "hidden" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">
                  <span className="shrink-0 text-muted-foreground">
                    <CombinedIncompleteWidgetIndicator sources={[centralTab === "groups" ? "groups" : "results", "ResultsTotalCount"]} /> Group <strong className="font-semibold text-foreground">{effectiveResultsTotalCount !== null ? shortenCount(effectiveResultsTotalCount) : "many"}</strong> results by:
                  </span>
                  <div className="flex min-w-[8rem] max-w-full flex-1 items-center">
                    <Select value={groupByPropertyUri || "__maestro_none__"} disabled={groupByOptions.length <= 1} onValueChange={(key) => {
                      const value = key === "__maestro_none__" ? "" : key;
                      setGroupByPropertyUri(value);
                      setCentralTab(value ? "groups" : "results");
                    }}>
                      <SelectTrigger id="groups-property-select" aria-label="Group results by property" className="h-9 text-sm"><SelectValue /></SelectTrigger>
                      <SelectContent>{groupByOptions.map(option => <SelectItem key={option.key || "none"} value={option.key || "__maestro_none__"}>{option.label}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <label htmlFor="results-page-size" className="shrink-0 text-muted-foreground">in pages of</label>
                  <Select value={String(effectivePageSize)} disabled={isSearching} onValueChange={(value) => {
                      const nextSize = Number(value);
                      if (!resultsPageSizeOptions.includes(nextSize)) return;
                      try { maestroStorageSet(RESULTS_PAGE_SIZE_STORAGE_KEY, String(nextSize)); } catch { /* Storage may be disabled. */ }
                      setResultsPageSize(nextSize); setResultsUiPage(0); setGroupUiPage(0);
                    }}>
                    <SelectTrigger id="results-page-size" aria-label="Results page size" className="h-9 w-auto shrink-0 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>{resultsPageSizeOptions.map(size => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}</SelectContent>
                  </Select>
                  {selectedGroupByOption ? <><span aria-hidden="true" className="mx-1 h-6 border-l border-border" /><span className="shrink-0 text-muted-foreground">{groupValuesLoading ? "…" : `${visibleGroupValues.length} ${visibleGroupValues.length === 1 ? "group" : "groups"}`}</span></> : null}
                </div>
              </div>

              {/* An active alphabet restriction must remain visible and toggleable even when
                  subsequent filters eliminate its count or the grouped count request fails. */}
              {workspaceTab === "browse" && centralTab === "results" && (Object.values(alphabetCounts).some(count => count > 0) || isLoadingAlphabet || Boolean(alphabetIndex)) && (
                <div id="maestro-alphabet" className="flex shrink-0 flex-wrap items-center gap-1 border-b px-3 py-2" aria-label="Alphabetical browse by selected label properties">
                  {!isLoadingAlphabet && <IncompleteWidgetIndicator source="alphabet" />}
                  <ToggleGroup type="multiple" value={parseAlphabetSelections(alphabetIndex).map(value => value.replace(/^!/, ""))} onValueChange={() => {}} className="flex flex-wrap items-center gap-1">
                  {Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ").filter((letter) => (alphabetCounts[letter] ?? 0) > 0 || parseAlphabetSelections(alphabetIndex).some((value) => value === letter || value === `!${letter}`)).map((letter) => (
                    <ToggleGroupItem unstyled key={letter} value={letter} type="button" title={`Letter ${letter}; Shift-click excludes the letter; multiple selections are OR`} aria-label={`Letter ${letter}: ${alphabetCounts[letter] === undefined ? "count unavailable" : `${alphabetCounts[letter]} results`}`} aria-pressed={parseAlphabetSelections(alphabetIndex).some((value) => value === letter || value === `!${letter}`)}
                      disabled={!alphabetCounts[letter] && !parseAlphabetSelections(alphabetIndex).some((value) => value === letter || value === `!${letter}`)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40 ${parseAlphabetSelections(alphabetIndex).some((value) => value === letter || value === `!${letter}`) ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" : "border-border hover:bg-accent hover:text-accent-foreground"}`}
                      onClick={(event) => {
                        setNodeAttribute("query-view", "indexLabels", alphabetLabelUris);
                        setNodeAttribute("query-view", "index", toggleAlphabetSelection(alphabetIndex, letter, event.shiftKey) || null);
                        setResultsUiPage(0); setResults([]); setResultsPage(resultsBatchSize, 0);
                      }}>
                      <span className="font-medium">{parseAlphabetSelections(alphabetIndex).includes(`!${letter}`) ? <><span className="inline-flex items-center gap-1.5"><Ban aria-label="Excluded" className="size-3.5 shrink-0" />{letter}</span></> : letter}</span>
                      <Separator orientation="vertical" className="mx-1 h-4 bg-current opacity-30 data-vertical:self-center" />
                      <span className={`tabular-nums font-normal ${parseAlphabetSelections(alphabetIndex).some((value) => value === letter || value === `!${letter}`) ? "text-primary-foreground/65" : "text-muted-foreground"}`}>{alphabetCounts[letter] === undefined ? "…" : shortenCount(alphabetCounts[letter])}</span>
                    </ToggleGroupItem>
                  ))}
                  </ToggleGroup>
                  {isLoadingAlphabet && <span className="text-xs text-muted-foreground"><ElapsedStatus label="Fetching alphabet" category="alphabet" operationClock={workspace.alphabetOperationClock ?? undefined} requestWaves={1} /></span>}
                  
                </div>
              )}

              {workspaceTab === "browse" && ((centralTab === "results" && (resultsUiPage > 0 || results.length > resultsPageSize ||
                (effectiveResultsTotalCount === null && !resultsPageComplete && results.length > 0) ||
                (effectiveResultsTotalCount !== null && effectiveResultsTotalCount > resultsPageSize)) ||
                centralTab === "groups" && selectedGroupByOption && (groupValues.length > resultsPageSize || groupHasMoreBatches))) && (
                <ResultsPageNavigation position={centralTab === "groups"
                      ? formatPagePosition(groupUiPage, Math.max(1, Math.ceil(groupValues.length / resultsPageSize)), groupHasMoreBatches)
                      : effectiveResultsTotalCount === null
                        ? formatPagePosition(resultsUiPage, resultsPageComplete ? Math.max(1, Math.ceil(results.length / resultsPageSize)) : null)
                        : formatPagePosition(resultsUiPage, Math.max(1, Math.ceil(effectiveResultsTotalCount / resultsPageSize)))}
                    onPrevious={() => {
                        if (centralTab === "groups") setGroupUiPage((page) => Math.max(0, page - 1));
                        else changeResultsPage(-1);
                    }}
                    previousDisabled={(centralTab === "groups" ? groupUiPage === 0 : resultsUiPage === 0) || isSearching || groupValuesLoading}
                    onNext={() => {
                        if (centralTab === "groups") {
                          const nextPage = groupUiPage + 1;
                          setGroupUiPage(nextPage);
                          if ((nextPage + 1) * resultsPageSize > groupValues.length && groupHasMoreBatches) {
                            setGroupBatchOffset(groupValues.length);
                          }
                        } else changeResultsPage(1);
                    }}
                    nextDisabled={isSearching || groupValuesLoading || (centralTab === "groups"
                        ? ((groupUiPage + 1) * resultsPageSize >= groupValues.length && !groupHasMoreBatches)
                        : effectiveResultsTotalCount === null
                          ? (results.length <= (resultsUiPage + 1) * resultsPageSize && (resultsPageComplete || resultsBatchRequestPending.current))
                          : resultsUiPage + 1 >= Math.ceil(effectiveResultsTotalCount / resultsPageSize))}/>
              )}
              <QueryContextValidationNotice workspace={workspace} />
              <ViewTabCanvas workspace={workspace} />
              <AnalyzeTabCanvas workspace={workspace} />

              <BrowseResultsCanvas workspace={workspace} />

              <BrowseChatCanvas workspace={workspace} />

              <BrowseGroupsCanvas workspace={workspace} />

              {centralTab === "view-query" && (
                <div
                  id="central-panel-view-query"
                  role="tabpanel"
                  aria-labelledby="central-tab-view-query"
                  className="min-h-0 flex-1 overflow-auto p-3"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <ButtonGroup aria-label="Query source format" className="flex h-auto min-w-0 flex-wrap gap-1">
                      <Toggle pressed={querySourceFormat === "xml"} onPressedChange={(pressed) => { if (pressed) { setQuerySourceFormat("xml"); } }} className="rounded-none border-0 px-3 py-1.5 text-xs">XML</Toggle>
                      <Toggle pressed={querySourceFormat === "sparql"} onPressedChange={(pressed) => { if (pressed) { setQuerySourceFormat("sparql"); } }} className="rounded-none border-0 px-3 py-1.5 text-xs">SPARQL</Toggle>
                      <Toggle pressed={querySourceFormat === "alphabet-xml"} onPressedChange={(pressed) => { if (pressed) { setQuerySourceFormat("alphabet-xml"); } }} className="rounded-none border-0 px-3 py-1.5 text-xs">Alphabet XML</Toggle>
                      <Toggle pressed={querySourceFormat === "alphabet-sparql"} onPressedChange={(pressed) => { if (pressed) { setQuerySourceFormat("alphabet-sparql"); } }} className="rounded-none border-0 px-3 py-1.5 text-xs">Alphabet SPARQL</Toggle>
                      {showResultBadges && <>
                        <Toggle pressed={querySourceFormat === "list-values-xml"} onPressedChange={(pressed) => { if (pressed) { setQuerySourceFormat("list-values-xml"); } }} className="h-auto min-w-0 whitespace-normal rounded-none border-0 px-3 py-1.5 text-xs">Merged Values XML</Toggle>
                        <Toggle pressed={querySourceFormat === "list-values-sparql"} onPressedChange={(pressed) => { if (pressed) { setQuerySourceFormat("list-values-sparql"); } }} className="h-auto min-w-0 whitespace-normal rounded-none border-0 px-3 py-1.5 text-xs">Merged Values SPARQL</Toggle>
                      </>}
                      <Toggle pressed={querySourceFormat === "response"} onPressedChange={(pressed) => { if (pressed) { setQuerySourceFormat("response"); } }} className="rounded-none border-0 px-3 py-1.5 text-xs">FCT response</Toggle>
                      {RIBBON_QUERY_FORMATS.map(({ value, label }) => <Toggle key={value} pressed={querySourceFormat === value}
                        onPressedChange={(pressed) => { if (pressed) setQuerySourceFormat(value); }}
                        className="h-auto min-w-0 whitespace-normal rounded-none border-0 px-3 py-1.5 text-xs">{label}</Toggle>)}
                    </ButtonGroup>
                    <button type="button" onClick={() => { setCentralTab(groupByPropertyUri ? "groups" : "results"); setQueryTreeOpen(true); }} className="rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-accent">Back to Query</button>
                    {isLiveBrowseQueryXml && liveQueryXmlEditing && <div className="ml-auto flex shrink-0 items-center gap-2">
                      <button type="button" onClick={() => {
                        try {
                          workspace.applyLiveQueryXml(liveQueryXmlDraft);
                          setLiveQueryXmlEditing(false);
                          setLiveQueryXmlError("");
                        } catch (error) {
                          setLiveQueryXmlError(error instanceof Error ? error.message : String(error));
                        }
                      }} className="rounded-md border border-input bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90">Update</button>
                      <button type="button" onClick={() => { setLiveQueryXmlEditing(false); setLiveQueryXmlDraft(""); setLiveQueryXmlError(""); }}
                        className="rounded-md border border-input px-3 py-1.5 text-xs hover:bg-accent">Cancel</button>
                    </div>}
                    </div>
                  </div>
                  {ribbonSource && <div className="mb-2 space-y-1 text-xs text-muted-foreground">
                    {querySourceFormat === "providers-sparql" && <label className="flex flex-wrap items-center gap-2">
                      Provider catalog
                      <select aria-label="Provider catalog" value={inspectorProviderKind}
                        onChange={event => { const kind = PROVIDER_QUERY_KINDS.find(item => item.value === event.target.value); if (kind) setInspectorProviderKind(kind.value); }}
                        className="rounded-md border border-input bg-background px-2 py-1 text-foreground">
                        {PROVIDER_QUERY_KINDS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
                      </select>
                    </label>}
                    {ribbonSource.xml && <div className="flex items-center gap-1" aria-label="Provider query source"><Toggle pressed={ribbonInspectorXml} onPressedChange={pressed=>{if(pressed)setRibbonInspectorXml(true);}}>XML</Toggle><Toggle pressed={!ribbonInspectorXml} onPressedChange={pressed=>{if(pressed)setRibbonInspectorXml(false);}}>SPARQL</Toggle></div>}
                    <p>{ribbonSource.note}</p>
                    {ribbonSource.addr && <p className="break-all">Execution address: {ribbonSource.addr}</p>}
                  </div>}
                  {isLiveBrowseQueryXml && liveQueryXmlEditing && liveQueryXmlError && <p role="alert" className="mb-2 text-xs text-destructive">{liveQueryXmlError}</p>}
                  <CodeBlock
                    className={`h-full min-h-0 ${isLiveBrowseQueryXml && !liveQueryXmlEditing ? "cursor-pointer" : ""}`}
                    onClick={(event) => {
                      if (!isLiveBrowseQueryXml || liveQueryXmlEditing) return;
                      if ((event.target as HTMLElement).closest("button, a")) return;
                      setLiveQueryXmlDraft(prettyQueryXml);
                      setLiveQueryXmlError("");
                      setLiveQueryXmlEditing(true);
                    }}
                    title={isLiveBrowseQueryXml && !liveQueryXmlEditing ? "Click to edit the live FCT query XML" : undefined}
                    editable={isLiveBrowseQueryXml && liveQueryXmlEditing}
                    onChange={isLiveBrowseQueryXml && liveQueryXmlEditing ? setLiveQueryXmlDraft : undefined}
                    executionAddr={querySourceFormat === "sparql" ? sparqlExecutionAddr : ribbonSource ? ribbonSource.addr : queryTree.attributes.addr}
                    language={((ribbonSource?.xml && ribbonInspectorXml) || querySourceFormat === "xml" || querySourceFormat === "alphabet-xml" || querySourceFormat === "list-values-xml" || querySourceFormat === "response") ? "xml" : "sparql"}
                    code={isLiveBrowseQueryXml && liveQueryXmlEditing ? liveQueryXmlDraft : ribbonSource ? (ribbonInspectorXml && ribbonSource.xml ? ribbonSource.xml : ribbonSource.code) : querySourceFormat === "xml" ? prettyQueryXml
                      : querySourceFormat === "sparql" ? sourceSparql
                      : querySourceFormat === "alphabet-xml" ? xmlFormat(alphabetQueryXml, { indentation: "  " })
                      : querySourceFormat === "list-values-xml" && showResultBadges ? (resultsListValuesXml ? xmlFormat(resultsListValuesXml, { indentation: "  " }) : "<!-- No Merged Values XML source was generated. The page may have no eligible URI/literal terms; inspect browser diagnostics if unexpected. -->")
                      : querySourceFormat === "list-values-sparql" && showResultBadges ? resultsListValuesSparql
                      : querySourceFormat === "response" ? resultsRawResponse
                      : alphabetSparql}
                    filename={ribbonSource ? (ribbonInspectorXml && ribbonSource.xml ? ribbonSource.filename.replace(/\.sparql$/, ".xml") : ribbonSource.filename) : querySourceFormat === "xml" ? "fct-query.xml"
                      : querySourceFormat === "sparql" ? "query.sparql"
                      : querySourceFormat === "alphabet-xml" ? "alphabet-query.xml"
                      : querySourceFormat === "list-values-xml" && showResultBadges ? "results-merge-values.xml"
                      : querySourceFormat === "list-values-sparql" && showResultBadges ? "results-merge-values.sparql"
                      : querySourceFormat === "response" ? "results-fct-response.xml"
                      : "alphabet-query.sparql"}
                  />
                </div>
              )}
              {/* Drag the separator to resize the Results / Query Tree split. */}
              {workspaceTab === "browse" && queryTreeOpen && <QueryTreeResizeHandle centralPaneRef={centralPaneRef} queryTreeHeightPercent={queryTreeHeightPercent} setQueryTreeHeightPercent={setQueryTreeHeightPercent} />}
              {/* Query Tree pane: its height is user-resizable and persisted in IndexedDB. */}
              <BrowseQueryTreeCanvas workspace={workspace} />
              {workspaceTab === "browse" && <div className="group/header shrink-0 border-t bg-muted p-3">
                {centralTab === "chat" ? (
                  <div id="maestro-assistant-composer-slot" className="w-full" />
                ) : (<>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <input
                      onFocus={() => setCentralTab("chat")}
                      aria-label="Ask the assistant"
                      placeholder="Message Maestro…"
                      value={assistantPromptDraft}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setAssistantPromptDraft(value);
                        if (value.length > 0) setCentralTab("chat");
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.shiftKey) return;
                        event.preventDefault();
                        const text = assistantPromptDraft.trim();
                        if (!text) return;
                        const id = ++assistantPromptIdRef.current;
                        setAssistantPendingPrompt({ id, text });
                        setAssistantPromptDraft("");
                        setCentralTab("chat");
                      }}
                      className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  <ButtonGroup
                    aria-label="Results sorting, badges, and query inspector"
                    className="inline-flex min-w-0 shrink-0 items-center overflow-hidden rounded-md border border-input bg-background [&>*+*]:border-l [&>*+*]:border-input [&>button]:rounded-none [&>button]:border-0 [&>button]:shadow-none"
                  >
                    {workspaceTab === "browse" && centralTab === "results" && <>
                      <Tooltip><TooltipTrigger render={<Toggle pressed={activeBrowseSort === "label-desc"} disabled={!labelSortExpression}
                        onPressedChange={pressed => { if (pressed) workspace.setBrowseSort(labelSortExpression, true); }}
                        className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                        aria-label="Sort by selected root label properties descending" data-maestro-browse-sort="label-desc"><ArrowDownAZ aria-hidden="true" className="size-4" /></Toggle>} /><TooltipContent>{labelSortExpression ? "Sort by the selected root label properties (descending)" : "Select label properties in the root breadcrumb to enable label sorting"}</TooltipContent></Tooltip>
                      <Tooltip><TooltipTrigger render={<Toggle pressed={activeBrowseSort === "label-asc"} disabled={!labelSortExpression}
                        onPressedChange={pressed => { if (pressed) workspace.setBrowseSort(labelSortExpression, false); }}
                        className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                        aria-label="Sort by selected root label properties ascending" data-maestro-browse-sort="label-asc"><ArrowDownZA aria-hidden="true" className="size-4" /></Toggle>} /><TooltipContent>Sort by the selected root label properties (ascending)</TooltipContent></Tooltip>
                      <Tooltip><TooltipTrigger render={<Toggle pressed={activeBrowseSort === "rank-desc"}
                        onPressedChange={pressed => { if (pressed) workspace.setBrowseSort(rankSortExpression, true); }}
                        className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                        aria-label="Sort by IRI rank descending" data-maestro-browse-sort="rank-desc"><ArrowDownWideNarrow aria-hidden="true" className="size-4" /></Toggle>} /><TooltipContent>Sort by IRI_RANK (descending)</TooltipContent></Tooltip>
                      <Tooltip><TooltipTrigger render={<Toggle pressed={activeBrowseSort === "rank-asc"}
                        onPressedChange={pressed => { if (pressed) workspace.setBrowseSort(rankSortExpression, false); }}
                        className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                        aria-label="Sort by IRI rank ascending" data-maestro-browse-sort="rank-asc"><ArrowDownNarrowWide aria-hidden="true" className="size-4" /></Toggle>} /><TooltipContent>Sort by IRI_RANK (ascending)</TooltipContent></Tooltip>
                    </>}
                    <Tooltip>
                      <TooltipTrigger render={
                        <Toggle
                          pressed={queryTreeOpen}
                          onPressedChange={setQueryTreeOpen}
                          className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                          aria-label={queryTreeOpen ? "Hide Query Tree" : "Show Query Tree"}
                          aria-controls="central-panel-query-tree"
                          aria-expanded={queryTreeOpen}
                        >
                          <ListTree aria-hidden="true" className="size-4" />
                        </Toggle>
                      } />
                      <TooltipContent>{queryTreeOpen ? "Hide Query Tree" : "Show Query Tree"}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger render={
                        <Toggle
                          pressed={showResultBadges}
                          onPressedChange={(pressed) => {
                            setShowResultBadges(pressed);
                            if (!pressed && (querySourceFormat === "list-values-xml" || querySourceFormat === "list-values-sparql")) setQuerySourceFormat("xml");
                            // Badge enrichment independently projects rdf:type; toggling
                            // presentation must not mutate the authoritative FCT query.
                          }}
                          className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                          aria-label={showResultBadges ? "Badges On" : "Badges Off"}
                        >
                          {showResultBadges ? <Tags aria-hidden="true" className="size-4" /> : <Tag aria-hidden="true" className="size-4" />}
                        </Toggle>
                      } />
                      <TooltipContent>{showResultBadges ? "Badges On" : "Badges Off"}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger render={
                        <Toggle
                          pressed={centralTab === "view-query"}
                          onPressedChange={(pressed) => {
                            if (pressed) {
                              groupByBeforeCodeViewRef.current = groupByPropertyUri;
                              setCentralTab("view-query");
                            } else {
                              const retainedGroupBy = groupByBeforeCodeViewRef.current || groupByPropertyUri;
                              if (retainedGroupBy) setGroupByPropertyUri(retainedGroupBy);
                              setCentralTab(retainedGroupBy ? "groups" : "results");
                            }
                          }}
                          className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                          aria-label="View source"
                        >
                          <Code2 aria-hidden="true" className="size-4" />
                        </Toggle>
                      } />
                      <TooltipContent>View source</TooltipContent>
                    </Tooltip>
                  </ButtonGroup>
                </div>
                {searchError && endpointReadyForQuery && <ErrorDetails prefix="Results" error={searchError} className="mt-2" onRetry={() => retryMaestroComponent("results")} />}
                </>)}
              </div>}
            </CenterPaneBody>
            </CenterPaneFrame>
  );
}
