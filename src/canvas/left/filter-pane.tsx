"use client";
import { facetButtonFactory, completeFacetButton } from "@/components/ui/facet-button-factory";
import { ErrorDetails } from "@/components/ui/error-details";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { ElapsedStatus } from "@/components/ui/elapsed-status";

import { FacetProviderIndicator, FacetProviderProgress } from "@/canvas/diagnostics/facet-provider-progress";
import { PersonalWidgetCards } from "@/canvas/left/personal-widget-cards";
import { UI_COMPONENT } from "@/lib/maestro-ui-component-ids";
import { LiveQueryStatusWidget } from "@/canvas/left/status-widget";
import { PropertyUsageWidget } from "@/canvas/left/property-usage-widget";
import { propertyUsageScope } from "@/lib/property-usage-query";
import { usePersonalFacetProviders } from "@/canvas/left/personal-date-facet";
import { FACET_ITEM_GAP_CLASS } from "@/canvas/left/facet-layout";
import { FacetDecorationControl, FacetItemDecoration, useFacetDecorationAction } from "@/lib/facet-decoration-contract";
import { fctTermKey } from "@/canvas/utils/fct-response";

import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { LeftWidgetButtonTray, facetTrayActions, type LeftWidgetTrayAction } from "@/components/ui/left-widget-button-tray";
import { OrUidLabel } from "@/components/ui/or-uid-label";

import { personalFacetInspectorQueries, PersonalRoleWidget } from "@/canvas/left/filter";
import { RDF_TYPE_URI, GROUP_BY_FACET_HIGHLIGHT_CLASSES } from "@/canvas/utils/query-controller";

import { useFacetPresentation, FacetPresentationButton, FacetPresentationSurface } from "@/canvas/left/facet-presentation";
import { categoryTreeNodeKey, type CategoryTreeNode } from "@/canvas/left/filter";

import { FCT_VIEW_TYPES } from "@/lib/fct-view-types";

import { toLabel } from "@/lib/uri-labels";
import { selectedFacetCount } from "@/lib/selected-facet-presentation";

import { buildFctCountSparql } from "@/lib/fct-count-sparql";
import { compileFctXmlToSparql } from "@/lib/fct-sparql-translator";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GraphUriTree, buildGraphUriTree, graphTreeParentKeys } from "@/canvas/left/graph-uri-tree";
import { ButtonGroup } from "@/components/ui/button-group";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

import { Toggle } from "@/components/ui/toggle";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { Bot, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleSlash, List, Network, Trash2, UsersRound, Search, X, ArrowDownAZ, ArrowDownZA, Code2, Palette } from "lucide-react";
import { shortenCount } from "@/lib/utils";
import { formatPagePosition } from "@/canvas/utils/pagination";

import { ALL_GRAPHS } from "@/lib/graph-address-mode";

import { serializeFctQuery, createPersonalFacetValuesQuery, createDistinctCountQuery } from "@/lib/fct-query-api";

import type { FilterPaneWorkspace } from "@/canvas/controllers/workspace-interfaces";

/** Relationships in the active view carrier's sibling set, including the carrier. */
function activeCarrierSiblingProperties(tree: FilterPaneWorkspace["queryTree"], activeLeafId: string | null): string[] {
  if (!activeLeafId) return tree.children.filter(node => node.name === "property" || node.name === "property-of")
    .map(node => node.attributes.iri).filter(Boolean);
  function find(nodes: typeof tree.children): string[] | null {
    for (const node of nodes) {
      if (node.id === activeLeafId) return nodes.filter(item => item.name === "property" || item.name === "property-of")
        .map(item => item.attributes.iri).filter(Boolean);
      const result = find(node.children);
      if (result) return result;
    }
    return null;
  }
  return find(tree.children) ?? [];
}

/** The inspector shows the actual FCT XML and compiled SPARQL for both
 * the facet view and its list-count variant. No execution happens in the
 * inspector; SPARQL tabs retain CodeBlock's Execute-in-Virtuoso action. */
function facetQueryInspectorTabs(xml: string, key: string) {
  const compile = (value: string): string => {
    try { return compileFctXmlToSparql(value).query; }
    catch (error) { return `# SPARQL compilation failed: ${error instanceof Error ? error.message : String(error)}`; }
  };
  const countXml = xml.replace(/(<view\b[^>]*\btype=")[^"]+("[^>]*>)/, "$1list-count$2");
  return [
    { id: `${key}-sparql`, label: "SPARQL", query: compile(xml), filename: `${key}.sparql`, language: "sparql" as const },
    { id: `${key}-count-xml`, label: "List-count XML", query: countXml, filename: `${key}-list-count.xml`, language: "xml" as const },
    { id: `${key}-count-sparql`, label: "List-count SPARQL", query: compile(countXml), filename: `${key}-list-count.sparql`, language: "sparql" as const },
  ];
}

export function FilterWorkspaceContent({ workspace }: { workspace: FilterPaneWorkspace }) {
  const [graphTreeMode, setGraphTreeMode] = useState(false);
  const [expandedGraphNodes, setExpandedGraphNodes] = useState<Set<string>>(() => new Set());
  const {
    FACET_PAGE_SIZE,
    activeLeafId,
    activePropertyFilters,
    propertyFacets,
    setPersonalDateRange,
    activeRoleFilters,
    autoConfiguredFacetKeys,
    beginFacetHoverPreview,
    bindGraph,
    categoriesIncomplete,
    categoriesTreeMode,
    startCategoryNameSearch,
    categoriesWidgetRef,
    categoryPageCount,
    categoryTreeAllCollapsed,
    categoryTreeRoots,
    categoryTreePages,
    selectedCategoryTreeRoots,
    categoryTreeParentKeys,
    centralTab,
    classFacetError,
    classFacetWarning,
    classFacets,
    classesPage,
    clearGraph,
    clearTutorialPreview,
    defaultLeftTab,
    deleteNode,
    endpointReadyForQuery,
    expandedCategoryNodes,
    facetHoverPreview,
    focusWidgetsSuppressed,
    graphFacets,
    graphHasMore,
    graphListSparql,
    graphListError,
    graphPageCount,
    graphSort,
    graphSortPickerExpanded,
    graphsPage,
    groupByOptions,
    groupByPropertyUri,
    workspaceTab,
    groupedRoleUri,
    handleFacetShiftClick,
    isFacetExcluded,
    isGroupByCategory,
    isLoadingClasses,
    isLoadingCategoryTree,
    isLoadingGraphs,
    leftPanelLimit,
    leftWidgetLimits,
    navigateToPropertyPath,
    navigatePropertyUsage,
    pagedUnselectedClasses,
    personalRoleFacetNodes,
    queryRefreshRevision,
    queryTree,
    recordStatus,
    queryWithoutPagingXml,
    roleWidgetCardRefs,
    roleWidgetStatuses,
    scrollToGroupForFacetValue,
    selectedClassDisplayFacets,
    unselectedClassDisplayFacets,
    selectedClasses,
    setCentralTab,
    setClassesPage,
    setExpandedCategoryNodes,
    setGraphSort,
    setGraphSortPickerExpanded,
    setGraphsPage,
    setGroupByPropertyUri,
    setPersonalNumericRange,
    setQueryAttribute,
    setRoleWidgetStatuses,
    showClassResults,
    toggleClass,
    visibleClassDisplayFacets,
  } = workspace;
  // Sorting is presentation-only. Do not rerun the SPARQL query when a sort
  // control changes; the lightweight graph projection does not fetch counts.
  // Discover presentation providers for the *existing* Personal facet widgets.
  // A provider never contributes a second standalone facet card.
  const temporalProperties = workspace.personalWidgets.map(widget => widget.uri);
  // Do not rediscover a numeric policy from stale Personal facet rows while
  // viewing the policy library's own FCT query.
  const liveFacetQueryXml = workspace.populationExecutionXml;
  // Evidence from an earlier query must not authorize widgets on a new scope.
  // An ordinary refresh of the same query keeps its previous evidence.
  const datatypeEvidence = Object.fromEntries(workspace.personalWidgets.map(widget => [
    widget.uri, widget.datatypeEvidenceScope === liveFacetQueryXml ? widget.datatypeEvidence ?? [] : [],
  ]));
  const personalFacetProviders = usePersonalFacetProviders(temporalProperties, liveFacetQueryXml, datatypeEvidence, {
    enabled: workspace.accessCapabilities.canUsePersonalStore && workspace.sharedExecutionReady && !workspace.queryExecutionCancelled && defaultLeftTab === "personal",
    sessionKey: workspace.accessController.getSnapshot().context.sessionKey,
    approvalRevision: workspace.policyApprovalRevision,
    refreshRevision: queryRefreshRevision,
    provenanceQueryXml: workspace.queryXml,
    nodes: activePropertyFilters.map(node=>({id:node.id,iri:node.attributes.iri||""})),
    nodeDatatypeEvidence: Object.fromEntries(workspace.personalWidgets.map(widget=>[
      widget.key??widget.uri, widget.datatypeEvidenceScope===liveFacetQueryXml ? widget.datatypeEvidence??[] : [],
    ])),
  });
  useEffect(() => {
    workspace.reportProviderLifecycle(personalFacetProviders.phase);
    return () => workspace.reportProviderLifecycle("unobserved");
  }, [workspace.reportProviderLifecycle, personalFacetProviders.phase]);
  const classPresentation = useFacetPresentation({
    direction: "class", predicate: RDF_TYPE_URI,
    enabled: workspace.accessCapabilities.canUsePersonalStore,
    approvalRevision: workspace.policyApprovalRevision,
    sessionKey: workspace.accessController.getSnapshot().context.sessionKey,
  });
  // The provider declares an existing host capability, not an FCT mutation.
  // An explicit user switch-off wins over the provider default for this scope.
  const manualTreeOverride = useRef(new Set<string>());
  const classTreeScope = `${workspace.accessController.getSnapshot().context.sessionKey}|${classPresentation.provider?.uri??""}|${queryTree.attributes.id??""}`;
  useEffect(() => {
    if (classPresentation.wantsClassTree && !categoriesTreeMode && !manualTreeOverride.current.has(classTreeScope)) {
      setQueryAttribute("classTree", "true");
    }
  }, [classPresentation.wantsClassTree, categoriesTreeMode, classTreeScope, setQueryAttribute]);
  const sortedGraphFacets = useMemo(() => [...graphFacets].sort((a, b) => {
    const comparison = (a.label || a.uri).localeCompare(b.label || b.uri);
    return graphSort === "label-desc" ? -comparison : comparison;
  }), [graphFacets, graphSort]);
  const graphTreeNodes = useMemo(() => buildGraphUriTree(sortedGraphFacets), [sortedGraphFacets]);
  const graphParentKeys = useMemo(() => graphTreeParentKeys(graphTreeNodes), [graphTreeNodes]);
  const graphTreeAllCollapsed = graphParentKeys.length > 0 && graphParentKeys.every((key) => !expandedGraphNodes.has(key));
  const activeGraphPageCount = graphTreeMode ? Math.max(1, Math.ceil(graphTreeNodes.length / FACET_PAGE_SIZE)) : graphPageCount;
  const [categoryInspectorOpen,setCategoryInspectorOpen]=useState(false);
  const categoryDecorationAction=useFacetDecorationAction("class",RDF_TYPE_URI);
  const toggleCategoryTree=()=>{if(categoriesTreeMode)manualTreeOverride.current.add(classTreeScope);
    else manualTreeOverride.current.delete(classTreeScope);
    setQueryAttribute("classTree",categoriesTreeMode?"false":"true");setExpandedCategoryNodes(new Set());setClassesPage(0);};
  const toggleCategoryExpansion=()=>{if(categoryTreeParentKeys.length)setExpandedCategoryNodes(categoryTreeAllCollapsed?new Set(categoryTreeParentKeys):new Set());};
  const toggleCategoryGroup=()=>{if(isGroupByCategory){setGroupByPropertyUri("");setCentralTab("results");}
    else {setGroupByPropertyUri(`forward:${RDF_TYPE_URI}`);setCentralTab("groups");}};
  const categoryActions: LeftWidgetTrayAction[] = [
                            { id: "search", onSelect: startCategoryNameSearch, label: "Search categories by name", icon: <Search className="size-4"/>, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<Search className="size-4" aria-hidden="true" />), {"type":"button", "onClick":(startCategoryNameSearch), "aria-label":"Search for categories by name", "className":"inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100"})} /><TooltipContent>Start a new search for resources by Category name</TooltipContent></Tooltip> },
                            { id: "inspector", onSelect:()=>setCategoryInspectorOpen(true), label: "Inspect Categories query", icon: <Code2 className="size-4"/>, render: <QueryInspectorButton controlledOpen={categoryInspectorOpen} onControlledOpenChange={setCategoryInspectorOpen} query={`${queryWithoutPagingXml(FCT_VIEW_TYPES.CLASSES, false, false)}\n<!-- FCT API option: view=classes; tree relationships are loaded separately -->`} filename="categories-fct-query.xml" countQuery={visibleClassDisplayFacets[0]?.uri ? buildFctCountSparql(createDistinctCountQuery(queryTree, "class", visibleClassDisplayFacets[0].uri, undefined, undefined, FCT_VIEW_TYPES.CLASSES)) : undefined} countFilename="categories-first-item-count.sparql" primaryTabLabel="XML" extraQueries={facetQueryInspectorTabs(queryWithoutPagingXml(FCT_VIEW_TYPES.CLASSES, false, false), "categories")} /> },
                            { id: "facet-presentation", onSelect:classPresentation.toggle, label: "Facet provider presentation", when: Boolean(classPresentation.provider), icon: <Network className="size-4"/>, render: <FacetPresentationButton presentation={classPresentation}/> },
                            { id: "tree", onSelect:toggleCategoryTree, label: "Toggle category tree", icon: <Network className="size-4"/>, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(categoriesTreeMode ? <List className="size-4" aria-hidden="true" /> : <Network className="size-4" aria-hidden="true" />), {"type":"button", "aria-pressed":(categoriesTreeMode), "onClick":(toggleCategoryTree), "className":(`inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100 ${categoriesTreeMode ? "border-sky-300 bg-sky-100 text-sky-800 dark:border-sky-700 dark:bg-sky-900/70 dark:text-sky-100" : ""}`), "aria-label":(categoriesTreeMode ? "Show categories as a flat list" : "Show categories as a superclass tree")})} /><TooltipContent>{categoriesTreeMode ? "Show flat category list" : "Show category tree (superclass path of each category, up to the root)"}</TooltipContent></Tooltip> },
                            { id: "expand", onSelect:toggleCategoryExpansion, disabled:categoryTreeParentKeys.length===0, label: "Expand or collapse categories", icon: <ChevronsUpDown className="size-4"/>, when: categoriesTreeMode, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(categoryTreeAllCollapsed ? <ChevronsUpDown className="size-4" aria-hidden="true" /> : <ChevronsDownUp className="size-4" aria-hidden="true" />), {"type":"button", "disabled":(categoryTreeParentKeys.length === 0), "onClick":(toggleCategoryExpansion), "className":"inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100 disabled:cursor-not-allowed disabled:opacity-0 group-hover/header:disabled:opacity-40", "aria-label":(categoryTreeAllCollapsed ? "Open all categories" : "Collapse all categories")})} /><TooltipContent>{categoryTreeAllCollapsed ? "Open all" : "Collapse all"}</TooltipContent></Tooltip> },
                            { id: "group", onSelect:toggleCategoryGroup, label: isGroupByCategory ? "Stop grouping" : "Group by Category", icon: <UsersRound className="size-4"/>, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<UsersRound className="size-4" aria-hidden="true" />), {"type":"button", "aria-pressed":(isGroupByCategory), "onClick":(toggleCategoryGroup), "className":(`inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100 ${isGroupByCategory ? "border-sky-300 bg-sky-200 text-sky-800 hover:bg-sky-200 hover:text-sky-800 dark:border-sky-700 dark:bg-sky-900/70 dark:text-sky-100 dark:hover:bg-sky-900/70 dark:hover:text-sky-100" : ""}`), "aria-label":(isGroupByCategory ? "Stop grouping by Category" : "Group results by Category")})} /><TooltipContent>{isGroupByCategory ? "Stop grouping by Category" : "Group results by Category"}</TooltipContent></Tooltip> },
                            { id: "decor", onSelect:categoryDecorationAction, when:Boolean(categoryDecorationAction), label: "Provider decoration", icon: <Palette className="size-4"/>, render: <FacetDecorationControl direction="class" iri={RDF_TYPE_URI}/> },
                          ];
  const categoryTray=facetTrayActions(categoryActions);
  return <>
{defaultLeftTab === "personal" && (
                  <div className="space-y-3">
                    {workspace.accessCapabilities.canShowStatusFacet && <LiveQueryStatusWidget tree={queryTree}
                      toggle={workspace.toggleLiveStatusFilter} revision={`${workspace.policyApprovalRevision}:${workspace.recordStatus.revision}:${workspace.queryRefreshRevision}`}
                      onNavigate={() => workspace.navigateFacetHeaderToProperty("gttp://ggg.maestro.ecosys/ns/ui#status")}
                      queryXml={workspace.queryXml} />}
                    {propertyUsageScope(queryTree) && <>
                      <PropertyUsageWidget tree={queryTree} direction="subject" limit={leftPanelLimit} endpointReady={endpointReadyForQuery} onNavigate={navigatePropertyUsage} />
                      <PropertyUsageWidget tree={queryTree} direction="object" limit={leftPanelLimit} endpointReady={endpointReadyForQuery} onNavigate={navigatePropertyUsage} />
                    </>}
                    <FacetProviderProgress activity={classPresentation.activity}
                      enabled={workspace.accessCapabilities.canUsePersonalStore && !workspace.queryExecutionCancelled && !classFacetError && classPresentation.phase !== "error" && (classPresentation.activity.discovering || isLoadingClasses || isLoadingCategoryTree || categoriesIncomplete || visibleClassDisplayFacets.length > 0 || selectedClassDisplayFacets.length > 0)}
                      provider={classPresentation.active ? classPresentation.provider?.uri ?? "" : ""}
                      waitingForData={isLoadingClasses || (categoriesTreeMode && isLoadingCategoryTree)}>
                    <article id={UI_COMPONENT.categories} ref={categoriesWidgetRef}
                      hidden={!isLoadingClasses && !isLoadingCategoryTree && !classFacetError && !categoriesIncomplete && visibleClassDisplayFacets.length === 0 && selectedClassDisplayFacets.length === 0}
                      className={`flex min-w-0 flex-col ${!isLoadingClasses && !isLoadingCategoryTree && !classFacetError && !categoriesIncomplete && visibleClassDisplayFacets.length === 0 && selectedClassDisplayFacets.length === 0 ? "!hidden" : ""} ${isGroupByCategory ? `rounded-md border ${GROUP_BY_FACET_HIGHLIGHT_CLASSES.split(" ").filter((c) => c.startsWith("border-") || c.startsWith("dark:border-")).join(" ")}` : ""}`}>
                      <header className={`group/header flex items-start justify-between gap-2 border-b px-2 py-2 ${isGroupByCategory ? `rounded-t-md ${GROUP_BY_FACET_HIGHLIGHT_CLASSES}` : ""}`}>
                        <div className="flex min-w-0 items-center gap-1">{isGroupByCategory && <UsersRound className="size-4 shrink-0" aria-label="Group by Category" />}<IncompleteWidgetIndicator source="categories" /><button type="button" className="cursor-pointer text-sm font-semibold hover:underline underline-offset-2" onClick={() => workspace.navigateFacetHeaderToProperty(RDF_TYPE_URI)} title="Navigate to rdf:type of the current focus">Categories</button>
                          <FacetProviderIndicator />
                          <LeftWidgetButtonTray threshold={4} actions={categoryActions}/></div>
                        <Tooltip><TooltipTrigger render={<span
                          className={`text-xs font-normal tabular-nums ${classFacetError ? "text-destructive" : "text-muted-foreground"}`}
                          aria-live="polite"
                        >
                          {isLoadingClasses || (categoriesTreeMode && isLoadingCategoryTree)
                            ? <span className="inline-flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
                                {isLoadingClasses ? <ElapsedStatus label="Fetching categories" category="categories" clockScope="categories" requestWaves={2} /> : null}
                                {categoriesTreeMode && isLoadingCategoryTree ? <ElapsedStatus label="Building tree" category="categories" clockScope="categoryTree" /> : null}
                              </span>
                            : classFacetError
                              ? "Update failed"
                              : shortenCount(visibleClassDisplayFacets.length)}
                        </span>} /><TooltipContent>{classFacetError || classFacetWarning || undefined}</TooltipContent></Tooltip>
                      </header>
                      {classFacetError && endpointReadyForQuery ? (
                        <ErrorDetails prefix="Categories" error={classFacetError} onRetry={() => retryMaestroComponent("categories")} />
                      ) : visibleClassDisplayFacets.length === 0 && selectedClassDisplayFacets.length === 0 && !isLoadingClasses && !categoriesIncomplete ? (
                        <p className="text-xs text-muted-foreground">No classes found for this query.</p>
                      ) : (
                        <>
                          {selectedClassDisplayFacets.length > 0 && (
                            <div className="mx-0 mt-2 mb-2 rounded-md border border-border/70 bg-background/80 p-2">
                              <div className="mb-1 px-1 text-xs font-medium text-muted-foreground">Selected</div>
                              <div className={FACET_ITEM_GAP_CLASS}>
                                {(() => {
                                const renderSelected = (node: CategoryTreeNode, depth: number, parentKey: string): ReactNode => {
                                  const item = node.item;
                                  const nodeKey = categoryTreeNodeKey(parentKey, item.uri);
                                  const isExpanded = expandedCategoryNodes.has(nodeKey);
                                  const count = selectedFacetCount(classFacets.find((facet) => facet.uri === item.uri)?.count);
                                  const label = toLabel(item.uri, "Class");
                                  return (
                                    <Collapsible key={nodeKey} open={isExpanded} onOpenChange={open => setExpandedCategoryNodes(current => {const next = new Set(current); if(open)next.add(nodeKey);else next.delete(nodeKey);return next;})}>
                                    <div className="flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-sm" style={depth ? {paddingLeft:`${8+depth*14}px`} : undefined}>
                                      <input
                                        type="checkbox"
                                        checked
                                        data-excluded={isFacetExcluded("Classes", item.uri) ? "true" : undefined}
                                        aria-invalid={count === 0 ? true : undefined}
                                        onClick={(event) => {
                                          if (event.shiftKey) {
                                            event.preventDefault();
                                            handleFacetShiftClick("Classes", item.uri, true);
                                          }
                                        }}
                                        onChange={(event) => toggleClass(item.uri, event.currentTarget.checked)}
                                        aria-label={`Unselect category ${label}`}
                                        className={isFacetExcluded("Classes", item.uri)
                                          ? "relative size-4 shrink-0 appearance-none rounded-[3px] border border-black bg-white checked:border-black checked:bg-black checked:after:absolute checked:after:inset-0 checked:after:flex checked:after:items-center checked:after:justify-center checked:after:text-[14px] checked:after:font-bold checked:after:leading-none checked:after:text-white checked:after:content-['×'] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:!border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:!border-destructive/50 dark:aria-invalid:ring-destructive/40"
                                          : "size-4 shrink-0 accent-current aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"}
                                      />
                                      <FacetItemDecoration direction="class" iri={RDF_TYPE_URI} value={fctTermKey(item.uri, "uri")}/>
                                      <Tooltip><TooltipTrigger render={<button
                                        type="button"
                                        className={`min-w-0 flex-1 break-all text-left underline-offset-2 hover:underline cursor-pointer ${count === 0 ? "text-destructive" : ""}`}
                                        onClick={() => isGroupByCategory ? scrollToGroupForFacetValue({ uri: item.uri, title: label, matches: [], termType: "uri" }) : showClassResults(item.uri, activeLeafId)}
                                      >
                                        {isFacetExcluded("Classes", item.uri) && <CircleSlash className="mr-1 inline size-3.5" aria-label="Excluded" />}
                                        {label}
                                      </button>} /><TooltipContent>{item.uri}</TooltipContent></Tooltip>
                                      {node.children.length > 0 && <CollapsibleTrigger aria-label={`${isExpanded ? "Collapse" : "Expand"} ${label}`} className="inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground">{isExpanded ? <ChevronDown className="size-3.5"/> : <ChevronRight className="size-3.5"/>}</CollapsibleTrigger>}
                                      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{count === null ? "—" : shortenCount(count)}</span>
                                    </div>
                                    {node.children.length > 0 && <CollapsibleContent>{node.children.map(child=>renderSelected(child,depth+1,nodeKey))}</CollapsibleContent>}
                                    </Collapsible>
                                  );
                                };
                                const roots = categoriesTreeMode ? selectedCategoryTreeRoots : selectedClassDisplayFacets.map(item=>({item,children:[]}));
                                return roots.map(node=>renderSelected(node,0,""));
                                })()}
                              </div>
                            </div>
                          )}
                          {categoryPageCount > 1 && (
                            <div className="mt-2 mb-2 flex items-center justify-between gap-2 text-xs">
                              <button
                                type="button"
                                className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() => setClassesPage((page) => Math.max(0, page - 1))}
                                disabled={classesPage === 0}
                              >
                                Previous
                              </button>
                              <span className="text-muted-foreground">
                                {formatPagePosition(Math.min(classesPage, categoryPageCount - 1), categoryPageCount)}
                              </span>
                              <button
                                type="button"
                                className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() => setClassesPage((page) => Math.min(categoryPageCount - 1, page + 1))}
                                disabled={classesPage >= categoryPageCount - 1}
                              >
                                Next
                              </button>
                            </div>
                          )}
                          <div className={FACET_ITEM_GAP_CLASS}>
                            {classPresentation.active ? (
                              <FacetPresentationSurface presentation={classPresentation} storageScope={JSON.stringify([workspace.authSession?.graphStore,workspace.authSession?.graphPrefix,workspace.authSession?.username??workspace.authSession?.userName])} actions={categoryTray}
                                tree={categoryTreeRoots}
                                items={[...selectedClassDisplayFacets, ...unselectedClassDisplayFacets]
                                  .map(item => ({ uri: item.uri, count: item.count, label: toLabel(item.uri, "Class"), selected: selectedClasses.has(item.uri) }))}
                                onToggle={toggleClass}/>
                            ) : categoriesTreeMode ? (
                              <div className={FACET_ITEM_GAP_CLASS}>
                                  {(() => {
                                    const renderTreeNode = (node: CategoryTreeNode, depth: number, parentKey: string): ReactNode => {
                                      const item = node.item;
                                      const nodeKey = categoryTreeNodeKey(parentKey, item.uri);
                                      const isExpanded = expandedCategoryNodes.has(nodeKey);
                                      const isZeroCount = item.count === 0;
                                      return <Collapsible key={nodeKey} open={isExpanded} onOpenChange={(open) => setExpandedCategoryNodes((current) => { const next = new Set(current); if (open) next.add(nodeKey); else next.delete(nodeKey); return next; })} className="min-w-0">
                                        <div className="flex min-w-0 items-center gap-2 rounded-md px-2 py-0.5 text-sm hover:bg-accent/50" style={depth ? { paddingLeft: `${8 + depth * 14}px` } : undefined}>
                                          <input type="checkbox" checked={selectedClasses.has(item.uri)} onChange={(event) => toggleClass(item.uri, event.target.checked)} aria-label={`Filter by class ${toLabel(item.uri, "Class")}`} className="size-4 shrink-0 accent-current aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40" aria-invalid={isZeroCount ? true : undefined} />
                                          <FacetItemDecoration direction="class" iri={RDF_TYPE_URI} value={fctTermKey(item.uri, "uri")}/>
                                          <div className="flex min-w-0 flex-1 items-center gap-1">
                                            <Tooltip><TooltipTrigger render={<button type="button" className={`min-w-0 break-all text-left underline-offset-2 hover:underline cursor-pointer ${isZeroCount ? "text-destructive" : ""}`} onClick={() => { if (isGroupByCategory) scrollToGroupForFacetValue({ uri: item.uri, title: toLabel(item.uri, "Class"), matches: [], termType: "uri" }); else { if (!selectedClasses.has(item.uri)) toggleClass(item.uri, true); showClassResults(item.uri, activeLeafId); } }}>{toLabel(item.uri, "Class")}</button>} /><TooltipContent>{item.uri}</TooltipContent></Tooltip>
                                            {node.children.length > 0 && <CollapsibleTrigger aria-label={`${isExpanded ? "Collapse" : "Expand"} ${toLabel(item.uri, "Class")}`} className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground">{isExpanded ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronRight className="size-3.5" aria-hidden="true" />}</CollapsibleTrigger>}
                                          </div>
                                          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{shortenCount(item.count)}</span>
                                        </div>
                                        {node.children.length > 0 && <CollapsibleContent className={`mt-0.5 ${FACET_ITEM_GAP_CLASS}`}>{node.children.map((child) => renderTreeNode(child, depth + 1, nodeKey))}</CollapsibleContent>}
                                      </Collapsible>;
                                    };
                                    return (categoryTreePages[Math.min(classesPage, categoryPageCount - 1)] ?? []).map((node) => renderTreeNode(node, 0, ""));
                                  })()}
                              </div>
                            ) : pagedUnselectedClasses.map((item) => {
                                const isZeroCount = item.count === 0;
                                return (
                                <div key={item.uri} className="flex items-center gap-2 rounded-md px-2 py-0.5 text-sm hover:bg-accent/50">
                                  <input
                                    type="checkbox"
                                    checked={selectedClasses.has(item.uri)}
                                    onChange={(event) => toggleClass(item.uri, event.target.checked)}
                                    aria-label={`Filter by class ${toLabel(item.uri, "Class")}`}
                                    className="size-4 shrink-0 accent-current aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"
                                    aria-invalid={isZeroCount ? true : undefined}
                                  />
                                  <FacetItemDecoration direction="class" iri={RDF_TYPE_URI} value={fctTermKey(item.uri, "uri")}/>
                                  <Tooltip><TooltipTrigger render={<button
                                    type="button"
                                    className={`min-w-0 flex-1 break-all text-left underline-offset-2 hover:underline cursor-pointer ${isZeroCount ? "text-destructive" : ""}`}
                                    onClick={() => {
                                      if (isGroupByCategory) {
                                        scrollToGroupForFacetValue({ uri: item.uri, title: toLabel(item.uri, "Class"), matches: [], termType: "uri" });
                                      } else {
                                        if (!selectedClasses.has(item.uri)) toggleClass(item.uri, true);
                                        showClassResults(item.uri, activeLeafId);
                                      }
                                    }}
                                  >
                                    {toLabel(item.uri, "Class")}
                                  </button>} /><TooltipContent>{item.uri}</TooltipContent></Tooltip>
                                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{shortenCount(item.count)}</span>
                                </div>
                                );
                              })}
                          </div>
                        </>
                      )}
                    </article>
                    </FacetProviderProgress>
                    {!focusWidgetsSuppressed && personalRoleFacetNodes.map((roleNode) => {
                      const uri = roleNode.attributes.iri ?? "";
                      const roleLabel = `${toLabel(uri, "Role")} of`;
                      const excluded = roleNode.attributes.exclude?.trim().toLowerCase() === "yes";
                      const label = `${roleLabel} `;
                      const isGroupByRole = groupByPropertyUri === `reverse:${uri}`;
                      const roleInspectorXml = serializeFctQuery(createPersonalFacetValuesQuery(queryTree, uri, "reverse",
                        { limit: leftWidgetLimits.roles, offset: 0 }, roleNode.id));
                      return (
                        <article key={roleNode.id} ref={(element) => { if (element) roleWidgetCardRefs.current.set(uri, element); else roleWidgetCardRefs.current.delete(uri); }} className={`flex min-w-0 flex-col ${isGroupByRole ? `rounded-md border ${GROUP_BY_FACET_HIGHLIGHT_CLASSES.split(" ").filter((c) => c.startsWith("border-") || c.startsWith("dark:border-")).join(" ")}` : ""}`} style={facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === uri && facetHoverPreview.direction === "reverse" ? { borderColor: "rgb(168 85 247)" } : undefined}>
                          <header className={`group/header flex items-start justify-between gap-2 border-b px-3 py-2 ${isGroupByRole ? `rounded-t-md ${GROUP_BY_FACET_HIGHLIGHT_CLASSES}` : ""}`}>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1">
                                <IncompleteWidgetIndicator source={`personal-role:${uri}`} />
                                <Tooltip><TooltipTrigger render={<button
                                  type="button"
                                  className={`cursor-pointer text-left text-sm font-semibold underline-offset-2 hover:underline ${facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === uri && facetHoverPreview.direction === "reverse" ? "text-purple-700 dark:text-purple-300" : ""}`}
                                  onMouseEnter={() => beginFacetHoverPreview(uri, "reverse", label.trim(), "personal")}
                                  onMouseLeave={clearTutorialPreview}
                                  onClick={() => navigateToPropertyPath(roleNode.id)}
                                >
                                  {isGroupByRole && <UsersRound className="mr-1 inline size-4 shrink-0" aria-label="Group by" />}
                                  {excluded && <CircleSlash className="mr-1 inline size-3.5" aria-label="Excluded" />}
                                  <OrUidLabel uid={roleNode.attributes.uid}>{label}</OrUidLabel>
                                </button>} /><TooltipContent>{`Navigate to role scope ${label}`}</TooltipContent></Tooltip>
                                {autoConfiguredFacetKeys.has(`property-in::${uri}`) && (
                                  <Bot className="size-3.5 text-muted-foreground" aria-label="Auto-configured" />
                                )}
                                <LeftWidgetButtonTray threshold={4} actions={[
                                  { id: "inspector", label: "Inspect role query", icon: <Code2 className="size-4"/>, render: <QueryInspectorButton
                                    query={roleInspectorXml}
                                    filename="personal-role-values-fct-query.xml"
                                    label="View Personal role values query"
                                    language="xml"
                                    primaryTabLabel="XML"
                                    extraQueries={personalFacetInspectorQueries(roleInspectorXml, roleWidgetStatuses[roleNode.id]?.valuesQueryXml === roleInspectorXml ? roleWidgetStatuses[roleNode.id]?.valuesQuerySparql : undefined)}
                                  /> },
                                  { id: "group", label: isGroupByRole ? "Stop grouping" : "Group results", icon: <UsersRound className="size-4"/>,
                                    when: workspaceTab === "browse" && !excluded, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<UsersRound className="size-4" aria-hidden="true" />), {"type":"button", "aria-pressed":(isGroupByRole), "onClick":(() => {
                                        if (isGroupByRole) {
                                          setGroupByPropertyUri("");
                                          setCentralTab("results");
                                        } else {
                                          setGroupByPropertyUri(`reverse:${uri}`);
                                          setCentralTab("groups");
                                        }
                                      }), "className":(`inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100 ${isGroupByRole ? "border-sky-300 bg-sky-200 text-sky-800 hover:bg-sky-200 hover:text-sky-800 dark:border-sky-700 dark:bg-sky-900/70 dark:text-sky-100 dark:hover:bg-sky-900/70 dark:hover:text-sky-100" : ""}`), "aria-label":(isGroupByRole ? `Stop grouping by ${roleLabel}` : `Group results by ${roleLabel}`)})} /><TooltipContent>{isGroupByRole ? `Stop grouping by ${roleLabel}` : `Group results by ${roleLabel}`}</TooltipContent></Tooltip> },
                                  { id: "decoration", label: "Provider decoration", icon: <Palette className="size-4"/>, render: <FacetDecorationControl direction="reverse" iri={uri}/> },
                                  { id: "remove", label: `Remove role filter ${roleLabel}`, icon: <Trash2 className="size-4"/>, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<Trash2 className="size-4" aria-hidden="true" />), {"type":"button", "className":"inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100", "onClick":(() => deleteNode(roleNode.id)), "aria-label":(`Remove role filter ${label}`)})} /><TooltipContent>{`Remove role filter ${roleLabel}`}</TooltipContent></Tooltip> },
                                ]}/>
                              </div>
                              <Tooltip><TooltipTrigger render={<p className="mt-1 break-all text-xs text-muted-foreground">{uri}</p>} /><TooltipContent>{uri}</TooltipContent></Tooltip>
                            </div>
                            <Tooltip><TooltipTrigger render={<span
                              className={`shrink-0 text-xs ${roleWidgetStatuses[roleNode.id]?.error ? "text-destructive" : "text-muted-foreground"}`}
                              aria-live="polite"
                            >
                              {roleWidgetStatuses[roleNode.id]?.loading ?? true
                                ? <ElapsedStatus label="Updating…" category="roles" clockScope="personal" />
                                : roleWidgetStatuses[roleNode.id]?.error
                                  ? "Update failed"
                                  : shortenCount(roleWidgetStatuses[roleNode.id]?.count ?? 0)}
                            </span>} /><TooltipContent>{roleWidgetStatuses[roleNode.id]?.error || undefined}</TooltipContent></Tooltip>
                          </header>
                          {endpointReadyForQuery && <PersonalRoleWidget tree={queryTree} roleNode={roleNode} label={label.trim()} isGroupByRole={groupedRoleUri === uri} limit={leftWidgetLimits.roles} onGroupValueClick={scrollToGroupForFacetValue} setRoleWidgetStatuses={setRoleWidgetStatuses} endpointReady={endpointReadyForQuery} refreshRevision={queryRefreshRevision} />}
                        </article>
                      );
                    })}
                    {!focusWidgetsSuppressed && personalFacetProviders.error && <ErrorDetails prefix="Facet provider discovery" error={personalFacetProviders.error}/>}
                    {!focusWidgetsSuppressed && <PersonalWidgetCards workspace={workspace} layout="column" temporal={{
                      providers: personalFacetProviders.temporal,
                      activity: personalFacetProviders.activity,
                      tagsResolved: personalFacetProviders.tagsResolved,
                      discoveryQueries: personalFacetProviders.discoveryQueries,
                      participating: personalFacetProviders.participating,
                      potential: personalFacetProviders.potential,
                      requests: workspace.facetRequestSnapshot.context.personal,
                      progressEnabled: workspace.accessCapabilities.canUsePersonalStore && !workspace.queryExecutionCancelled && personalFacetProviders.phase !== "failed",
                      numericProviders: personalFacetProviders.numeric,
                      tagCloudProviders: personalFacetProviders.tags,
                      onNumericRangeChange: setPersonalNumericRange,
                      scopeNodes: activePropertyFilters,
                      queryXml: liveFacetQueryXml,
                      onRangeChange: setPersonalDateRange,
                    }} />}
                    <article className="flex min-w-0 flex-col">
                      <header className="group/header flex items-center gap-2 px-2 py-2">
                        <div className="flex min-w-0 flex-1 items-center gap-1">
                          <IncompleteWidgetIndicator source="graphs" /><h2 className="text-sm font-semibold">Graphs</h2>
                          <LeftWidgetButtonTray threshold={4} actions={[
                            { id: "inspector", label: "Inspect Graphs query", icon: <Code2 className="size-4"/>, render: <QueryInspectorButton query={`${queryWithoutPagingXml(FCT_VIEW_TYPES.GRAPHS)}\n<!-- FCT API option: graphOnly=true -->`} filename="graphs-fct-query.xml" primaryTabLabel="XML" extraQueries={[...facetQueryInspectorTabs(queryWithoutPagingXml(FCT_VIEW_TYPES.GRAPHS), "graphs"), { id: "graph-list-sparql", label: "Executed graph-list SPARQL", query: graphListSparql || "# Graph list SPARQL will appear after the endpoint returns a query.", filename: "graph-list.sparql", language: "sparql" as const }]} /> },
                            { id: "tree", label: graphTreeMode ? "Flat graph list" : "Graph URI tree", icon: <Network className="size-4"/>, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(graphTreeMode ? <List className="size-4" aria-hidden="true" /> : <Network className="size-4" aria-hidden="true" />), {"type":"button", "aria-pressed":(graphTreeMode), "onClick":(() => { setGraphTreeMode((mode) => !mode); setGraphsPage(0); setExpandedGraphNodes(new Set()); }), "className":(`inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100 ${graphTreeMode ? "border-sky-300 bg-sky-100 text-sky-800 dark:border-sky-700 dark:bg-sky-900/70 dark:text-sky-100" : ""}`), "aria-label":(graphTreeMode ? "Show graphs as a flat list" : "Show graphs as a URI-prefix tree")})} /><TooltipContent>{graphTreeMode ? "Show flat graph list" : "Show graph tree"}</TooltipContent></Tooltip> },
                            { id: "expand", label: "Expand or collapse graphs", icon: <ChevronsUpDown className="size-4"/>, when: graphTreeMode, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(graphTreeAllCollapsed ? <ChevronsUpDown className="size-4" aria-hidden="true" /> : <ChevronsDownUp className="size-4" aria-hidden="true" />), {"type":"button", "disabled":(graphParentKeys.length === 0), "onClick":(() => setExpandedGraphNodes(graphTreeAllCollapsed ? new Set(graphParentKeys) : new Set())), "className":"inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100 disabled:cursor-not-allowed disabled:opacity-0 group-hover/header:disabled:opacity-40", "aria-label":(graphTreeAllCollapsed ? "Open all graphs" : "Collapse all graphs")})} /><TooltipContent>{graphTreeAllCollapsed ? "Open all" : "Collapse all"}</TooltipContent></Tooltip> },
                            { id: "clear", label: "Clear graph selection", icon: <X className="size-4"/>, when: Boolean(queryTree.attributes.graph), render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<X className="size-4" aria-hidden="true" />), {"type":"button", "onClick":(clearGraph), "className":"inline-flex size-6 shrink-0 items-center justify-center rounded border border-input bg-background text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100", "aria-label":"Clear graph selection"})} /><TooltipContent>{"Clear graph selection and Graph field"}</TooltipContent></Tooltip> },
                            { id: "sort-graph-asc", label: "Sort graphs A to Z", icon: <ArrowDownAZ className="size-4" />,
                              onSelect: () => { setGraphsPage(0); setGraphSort("label-asc"); } },
                            { id: "sort-graph-desc", label: "Sort graphs Z to A", icon: <ArrowDownZA className="size-4" />,
                              onSelect: () => { setGraphsPage(0); setGraphSort("label-desc"); } },
                          ]}/>
                          <span className="ml-auto shrink-0 text-xs text-muted-foreground" aria-live="polite">
                            {isLoadingGraphs ? <ElapsedStatus label="Updating…" category="graphs" clockScope="graphs" /> : shortenCount(graphFacets.length)}
                          </span>
                        </div>
                      </header>
                      {graphListError && <ErrorDetails prefix="Graphs" error={graphListError} onRetry={() => retryMaestroComponent("graphs")} />}
                      {queryTree.attributes.graph && queryTree.attributes.graph !== ALL_GRAPHS && (
                        <div className="mb-2 rounded-md border border-input bg-background px-2 py-1 text-sm" aria-label="Selected graph">
                          <label className="flex min-w-0 items-start gap-2 cursor-pointer">
                            <input type="radio" name="maestro-query-graph-personal" checked readOnly aria-label="Selected graph" className="mt-0.5 size-4 shrink-0 accent-current" />
                            <span className="min-w-0 flex-1">
                              <span className="block break-words">{graphFacets.find((item) => item.uri === queryTree.attributes.graph)?.label || toLabel(queryTree.attributes.graph, "Class")}</span>
                              <span className="block break-all text-xs text-muted-foreground">{queryTree.attributes.graph}</span>
                            </span>
                            <span className="shrink-0 text-xs text-muted-foreground">Selected</span>
                          </label>
                        </div>
                      )}
                      {graphFacets.length === 0 ? (
                        isLoadingGraphs || graphListError ? null : <p className="px-2 text-xs text-muted-foreground">No graph rows returned. Check the incomplete indicator for timeout details.</p>
                      ) : (
                        <>
                          {(activeGraphPageCount > 1) && (
                            <div className="mt-2 mb-2 flex items-center justify-between gap-2 text-xs">
                              <button
                                type="button"
                                className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() => setGraphsPage((page) => Math.max(0, page - 1))}
                                disabled={graphsPage === 0 || isLoadingGraphs}
                              >
                                Previous
                              </button>
                              <span className="text-muted-foreground">
                                {formatPagePosition(graphsPage, activeGraphPageCount)}
                              </span>
                              <button
                                type="button"
                                className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={() => setGraphsPage((page) => Math.min(activeGraphPageCount - 1, page + 1))}
                                disabled={isLoadingGraphs || graphsPage >= activeGraphPageCount - 1}
                              >
                                Next
                              </button>
                            </div>
                          )}
                          <div className={FACET_ITEM_GAP_CLASS}>
                            {(() => {
                              const pageGraphs = sortedGraphFacets.slice(graphsPage * FACET_PAGE_SIZE, (graphsPage + 1) * FACET_PAGE_SIZE)
                                .filter((item) => item.uri !== queryTree.attributes.graph);
                              const graphRow = (item: (typeof graphFacets)[number]) => (
                                <label key={item.uri} className="flex min-w-0 cursor-pointer items-start gap-2 rounded-md px-2 py-0.5 text-sm hover:bg-accent/50">
                                  <input type="radio" name="maestro-query-graph-personal" checked={queryTree.attributes.graph === item.uri}
                                    onChange={() => bindGraph(item.uri)} aria-label={`Bind graph ${item.label}`}
                                    className="mt-0.5 size-4 shrink-0 accent-current" />
                                  <span className="min-w-0 flex-1">
                                    <span className="block break-words">{item.label}</span>
                                    <Tooltip><TooltipTrigger render={<span className="block break-all text-xs text-muted-foreground">{item.uri}</span>} /><TooltipContent>{item.uri}</TooltipContent></Tooltip>
                                  </span>
                                  {item.count > 0 && <Tooltip><TooltipTrigger render={<span className="shrink-0 text-xs text-muted-foreground">{shortenCount(item.count)}</span>} /><TooltipContent>{`${item.count} matching resources`}</TooltipContent></Tooltip>}
                                </label>
                              );
                              return graphTreeMode ? <GraphUriTree nodes={graphTreeNodes.slice(graphsPage * FACET_PAGE_SIZE, (graphsPage + 1) * FACET_PAGE_SIZE)} expanded={expandedGraphNodes} setExpanded={setExpandedGraphNodes} selectedUri={queryTree.attributes.graph ?? ""} onSelect={bindGraph} /> : pageGraphs.map(graphRow);
                            })()}
                          </div>
                        </>
                      )}
                    </article>
                  </div>
                )}
</>;
}
