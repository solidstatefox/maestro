"use client";
import { isRecordFocus } from "@/lib/record-focus";
import { currentBootstrapPerspectiveSnapshot, emptyBootstrapPerspectiveSnapshot, selectBootstrapPerspectives, subscribeBootstrapButtons } from "@/lib/client-auth-bootstrap";
import {PopulationSourceToggles} from "@/components/ui/population-source-toggle";
import {populationSourceToggles,type PopulationSourceOffer} from "@/lib/population-source";
import {createPopulationSourceController} from "@/lib/app-lifecycle/population-source";
import { ordinaryFctExecutionTree } from "@/lib/fct-execution-tree";
import { clearFctSortAttributes } from "@/lib/fct-sort-state";
import { observeProxyFetch } from "@/lib/proxy-transport-observation";
import { attributedSparqlFetch } from "@/lib/sparql-request-attribution";

import { MaestroSelect } from "@/components/ui/maestro-select";
import { Switch } from "@/components/ui/base-switch";
import { GRAPH, resolveGraph } from "@/lib/constants/graphs";
import { describeUpstreamError, sanitizeUpstreamDiagnostic } from "@/lib/upstream-error";
import { personalContext, selectPersonal } from "@/lib/client-personal-sparql";
import {pruneUnusedAxes} from "@/lib/tensor/axis-authoring";
import {prospectiveFctUnion,unionMembershipAttributes,committedUnionCounter} from "@/lib/fct-union-membership";
import { rootPointerIsNear } from "@/lib/app-lifecycle/root-proximity";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { invokeClientRecordService } from "@/lib/client-record-service-invocation";
import { clientRecordPolicyResponse } from "@/lib/client-record-policies";
import { RootUriAutocomplete } from "@/canvas/top/root-uri-autocomplete";
import { RootAutocompleteQueryInspector, RootAutocompleteQueryTrigger } from "@/canvas/top/root-autocomplete-query-inspector";
import { createRootUriAutocompleteQuery } from "@/lib/uri-autocomplete-query";
import { fctExamplePrefix } from "@/lib/fct-example-prefix";
import { readUriAutocompleteSettings } from "@/lib/uri-autocomplete-settings";
import { parseRootUri } from "@/lib/root-uri-policy";
import { mergeBreadcrumbSummaries, reconcileBreadcrumbSummaries, reconcileBreadcrumbPendingIds } from "@/lib/breadcrumb-preview-state";
import { createRootUriGateController, rootUriGateState } from "@/lib/app-lifecycle/root-uri-gate";
import { createRecordFormatMemoryController } from "@/lib/app-lifecycle/record-format-memory";
import { createMaestroReferencePickerController, type ReferenceTuple } from "@/lib/app-lifecycle/value-reference-picker";
import "driver.js/dist/driver.css";
import { listenForMaestroCopies, readRecentlyCopiedText } from "@/lib/recent-clipboard";
import { resetMaestroKinds } from "@/lib/client-kinds";
import { initializeBrowserGraphAssets } from "@/lib/client-graph-seed";
import { isAbsoluteFacetIri } from "@/lib/fct-facet-iri";
import { NODE_ANALYTICS_ANALYSIS_URI } from "@/lib/overview-analytics-ids";
import { OVERVIEW_PERSPECTIVE_URI } from "@/lib/overview-metrics";
import { selectProviderCatalog } from "@/lib/app-lifecycle/provider-catalog";
import { createMaestroQueryContextController, selectQueryContext } from "@/lib/app-lifecycle/query-context";
import { discoverCurrentHistoryQueryProviders } from "@/lib/client-query-shacl";
import { BUILTIN_ANALYSES, mergeAnalysisDiscoveryItems } from "@/lib/builtin-analyses";
import { createMaestroAnalyzeDiscoveryController } from "@/lib/app-lifecycle/analyze-discovery";
import { BoundedValueCache } from "@/lib/bounded-value-cache";
import { createMaestroFacetRequestController } from "@/lib/app-lifecycle/facet-requests";
import { createMaestroOperationClock, type MaestroOperationClock } from "@/lib/maestro-query-execution-clock";
import { createMaestroNavigationTransactionController } from "@/lib/app-lifecycle/navigation-transaction";
import { clientQueryFavorites } from "@/lib/client-query-favorites";
import { discoverRecordServices } from "@/lib/client-record-services";
import { readOntologyMetadata } from "@/lib/client-ontology-metadata";
import { readClientPolicyApprovals } from "@/lib/client-policy-approvals";
import { loadClientPolicyTemplate } from "@/lib/client-policy-template";
import { OrUidIcon } from "@/components/ui/or-uid-label";
import { probeGraphWriteAccess } from "@/lib/graph-write-probe";
import { NAMESPACE_METADATA } from "@/lib/namespace-metadata";
import { providerItemsFromFct } from "@/lib/provider-catalog-items";
import { readRecordGraphAuthors } from "@/lib/record-authors";
import { discoverAnalyses, discoverViews } from "@/lib/personal-sparql-reads";
import { usesPerspectiveProviderHost } from "@/lib/provider-workspace-furniture";
import { providerCatalogGraph, historyGraph } from "@/lib/graph-context";
import { PERSONAL_PERSPECTIVE_URI, personalPerspectiveFromUri, personalPerspectiveMatchesQuery } from "@/lib/personal-perspective-ids";
import { createPersonalBookmarksQuery } from "@/lib/personal-bookmarks-query";
import { createPersonalHistoryQuery } from "@/lib/personal-history-query";
import { parseFctSortExpressions, serializeFctSortExpressions, type FctSortKind } from "@/lib/fct-sort-kind";


import { callOpenApiService } from "@/lib/service-client";
import { graphServerDescription, loadGraphServerMetadata, refreshGraphServerMetadata } from "@/lib/server-metadata";
import { createMaestroViewDiscoveryController } from "@/lib/app-lifecycle/view-discovery";
import { recordGraphServerStatusObservation, retryGraphServerStatusObservations } from "@/lib/client-graph-server-status-history";
import { createAuthenticationActions, useAuthenticationSessionLifecycle } from "@/canvas/controllers/authentication";
import { createPersonalInitializationController } from "@/lib/app-lifecycle/personal-initialization-machine";

import { useAuthenticationState } from "@/canvas/controllers/authentication";
import { useHistoryState } from "@/canvas/controllers/history";
import { useBookmarksState } from "@/canvas/controllers/bookmarks";
import { useGraphServersState } from "@/canvas/controllers/graph-servers";
import { useGraphScopeState, useGraphScopeNavigation } from "@/canvas/controllers/graph-scope";
import { useQuerySessionState, useQuerySessionController } from "@/canvas/controllers/query-session";
import { reconcileFctBreadcrumbTrail } from "@/lib/fct-breadcrumb-reconcile";
import { usePreferencesState, readToolbarToggleState } from "@/canvas/controllers/preferences";
import { useFacetsState, useFacetRuntimeState } from "@/canvas/controllers/facets";
import { useResultsState } from "@/canvas/controllers/results";
import { usePersonalRecordStatus } from "@/canvas/controllers/personal-record-status";
import type { StatusFacetName } from "@/lib/personal-status-vocabulary";
import { selectMaestroCapabilities } from "@/lib/app-lifecycle/access";
import { classifyPersonalHttpState } from "@/lib/personal-session-hint";
import { useMaestroAccess } from "@/canvas/diagnostics/use-maestro-access";
import { useMaestroOperations } from "@/canvas/diagnostics/use-maestro-operations";
import { selectMaestroExecution } from "@/lib/app-lifecycle/operations";
import { useRecordState } from "@/canvas/controllers/record";
import { loadRecordDescription } from "@/canvas/controllers/record-description-loader";
import { persistLinkedDataRecordImport } from "@/lib/linked-data-import";
import { readOverviewCommonProperties } from "@/lib/overview-common-properties";
import { rdfBindingKind } from "@/lib/bnode";
import { useViewState } from "@/canvas/controllers/view";
import { usePublishState } from "@/canvas/controllers/publish";
import { useChatState } from "@/canvas/controllers/chat";

import { createHistoryActionRestorer, deriveHistoryAction } from "@/canvas/utils/history";
import { DEFAULT_RESULTS_PAGE_SIZE, RESULTS_PAGE_SIZE_STORAGE_KEY, RESULTS_BATCH_SIZE_OPTIONS, LEFT_PANEL_LIMIT_STORAGE_KEY, DEFAULT_LEFT_PANEL_LIMIT, LEFT_WIDGET_LIMIT_KEYS, LEFT_WIDGET_LIMIT_OPTIONS, leftWidgetLimitStorageKey, type LeftWidgetLimitKey, CENTER_PANEL_LIMIT_STORAGE_KEY, CENTER_GROUP_LIMIT_STORAGE_KEY, RIGHT_PANEL_DESCRIBE_LIMIT_STORAGE_KEY, RIGHT_PANEL_PAGE_LIMIT_STORAGE_KEY, RIGHT_PANEL_DESCRIBE_LIMIT_OPTIONS, RIGHT_PANEL_PAGE_LIMIT_OPTIONS } from "@/canvas/sheet/settings";


import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { componentRetryHeaders, retryMaestroComponent, useMaestroComponentRetry } from "@/lib/maestro-component-retry";
import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { clearUrlBuilderRequest, publishUrlBuilderRequest } from "@/lib/client-urlbuilder-trace";
import { mergeValuesQueryClone, parseListValuesXml, escapeXmlText, parseFctResponse, readFctResponse, presentServerError, facetLoadErrorMessage, groupValueKey, fctTermKey, facetValueKey, groupValueBinding, type EnrichedTerm, type ScopeValue, type FctResponseColumn, type FctMatch, type FctResult, type ParsedFctResponse, type ListValueProjection, type ListValueResource, type RelationshipDirection } from "@/canvas/utils/fct-response";
import { DistinctCount, distinctCountQueryFor, personalFacetInspectorQueries, PersonalWidgetQueryListener, PersonalRoleWidget, getActiveViewPropertyFilters, getActiveViewRoleFilters, getPersonalRoleFacetNodes, treeHasPropertyFilter, compareGroupValues, type PersonalWidget, type ScopeRelationship, type GroupByOption, type GroupMembersState, type RoleWidgetStatus } from "@/canvas/left/filter";
import { findQueryNode, queryTreeHasStatuses, querySourceAttribute, ellipsize, RDF_TYPE_URI, GROUP_BY_FACET_HIGHLIGHT_CLASSES, readGraphServerFromQueryXml, readShareableUiState, parseFctQueryXml, workbenchQueryTreeApi, type ShareableUiState, APPBAR_TAB_NUMBER, VIEW_RIBBON_TAB_NUMBER, copyRibbonUrlParams, setMainBrowseViewType } from "@/canvas/utils/query-controller";
import { decodeShareQueryParameter, encodeShareQueryParameter } from "@/lib/share-query-url";


import { getLocalStorageUsageBytes, formatStorageBytes, useBrowserLoggingSettings, useLocalStorageUsage } from "@/canvas/sheet/settings";
import { createFacetItem, collectCategoryTreeParentKeys, paginateCategoryTree, categoryTreeNodeKey, type FacetItem, type CategoryTreeNode, type FacetName, type OntologyClassMetadata } from "@/canvas/left/filter";
import { FACET_ADD_COUNTS_STORAGE_KEY, FACET_AUTOFILL_STORAGE_KEY, AUTO_CONFIGURED_FACETS_STORAGE_KEY, FACET_EXCLUDE_STORAGE_KEY, CONFIGURE_LIST_BACKGROUND_COLOR, CONFIGURE_HEADER_BACKGROUND_COLOR, CONFIGURE_HEADER_BORDER_COLOR, readFacetExcludeRegistry, recordFacetExclude, isFacetExcludeRecorded, readAutoConfiguredFacetKeys, readFacetAddCounts, recordFacetAddition, readFacetAutofillCandidates, replaceFacetAutofillCandidates, executeAutoConfigure, type FacetAddCounts, type FacetAutofillCandidates, type FacetExcludeRegistry, type AutoConfiguredFacetKey } from "@/canvas/left/configure";
import { pageSizesForBatch } from "@/canvas/center/results";
import { MaestroChatPane } from "@/canvas/center/chat";
import { BrowseRibbon } from "@/canvas/tab/browse/ribbon";
import { BrowseResults } from "@/canvas/tab/browse/results-view";
import { ViewRibbon } from "@/canvas/tab/view/ribbon";
import { AnalyzeRibbon } from "@/canvas/tab/analyze/ribbon";
import { ViewPage } from "@/canvas/tab/view/view-components";
import { AnalyzeHistogram, useAnalyzeState, type AnalysisDefinition, type AnalysisCell, type AnalysisTable } from "@/canvas/tab/analyze/analysis-utils";

import type { RecordExportFormat } from "@/canvas/right/record-export";
import { downloadRecordDescribeSnapshot, recordDownloadTitle, useRecordCoreState, useRecordPresentationState, useRecordPageSettings, type RecordService, type ServiceResult, type RecordGraphAuthor } from "@/canvas/right/record";
import { blankNodeRecordListValuesQuery, unanchoredBlankNodeRecordQuery } from "@/lib/bnode-dom";
import { boundBlankNodeAnchorFromFct, blankNodeParentFromResultColumns, initialBlankNodeFamily, materializeBlankNodeRecord, type BNodeRecordAnchor, type RecordValueTerm } from "@/lib/bnode";
import { loadBlankNodeRecord } from "@/lib/bnode/client-record";
import { recordFacetProjectionFromQuery } from "@/lib/record-query-projection";
import { readBlankNodeRecordLimits } from "@/lib/bnode/limits";
import { parsePolicyQueryAction, resolveRecordFormatCategory, useRecordFormatSelection, type RecordPolicyOption } from "@/canvas/right/format";
import { useRecordValidationState, validateRecordSnapshot } from "@/canvas/right/validator";
import { EndpointStatusIcon, type EndpointStatus, type EndpointOption } from "@/canvas/top/appbar";
import { renderValueOperator } from "@/canvas/top/breadcrumb";

import { decodeFctFacetGroupRows, decodeSparqlAggregateGroupRows } from "@/lib/group-projection-contract";
import { FCT_VIEW_TYPES, type FctViewType } from "@/lib/fct-view-types";
import { findGroupCarrier, groupKeyFromCarrier, markFctGroup, markTransportedGroup, ungroupForMembers } from "@/lib/fct-groups-carrier";
import { snapshotFctQueryXml } from "@/lib/fct-query-api";
import { activeTransportedFacets, resolveTransportedFacets, transportedAnchorPath, transportedToneClass, toggleTransportedAnchor, sameTransportedFacetIdentity } from "@/lib/fct-facet-alias";
import { getReferencePath, indexFctPaths } from "@/lib/fct-get-path";
import { propertyUsageNavigation, type PropertyUsageDirection } from "@/lib/property-usage-query";
import type { FctValue } from "@/lib/fct-query-api";
import { validMaestroLanguage } from "@/lib/maestro-language";
import maestroLanguages from "@/data/maestro-languages.json";
import { LIST_VALUES_MAX_RESOURCES } from "@/lib/list-values-transport";
import { listValuesProjectionSparql } from "@/lib/list-values-inspector";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { rememberNamespaceMetadata, rememberShortforms, setNamespacePrefixSource, setUriLabelQueryAddr, toLabel, knownUriLabel, loadSharedUriLabels, subscribeUriLabels, getUriLabelRevision } from "@/lib/uri-labels";
import { proxyDebugFingerprint, proxyDebugHeaders } from "@/lib/proxy-debug";
import { registerMaestroQueryWorkspace } from "@/lib/client-query-cache";
import { browseFallbackUiState, decideRestoredViewEntry, decideRestoredViewStartup, restoredViewDestinationPath, savedRibbonLabel } from "@/lib/app-lifecycle/restored-view-entry";
import { createRestoredViewWaitController } from "@/lib/app-lifecycle/restored-view-wait";
import { createMaestroQueryViewCoordinator, DEFAULT_QUERY_VIEW_SELECTION, selectForegroundCapabilities, selectEligiblePerspectives, isPublicAnalysis, type ForegroundEvidence } from "@/lib/app-lifecycle/query-view-ownership";
import { buildFctCountSparql } from "@/lib/fct-count-sparql";
import { compileFctXmlToSparql } from "@/lib/fct-sparql-translator";
import { providerFctQuery, hasProviderFctFilters } from "@/lib/provider-fct-query";
import { ThemeToggle } from "@/components/theme-toggle";
import { browserLog, configureMaestroBrowserLogging, type BrowserLogLevel } from "@/lib/maestro-client-logging";
import { useAppLifecycleObserver } from "@/canvas/diagnostics/use-app-lifecycle-observer";
import type { ReactNode, Dispatch, SetStateAction, CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { ButtonGroup } from "@/components/ui/button-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MaestroAnalysisDataTable, type MaestroDataColumn, type MaestroDataRow } from "@/components/maestro-analysis-data-table";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { readGraphCardSummaries } from "@/lib/graph-server-card-metadata";
import { projectGraphServerPage, selectPageGraphServer } from "@/lib/client-endpoint-discovery";
import { renderDiscoveredViewXslt } from "@/lib/discovered-view-xslt";
import { PROVIDER_CATALOG_XSLT, type ProviderKind, type ProviderCatalogItem } from "@/lib/provider-catalog-xslt";
import { SANKEY_ANALYSIS_URI } from "@/lib/sankey-coverage";
import { D3_SANKEY_ANALYSIS_URI } from "@/lib/d3-sankey-id";
import { FUNCTION_ANALYSIS_URI } from "@/lib/function-analysis-id";
import { PREDICATE_CLUSTERS_ANALYSIS_URI } from "@/lib/predicate-clusters-provider";
import { MaestroHoverExpand } from "@/components/ui/maestro-hover-expand";
import { Separator } from "@/components/ui/separator";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import dynamic from "next/dynamic";

const TensorAxisEditor = dynamic(() => import("@/components/ui/tensor-axis-editor").then(module => module.TensorAxisEditor), { ssr: false });
import { axisFeatureIds, childNamed, replaceNamedChild, updateAuthoringNode, prototypeValues, hasScoredDescendants, setCompulsoryValue, setPrototypicalValue } from "@/lib/tensor/axis-authoring";
import { isValidRdfIri } from "@/lib/rdf-iri";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarImage, AvatarFallback, AvatarBadge } from "@/components/ui/avatar";
import { Toggle } from "@/components/ui/toggle";
import { Dialog, DialogFooter, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Toaster, toast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Label } from "@/components/ui/label";
import { Ban, Bot, ChevronDown, ChevronRight, ChevronLeft, ChevronsRightLeft, ChevronsDownUp, ChevronsUpDown, CircleSlash, Code2, Focus, List, MousePointerClick, Network, Settings, Link, SearchCode, SignalHigh, SignalLow, SignalMedium, SignalZero, Signal, Tag, Tags, Trash2, UsersRound, BetweenHorizontalStart, BetweenHorizontalEnd, ListTree, CornerDownLeft, CirclePlay, AtSign, Shapes, X, Slash, GlobeCode, LoaderCircle, ArrowDown01, ArrowDown10, ArrowDownAZ, ArrowDownZA, ArrowLeft, ArrowRight, ClockArrowRight, Equal, EqualApproximately, Regex, RotateCcw, RotateCw, RefreshCw, Bookmark, History, BadgeCheck, BadgeAlert, BadgeX, BadgeQuestionMark, SquarePlus, SquareX, SquareCheck, User, LogIn, LogOut, KeyRound, ShieldCheck, ClipboardCheck, ClipboardList, CircleFadingCheck, Download, Upload, Eye, EyeClosed, EyeOff, Info, Table2, TableProperties, ChartColumn, Server, Database, Globe, LayoutGrid, FileCode2, ArrowLeftRight, Blocks, WandSparkles, Pencil, ExternalLink, ChartRadar, SquareDashedMousePointer } from "lucide-react";
import { shortenCount } from "@/lib/utils";
import { PersonalAuthSession, AuthType, loadPersonalAuthSession, savePersonalAuthSession, clearPersonalAuthSession, buildAuthHeader, graphForPrefix } from "@/lib/personal-auth";
import { ALL_GRAPHS } from "@/lib/graph-address-mode";
import { PERSONAL_SPARQL_HEALTH_EVENT } from "@/lib/client-personal-sparql";
import { MAESTRO_GRAPH_SERVER_REQUEST_SUCCESS, MAESTRO_GRAPH_SERVER_TRANSPORT_FAILURE, MAESTRO_GRAPH_SERVER_QUERY_OUTCOME, setGraphQueryHealthScope, abortQueryScopedMaestroQueries, stopPendingMaestroQueries, resumePendingMaestroQueries, cachedFetchFct, clearClientQueryCache, maestroQueryFetch } from "@/lib/client-query-cache";
import { graphServerUrlMatches } from "@/lib/graph-server-health";
import { resolveSelectedGraphHealthTarget } from "@/lib/graph-server-preflight";
import { canonicalQueryIdentityXml } from "@/lib/query-identity";
import { canApplyAutoConfigure, validRecordGraphFamily, validRecordAuthorGraph } from "@/lib/app-lifecycle/context-guards";
import { navigateFacetHeaderQuery } from "@/lib/fct-facet-header-navigation";
import { DEFAULT_MAESTRO_CONCURRENCY, readMaestroConcurrency, writeMaestroConcurrency, syncMaestroConcurrency, type MaestroConcurrency } from "@/lib/maestro-concurrency";
import { readRibbonDiscoveryLimits, writeRibbonDiscoveryLimits, ribbonDiscoveryLimit, type RibbonDiscoveryLimits } from "@/lib/ribbon-discovery-limits";
import { MAESTRO_TIMEOUT_CATEGORIES, readMaestroWidgetTimeouts, writeMaestroWidgetTimeouts, type MaestroTimeoutCategory } from "@/lib/maestro-query-timeouts";
import { readRecordGraphDiscoveryLimits } from "@/lib/record-graph-limits";
import { recordGraphFctQuery, loadCompleteRecordGraphList } from "@/lib/record-graph-marshalling";
import { setMaestroIncompleteResults, getMaestroIncompleteResults, subscribeMaestroIncompleteResults } from "@/lib/maestro-incomplete-results";
import { resetMaestroIncompleteResults } from "@/lib/maestro-incomplete-results";
import { initializeMaestroStorage, maestroStorageGet, maestroStorageSet, clearMaestroStorage } from "@/lib/maestro-storage";
import { ensureLoggedInPersonalServer, listPersonalGraphServers, asEndpointOption, PERSONAL_SERVERS_CHANGED } from "@/lib/client-personal-graph-servers";
import { ensureCourtesyDirectoryInPersonalGraphServer, hydrateGraphServerDirectoryForUi, persistCourtesyGraphServers, readGraphServerDirectory, flattenGraphServerDirectory, collectSharedGraphServer, validGraphServerUrl } from "@/lib/graph-server-directory";
import { chooseStartupGraphServer, createBlankStartupQuery, prepareInitialFctQuery, readCachedPersonalGraphServers, rememberPersonalGraphServers } from "@/lib/graph-server-startup";
import { Progress } from "@/components/ui/progress";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { CodeBlock } from "@/components/ui/code-block";
import { reportRecordPerformance } from "@/lib/record-performance";
import { transformMaestroRecordXslt, transformMaestroQueryXslt } from "@/lib/maestro-xslt";
import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import { Slider } from "@/components/ui/slider";
import { Button } from "@/components/ui/button";
import { inspectFctValueReferences, FctNodeInUseError, deletionReferenceId, describeDeletionReference, type NodeDeletionReference } from "@/lib/fct-value-references";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import xmlFormat from "xml-formatter";
import hljs from "highlight.js/lib/core";
import xmlLanguage from "highlight.js/lib/languages/xml";
import sqlLanguage from "highlight.js/lib/languages/sql";
import { serializeFctQuery, createPropertyWidgetQuery, createPersonalRoleValuesQuery, createGroupMemberQuery, createGroupValuesQuery, createDistinctCountQuery, setQueryViewAttributes } from "@/lib/fct-query-api";
import { normalizeMaestroKind, maestroKindFilter, getMaestroKindsRevision, subscribeMaestroKinds } from "@/lib/maestro-kinds";
import type { FctQueryNode, FctQueryTree, FctUiResultSummary, DistinctCountKind } from "@/lib/fct-query-api";


hljs.registerLanguage("xml", xmlLanguage);
// SPARQL shares enough query syntax with SQL for useful keyword/string highlighting.
hljs.registerLanguage("sparql", sqlLanguage);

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






/** Shared workspace lifecycle and query orchestration. The FCT query API remains authoritative. */
export function useWorkspaceController() {
  const uriLabelRevision = useSyncExternalStore(subscribeUriLabels, getUriLabelRevision, getUriLabelRevision);
  // Browser-local RDF hydration is first and never waits for login. Remote
  // personal-graph seeding remains an independent, authenticated operation.
  useEffect(() => { void initializeBrowserGraphAssets().catch((error: unknown) =>
    browserLog.warn("graph.local-assets.unavailable", error)); }, []);

  // Each component retries its own existing cloned FCT query. The Browse URL,
  // query store and global refresh generation remain unchanged.
  const retryProperties = useMaestroComponentRetry("properties");
  const retryRoles = useMaestroComponentRetry("roles");
  const retryCategories = useMaestroComponentRetry("categories");
  const retryGraphs = useMaestroComponentRetry("graphs");
  const retryAlphabet = useMaestroComponentRetry("alphabet");
  const retryGroups = useMaestroComponentRetry("groups");
  const retryResults = useMaestroComponentRetry("results");
  const retryResultsCount=useMaestroComponentRetry("ResultsTotalCount");
  const retryRecord = useMaestroComponentRetry("record");

  const [isSpongingUri, setIsSpongingUri] = useState(false);
  useEffect(() => listenForMaestroCopies(), []);
  const {
    authSession, setAuthSession, personalPoliciesReady, setPersonalPoliciesReady, personalPoliciesCached, setPersonalPoliciesCached,
    personalPoliciesSeedError, setPersonalPoliciesSeedError, loginDialogOpen, setLoginDialogOpen,
    authRestoreIssue, setAuthRestoreIssue, authRestoreComplete, setAuthRestoreComplete,
    loginTab, setLoginTab, loginGraphStore, setLoginGraphStore,
    loginGraphPrefix, setLoginGraphPrefix, loginUsername, setLoginUsername,
    loginPassword, setLoginPassword, loginShowPassword, setLoginShowPassword,
    loginOauthToken, setLoginOauthToken, loginOauthProfileUrl, setLoginOauthProfileUrl,
    loginOauthUserName, setLoginOauthUserName, loginWebIdUri, setLoginWebIdUri,
    loginError: loginErrorMessage, setLoginError,
    isFetchingAvatar, setIsFetchingAvatar, fetchedAvatarUrl, setFetchedAvatarUrl,
  } = useAuthenticationState();
  useEffect(() => { if (!authSession) resetMaestroKinds(); }, [authSession]);
  const {
    deleteHistoryDialogOpen, setDeleteHistoryDialogOpen, isDeletingHistory, setIsDeletingHistory,
    isLoadingHistoryQuery, setIsLoadingHistoryQuery, historyLoadingTarget, setHistoryLoadingTarget,
    historyHasOlder, setHistoryHasOlder,
    historyHasNewer, setHistoryHasNewer,
    historyActionItems, setHistoryActionItems, historyActionMenu, setHistoryActionMenu,
    historyHoverTimerRef, isDeletingCurrentHistory, setIsDeletingCurrentHistory, historyVisitQueryRef,
    historyVisitIdRef, historyWriteQueueRef, templateHistoryFlushRef, pendingHistoryVisitRef,
  } = useHistoryState();
  const {
    shareLinkCopied, setShareLinkCopied, bookmarkDialogOpen, setBookmarkDialogOpen,
    bookmarkTitle, setBookmarkTitle, bookmarkDescription, setBookmarkDescription,
    bookmarkTags, setBookmarkTags, bookmarkTagVocabulary, setBookmarkTagVocabulary,
    bookmarkSaving, setBookmarkSaving, bookmarkCheckRevision, setBookmarkCheckRevision,
    historyBookmarkId, setHistoryBookmarkId, bookmarkTitleInputRef, isExportingBookmarks,
    setIsExportingBookmarks, isImportingBookmarks, setIsImportingBookmarks, bookmarkImportFileRef,
  } = useBookmarksState();
  const {
    endpointReloadRevision, setEndpointReloadRevision, queryRefreshRevision, setQueryRefreshRevision,
    fctEndpoints, graphServerDirectoryHydrated, setFctEndpoints, setManagedEndpoints, selectedEndpointId, observeGraphServerQuery, updateEndpointMetadata, updateEndpointMetadataStatus, updateEndpointSoftware,
    endpointStatuses, subscribeEndpointStatuses, subscribeEndpointCooldownExpiry, getEndpointStatuses, reportGraphHealthFailure, reportGraphHealthProbe, reportGraphQuery, isCheckingEndpoints, setIsCheckingEndpoints,
    checkingEndpointIds, setCheckingEndpointIds, endpointChecksCompleted, setEndpointChecksCompleted,
    endpointChecksTotal, setEndpointChecksTotal, endpointMenuError, setEndpointMenuError,
    endpointHealthToast, setEndpointHealthToast, isRefreshingFailedEndpoint, setIsRefreshingFailedEndpoint,
  } = useGraphServersState();
  const [endpointCheckClock,setEndpointCheckClock] = useState<MaestroOperationClock | null>(null);
  const {
    personalSparqlEndpoint, setPersonalSparqlEndpoint, graphInfoOpen, setGraphInfoOpen,
    graphInfoRequestRef,
  } = useGraphScopeState();
  const {
    selectedUri, setSelectedUri, urlStateInitialized, setUrlStateInitialized, urlRestoreError, setUrlRestoreError,
    querySourceFormat, setQuerySourceFormat, sparqlQuery, setSparqlQuery, sparqlExecutionAddr, setSparqlExecutionAddr,
    breadcrumbTrail, setBreadcrumbTrail, ancestorGhostRetainedRef, previousActiveGhostPathRef,
    previousScopeRelationshipsRef, rootBreadcrumb, signalPickerExpanded, setSignalPickerExpanded, rootSearchExpanded,
    setRootSearchExpanded, rootUriLabelCacheRef, namePropertyMenuOpen, setNamePropertyMenuOpen,
    breadcrumbPreviewSummaries, setBreadcrumbPreviewSummaries, breadcrumbMenuPreviewSummaries, setBreadcrumbMenuPreviewSummaries,
    breadcrumbPreviewPendingIds, setBreadcrumbPreviewPendingIds, metadataRegistryRef, collapsedQueryNodeIds,
    setCollapsedQueryNodeIds,
  } = useQuerySessionState();
  // The code inspector is owned by the durable root breadcrumb, not the
  // hover-mounted URI combobox. Its SPARQL snapshot survives pointer motion.
  // Only transient pointer position is React state. A transported anchor is
  // committed atomically to the authoritative FCT query on Shift+click.
  const [hoveredTransportedTargetId, setHoveredTransportedTargetId] = useState<string | null>(null);
  const [recordFormatMemory] = useState(createRecordFormatMemoryController);
  const recordFormatMemorySnapshot = useSyncExternalStore(recordFormatMemory.subscribe, recordFormatMemory.getSnapshot, recordFormatMemory.getSnapshot);
  const recordFormatPinned = recordFormatMemorySnapshot.matches("pinned");
  const recordFormatPreferenceLoaded = !recordFormatMemorySnapshot.matches("restoring");
  useEffect(() => { recordFormatMemory.start(); return () => recordFormatMemory.stop(); }, [recordFormatMemory]);
  const [referencePicker] = useState(createMaestroReferencePickerController);
  const [prototypeRemoval,setPrototypeRemoval]=useState<{index:number;sourceXml:string}|null>(null);
  const referencePickerSnapshot = useSyncExternalStore(referencePicker.subscribe, referencePicker.getSnapshot, referencePicker.getSnapshot);
  const valueReferenceEditor = referencePickerSnapshot.context.draft;
  const pickingReferenceTarget = referencePickerSnapshot.matches("pickingReferenceTarget");
  useEffect(() => { referencePicker.start(); return () => referencePicker.stop(); }, [referencePicker]);
  useEffect(() => {
    if (!pickingReferenceTarget) return;
    let disposed = false;
    let spotlight: { destroy(): void } | null = null;
    void import("driver.js").then(({ driver }) => {
      if (disposed) return;
      const pane = document.getElementById("central-panel-query-tree");
      if (!pane) { referencePicker.cancelPicking(); return; }
      const instance = driver({
        allowClose: false,
        overlayClickBehavior: "none",
        disableActiveInteraction: false,
        allowKeyboardControl: false,
        stagePadding: 2,
        stageRadius: 6,
        showProgress: false,
        focus: "element",
        scrollIntoView: false,
        overlayOpacity: 0.72,
      });
      instance.highlight({ element: pane });
      spotlight = instance;
    }).catch(() => { if (!disposed) referencePicker.cancelPicking(); });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopImmediatePropagation(); referencePicker.cancelPicking(); }
    };
    const enforceTreeFocus = (event: FocusEvent) => {
      const pane = document.getElementById("central-panel-query-tree");
      if (pane && event.target instanceof Node && !pane.contains(event.target)) {
        (pane.querySelector<HTMLElement>("[data-maestro-reference-cancel]") ?? pane).focus();
      }
    };
    document.addEventListener("keydown", onEscape, true);
    document.addEventListener("focusin", enforceTreeFocus, true);
    return () => {
      disposed = true;
      document.removeEventListener("keydown", onEscape, true);
      document.removeEventListener("focusin", enforceTreeFocus, true);
      spotlight?.destroy();
    };
  }, [pickingReferenceTarget, referencePicker]);
  const [valueReferenceError, setValueReferenceError] = useState("");
  const [providerAxisNodeId,setProviderAxisNodeId]=useState<string|null>(null);
  const [providerHighlightedNodeId,setProviderHighlightedNodeId]=useState("");
  const [blockedReferenceDeletion, setBlockedReferenceDeletion] = useState<{
    nodeId:string; dependents:NodeDeletionReference[]; hrefLabels: Record<string, string>; expectedQueryXml: string;
  } | null>(null);
  const [rootAutocompleteInspectorOpen, setRootAutocompleteInspectorOpen] = useState(false);
  const [rootAutocompleteInspection, setRootAutocompleteInspection] = useState<{
    query: string | null; input: string; addr: string;
  }>({ query: null, input: "", addr: "" });
  const {
    controlsSheetOpen, setControlsSheetOpen, clearCacheDialogOpen, setClearCacheDialogOpen,
    preferredAlphabetLanguage, setPreferredAlphabetLanguage, restoreSheetLanguage, languageOverride, addLanguageToShareUrl, removeLanguageFromShareUrl, prefixSource, setPrefixSource,
    prefixStatus, setPrefixStatus, centralTab, setCentralTab,
    workspaceTab: preferenceWorkspaceTab, setWorkspaceTab: setWorkspaceTabState, queryTreeOpen, setQueryTreeOpen,
    queryTreeHeightPercent, setQueryTreeHeightPercent, queryTreeHeightLoaded, setQueryTreeHeightLoaded,
    recordFormatEnabled, setRecordFormatEnabled,
    queryTreeHeightDbRef, showResultBadges, setShowResultBadges, orderResults,
    setOrderResults, breadcrumbBadgeMode, setBreadcrumbBadgeMode, hoveredBreadcrumbBadgeId,
    setHoveredBreadcrumbBadgeId, openBreadcrumbDropdownId, setOpenBreadcrumbDropdownId, shiftKeyDown,
    setShiftKeyDown, hoveredFacetKey, setHoveredFacetKey, panelLimitsOpen,
    setPanelLimitsOpen, timeoutEditorOpen, setTimeoutEditorOpen,
  } = usePreferencesState();
  const {
    defaultLeftTab, setDefaultLeftTab, personalWidgets, setPersonalWidgets,
    tutorialMode, setTutorialMode, facetHoverPreview, setFacetHoverPreview,
    focusWidgetsSuppressed, setFocusWidgetsSuppressed, personalWidgetCardRefs, roleWidgetCardRefs,
    categoriesWidgetRef, facetListsLoadingObservedRef, facetListsLoadKeyRef, isLoadingRoles,
    setIsLoadingRoles, isLoadingGraphs, setIsLoadingGraphs, roleFacetError,
    setRoleFacetError, expandedCategoryNodes, setExpandedCategoryNodes, ontologyClassMetadata,
    setOntologyClassMetadata, isLoadingProperties, setIsLoadingProperties, isLoadingClasses,
    setIsLoadingClasses, isLoadingCategoryTree, setIsLoadingCategoryTree, configureQueryTransition, setConfigureQueryTransition, pendingConfigureFacetIdentityRef,
    propertyFacetError, setPropertyFacetError, classFacetError, setClassFacetError,
    propertyFacetWarning, setPropertyFacetWarning, classFacetWarning, setClassFacetWarning,
    categoriesIncomplete, setCategoriesIncomplete, roleFacetWarning, setRoleFacetWarning,
    expandedUris, setExpandedUris,
  } = useFacetsState();
  const {
    groupByBeforeCodeViewRef, resultsUiPage,
    setResultsUiPage, groupUiPage, setGroupUiPage, groupBatchSize,
    setGroupBatchSize, groupBatchOffset, setGroupBatchOffset, groupHasMoreBatches,
    setGroupHasMoreBatches, groupCardRefs, pendingGroupScrollRef, groupValues,
    setGroupValues, groupValuesLoading, setGroupValuesLoading, groupValuesError,
    setGroupValuesError, groupMembers, setGroupMembers, alphabetCounts,
    setAlphabetCounts, alphabetCountsQueryRef, alphabetError, setAlphabetError,
    isLoadingAlphabet, setIsLoadingAlphabet, alphabetPreflight, setAlphabetPreflight,
    results, setResults, resultsBatchRequestPending, resultsLoadedQueryIdentityRef,
    activeQueryIdentityRef, previousResultsQueryIdentityRef, lastPreflightRef, preflightInFlightRef,
    resultsTotalCount, setResultsTotalCount, resultsPageMatchCount, setResultsPageMatchCount,
    resultsPageComplete, setResultsPageComplete, isCountingResults, setIsCountingResults,
    isSearching, setIsSearching, resultsRawResponse, setResultsRawResponse,
    resultListValuesDebug, setResultListValuesDebug, searchError, setSearchError,
    searchPipelineRun, setSearchPipelineRun, initialBrowseTriggered, setInitialBrowseTriggered,
  } = useResultsState();
  const [personalInitialization] = useState(createPersonalInitializationController);
  const { controller: accessController, snapshot: accessSnapshot, sessionKey: accessSessionKey, loginTesting, connectError } = useMaestroAccess(authSession, authRestoreComplete, personalPoliciesReady, personalPoliciesSeedError, personalInitialization);
  const personalInitializationSnapshot = useSyncExternalStore(personalInitialization.subscribe,
    personalInitialization.getSnapshot, personalInitialization.getSnapshot);
  const loginError = loginErrorMessage || connectError;
  const previousPersonalSession = useRef(authSession);
  useLayoutEffect(() => {
    const previous = previousPersonalSession.current;
    previousPersonalSession.current = authSession;
    if (!previous || previous === authSession) return;
    historyVisitQueryRef.current = "";
    historyVisitIdRef.current = "";
    pendingHistoryVisitRef.current = null;
    setHistoryBookmarkId("");
  }, [authSession,historyVisitQueryRef,historyVisitIdRef,pendingHistoryVisitRef,setHistoryBookmarkId]);
  const personalStoreReady = selectMaestroCapabilities(accessSnapshot).canUsePersonalStore;
  const policyProvidersReady = selectMaestroCapabilities(accessSnapshot).canUsePolicyProviders;
  const [navigationTransactions] = useState(createMaestroNavigationTransactionController);
  useLayoutEffect(() => { navigationTransactions.start(); return () => navigationTransactions.stop(); }, [navigationTransactions]);
  const [facetRequests] = useState(createMaestroFacetRequestController);
  const [categoryTreeClock,setCategoryTreeClock] = useState<MaestroOperationClock | null>(null);
  const [resultsOperationClock,setResultsOperationClock] = useState<MaestroOperationClock | null>(null);
  const [alphabetOperationClock,setAlphabetOperationClock] = useState<MaestroOperationClock | null>(null);
  const [groupValuesOperationClock,setGroupValuesOperationClock] = useState<MaestroOperationClock | null>(null);
  const [analysisOperationClock,setAnalysisOperationClock] = useState<MaestroOperationClock | null>(null);
  const facetRequestSnapshot = useSyncExternalStore(facetRequests.subscribe, facetRequests.getSnapshot, facetRequests.getSnapshot);
  useLayoutEffect(() => { facetRequests.startActor(); return () => facetRequests.stopActor(); }, [facetRequests]);
  // Close login-dependent overlays on confirmed logout. Capability gates in
  // render hide them synchronously; this also clears their local open state.
  useEffect(() => {
    if (!authRestoreComplete || personalStoreReady) return;
    setBookmarkDialogOpen(false);
    setDeleteHistoryDialogOpen(false);
  }, [authRestoreComplete, personalStoreReady, setBookmarkDialogOpen, setDeleteHistoryDialogOpen]);
  const {
    isLoadingRecordPolicy, setIsLoadingRecordPolicy, recordPolicyCheckedUri, setRecordPolicyCheckedUri,
    recordPolicyError, setRecordPolicyError, isDescribing, isFormattingRecord, setIsDescribing,
    recordDescriptionError, setRecordDescriptionError, recordDescribeIncomplete, setRecordDescribeIncomplete,
    activeFormatterRequestRef, formattedRecordKey, setFormattedRecordKey, formatterHasEnrichment,
    setFormatterHasEnrichment, attemptedFormatterEnrichmentRef, recordLifecycle,
  } = useRecordState();
  const {
    selectedViewUri: viewStateSelectedUri, setSelectedViewUri: setSelectedViewUriState, viewPanel: viewStatePanel, setViewPanel: setViewPanelState,
    viewProvider: viewStateProvider, setViewProvider: setViewProviderState, providerCatalogController, providerCatalogSnapshot, viewDiscoveryController, viewDiscoverySnapshot,
    viewRenderController, viewRenderSnapshot,
    viewDomainRanks, setViewDomainRanks, viewServerSoftware, setViewServerSoftware,
    viewServerDescriptions, setViewServerDescriptions,
  } = useViewState();
  const [providerLifecyclePhase, reportProviderLifecycle] = useState("unobserved");
  const [configureLifecyclePhase, reportConfigureLifecycle] = useState("idle");
  const {
    isRdfLoaderOpen, setIsRdfLoaderOpen, rdfSourceUrl, setRdfSourceUrl,
    rdfTargetGraph, setRdfTargetGraph, isRdfLoading, setIsRdfLoading,
  } = usePublishState();
  const {
    assistantPromptDraft, setAssistantPromptDraft, assistantPendingPrompt, setAssistantPendingPrompt,
    assistantPromptIdRef,
  } = useChatState();
  
  const { browserLogging, setBrowserLogging, browserLogLevel, setBrowserLogLevel } = useBrowserLoggingSettings();
  
  
  
  
  const { localStorageUsageBytes, setLocalStorageUsageBytes } = useLocalStorageUsage(controlsSheetOpen);
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  // A new login publishes its cookie before the ./graph manifest reload finishes.
  // Record policy reads must wait until the shapes graph is fully repopulated.
  
  
  // Graph info card (opened from the info icon in the graph input group).
  
  const [graphInfo, setGraphInfo] = useState<{
    graph: string;
    subjectCount: number | null; subjectCountLoading: boolean; subjectCountError: string;
    access: boolean | null; accessLoading: boolean; accessError: string;
  }>({ graph: "", subjectCount: null, subjectCountLoading: false, subjectCountError: "", access: null, accessLoading: false, accessError: "" });
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  const loginRememberMe = true;
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  
  // A template flush persists every edit but publishes just the final live query.
  
  // While the pointer is over the search input, coalesce rapid query edits into
  // While the root breadcrumb search is expanded, coalesce changes into one in-memory snapshot.
  
  
  useEffect(() => {
    let active = true;
    void initializeMaestroStorage().then(() => {
      const saved = maestroStorageGet("maestro-alphabet-preferred-language");
      if (active && saved && validMaestroLanguage(saved)) {
        restoreSheetLanguage(saved);
      }
    });
    return () => { active = false; };
  }, []);
  
  
  useEffect(() => {
    let active = true;
    const stored = maestroStorageGet("maestro-namespace-prefix-source");
    if (active && (stored === "prefixcc" || stored === "zazuko" || stored === "builtin")) setPrefixSource(stored);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    if (prefixSource === "builtin") {
      setNamespacePrefixSource({});
      setPrefixStatus("Built-in list only");
      return () => { active = false; };
    }
    const prefixCacheKey=`maestro-public-prefix-registry-v1:${prefixSource}`;
    const applyCachedPrefixes=()=>{
      try {
        const saved=JSON.parse(maestroStorageGet(prefixCacheKey)??"null") as {at:number;prefixes:Record<string,string>}|null;
        if(!saved || !Number.isFinite(saved.at) || Date.now()-saved.at>24*60*60_000 || !saved.prefixes || typeof saved.prefixes!=="object")return false;
        const entries=Object.entries(saved.prefixes);
        if(!entries.length || entries.length>50_000 || entries.some(([key,iri])=>! /^[a-z][a-z0-9_.-]*$/i.test(key) || typeof iri!=="string" || !/^https?:\/\//i.test(iri)))return false;
        setNamespacePrefixSource(saved.prefixes);setPrefixStatus(`${entries.length} community prefixes · browser cache`);return true;
      }catch{return false;}
    };
    setPrefixStatus("Loading namespace prefixes…");
    // An explicitly selected community registry is an optional enrichment.
    // Never cascade an upstream 502 into a second failing remote service call.
    void initializeMaestroStorage().then(()=>{
      if(!active || applyCachedPrefixes())return;
      return callOpenApiService<Record<string, unknown>>(prefixSource === "zazuko" ? "zazuko" : "prefixcc", "getPrefixes")
      .then((result) => {
        const context = result["@context"] && typeof result["@context"] === "object" ? result["@context"] as Record<string, unknown> : result;
        const prefixes: Record<string, string> = {};
        for (const [key, value] of Object.entries(context)) {
          const iri = typeof value === "string" ? value : value && typeof value === "object" && "@id" in value ? (value as { "@id"?: unknown })["@id"] : undefined;
          if (/^[a-z][a-z0-9_.-]*$/i.test(key) && typeof iri === "string" && /^https?:\/\//i.test(iri)) prefixes[key] = iri;
        }
        return { prefixes, count: Object.keys(prefixes).length, note: "OpenAPI prefix registry" };
      })
      .then((data: { prefixes?: Record<string, string>; count?: number; note?: string }) => {
        if (!active) return;
        if(data.prefixes && Object.keys(data.prefixes).length>0)maestroStorageSet(prefixCacheKey,JSON.stringify({at:Date.now(),prefixes:data.prefixes}));
        setNamespacePrefixSource(data.prefixes ?? {});
        setPrefixStatus(`${data.count ?? 0} community prefixes · ${data.note ?? "Built-in fallback"}`);
      })
      .catch(error => { if (active) {
        setNamespacePrefixSource({});
        setPrefixStatus(`Built-in prefixes (remote registry unavailable: ${describeUpstreamError(error)})`);
        // Avoid repeating a known upstream failure on every new workspace.
        setPrefixSource("builtin");
        void maestroStorageSet("maestro-namespace-prefix-source", "builtin");
      } });
    });
    return () => { active = false; };
  }, [prefixSource]);
  
  
  const activeBreadcrumbButtonRef = useRef<HTMLButtonElement | null>(null);
  
  // Only the selected endpoint's health may affect active query effects. A
  // different endpoint finishing its health check must not restart these loads.
  const selectedEndpointStatus = selectedEndpointId ? endpointStatuses[selectedEndpointId] : undefined;
  // Health observations must never borrow the authenticated session while its
  // personal initialization is still running. Follow the existing access actor,
  // including revocation before the next React commit.
  useEffect(() => {
    if (!personalStoreReady) return;
    const admitted = accessController.getSnapshot();
    if (!selectMaestroCapabilities(admitted).canUsePersonalStore) return;
    const lifetime = new AbortController();
    const signal = lifetime.signal;
    const checkAccess = () => {
      const current = accessController.getSnapshot();
      if (current.context.sessionKey !== admitted.context.sessionKey ||
          current.context.policyAttemptId !== admitted.context.policyAttemptId ||
          !selectMaestroCapabilities(current).canUsePersonalStore) lifetime.abort();
      return !signal.aborted;
    };
    const onError = (error: unknown) => {
      if (!signal.aborted) browserLog.warn("graph-servers.status-history-write-failed", { error });
    };
    const observe = () => {
      if (!checkAccess()) return;
      const at = Date.now();
      const statuses = getEndpointStatuses();
      for (const endpoint of fctEndpoints) {
        const status = statuses[endpoint.id];
        if (!status || status.state === "probe-error") continue;
        void recordGraphServerStatusObservation(endpoint.url, status, at, signal).catch(onError);
      }
    };
    const retry = (event: Event) => {
      if ((event as CustomEvent<{status?:number}>).detail?.status === 200 && checkAccess())
        void retryGraphServerStatusObservations(signal).catch(onError);
    };
    const unsubscribeAccess = accessController.subscribe(checkAccess);
    const unsubscribe = subscribeEndpointStatuses(observe);
    window.addEventListener(PERSONAL_SPARQL_HEALTH_EVENT, retry);
    observe();
    if (checkAccess()) void retryGraphServerStatusObservations(signal).catch(onError);
    return () => {
      lifetime.abort(); unsubscribeAccess(); unsubscribe();
      window.removeEventListener(PERSONAL_SPARQL_HEALTH_EVENT, retry);
    };
  }, [personalStoreReady, accessSessionKey, accessSnapshot.context.policyAttemptId, accessController, fctEndpoints, subscribeEndpointStatuses, getEndpointStatuses]);

  // Successful non-cached FCT requests are positive proof of endpoint health.
  // Track that evidence separately so a slower, failed probe cannot overwrite
  // a newer successful query response (a source of amber/green flicker).
  useEffect(()=>{
    const onQuery=(event:Event)=>{
      const detail=(event as CustomEvent<{endpointUrl:string;operation:string;sequence:number;scope:number;status:number|null;timeout?:boolean;diagnostic?:string;cooldownUntil?:number;cooldownOriginStatus?:number}>).detail;
      const endpoint=fctEndpoints.find(item=>graphServerUrlMatches(item.url,detail.endpointUrl,item.schemeInferred));
      if(endpoint)reportGraphQuery(endpoint.id,detail.endpointUrl,detail.operation,detail.sequence,detail.scope,detail.status,detail.timeout,detail.diagnostic,detail.cooldownUntil,detail.cooldownOriginStatus);
    };
    window.addEventListener(MAESTRO_GRAPH_SERVER_QUERY_OUTCOME,onQuery);
    return ()=>window.removeEventListener(MAESTRO_GRAPH_SERVER_QUERY_OUTCOME,onQuery);
  },[fctEndpoints,reportGraphQuery]);
  useEffect(()=>{
    if(new URLSearchParams(window.location.search).get("debugMemory")!=="1")return;
    let observer:PerformanceObserver|undefined;
    if(typeof PerformanceObserver!=="undefined"&&PerformanceObserver.supportedEntryTypes.includes("longtask")){
      observer=new PerformanceObserver(list=>{for(const entry of list.getEntries())browserLog.warn("client.long-task",{durationMs:Math.round(entry.duration)});});
      observer.observe({entryTypes:["longtask"]});
    }
    const timer=window.setInterval(()=>{const memory=(performance as Performance&{memory?:{usedJSHeapSize:number;totalJSHeapSize:number;jsHeapSizeLimit:number}}).memory;
      if(memory)browserLog.info("client.memory",{usedJSHeapSize:memory.usedJSHeapSize,totalJSHeapSize:memory.totalJSHeapSize,jsHeapSizeLimit:memory.jsHeapSizeLimit});},10000);
    return()=>{observer?.disconnect();window.clearInterval(timer);};
  },[]);
  const graphHealthProbeSequenceRef = useRef<Record<string, number>>({});
  useEffect(() => {
    const onSuccess = (event: Event) => {
      const endpointUrl = (event as CustomEvent<{ endpointUrl?: string }>).detail?.endpointUrl;
      if (!endpointUrl) return;
      const endpoint = fctEndpoints.find((item) => graphServerUrlMatches(item.url, endpointUrl, item.schemeInferred));
      if (!endpoint) return;
      // QUERY_REPORTED owns operational state; this event only sequences probes.
      setEndpointHealthToast((current) => current?.endpointId === endpoint.id ? null : current);
    };
    window.addEventListener(MAESTRO_GRAPH_SERVER_REQUEST_SUCCESS, onSuccess);
    return () => window.removeEventListener(MAESTRO_GRAPH_SERVER_REQUEST_SUCCESS, onSuccess);
  }, [fctEndpoints, setEndpointHealthToast]);

  // FCT failures report their *actual* addr. Mark the server degraded
  // immediately, then verify once through the existing GET health route.
  // Do not gate Browse, spawn independent polling, or retry the failed FCT.
  const graphHealthVerificationRef = useRef<Record<string, { at: number; pending: boolean }>>({});
  useEffect(() => {
    const onFailure = (event: Event) => {
      const detail = (event as CustomEvent<{endpointUrl?: string; diagnostic?: string; at?: number}>).detail;
      if (!detail?.endpointUrl) return;
      const endpoint = fctEndpoints.find(item => graphServerUrlMatches(item.url, detail.endpointUrl!, item.schemeInferred));
      if (!endpoint) return;
      reportGraphHealthFailure(endpoint.id, detail.endpointUrl, detail.diagnostic ?? "Connection failed", detail.at);
      if (endpoint.id !== selectedEndpointId) return;
      const previous = graphHealthVerificationRef.current[endpoint.id];
      const now = Date.now();
      if (previous?.pending || (previous && now - previous.at < 15_000)) return;
      graphHealthVerificationRef.current[endpoint.id] = { at: now, pending: true };
      void checkSelectedGraphServer(endpoint, false, detail.endpointUrl).finally(() => {
        graphHealthVerificationRef.current[endpoint.id] = { at: Date.now(), pending: false };
      });
    };
    window.addEventListener(MAESTRO_GRAPH_SERVER_TRANSPORT_FAILURE, onFailure);
    return () => window.removeEventListener(MAESTRO_GRAPH_SERVER_TRANSPORT_FAILURE, onFailure);
  // checkSelectedGraphServer reads the current URL and registry, but is not a
  // dependency: updating health must not reattach listeners or restart probes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fctEndpoints, selectedEndpointId, reportGraphHealthFailure]);

  // Personal SHACL/provider/status SPARQL operations use the same endpoint
  // registry as normal graph queries. A 503 must not leave its dropdown icon
  // green from an older health probe. All final real HTTP statuses are evidence.
  useEffect(() => {
    const onPersonalHealth = (event: Event) => {
      const {endpointUrl,status} = (event as CustomEvent<{endpointUrl?:string;status?:number}>).detail ?? {};
      if (!endpointUrl || typeof status !== "number" || !Number.isInteger(status) || status<100 || status>599) return;
      const endpoint = fctEndpoints.find(item => graphServerUrlMatches(item.url,endpointUrl,item.schemeInferred));
      if (!endpoint) return;
      reportGraphQuery(endpoint.id,endpointUrl,"authenticated",0,0,status);
    };
    window.addEventListener(PERSONAL_SPARQL_HEALTH_EVENT,onPersonalHealth);
    return () => window.removeEventListener(PERSONAL_SPARQL_HEALTH_EVENT,onPersonalHealth);
  },[fctEndpoints,reportGraphQuery]);

  const { selectedFacet, setSelectedFacet, propertiesPage, setPropertiesPage, classesPage, setClassesPage, graphsPage, setGraphsPage, graphSort, setGraphSort, graphSortPickerExpanded, setGraphSortPickerExpanded, graphListSparql, setGraphListSparql, graphText, setGraphText, graphAutoFill, setGraphAutoFill, graphFieldEditing, setGraphFieldEditing, graphNavigationHistory, setGraphNavigationHistory, graphNavigationIndex, setGraphNavigationIndex, findEndpointsEnabled, setFindEndpointsEnabled, lastManualGraphRef, restoredGraphTextRef } = useGraphScopeNavigation();
  
  
  const { selectedAnalysisUri: analyzeStateSelectedUri, setSelectedAnalysisUri: setSelectedAnalysisUriState, analysisTable, setAnalysisTable, analysisColumnWidths, setAnalysisColumnWidths, analysisSelection, setAnalysisSelection, analysisError, setAnalysisError, analysisLoading, setAnalysisLoading, compareFacet, setCompareFacet, analyzeHistogram: analyzeStateHistogram, setAnalyzeHistogram: setAnalyzeHistogramState, analysisRenderedBaseRef, analysisPresentationStyle, beginAnalysisColumnResize } = useAnalyzeState();
  // One supervisor per workspace. XState owns the authoritative tab/ribbon
  // selection; the UI merely renders its snapshot and sends navigation events.
  const [queryViewController] = useState(createMaestroQueryViewCoordinator);
  const [restoredViewWaitController] = useState(createRestoredViewWaitController);
  const restoredViewWait = useSyncExternalStore(restoredViewWaitController.subscribe,
    restoredViewWaitController.getSnapshot, restoredViewWaitController.getSnapshot);
  const restoredViewFallback = restoredViewWait.context.target ? restoredViewWait.context.reason : null;
  const restoredViewWaiting = restoredViewWait.matches("counting") || restoredViewWait.matches("checking");
  const dismissRestoredViewFallback = () => restoredViewWaitController.send({ type: "DISMISS" });
  const waitForRestoredView = () => restoredViewWaitController.send({ type: "WAIT" });
  const connectForRestoredView = () => {
    const pending = restoredViewWaitController.getSnapshot();
    if (pending.matches("offer") && pending.context.mode === "connect") setLoginDialogOpen(true);
  };
  useLayoutEffect(() => {
    restoredViewWaitController.start();
    return () => restoredViewWaitController.stop();
  }, [restoredViewWaitController]);
  const queryWorkspaceId = `workspace:${useId()}`;
  const viewActorSnapshot = useSyncExternalStore(queryViewController.subscribe,
    queryViewController.getSnapshot, queryViewController.getSnapshot);
  const viewSelection = viewActorSnapshot.context.selection;
  const workspaceTab = viewSelection.tab;
  const viewPanel = viewSelection.viewPanel;
  const viewProvider = viewSelection.viewProvider;
  const selectedViewUri = viewSelection.selectedViewUri;
  const selectedViewLabel = viewSelection.selectedViewLabel ?? "";
  const selectedAnalysisUri = viewSelection.selectedAnalysisUri;
  const selectedAnalysisLabel = viewSelection.selectedAnalysisLabel ?? "";
  const analyzeHistogram = viewSelection.histogram;
  // Captured in each React render: late async work retains the originating
  // view/ribbon scope even after navigation. It can never assume the NEXT tab.
  const foregroundOwner = viewActorSnapshot.context.owner;
  const foregroundCapabilities = selectForegroundCapabilities(viewActorSnapshot);
  const activeViewQueryHeaders = {
    "x-maestro-view-tab": foregroundOwner.tab,
    "x-maestro-view-ribbon": foregroundOwner.ribbon,
  };
  useLayoutEffect(() => {
    queryViewController.start();
    const unregister = registerMaestroQueryWorkspace(queryWorkspaceId, queryViewController);
    return () => { unregister(); queryViewController.stop(); };
  }, [queryViewController, queryWorkspaceId]);
  // The foreground supervisor consumes real access actor transitions directly,
  // including revocation between React commits. No render grants personal access.
  useLayoutEffect(() => {
    const observe = () => {
      const access = accessController.getSnapshot();
      queryViewController.observeAccess({state:String(access.value),sessionKey:access.context.sessionKey,policyStage:access.context.policyStage});
    };
    const unsubscribe = accessController.subscribe(observe);
    observe();
    return unsubscribe;
  }, [queryViewController, accessController]);
  useLayoutEffect(() => {
    queryViewController.observeScope("personal", accessSessionKey, personalStoreReady);
  }, [queryViewController, accessSessionKey, personalStoreReady]);
  useLayoutEffect(() => {
    const observe = () => {
      const discovery = viewDiscoveryController.getSnapshot();
      queryViewController.observeDiscovery(discovery.context.key,String(discovery.value),discovery.context.items);
    };
    const unsubscribe = viewDiscoveryController.subscribe(observe);
    observe();
    return unsubscribe;
  },[queryViewController,viewDiscoveryController]);
  const navigateQueryView = (change: Partial<typeof viewSelection>) => {
    const prior = queryViewController.getSelection();
    // Capture the same metadata used by the ribbon at selection time. Never
    // carry a previous provider's label across a change of URI.
    if (change.selectedViewUri !== undefined) {
      const uri = change.selectedViewUri;
      change = { ...change, selectedViewLabel: savedRibbonLabel(change.selectedViewLabel ?? viewRibbonLabel(uri) ?? (uri === prior.selectedViewUri ? prior.selectedViewLabel : ""), uri) };
    }
    if (change.selectedAnalysisUri !== undefined) {
      const uri = change.selectedAnalysisUri;
      change = { ...change, selectedAnalysisLabel: savedRibbonLabel(change.selectedAnalysisLabel ?? analysisRibbonLabel(uri) ?? (uri === prior.selectedAnalysisUri ? prior.selectedAnalysisLabel : ""), uri) };
    }
    queryViewController.select({ ...queryViewController.getSelection(), ...change });
  };
  const setWorkspaceTab: typeof setWorkspaceTabState = (value) => {
    const prior = queryViewController.getSelection().tab;
    navigateQueryView({ tab: typeof value === "function" ? value(prior) : value });
  };
  const setViewPanel: typeof setViewPanelState = (value) => {
    const prior = queryViewController.getSelection().viewPanel;
    const panel = typeof value === "function" ? value(prior) : value;
    navigateQueryView(panel === "providers" ? { viewPanel: panel } : { viewPanel: panel, viewProvider: null });
  };
  const setViewProvider: typeof setViewProviderState = (value) => {
    const prior = queryViewController.getSelection().viewProvider;
    navigateQueryView({ viewProvider: typeof value === "function" ? value(prior) : value });
  };
  const setSelectedViewUri: typeof setSelectedViewUriState = (value) => {
    const prior = queryViewController.getSelection().selectedViewUri;
    navigateQueryView({ selectedViewUri: typeof value === "function" ? value(prior) : value });
  };
  const setSelectedAnalysisUri: typeof setSelectedAnalysisUriState = (value) => {
    const prior = queryViewController.getSelection().selectedAnalysisUri;
    navigateQueryView({ selectedAnalysisUri: typeof value === "function" ? value(prior) : value });
  };
  const setAnalyzeHistogram: typeof setAnalyzeHistogramState = (value) => {
    const prior = queryViewController.getSelection().histogram;
    navigateQueryView({ histogram: typeof value === "function" ? value(prior) : value });
  };

  // The Query Tree is its own pane under the results, not a replacement tab.
  
  
  
  
  
  
  const centralPaneRef = useRef<HTMLElement | null>(null);
  
  
  
  
  
  
  

  const toggleBreadcrumbBadgeMode = useCallback(() => {
    setBreadcrumbBadgeMode((current) => {
      const next = current === "records" ? "classes" : "records";
      maestroStorageSet("maestro-breadcrumb-badge-mode", next);
      return next;
    });
  }, []);

// This tracks the Shift key and hovered row
useEffect(() => {
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Shift") setShiftKeyDown(true);
  };

  const handleKeyUp = (event: KeyboardEvent) => {
    if (event.key === "Shift") setShiftKeyDown(false);
  };

  const handleWindowBlur = () => setShiftKeyDown(false);

  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("keyup", handleKeyUp);
  window.addEventListener("blur", handleWindowBlur);

  return () => {
    window.removeEventListener("keydown", handleKeyDown);
    window.removeEventListener("keyup", handleKeyUp);
    window.removeEventListener("blur", handleWindowBlur);
  };
}, []);

  // Keep the draggable Query Tree pane height and order-results toggle in IndexedDB.
  useEffect(() => {
    void initializeMaestroStorage().then(() => {
      const saved = maestroStorageGet("maestro-order-results");
      if (saved !== null) {
        setOrderResults(saved === "yes" || saved === "true");
      }
      const savedBadgeMode = maestroStorageGet("maestro-breadcrumb-badge-mode");
      if (savedBadgeMode === "classes" || savedBadgeMode === "records") {
        setBreadcrumbBadgeMode((current) => {
          const stateObj = readShareableUiState(typeof window !== "undefined" ? window.location.search : "");
          if (stateObj?.breadcrumbBadgeMode) return stateObj.breadcrumbBadgeMode;
          return savedBadgeMode;
        });
      }
    });
    const restoreLease = recordFormatMemory.captureMode();
    const restoreFormatMode = (pinned: boolean, enabled = false) => {
      if (recordFormatMemory.restore(pinned, restoreLease.isCurrent)) setRecordFormatEnabled(pinned && enabled);
    };
    if (typeof window === "undefined" || !window.indexedDB) {
      setQueryTreeHeightLoaded(true);
      restoreFormatMode(false);
      return;
    }
    let cancelled = false;
    const request = window.indexedDB.open("maestro-ui-preferences", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("preferences")) db.createObjectStore("preferences");
    };
    request.onsuccess = () => {
      const db = request.result;
      if (cancelled) { db.close(); return; }
      queryTreeHeightDbRef.current = db;
      const preferences = db.transaction("preferences", "readonly").objectStore("preferences");
      const read = preferences.get("query-tree-height-percent");
      const readFormat = preferences.get("record-format-enabled");
      const readFormatPin = preferences.get("record-format-pinned");
      let formatReadDone = false, pinReadDone = false;
      let restoredPinned = false, restoredEnabled = false;
      const formatReady = () => { if (!cancelled && formatReadDone && pinReadDone) restoreFormatMode(restoredPinned, restoredEnabled); };
      readFormatPin.onsuccess = () => { restoredPinned = readFormatPin.result === true; pinReadDone = true; formatReady(); };
      readFormatPin.onerror = () => { pinReadDone = true; formatReady(); };
      const readOrder = preferences.get("order-results-enabled");
      read.onsuccess = () => {
        const value = Number(read.result);
        if (!cancelled && Number.isFinite(value) && value >= 15 && value <= 75) setQueryTreeHeightPercent(value);
        if (!cancelled) setQueryTreeHeightLoaded(true);
      };
      read.onerror = () => { if (!cancelled) setQueryTreeHeightLoaded(true); };
      readOrder.onsuccess = () => {
        if (!cancelled && typeof readOrder.result === "boolean") {
          setOrderResults(readOrder.result);
        }
      };
      readFormat.onsuccess = () => {
        restoredEnabled = readFormat.result === true; formatReadDone = true; formatReady();
      };
      readFormat.onerror = () => { formatReadDone = true; formatReady(); };
    };
    const preferencesUnavailable = () => {
      if (!cancelled) {
        setQueryTreeHeightLoaded(true);
        restoreFormatMode(false);
      }
    };
    request.onerror = preferencesUnavailable;
    // A blocked upgrade must not leave automatic formatting permanently gated.
    // A later successful open cannot overwrite a mode already restored or chosen.
    request.onblocked = preferencesUnavailable;
    return () => {
      cancelled = true;
      queryTreeHeightDbRef.current?.close();
      queryTreeHeightDbRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!queryTreeHeightLoaded || !queryTreeHeightDbRef.current) return;
    const timer = window.setTimeout(() => {
      try {
        const transaction = queryTreeHeightDbRef.current?.transaction("preferences", "readwrite");
        transaction?.objectStore("preferences").put(queryTreeHeightPercent, "query-tree-height-percent");
      } catch (error) {
        browserLog.warn("query-tree.height.persist-failed", error);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [queryTreeHeightPercent, queryTreeHeightLoaded]);

  // Restore personal authentication session on load.
  const authenticationLifecycle = { setManagedEndpoints, authSession, setAuthSession, setAuthRestoreIssue, setLoginGraphStore, setPersonalSparqlEndpoint, setLoginGraphPrefix, setLoginTab, setLoginUsername, setLoginPassword, setLoginOauthToken, setLoginOauthProfileUrl, setLoginOauthUserName, setLoginWebIdUri, setFetchedAvatarUrl, setAuthRestoreComplete, setPersonalPoliciesReady, setPersonalPoliciesCached, setPersonalPoliciesSeedError, setLoginDialogOpen, setLoginError };
  useAuthenticationSessionLifecycle(authenticationLifecycle,personalInitialization);

  

  useEffect(() => {
    if (!recordFormatPreferenceLoaded || !recordFormatPinned || !queryTreeHeightDbRef.current) return;
    try {
      const transaction = queryTreeHeightDbRef.current.transaction("preferences", "readwrite");
      transaction.objectStore("preferences").put(recordFormatEnabled, "record-format-enabled");
    } catch (error) {
      browserLog.warn("record.format-toggle.persist-failed", error);
    }
  }, [recordFormatEnabled, recordFormatPreferenceLoaded, recordFormatPinned]);



  
  
  
  
  
  
  /*
  const [activeTab, setActiveTab] = useState<
    "default" | "personal" | "community"
  >("default");
*/
  // Inner tabs for the left pane in Default view.

  const [focusListOrder, setFocusListOrder] = useState<"Properties" | "Roles">("Properties");


  
  // SHACL-discovered widgets use the ordinary Personal facet machinery.
  // This set changes only the label icon, not widget query/filter behavior.
  // Tutorial previews are presentation-only and never mutate or persist the query.
  
  
  // One owner controls every transient tutorial highlight. Clearing this state
  // removes the results overlay, Query Tree tint, breadcrumb tint, and widget tint.
  const clearTutorialPreview = () => setFacetHoverPreview(null);
  const beginFacetHoverPreview = (uri: string, direction: "forward" | "reverse", label: string, source: "personal" | "configure") => {
    if (!tutorialMode) return;
    const matchingRelationship = findRelationshipPreviewNode(uri, direction);
    setFacetHoverPreview({
      kind: "facet", uri, direction, label, source,
      // Preview the selected relationship as the immediate successor crumb,
      // without changing the authoritative query or saved breadcrumb trail.
      successorNodeId: matchingRelationship && !getPropertyPath().some((crumb) => crumb.id === matchingRelationship.id)
        ? matchingRelationship.id
        : null,
    });
  };
  const beginRecordHoverPreview = (uri: string, label: string) => {
    if (!tutorialMode || !uri.trim()) return;
    setFacetHoverPreview({ kind: "record", uri, label, direction: "forward", source: "record" });
  };
  

  // Remember whether the muted suffix came from navigating to an ancestor.
  // Such a suffix must not be replaced by newly added Configure relationships.
  
  
  

  
  
  // Preserve a Personal facet's group-by selection while the Code Block pane
  // temporarily replaces the results/groups pane.
  
  
  
  
  
  
  
  
  
  
  
  
  
  const { FACET_PAGE_SIZE, propertyFacets, setPropertyFacets, classFacets, setClassFacets, classTreeEdges, setClassTreeEdges, facetCandidateCounts, setFacetCandidateCounts, roleFacets, setRoleFacets, roleWidgetStatuses, setRoleWidgetStatuses, graphFacets, setGraphFacets, graphHasMore, setGraphHasMore, graphTotalCount, setGraphTotalCount, graphListIncomplete, setGraphListIncomplete, propertyFacetSparql, setPropertyFacetSparql, roleFacetSparql, setRoleFacetSparql, facetAutofillCandidates, setFacetAutofillCandidates, facetUsageRevision, setFacetUsageRevision, autoConfiguredFacetKeys, setAutoConfiguredFacetKeys, rolesPage, setRolesPage, previousFacetQueryNodesRef } = useFacetRuntimeState();
  // Facet results can shrink after a query or endpoint change. Never leave a
  // facet widget on a page index that no longer exists (which looks like an
  // empty list even though the header still reports a nonzero count).
  useEffect(() => {
    setPropertiesPage(0);
  }, [propertyFacets.length]);
  useEffect(() => {
    setClassesPage(0);
  }, [classFacets.length]);
  useEffect(() => {
    setRolesPage(0);
  }, [roleFacets.length]);
  
  
  

  const {
    tree: queryTree,
    revision: queryRevision,
    replaceTree: replaceQueryTree,
    getPropertiesAtNode,
    getClassesAtNode,
    getPropertyPath,
    addProperty,
    removeProperty,
    setPropertyValues,
    setPropertyValue,
    setRoleValue,
    addNestedProperty,
    addNestedPropertyOf,
    navigateToPropertyPath: navigateToPropertyPathRaw,
    moveViewToSibling: moveViewToSiblingRaw,
    addClass,
    removeClass,
    insertNode,
    setSearchText: setSearch,
    resetQuery: resetQueryStore,
    setQueryAttribute,
    setNodeAttribute,
    setRoleFilter,
    setResultsPage,
    showClassResults,
    refresh: refreshQuery,
    deleteNode,
  } = useQuerySessionController();

  // Configure edits use exactly the same authoritative query API as Filters.
  // Return to Filters changes the panel only; there is no deferred draft.
  const autoConfigureLoadedScopeRef = useRef<{ property: string; role: string }>({ property: "", role: "" });
  const commitConfigureFacetChanges = () => setDefaultLeftTab("personal");

  // The live <view> stays at the current focus. A sibling relationship
  // marked group="true" supplies the grouping dimension and direction.
  const setGroupedViewAttributes = (tree: FctQueryTree, viewId: string, attributes: Record<string, string>): FctQueryTree => {
    const scope = findGroupCarrier(tree);
    if (!scope || scope.view.id !== viewId) return tree;
    // Derived edits use the supplied query API rather than editing tree nodes.
    return workbenchQueryTreeApi.replaceNode(tree, viewId, { ...scope.view, attributes, children: [] });
  };
  const groupByPropertyUri = groupKeyFromCarrier(queryTree);
  // Live <view> is authoritative; local pagination state is a UI draft only.
  const groupedView = groupByPropertyUri ? findGroupCarrier(queryTree)?.view : null;
  const effectiveGroupBatchSize = Number(groupedView?.attributes.limit) > 0
    ? Number(groupedView?.attributes.limit) : groupBatchSize;
  const effectiveGroupBatchOffset = Number.isSafeInteger(Number(groupedView?.attributes.offset))
    ? Math.max(0, Number(groupedView?.attributes.offset)) : groupBatchOffset;
  const setGroupByPropertyUri = (value: string) => {
    if (value === groupByPropertyUri) return;
    const location = findGroupCarrier(queryTree);
    if (!location) return;
    if (!value) {
      const next = markTransportedGroup(markFctGroup(queryTree, null), null);
      const attributes = { ...location.view.attributes };
      for (const key of ["by", "bucket", "lexical", "previousType", "previousLimit", "previousOffset"]) delete attributes[key];
      replaceQueryTree(setGroupedViewAttributes(next, location.view.id, attributes));
      return;
    }
    if (value.startsWith("alias:")) {
      const anchorId = value.slice("alias:".length);
      if (!activeTransportedFacets(queryTree).some(alias => alias.id === anchorId)) return;
      const grouped = markTransportedGroup(markFctGroup(queryTree, null), anchorId);
      replaceQueryTree(setGroupedViewAttributes(grouped, location.view.id, {
        ...location.view.attributes, type: FCT_VIEW_TYPES.LIST,
        limit: String(groupBatchSize), offset: "0",
      }));
      setGroupBatchOffset(0);
      return;
    }
    const separator = value.indexOf(":");
    const direction = value.slice(0, separator);
    const iri = value.slice(separator + 1);
    if (!iri || (direction !== "forward" && direction !== "reverse")) return;
    const name = direction === "forward" ? "property" : "property-of";
    const existing = location.siblings.find((node) => node.name === name && node.attributes.iri === iri);
    const grouped = markFctGroup(markTransportedGroup(queryTree, null), { id: existing?.id, name, iri });
    const next = setGroupedViewAttributes(grouped, location.view.id, {
      ...location.view.attributes, type: FCT_VIEW_TYPES.LIST, limit: String(groupBatchSize), offset: "0",
    });
    replaceQueryTree(next);
    setGroupBatchOffset(0);
  };

  // The paging controls for grouped results edit the live groups view.
  // No independent Group-by paging keys are needed in a share URL.
  const setGroupBatchSizeFromUi: typeof setGroupBatchSize = (nextValue) => {
    const next = typeof nextValue === "function" ? nextValue(groupBatchSize) : nextValue;
    setGroupBatchSize(next);
    if (groupByPropertyUri) {
      const view = findGroupCarrier(queryTree)?.view;
      if (view) replaceQueryTree(workbenchQueryTreeApi.setNodeAttribute(queryTree, view.id, "limit", String(next)));
    }
  };
  const setGroupBatchOffsetFromUi: typeof setGroupBatchOffset = (nextValue) => {
    const next = typeof nextValue === "function" ? nextValue(groupBatchOffset) : nextValue;
    setGroupBatchOffset(next);
    if (groupByPropertyUri) {
      const view = findGroupCarrier(queryTree)?.view;
      if (view) replaceQueryTree(workbenchQueryTreeApi.setNodeAttribute(queryTree, view.id, "offset", String(next)));
    }
  };
  useEffect(() => {
    if (!groupByPropertyUri) return;
    const view = findGroupCarrier(queryTree)?.view;
    const size = Number(view?.attributes.limit);
    const offset = Number(view?.attributes.offset);
    if (RESULTS_BATCH_SIZE_OPTIONS.some((option) => option === size)) setGroupBatchSize(size);
    if (Number.isSafeInteger(offset) && offset >= 0) setGroupBatchOffset(offset);
  }, [groupByPropertyUri]);

  useEffect(() => {
    setGraphsPage(0);
  }, [queryTree.attributes.graph]);

  const searchNode = queryTree.children.find(
    (node) => node.name === "text" && (node.uiKey === "query-text" || node.id === "query-text"),
  );
  // Treat any root-level URI value as the fixed-subject constraint, including
  // legacy/duplicate nodes that do not have Maestro's canonical node ID.
  const rootUriValues = queryTree.children.filter(
    (node) => node.name === "value" && node.attributes.datatype === "uri",
  );
  const uriNode = rootUriValues.find((node) => (node.uiKey === "query-uri-value" || node.id === "query-uri-value"))
    ?? rootUriValues.find((node) => Boolean(node.text?.trim()))
    ?? rootUriValues[0];
  const activeSearchNode = uriNode ?? searchNode;
  const [searchDraft, setSearchDraft] = useState(activeSearchNode?.text ?? "");
  // Keep text search and fixed-subject URI drafts independently so switching
  // signals never overwrites the term belonging to the other mode.
  const [savedSearchDraft, setSavedSearchDraft] = useState(searchNode?.text ?? "");
  const [savedUriDraft, setSavedUriDraft] = useState(uriNode?.text ?? "");
  const labelPredicates = (() => {
    const byUri = new Map<string, { uri: string; label: string; description: string; isLabel: boolean }>();
    // Keep the built-in vocabulary available even when the current FCT tree
    // has no predicates explicitly marked as resource labels.
    for (const property of TEXT_SEARCH_NAME_PROPERTIES) {
      byUri.set(property.uri, { ...property, isLabel: true });
    }
    const visit = (nodes: FctQueryNode[]) => nodes.forEach(node => {
      const iri = node.attributes.iri?.trim();
      if ((node.name === "property" || node.name === "property-of") && iri && node.attributes.isLabel === "true" && !byUri.has(iri)) {
        const label = node.attributes.label?.trim() || toLabel(iri, "Property");
        byUri.set(iri, { uri: iri, label, description: iri, isLabel: true });
      }
      visit(node.children);
    });
    visit(queryTree.children);
    return [...byUri.values()];
  })();
  const [selectedNamePropertyUris, setSelectedNamePropertyUris] = useState<string[]>(() => {
    const configured = (searchNode?.attributes.property ?? RDFS_LABEL_URI).trim();
    const parsed = configured.split(/[\s,]+/).filter(Boolean);
    return parsed.length && parsed[0].toLowerCase() !== "none" ? parsed : [RDFS_LABEL_URI];
  });
  const [selectedSearchResourceTypes, setSelectedSearchResourceTypes] = useState<string[]>(() =>
    (searchNode?.attributes.type ?? "").split(/[\s,]+/).filter((type) => type === "class" || type === "property"));
  const search = searchDraft;
  const searchDraftRef = useRef(searchDraft);
  // XState owns permission to publish a fixed-subject URI. The raw draft is
  // intentionally independent of the FCT <value>; a search phrase can drive
  // suggestions without ever being serialized as datatype="uri" or <text>.
  const [rootUriGate] = useState(createRootUriGateController);
  const rootUriSnapshot = useSyncExternalStore(rootUriGate.subscribe, rootUriGate.getSnapshot, rootUriGate.getSnapshot);
  const rootUriGateStatus = rootUriGateState(rootUriSnapshot);
  useEffect(() => { rootUriGate.start(); return () => rootUriGate.stop(); }, [rootUriGate]);
  useEffect(() => { rootUriGate.edit(searchDraft); }, [rootUriGate, searchDraft]);

  // Follow query edits from elsewhere while retaining independent text and URI drafts.
  useEffect(() => {
    if (!activeSearchNode) return;
    const nextText = activeSearchNode.text ?? "";
    searchDraftRef.current = nextText;
    setSearchDraft(nextText);
    if (activeSearchNode.name === "value" && activeSearchNode.attributes.datatype === "uri") setSavedUriDraft(nextText);
    else if ((activeSearchNode.uiKey === "query-text" || activeSearchNode.id === "query-text")) setSavedSearchDraft(nextText);
  }, [activeSearchNode?.id, activeSearchNode?.text]);
  // The URI signal fixes the query subject; other signals search text values or clear the term.
  const querySignalMode: "uri" | "exact" | "name" | "all" | "clear" = uriNode
    ? "uri"
    : !searchNode
      ? "clear"
      : searchNode.attributes.property
        ? "name"
        : "all";
  // Keep the selected signal separate from query constraints. URI mode is valid
  // with an empty draft, in which case the query API correctly stores no <value>.
  const [selectedSignalMode, setSelectedSignalMode] = useState<"uri" | "exact" | "name" | "all" | "clear">(querySignalMode);
  const selectedSignalModeRef = useRef<"uri" | "exact" | "name" | "all" | "clear">(querySignalMode);
  // Follow live query changes when a URI or text constraint exists. If neither
  // exists, preserve the selected mode so an empty URI draft stays in URI mode.
  useEffect(() => {
    if (uriNode) {
      selectedSignalModeRef.current = "uri";
      setSelectedSignalMode("uri");
    } else if (searchNode) {
      const mode = searchNode.attributes.property ? (searchNode.attributes.exact === "true" ? "exact" : "name") : "all";
      selectedSignalModeRef.current = mode;
      setSelectedSignalMode(mode);
    }
  }, [uriNode?.id, uriNode?.text, searchNode?.id, searchNode?.attributes.property, searchNode?.attributes.exact]);
  useEffect(() => {
    const next = (searchNode?.attributes.type ?? "").split(/[\s,]+/).filter((type) => type === "class" || type === "property");
    setSelectedSearchResourceTypes((old) => old.join(" ") === next.join(" ") ? old : next);
  }, [searchNode?.attributes.type]);
  // The actual FCT root constraint, not a saved UI draft, owns collapsed signal.
  // URI/name editing can retain an uncommitted draft while the field is open.
  const effectiveCommittedSignal: typeof selectedSignalMode = uriNode ? "uri"
    : searchNode?.text?.trim()
      ? searchNode.attributes.property
        ? (searchNode.attributes.exact === "true" ? "exact" : "name") : "all"
      : "clear";
  const textSearchMode = rootSearchExpanded ? selectedSignalMode : effectiveCommittedSignal;
  const selectedNamePropertyLabel = selectedNamePropertyUris
    .map((uri) => labelPredicates.find((property) => property.uri === uri)?.label ?? toLabel(uri))
    .join(", ") || "no properties";
  
  const signalOptions = [
    { mode: "uri" as const, Icon: Signal, label: "URI — use the entered URI as the fixed subject" },
    { mode: "exact" as const, Icon: SignalHigh, label: `Exact name — match ${selectedNamePropertyLabel} exactly` },
    { mode: "name" as const, Icon: SignalMedium, label: `Name — search using ${selectedNamePropertyLabel}` },
    { mode: "all" as const, Icon: SignalLow, label: "All fields — search text across all properties" },
    { mode: "clear" as const, Icon: SignalZero, label: "No text — remove the text constraint from the query" },
  ];
  const ActiveSignalIcon = signalOptions.find(({ mode }) => mode === textSearchMode)?.Icon ?? Signal;
  
  const rootSearchExpandedRef = useRef(rootSearchExpanded);
  const rootKeyboardUnfurlRef = useRef(false);
  // Install the global keyboard path only while the root editor is closed.
  // This is independent of the active <view> breadcrumb renderer.
  useEffect(() => {
    if (rootSearchExpanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || typeof event.key !== "string" || event.key.length !== 1) return;
      const target = event.target;
      if (target instanceof HTMLElement && target.matches('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
      event.preventDefault();
      setSearch(event.key);
      rootKeyboardUnfurlRef.current = true;
      rootBreadcrumb.send({ type: "KEYBOARD_ACTIVATE" });
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [rootSearchExpanded, rootBreadcrumb, setSearch]);
  useEffect(() => {
    if (!rootSearchExpanded || !rootKeyboardUnfurlRef.current) return;
    rootKeyboardUnfurlRef.current = false;
    const editor = Array.from(document.querySelectorAll<HTMLElement>('[data-maestro-root-editor="true"]'))
      .find(element => element.getClientRects().length && element.querySelector("input"));
    const input = editor?.querySelector<HTMLInputElement>("input");
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [rootSearchExpanded]);
  // Last record label seen for each root URI, so the root crumb label stays stable when the badge toggles to Classes.
  
  // Keep queued History work aware of the breadcrumb's current visibility,
  // including work enqueued just before the search field opened.
  rootSearchExpandedRef.current = rootSearchExpanded;

  // The already-mounted editor is the proximity sensor. Only a pointermove
  // listener is required while editing; there are no polling loops, DOM
  // observers, population scans, or additional FCT/SPARQL requests.
  useEffect(() => {
    if (!rootSearchExpanded || rootAutocompleteInspectorOpen) return;
    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      if (namePropertyMenuOpen) {
        rootBreadcrumb.send({ type: "POINTER_NEAR" });
        return;
      }
      const editor = Array.from(document.querySelectorAll<HTMLElement>('[data-maestro-root-editor="true"]'))
        .find(element => element.getClientRects().length && element.querySelector('input'));
      if (!editor) return;
      const rectangles: DOMRect[] = [editor.getBoundingClientRect()];
      // The combobox and property menus are portaled into the document.
      // They remain part of the editor's hit area, not an external mouse exit.
      for (const menu of document.querySelectorAll<HTMLElement>(
        '[data-slot="combobox-content"], [data-slot="dropdown-menu-content"]')) {
        if (menu.getClientRects().length) rectangles.push(menu.getBoundingClientRect());
      }
      rootBreadcrumb.send({ type: rootPointerIsNear(event.clientX, event.clientY, rectangles)
        ? "POINTER_NEAR" : "POINTER_AWAY" });
    };
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => document.removeEventListener("pointermove", onPointerMove);
  }, [rootSearchExpanded, rootAutocompleteInspectorOpen, namePropertyMenuOpen, rootBreadcrumb]);

  
  // Categories hierarchy is presentation/navigation state, not an FCT query
  // constraint. Keep it in the page URL so query XML and History stay semantic.
  const [categoriesTreeMode, setCategoriesTreeModeState] = useState(false);
  const setCategoriesTreeMode = useCallback((enabled: boolean) => {
    setCategoriesTreeModeState(enabled);
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (enabled) url.searchParams.set("classTree", "true");
    else url.searchParams.delete("classTree");
    window.history.replaceState(window.history.state, "", url);
  }, []);
  useEffect(() => {
    const restore = () => setCategoriesTreeModeState(new URLSearchParams(window.location.search).get("classTree") === "true");
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  // One-time migration for bookmarks/history created before classTree became URL state.
  useEffect(() => {
    const legacy = queryTree.attributes.classTree;
    if (legacy !== "true" && legacy !== "false") return;
    const urlMode = new URLSearchParams(window.location.search).get("classTree");
    setCategoriesTreeMode(urlMode === null ? legacy === "true" : urlMode === "true");
    setQueryAttribute("classTree", null);
  }, [queryTree.attributes.classTree, setCategoriesTreeMode, setQueryAttribute]);
  // Path keys of explicitly expanded tree nodes. New trees and new branches start closed.
  
  

  const { handleFetchProfile, handleTestConnection, handleLoginSubmit, handleRetryPersonalInitialization } = createAuthenticationActions({
    ...authenticationLifecycle,personalInitialization,
    loginTab, loginGraphStore, loginGraphPrefix, loginUsername, loginPassword,
    onConnectChallengeSent: () => accessController.send({ type: "AUTH_CHALLENGE_SENT" }),
    onConnectHttpStatus: status => {
      accessController.send({ type: "AUTH_STATUS_OBSERVED", sessionKey: accessController.getSnapshot().context.sessionKey,
        state: classifyPersonalHttpState(status), status, at: Date.now() });
    },
  });
  
  
  const breadcrumbMenuPreviewPendingRef = useRef(new Set<string>());
  useEffect(() => { setBreadcrumbMenuPreviewSummaries({}); breadcrumbMenuPreviewPendingRef.current.clear(); }, [queryRevision, selectedEndpointId]);
  
  // Reuse result-set metadata for the exact scoped query before issuing a breadcrumb-only request.
  

  /** Navigate from a Record predicate to that predicate URI as a new root. */
  const openRecordPropertyUri = (uri: string) => {
    if (!uri.trim()) return;
    // Clear all prior constraints/path but preserve graphsite@graphserver routing.
    const findView = (nodes: FctQueryNode[]): FctQueryNode | undefined => {
      for (const node of nodes) {
        if (node.name === "view") return node;
        const nested = findView(node.children);
        if (nested) return nested;
      }
      return undefined;
    };
    const currentView = findView(queryTree.children);
    const normalizedCurrentView = currentView ? clearFctSortAttributes(setMainBrowseViewType(currentView, FCT_VIEW_TYPES.LIST)) : null;
    const rootView: FctQueryNode = normalizedCurrentView
      ? { ...normalizedCurrentView, attributes: { ...normalizedCurrentView.attributes, index: "" } }
      : { id: "query-view", name: "view", attributes: { type: FCT_VIEW_TYPES.LIST, limit: "30", offset: "0" }, children: [] };
    const freshTree = { ...queryTree, children: [rootView] };
    const rooted = workbenchQueryTreeApi.setValue(freshTree, null, [{ text: uri, datatype: "uri" }], {
      replaceExisting: true,
      idPrefix: "query-uri-value",
    });
    replaceQueryTree(rooted);
    selectedSignalModeRef.current = "uri";
    setSelectedSignalMode("uri");
    setSavedUriDraft(uri);
    searchDraftRef.current = uri;
    setSearchDraft(uri);
    setSearchPipelineRun((current) => current + 1);
  };

  /** Add a Record predicate as a facet without replacing the live query or selected view. */
  const addRecordPropertyFacet = (uri: string) => {
    const normalized = uri.trim();
    if (!normalized) return;
    addProperty(normalized, "filter");
  };

  // Navigate through the shared FCT query API. Class navigation must use a
  // native <class>, which Categories and the root breadcrumb both derive from.
  // Property/role badges use the same canonical filter IDs as their widgets.
  const navigateResultBadge = (predicate: string, term: ScopeValue["values"][number] | undefined, direction: "forward" | "reverse", category = false, operator: "=" | "contains" = "=") => {
    const uri = term?.value.trim() ?? "";
    if (term && (!uri || uri === "-")) return;
    if (category && !term) return;
    const freshView: FctQueryNode = {
      id: "query-view", name: "view", attributes: {
        type: FCT_VIEW_TYPES.LIST, limit: String(resultsBatchSize), offset: "0",
      }, children: [],
    };
    // Preserve query-wide settings (especially addr), but remove all previous
    // constraints. Compose the new tree via the public query transformations,
    // then publish it once so all listeners derive the same authoritative state.
    let nextTree = { ...queryTree, children: [freshView] };
    if (category) {
      nextTree = workbenchQueryTreeApi.addClass(nextTree, null, uri);
    } else if (!term) {
      nextTree = direction === "reverse" ? workbenchQueryTreeApi.setRoleFilter(nextTree, predicate, true) : workbenchQueryTreeApi.addProperty(nextTree, predicate, null);
    } else {
      const value = {
        text: uri,
        ...(operator === "contains" ? { op: "contains" } : {}),
        ...(term.type === "uri" ? { datatype: "uri" }
          : term.datatype ? { datatype: term.datatype }
          : term.lang ? { lang: term.lang }
          : { datatype: "string" }),
      };
      if (direction === "reverse") {
        nextTree = workbenchQueryTreeApi.setRoleFilter(nextTree, predicate, true);
        nextTree = workbenchQueryTreeApi.setRoleValue(nextTree, predicate, value, true);
      } else {
        nextTree = workbenchQueryTreeApi.addProperty(nextTree, predicate, null);
        nextTree = workbenchQueryTreeApi.setPropertyValues(nextTree, null, predicate, [value]);
      }
    }
    replaceQueryTree(nextTree);
    searchDraftRef.current = "";
    setSearchDraft("");
    setResultsUiPage(0);
    setCentralTab("results");
  };

  const applyRecordAsRootValue = (uri: string) => {
    if (!/^https?:\/\/\S+$/i.test(uri.trim())) return;
    // Home semantics first: cancel old requests, reset clocks and facets, and
    // discard *every* old class/text/property/role/group/anchor constraint.
    resetHomeQuery();
    const findView = (nodes: FctQueryNode[]): FctQueryNode | undefined => {
      for (const node of nodes) {
        if (node.name === "view") return node;
        const nested = findView(node.children);
        if (nested) return nested;
      }
      return undefined;
    };
    const oldView = findView(queryTree.children);
    const normalizedOldView = oldView ? clearFctSortAttributes(setMainBrowseViewType(oldView, FCT_VIEW_TYPES.LIST)) : null;
    const newView: FctQueryNode = normalizedOldView
      ? { ...normalizedOldView, attributes: { ...normalizedOldView.attributes, index: "" } }
      : { id: "query-view", name: "view", attributes: { type: FCT_VIEW_TYPES.LIST, limit: "30", offset: "0" }, children: [] };
    const freshRoot = { ...queryTree, children: [newView] };
    replaceQueryTree(workbenchQueryTreeApi.setValue(freshRoot, null, [{ text: uri, datatype: "uri" }], {
      replaceExisting: true, idPrefix: "query-uri-value",
    }));
    selectedSignalModeRef.current = "uri";
    setSelectedSignalMode("uri");
    setSavedUriDraft(uri);
    searchDraftRef.current = uri;
    setSearchDraft(uri);
    setResultsUiPage(0);
    setCentralTab("results");
    clearTutorialPreview();
    setSearchPipelineRun((current) => current + 1);
  };


  function setTextSearchMode(mode: "uri" | "exact" | "name" | "all" | "clear", propertyUris = selectedNamePropertyUris, resourceTypes = selectedSearchResourceTypes) {
    setSelectedSearchResourceTypes(resourceTypes);
    selectedSignalModeRef.current = mode;
    setSelectedSignalMode(mode);
    if (mode === "name" || mode === "exact") setSelectedNamePropertyUris(propertyUris);
    if (mode === "clear") {
      // Both drafts are retained independently; clear only the active query constraint.
      if (uriNode) setSavedUriDraft(uriNode.text ?? searchDraft);
      else if (searchNode) setSavedSearchDraft(searchNode.text ?? searchDraft);
      const withoutSearch = {
        ...queryTree,
        children: queryTree.children
          .filter((node) => (node.uiKey !== "query-text" && node.id !== "query-text"))
          .map((node) => setMainBrowseViewType(node, FCT_VIEW_TYPES.TEXT)),
      };
      replaceQueryTree(workbenchQueryTreeApi.setValue(withoutSearch, null, [], {
        replaceExisting: true,
        idPrefix: "query-uri-value",
      }));
      searchDraftRef.current = "";
      setSearchDraft("");
      setSearchPipelineRun((current) => current + 1);
      return;
    }

    if (mode === "uri") {
      const restoredUri = uriNode?.text ?? savedUriDraft;
      searchDraftRef.current = restoredUri;
      setSearchDraft(restoredUri);
      setSavedUriDraft(restoredUri);
      const nonSearchTree = {
        ...queryTree,
        children: queryTree.children
          .filter((node) => node.name !== "text")
          .map((node) => setMainBrowseViewType(node, FCT_VIEW_TYPES.LIST)),
      };
      // Re-entering URI mode must also cross the XState gate. A stale saved
      // free-text draft is never allowed to create an invalid <value>.
      const decision = rootUriGate.commit(restoredUri);
      replaceQueryTree(workbenchQueryTreeApi.setValue(
        nonSearchTree,
        null,
        decision.kind === "accepted" ? [{ text: decision.uri, datatype: "uri" }] : [],
        { replaceExisting: true, idPrefix: "query-uri-value" },
      ));
      setSearchPipelineRun((current) => current + 1);
      return;
    }

    const restoredText = searchNode?.text ?? savedSearchDraft;
    const uriToResolve = (mode === "name" || mode === "exact") && textSearchMode === "uri" && !restoredText.trim()
      ? (uriNode?.text ?? savedUriDraft).trim()
      : "";
    searchDraftRef.current = restoredText;
    setSearchDraft(restoredText);
    setSavedSearchDraft(restoredText);

    const textNode: FctQueryNode = searchNode
      ? {
          ...searchNode,
          attributes: mode === "name" || mode === "exact" ? { ...searchNode.attributes, property: propertyUris.join(" "), ...(resourceTypes.length ? { type: resourceTypes.join(" ") } : { type: "" }), exact: mode === "exact" ? "true" : "false" } : Object.fromEntries(Object.entries(searchNode.attributes).filter(([key]) => key !== "property" && key !== "exact" && key !== "type")),
          text: restoredText,
        }
      : {
          id: "query-text",
          name: "text",
          attributes: mode === "name" || mode === "exact" ? { property: propertyUris.join(" "), exact: mode === "exact" ? "true" : "false", ...(resourceTypes.length ? { type: resourceTypes.join(" ") } : {}) } : {},
          text: restoredText,
          children: [],
        };
    const withoutSearch = {
      ...queryTree,
      children: queryTree.children
        .filter((node) => (node.uiKey !== "query-text" && node.id !== "query-text"))
        .map((node) => setMainBrowseViewType(node, FCT_VIEW_TYPES.TEXT)),
    };
    const withoutUri = workbenchQueryTreeApi.setValue(withoutSearch, null, [], {
      replaceExisting: true,
      idPrefix: "query-uri-value",
    });
    replaceQueryTree({ ...withoutUri, children: [textNode, ...withoutUri.children] });
    setSearchPipelineRun((current) => current + 1);

    // When leaving URI mode for an empty Name search, resolve the URI's label.
    // Only fill the field if the user has not started typing while the request runs.
    if (uriToResolve) {
      void (async () => {
        const controller = new AbortController();
        try {
            const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST",
            cache: "no-store",
            headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("uri-label-lookup", "UriLabelLookup") },
            body: `<?xml version="1.0" encoding="UTF-8"?><query xmlns="http://openlinksw.com/services/facets/1.0" inference="${escapeXmlText(queryTree.attributes.inference ?? "")}" same-as="${escapeXmlText(queryTree.attributes["same-as"] ?? "")}" addr="${escapeXmlText(queryTree.attributes.addr ?? "")}"><value datatype="uri">${escapeXmlText(uriToResolve)}</value><view type="${FCT_VIEW_TYPES.DESCRIBE}" limit="30" offset="0"/></query>`,
            signal: controller.signal,
          });
          const data = await readFctResponse(response);
          const label = (data.describe ?? []).find((triple) =>
            triple.subject?.value === uriToResolve &&
            triple.predicate?.value === RDFS_LABEL_URI &&
            triple.object?.termType !== "bnode" &&
            Boolean(triple.object?.value?.trim()),
          )?.object?.value?.trim() ?? "";
          if (label && (selectedSignalModeRef.current === "name" || selectedSignalModeRef.current === "exact") && !searchDraftRef.current.trim()) {
            searchDraftRef.current = label;
            setSearchDraft(label);
            setSavedSearchDraft(label);
            setSearch(label);
          }
        } catch (error) {
          if (!(error instanceof DOMException && error.name === "AbortError")) {
            browserLog.warn("uri-label.lookup.failed", error);
          }
        }
      })();
    }
  }

  async function pasteRecentRootClipboard() {
    const modeAtClick = selectedSignalModeRef.current;
    // Clipboard hydration belongs only to the URI field, never text signals.
    if (modeAtClick !== "uri") return;
    const recentlyCopied = await readRecentlyCopiedText();
    // A delayed clipboard permission prompt must not paste into another mode.
    if (recentlyCopied !== null && parseRootUri(recentlyCopied) &&
        !/[\s<>{}]/.test(recentlyCopied) &&
        selectedSignalModeRef.current === modeAtClick && rootSearchExpandedRef.current) {
      updateSearchText(recentlyCopied);
    }
  }

  function commitRootUri(value: string, selectedLabel?: string) {
    if (selectedLabel && parseRootUri(value)) {
      rootUriLabelCacheRef.current.set(value, selectedLabel);
    }
    const decision = rootUriGate.commit(value);
    // Keep the user's draft, including an incomplete URL or search phrase, in
    // the input. A rejected commit leaves the last valid FCT query unchanged.
    searchDraftRef.current = value;
    setSearchDraft(value);
    setSavedUriDraft(value);
    if (decision.kind === "rejected") return;
    const withoutText = { ...queryTree, children: queryTree.children.filter(node => node.name !== "text") };
    replaceQueryTree(workbenchQueryTreeApi.setValue(withoutText, null,
      decision.kind === "accepted" ? [{ text: decision.uri, datatype: "uri" }] : [],
      { replaceExisting: true, idPrefix: "query-uri-value" }));
  }

  function updateSearchText(value: string) {
    searchDraftRef.current = value;
    setSearchDraft(value);
    if (textSearchMode === "uri") {
      setSavedUriDraft(value);
      return;
    }
    if (searchNode) {
      setSavedSearchDraft(value);
      setSearch(value);
      return;
    }
    // Typing after Clear Terms starts a fresh, restrictive name search.
    setSavedSearchDraft(value);
    replaceQueryTree({
      ...queryTree,
      children: [
        { id: "query-text", name: "text", attributes: { property: RDFS_LABEL_URI }, text: value, children: [] },
        ...queryTree.children,
      ],
    });
  }

  // Use a structural signature rather than the tree object's identity: the
  // query model can retain the same root object while its children change.
  // That made [queryTree] miss additions, so learned counts stayed at zero.
  const facetQuerySignature = (() => {
    const relationships: Array<[string, string, string]> = [];
    const visit = (nodes: FctQueryNode[]) => {
      for (const node of nodes) {
        if ((node.name === "property" || node.name === "property-of") && node.attributes.iri) {
          relationships.push([node.id, node.name, node.attributes.iri]);
        }
        visit(node.children);
      }
    };
    visit(queryTree.children);
    return JSON.stringify(relationships);
  })();

  // Learn from changes to the authoritative <query> tree, not from UI event
  // handlers. This catches additions from checkboxes, label navigation, and
  // any other code path that inserts a <property> or <property-of> node.
  useEffect(() => {
    const currentNodes = new Map<string, { kind: "property" | "property-in"; uri: string; excluded: boolean }>();
    const collectRelationshipNodes = (nodes: FctQueryNode[]) => {
      for (const node of nodes) {
        if ((node.name === "property" || node.name === "property-of") && node.attributes.iri) {
          currentNodes.set(node.id, {
            kind: node.name === "property" ? "property" : "property-in",
            uri: node.attributes.iri,
            excluded: node.attributes.exclude?.trim().toLowerCase() === "yes",
          });
        }
        collectRelationshipNodes(node.children);
      }
    };
    collectRelationshipNodes(queryTree.children);

    const previousNodes = previousFacetQueryNodesRef.current;
    previousFacetQueryNodesRef.current = currentNodes;
    const debugAutoConfigure = (() => {
      try {
        return window.localStorage.getItem("maestro:debug-autoconfigure") === "true";
      } catch {
        return false;
      }
    })();

    // Establish a baseline on mount; don't treat nodes already in an initial
    // query as new user additions.
    if (!previousNodes) {
      if (debugAutoConfigure) {
        browserLog.debug("configure.auto.baseline", Array.from(currentNodes.values()));
      }
      return;
    }

    let recordedAddition = false;
    for (const [id, current] of currentNodes) {
      const previous = previousNodes.get(id);
      // Whenever the live query adds or changes a facet node, store its exclude boolean.
      if (!previous || previous.kind !== current.kind || previous.uri !== current.uri || previous.excluded !== current.excluded) {
        recordFacetExclude(current.kind, current.uri, current.excluded);
      }
      if (previous?.kind === current.kind && previous.uri === current.uri) continue;
      recordFacetAddition(current.kind, current.uri);
      recordedAddition = true;
      if (debugAutoConfigure) {
        browserLog.debug("configure.auto.addition", { id, ...current });
      }
    }
    if (debugAutoConfigure) {
      browserLog.debug("configure.auto.snapshot", {
        queryRevision,
        previous: Array.from(previousNodes.values()),
        current: Array.from(currentNodes.values()),
        counts: readFacetAddCounts(),
      });
    }
    if (recordedAddition) setFacetUsageRevision((revision) => revision + 1);
  }, [facetQuerySignature, queryRevision]);

  useEffect(() => {
    const activePath = getPropertyPath();
    const activeIds = activePath.map((crumb) => crumb.id);
    const previousActiveIds = previousActiveGhostPathRef.current;
    const movedToAncestor = previousActiveIds.length > activeIds.length &&
      activeIds.every((id, index) => id === previousActiveIds[index]);
    if (movedToAncestor) ancestorGhostRetainedRef.current = true;
    else if (previousActiveIds.join("|") !== activeIds.join("|")) ancestorGhostRetainedRef.current = false;
    previousActiveGhostPathRef.current = activeIds;

    // Reconcile ghost breadcrumbs from the authoritative subscribed query.
    // A replacement may reuse the same compact XML IDs for unrelated predicates;
    // the shared framework checks predicate, direction *and* parent scope,
    // rather than retaining a stale trail by node ID alone.
    const previousScopes = previousScopeRelationshipsRef.current;
    setBreadcrumbTrail((current) => {
      const next = reconcileFctBreadcrumbTrail(
        queryTree, activePath, current, previousScopes, ancestorGhostRetainedRef.current,
      );
      ancestorGhostRetainedRef.current = next.retainedAncestorGhost;
      return next.trail;
    });
    // Remember signatures for the next query notification, not just node IDs.
    // Compute these independently of React's queued state updater.
    previousScopeRelationshipsRef.current = reconcileFctBreadcrumbTrail(
      queryTree, activePath, [], previousScopes, false,
    ).scopeSignatures;
  }, [queryTree, getPropertyPath, queryRevision]);



  // Registry refresh is control-plane only: an already registered public
  // server must remain executable across login/logout and registry retries.
  // addr, not a server directory or a personal session, authorizes the
  // execution destination. XState still guards private write capabilities.
  const authoritativeServerUrl = (queryTree.attributes.addr ?? "").split("@").slice(1).join("@").trim();
  // Readiness comes from the authoritative query tree, not a second XML parse.
  // A restored server is executable even if the asynchronous menu registry has
  // not reconciled its ID yet; malformed addresses still fail closed.
  const graphRegistryReady = Boolean(validGraphServerUrl(authoritativeServerUrl));
  useLayoutEffect(() => { observeGraphServerQuery(authoritativeServerUrl); }, [authoritativeServerUrl, observeGraphServerQuery]);
  // First actual use owns the one metadata load. Seed/directory registration
  // remains network-free; all later consumers read the hydrated endpoint object.

  useEffect(() => {
    const onRefresh = (event: Event) => {
      const endpoint = (event as CustomEvent<{endpoint?:string}>).detail?.endpoint?.trim() ?? "";
      if (!endpoint || !fctEndpoints.some(item => item.url === endpoint && graphServerUrlMatches(item.url, authoritativeServerUrl, item.schemeInferred))) return;
      const controller = new AbortController();
      // Catalog enumeration is intentionally not capped by one 20-second
      // deadline: a large registry is a sequence of independent SPARQL batches.
      // Successful batches stream to the dialog while failed batches are logged
      // and skipped by the introspector.
      const executionSignal = controller.signal;
      updateEndpointMetadataStatus(endpoint, "loading");
      void queryViewController.execute(foregroundOwner, async signal => {
        const target = validGraphServerUrl(authoritativeServerUrl);
        if (!target) throw new Error("The active Graph Server URL is invalid.");
        const onBifProgress = (progress: import("@/lib/server-metadata").BifCatalogProgress) => {
          window.dispatchEvent(new CustomEvent("maestro:graph-server-metadata-refresh-progress", {
            detail: {endpoint, ...progress},
          }));
        };
        const onBifBatchError = (failure: import("@/lib/server-metadata").BifCatalogBatchError) => {
          browserLog.warn("graph-server.metadata.bif-batch-failed", {
            endpoint, phase:failure.phase, start:failure.start, end:failure.end, error:failure.error,
          });
        };
        // Manual refresh must own its progress callback even if a separate
        // first-touch load for this endpoint is already in flight.
        const metadataRequestTimeoutMs = readMaestroWidgetTimeouts().serverMetadata * 1000;
        const refreshed = await refreshGraphServerMetadata(target, signal, undefined,
          software => updateEndpointSoftware(target, software), onBifProgress, onBifBatchError,
          metadataRequestTimeoutMs, foregroundOwner);
        return refreshed;
      }, controller.signal, viewActorSnapshot.context.generation).then(metadata => {
        updateEndpointMetadata(metadata.endpoint, metadata);
        window.dispatchEvent(new CustomEvent("maestro:graph-server-metadata-refresh-complete", {
          detail: { endpoint, success: true },
        }));
      }).catch(error => {
        const aborted = controller.signal.aborted;
        const diagnostic = aborted ? "Metadata refresh was cancelled." : error instanceof Error ? error.message : String(error);
        updateEndpointMetadataStatus(endpoint, aborted ? "cancelled" : "failed", diagnostic);
        if (!aborted) {
          browserLog.warn("graph-server.metadata.refresh-failed", { endpoint, error });
          const failedEndpoint = fctEndpoints.find(item => graphServerUrlMatches(item.url, endpoint, item.schemeInferred));
          if (failedEndpoint) reportGraphHealthFailure(failedEndpoint.id, endpoint, diagnostic);
        }
        window.dispatchEvent(new CustomEvent("maestro:graph-server-metadata-refresh-complete", {
          detail: { endpoint, success: false, error: diagnostic },
        }));
      });
    };
    window.addEventListener("maestro:graph-server-metadata-refresh", onRefresh);
    return () => window.removeEventListener("maestro:graph-server-metadata-refresh", onRefresh);
  }, [authoritativeServerUrl, queryViewController, foregroundOwner.tab, foregroundOwner.ribbon,
      viewActorSnapshot.context.generation, updateEndpointMetadata, updateEndpointMetadataStatus, updateEndpointSoftware, reportGraphHealthFailure, fctEndpoints]);
  useEffect(() => {
    const endpoint = validGraphServerUrl(authoritativeServerUrl);
    if (!endpoint) return;
    let cancelled = false;
    const controller = new AbortController();
    const metadataTimeoutSeconds = readMaestroWidgetTimeouts().serverMetadata;

    // Meet-and-greet is URL-touch control-plane work. The shared loader owns
    // the complete memory -> IndexedDB -> Personal ASK/read -> Virtuoso
    // sequence and coalesces every consumer into one in-flight load.
    updateEndpointMetadataStatus(endpoint, "loading");
    void loadGraphServerMetadata(endpoint, controller.signal, undefined,
      software => updateEndpointSoftware(endpoint, software), undefined, undefined,
      metadataTimeoutSeconds * 1000, foregroundOwner).then(metadata => {
      if (cancelled || controller.signal.aborted) return;
      updateEndpointSoftware(endpoint, metadata.software);
      updateEndpointMetadata(endpoint, metadata);
    }).catch(error => {
      if (cancelled || controller.signal.aborted) return;
      const timedOut = error instanceof DOMException && error.name === "TimeoutError";
      const diagnostic = timedOut
        ? `Graph Server metadata identification request timed out after ${metadataTimeoutSeconds} seconds (Sheet setting).`
        : error instanceof Error ? error.message : String(error);
      updateEndpointMetadataStatus(endpoint, "failed", diagnostic);
      browserLog.warn("graph-server.metadata.first-touch-failed", { endpoint, error });
    });
    return () => {
      cancelled = true;
      // Do not cancel or unregister shared control-plane work on query-owner
      // changes. A later consumer for this URL joins the same in-flight load.
    };
  }, [authoritativeServerUrl, updateEndpointMetadata, updateEndpointMetadataStatus, updateEndpointSoftware]);

  // Startup does NOT restore a menu selection. Browser preference is only a
  // candidate for constructing the initial FCT query. Once that full query is
  // committed, the selection actor observes addr and resolves the menu/health.
  // Preference is independent of personal credentials; a restored shared URL
  // becomes the last used server once it resolves in the public registry.
  useEffect(() => {
    if (!authoritativeServerUrl || !fctEndpoints.some((item) => item.id === selectedEndpointId &&
      graphServerUrlMatches(item.url, authoritativeServerUrl, item.schemeInferred))) return;
    maestroStorageSet("maestro-last-graph-server-url", authoritativeServerUrl);
  }, [authoritativeServerUrl, selectedEndpointId, fctEndpoints]);

  // The personal registry is an authenticated RDF projection, independent of
  // public courtesy aliases. Login/reseeding and Perspective mutations refresh
  // it; XState readiness gates the whole operation.
  useEffect(() => {
    if (!authSession) { setManagedEndpoints([]); return; }
    if (!personalStoreReady) return;
    let cancelled = false;
    const refresh = () => { void (async () => {
      try {
        const entries = await listPersonalGraphServers();
        if (!cancelled) {
          const projected = entries.map(asEndpointOption);
          setManagedEndpoints(projected);
          rememberPersonalGraphServers(authSession.graphStore, authSession.userName ?? authSession.username ?? "", projected);
        }
      } catch (error) {
        if (!cancelled) browserLog.warn("graph-servers.personal-registry.unavailable", error);
      }
    })(); };
    // Startup restoration already fetched the directory; no RDF registration/write.
    // Subsequent explicit directory changes can refresh the existing projection.
    window.addEventListener(PERSONAL_SERVERS_CHANGED, refresh);
    return () => { cancelled = true; window.removeEventListener(PERSONAL_SERVERS_CHANGED, refresh); };
  }, [authSession, personalStoreReady, setManagedEndpoints]);

  const lastPersonalGraphServerRef = useRef("");
  useEffect(() => {
    if (!authSession) return;
    const personal = fctEndpoints.find((item) => item.id === "personal-sparql" ||
      item.label.toLowerCase() === "personal sparql");
    if (personal) lastPersonalGraphServerRef.current = personal.url;
  }, [authSession, fctEndpoints]);

  // Graph metadata lifecycle: IndexedDB -> Personal Graph Server -> proxy.
  // Hydrate the UI from the fastest durable local copy first. A Personal-store
  // miss starts the proxy digest handshake; a changed digest returns the data
  // in that same response. The proxy remains the sole freshness authority.
  useEffect(() => {
    let cancelled = false;
    const requestId = globalThis.crypto.randomUUID();
    const log = (stage: string, detail: Record<string, unknown>) =>
      console.info("[MAESTRO-GRAPH-METADATA]", { requestId, stage, ...detail });
    void (async () => {
      try {
        const hydrated = await hydrateGraphServerDirectoryForUi(requestId);
        if (cancelled) return;
        const publish = (directory: ReturnType<typeof readGraphServerDirectory>) => {
          const courtesy = { ...directory,
            groups: Object.fromEntries(Object.entries(directory.groups).filter(([group]) => group !== "Shared")) };
          setFctEndpoints(flattenGraphServerDirectory(courtesy));
          log("ui.hydrate", {
            source: hydrated.source,
            digest: directory.courtesyDigest || null,
            courtesyEndpointCount: Object.values(courtesy.groups).reduce((count, rows) => count + rows.length, 0),
          });
        };
        publish(hydrated.directory);

        log("proxy.sync.request", { clientDigest: hydrated.directory.courtesyDigest || null });
        const response = await observeProxyFetch("/proxy/api/service", {
          method: "POST", cache: "no-store",
          headers: { "Content-Type": "application/json", ...proxyDebugHeaders("graph-metadata-sync", "GraphServerMetadataSync"),
            "X-Maestro-Graph-Metadata-Request": requestId },
          body: JSON.stringify({ service: "maestroTransport", operationId: "courtesyGraphServers",
            payload: { action: "sync", digest: hydrated.directory.courtesyDigest } }),
        });
        const responseText = await response.text();
        let data: { digest?: string; changed?: boolean; endpoints?: EndpointOption[]; error?: string };
        try { data = JSON.parse(responseText) as typeof data; }
        catch (error) {
          throw new Error(`Graph metadata proxy returned invalid JSON (HTTP ${response.status}): ${responseText.slice(0, 4000)}; parser: ${error instanceof Error ? error.message : String(error)}`);
        }
        if (!response.ok) throw new Error(`Graph metadata proxy HTTP ${response.status}: ${data.error ?? responseText.slice(0, 4000)}`);
        if (typeof data.digest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(data.digest) || typeof data.changed !== "boolean")
          throw new Error("Graph metadata proxy response violated the digest synchronization contract.");
        log("proxy.sync.response", {
          clientDigest: hydrated.directory.courtesyDigest || null,
          proxyDigest: data.digest,
          changed: data.changed,
          returnedEndpointCount: Array.isArray(data.endpoints) ? data.endpoints.length : null,
          httpStatus: response.status,
        });
        if (cancelled) return;
        if (!data.changed) {
          if (data.digest !== hydrated.directory.courtesyDigest)
            throw new Error("Proxy reported unchanged metadata with a digest different from the client's digest.");
          log("sync.complete", { decision: "unchanged", digest: data.digest });
          // An anonymous first visit can populate IndexedDB before a Personal
          // Graph Server session exists. Once authenticated, backfill that
          // durable store without asking the proxy to resend unchanged data.
          await ensureCourtesyDirectoryInPersonalGraphServer(hydrated.directory, requestId);
          if (cancelled) return;
          setEndpointMenuError("");
          return;
        }
        if (!Array.isArray(data.endpoints))
          throw new Error("Proxy reported changed graph metadata without returning the endpoint objects.");
        const updated = await persistCourtesyGraphServers(data.digest, data.endpoints, requestId);
        if (cancelled) return;
        const courtesy = { ...updated,
          groups: Object.fromEntries(Object.entries(updated.groups).filter(([group]) => group !== "Shared")) };
        setFctEndpoints(flattenGraphServerDirectory(courtesy));
        setEndpointMenuError("");
        log("sync.complete", {
          decision: "updated",
          digest: data.digest,
          endpointCount: data.endpoints.length,
          personalStore: "attempted-before-indexeddb",
        });
      } catch (error) {
        if (!cancelled) {
          const message = error instanceof Error ? error.message : String(error);
          log("sync.failed", {
            errorName: error instanceof Error ? error.name : "UnknownError",
            errorMessage: message,
            stack: error instanceof Error ? error.stack ?? null : null,
          });
          setEndpointMenuError(message || "Could not synchronize graph metadata.");
        }
      }
    })();
    return () => { cancelled = true; };
    // The selected endpoint does not control the public graph metadata catalog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpointReloadRevision]);

  /** Include the exact SPARQL request for every failed health-check attempt in the UI diagnostic. */
  function formatGraphHealthToastMessage(prefix: string, health: EndpointStatus): string {
    const attempts = (health.attempts ?? []).map((attempt, index) => {
      const sparql = attempt.query === "ASK"
        ? "ASK WHERE { }"
        : "SELECT * WHERE { } LIMIT 1";
      return [
        `Attempt ${index + 1} — ${attempt.method} — ${attempt.query}`,
        sparql,
        [attempt.state, attempt.errorName, attempt.error,
          attempt.status === null ? "" : `HTTP ${attempt.status}`,
          attempt.durationMs === undefined ? "" : `${attempt.durationMs} ms`]
          .filter(Boolean).join(" · "),
      ].join("\n");
    });
    return [prefix, health.diagnostic, ...attempts].filter(Boolean).join("\n\n");
  }

  /** Health-check precisely one registered server, using the authoritative
   * live-query addr when it is a permitted alias of a host-only registry URL. */
  async function checkSelectedGraphServer(endpoint: EndpointOption, manageProgress = true, targetUrl?: string, sharedClock?: MaestroOperationClock): Promise<EndpointStatus> {
    const liveServerUrl = targetUrl ?? readGraphServerFromQueryXml(queryXml) ?? "";
    const testedUrl = graphServerUrlMatches(endpoint.url, liveServerUrl, endpoint.schemeInferred) ? liveServerUrl : endpoint.url;
    const probeStartedAt = Date.now();
    // A later check for this endpoint supersedes earlier checks (including
    // checks for an old HTTP/HTTPS query addr).
    const sequence = (graphHealthProbeSequenceRef.current[endpoint.id] ?? 0) + 1;
    graphHealthProbeSequenceRef.current[endpoint.id] = sequence;
    const isCurrent = () => graphHealthProbeSequenceRef.current[endpoint.id] === sequence;
    setCheckingEndpointIds((current) => ({ ...current, [endpoint.id]: true }));
    if (manageProgress) {
      setIsCheckingEndpoints(true);
      setEndpointChecksCompleted(0);
      setEndpointChecksTotal(1);
    }
    const ownClock = manageProgress ? createMaestroOperationClock() : null;
    const operationClock = sharedClock ?? ownClock;
    if (manageProgress) setEndpointCheckClock(ownClock);
    operationClock?.start();
    let status: EndpointStatus;
    try {
      const response = await observeProxyFetch("/proxy/api/service", {
        method:"POST", cache:"no-store",
        headers:{"Content-Type":"application/json", ...(operationClock ? {"X-Maestro-Operation-Clock":operationClock.id} : {}),
          ...proxyDebugHeaders("endpoint-health", `EndpointHealth:${endpoint.id}`)},
        body:JSON.stringify({service:"maestroTransport",operationId:"health",
          payload:{endpointId:endpoint.id,
            ...(endpoint.schemeInferred && endpoint.url.startsWith("https://") && testedUrl===endpoint.url ? {} : {graphServerUrl:testedUrl})}}),
      });
      const body = await response.text();
      let data: { check?: EndpointStatus; error?: string; details?: string } | null = null;
      try { data = JSON.parse(body) as { check?: EndpointStatus; error?: string; details?: string }; }
      catch (parseError) {
        if (response.ok) throw new Error(`Health proxy HTTP ${response.status} returned invalid JSON: ${describeUpstreamError(parseError)}; body: ${sanitizeUpstreamDiagnostic(body)}`, { cause: parseError });
      }
      // Proxy/session/registry failure is inconclusive, not remote unreachability.
      // Retain its status, message, and safe body for the endpoint details UI.
      status = response.ok && data?.check
        ? data.check
        : { id: endpoint.id, status: response.status, state: "probe-error", testedUrl,
            diagnostic: sanitizeUpstreamDiagnostic([`Proxy HTTP ${response.status} ${response.statusText}`,
              data?.error, data?.details, body].filter(Boolean).join("\n")) };
    } catch (error) {
      status = { id: endpoint.id, status: null, state: "probe-error", testedUrl,
        diagnostic: describeUpstreamError(error, "Health proxy request failed") };
    } finally {
      operationClock?.complete();
      if (manageProgress) {
        ownClock?.dispose();
        setEndpointCheckClock(current => current === ownClock ? null : current);
      }
      if (isCurrent()) {
        setCheckingEndpointIds((current) => ({ ...current, [endpoint.id]: false }));
        if (manageProgress) {
          setEndpointChecksCompleted(1);
          setIsCheckingEndpoints(false);
        }
      }
    }
    if (!isCurrent()) return status;
    // If the inferred HTTPS address did not work, the proxy may successfully
    // resolve it to HTTP. Update a default HTTPS query only in this case.
    if (status.state === "ok" && status.status === 200 &&
        endpoint.schemeInferred && endpoint.url.startsWith("https://") &&
        status.testedUrl === endpoint.url.replace(/^https:\/\//, "http://")) {
      const resolvedUrl = status.testedUrl;
      setFctEndpoints((current) => current.map((item) => item.id === endpoint.id ? { ...item, url: resolvedUrl } : item));
      const address = queryTree.attributes.addr ?? "";
      const separator = address.indexOf("@");
      if (separator >= 0 && address.slice(separator + 1) === endpoint.url) {
        setQueryAttribute("addr", `${address.slice(0, separator)}@${resolvedUrl}`);
      }
    }
    // Proxy failures are not new observations of the upstream graph server.
    // Retain its last confirmed state; return the failed probe to its caller.
    if (status.state !== "probe-error" || status.attempts?.length) reportGraphHealthProbe(status, probeStartedAt);
    return status;
  }

  async function refreshFailedEndpointAndRetry() {
    if (!endpointHealthToast || isRefreshingFailedEndpoint) return;
    const endpoint = fctEndpoints.find((item) => item.id === endpointHealthToast.endpointId);
    if (!endpoint) return;
    setIsRefreshingFailedEndpoint(true);
    try {
      const health = await checkSelectedGraphServer(endpoint);
      if (health.state === "ok" && health.status === 200) {
        setEndpointHealthToast(null);
        setEndpointMenuError("");
        refreshQuery();
      }
    } finally {
      setIsRefreshingFailedEndpoint(false);
      setIsCheckingEndpoints(false);
    }
  }

  /** Only a user's explicit menu selection or a saved query URI may select a server. */
  async function synchronizeFctEndpointSelection(graphServerUri: string) {
    if (!graphServerUri) return;
    const endpoint = fctEndpoints.find((item) => item.id === graphServerUri || graphServerUrlMatches(item.url, graphServerUri, item.schemeInferred));
    // Unknown URLs are valid Shared entries; server identity never depends on a login.
    // Query restoration commits the FCT XML; the actor will observe addr.
    setEndpointMenuError("");
  }

  async function chooseFctEndpoint(endpointId: string) {
    if (!endpointId) return;
    const endpoint = fctEndpoints.find((item) => item.id === endpointId);
    if (!endpoint) return;
    // A remembered menu preference is NOT an addressed FCT query. Selecting
    // even the already-displayed server must commit addr when it is missing.
    // Otherwise the user cannot start the session from the graph-server menu.
    if (endpointId === selectedEndpointId &&
        graphServerUrlMatches(endpoint.url, authoritativeServerUrl, endpoint.schemeInferred)) return;
    setEndpointMenuError("");
    setEndpointHealthToast(null);
    const original = queryTree.attributes.addr ?? "";
    const separator = original.indexOf("@");
    const graph = separator >= 0 ? original.slice(0, separator) : (queryTree.attributes.graph?.trim() ?? "");
    setQueryAttribute("addr", `${graph}@${endpoint.url}`);
    // The query health gate checks the newly selected server before executing.
  }

  // Personal View widgets subscribe to the authoritative query tree. A widget
  // exists while its property-filter node exists in <query>. Binding selection is
  // reconciled from that node, so deleting a <value> clears only that checkbox
  // while leaving the property filter and its widget intact.
  useEffect(() => {
    // Keep the Filters pane scoped to the properties directly attached to the
    // current <view>, which moves as the user navigates the breadcrumbs.
    if (focusWidgetsSuppressed) {
      setPersonalWidgets([]);
      return;
    }
    const propertyNodes = getActiveViewPropertyFilters(queryTree);
    // An <a> is a viewer-plane reference to one exact remote relationship.
    // Append its Personal widget after ordinary facets, never prepend a
    // standalone special renderer. Its source and providers see the same
    // predicate and RDF terms as any other Personal facet.
    const anchored = activeTransportedFacets(queryTree);
    const sources = [
      ...propertyNodes.map(node => ({ key: node.id, node, anchor: undefined as ReturnType<typeof resolveTransportedFacets>[number] | undefined })),
      ...anchored.map(anchor => ({ key: anchor.id, node: anchor.target, anchor })),
    ];
    setPersonalWidgets((current) => {
      const existingByKey = new Map(
        current.map((widget) => [widget.key ?? widget.uri, widget]),
      );
      const next = sources.map(({key, node, anchor}) => {
        const uri = node.attributes.iri;
        const boundValues = node.children
          .filter((child) => child.name === "value" && Boolean(child.text))
          .map((child) => fctTermKey(child.text ?? "", child.attributes.datatype, child.attributes["xml:lang"]));
        const excluded = node.attributes.exclude?.trim().toLowerCase() === "yes";
        const baseLabel = relationshipNodeTitle(node);
        const label = anchor ? transportedPathLabel(anchor.path) : baseLabel;
        const existing = existingByKey.get(key);
        if (existing) {
          const sameAnchor = sameTransportedFacetIdentity(anchor, existing.anchor);
          return sameAnchor && existing.label === label && existing.excluded === excluded &&
            existing.selectedValues.length === boundValues.length &&
            existing.selectedValues.every(
              (value, index) => value === boundValues[index],
            )
            ? existing
            : { ...existing, key, anchor, label, excluded, selectedValues: boundValues };
        }
        return {
          key,
          uri,
          anchor,
          label,
          excluded,
          values: [],
          selectedValues: boundValues,
          page: 0,
          loading: true,
          error: "",
        };
      });
      if (
        next.length === current.length &&
        next.every(
          (widget, index) =>
            (widget.key ?? widget.uri) === (current[index]?.key ?? current[index]?.uri) &&
            widget.label === current[index]?.label &&
            sameTransportedFacetIdentity(widget.anchor, current[index]?.anchor) &&
            widget.excluded === current[index]?.excluded &&
            widget.selectedValues.length ===
              current[index]?.selectedValues.length &&
            widget.selectedValues.every(
              (value, valueIndex) =>
                value === current[index]?.selectedValues[valueIndex],
            ),
        )
      )
        return current;
      return next;
    });
  }, [queryTree, propertyFacets, focusWidgetsSuppressed]);

  const viewNode = findQueryNode(queryTree.children, "query-view");
  const analysisSortCarrierId = (() => {
    const findCarrier = (nodes: FctQueryNode[], parentId: string): string | null => {
      for (const node of nodes) {
        if (node.name === "view") return parentId;
        const nested = findCarrier(node.children, node.id);
        if (nested) return nested;
      }
      return null;
    };
    return findCarrier(queryTree.children, queryTree.attributes.id ?? "s1") ?? queryTree.attributes.id ?? "s1";
  })();
  const analysisSorts = parseFctSortExpressions(viewNode?.attributes["sort-asc"], viewNode?.attributes["sort-desc"]);
  const analysisSort = analysisSorts[0] ?? null;
  const setAnalysisSort = (nodeId: string, desc: boolean, kind: FctSortKind = "text", additive = false, enabled = true) => {
    if (!/^[a-z][a-z0-9]*$/.test(nodeId)) return;
    const activeView = findQueryNode(queryTree.children, "query-view");
    if (!activeView) return;
    const selected = { nodeId, desc, kind };
    let nextSorts = !enabled
      ? analysisSorts.filter(item => item.nodeId !== nodeId)
      : additive
        ? [...analysisSorts.filter(item => item.nodeId !== nodeId), selected]
        : analysisSorts[0]?.nodeId === nodeId
          ? [selected, ...analysisSorts.slice(1)]
          : [selected];
    // A Shift-click on an existing secondary key moves it to the end of the
    // priority chain; a normal click establishes a new primary sort.
    const serialized = serializeFctSortExpressions(nextSorts);
    const sortRequestId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `sort-${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
    let next = workbenchQueryTreeApi.setNodeAttribute(queryTree, activeView.id, "sort-asc", serialized.ascending);
    next = workbenchQueryTreeApi.setNodeAttribute(next, activeView.id, "sort-desc", serialized.descending);
    // Sorting changes server ordering, not the requested page; preserve offset
    // and the visible Results page.
    console.info("[MAESTRO-ANALYZE-SORT]",{requestId:sortRequestId,stage:"sort.request",nodeId,desc,kind,additive,enabled,activeViewId:activeView.id,previousSorts:analysisSorts,nextSorts,serialized,queryXml:serializeFctQuery(next)});
    replaceQueryTree(next);
  };

  // Server batches and visible UI pages are independent. The active query view's
  // limit/offset are the main Results batch profile; the Group by query has its
  // own limit/offset below. The page-size preference is shared across both views.
  useEffect(() => {
    const rootHasUri = queryTree.children.some((node) => node.name === "value" && node.attributes.datatype === "uri");
    const rootHasRelationship = queryTree.children.some((node) => node.name === "property" || node.name === "property-of");
    const rootView = queryTree.children.find((node) => node.name === "view");
    if (rootHasUri && !rootHasRelationship && rootView?.attributes.type === FCT_VIEW_TYPES.PROPERTIES) {
      setNodeAttribute(rootView.id, "type", FCT_VIEW_TYPES.LIST);
    }
  }, [queryTree, setNodeAttribute]);
  const resultsBatchSize = Math.max(
    1,
    Math.floor(Number(viewNode?.attributes.limit ?? 100) || 100),
  );
  const resultsOffset = Math.max(0, Number(viewNode?.attributes.offset ?? "0") || 0);
  const [resultsPageSize, setResultsPageSize] = useState<number>(DEFAULT_RESULTS_PAGE_SIZE);
  const activePageBatchSize = centralTab === "groups" ? groupBatchSize : resultsBatchSize;
  const resultsPageSizeOptions = pageSizesForBatch(activePageBatchSize);
  const effectivePageSize = resultsPageSizeOptions.includes(resultsPageSize) ? resultsPageSize : resultsPageSizeOptions[0];
  useEffect(() => {
    if (resultsPageSize !== effectivePageSize) {
      setResultsPageSize(effectivePageSize);
      // Keep the restored page on URL hydration; reset only when the user
      // explicitly changes the page-size selector.
      maestroStorageSet(RESULTS_PAGE_SIZE_STORAGE_KEY, String(effectivePageSize));
    }
  }, [resultsPageSize, effectivePageSize]);

  useEffect(() => {
    let active = true;
    void initializeMaestroStorage().then(() => {
      if (!active) return;
      const savedCenter = Number(maestroStorageGet(CENTER_PANEL_LIMIT_STORAGE_KEY));
      if (RESULTS_BATCH_SIZE_OPTIONS.some((value) => value === savedCenter)) {
        const live = workbenchQueryTreeApi.getTree();
        const node = findQueryNode(live.children, "query-view");
        // Respect the restored/share URL's explicit view limit; the Sheet controls
        // it only when the view is still at the default initial batch size.
        if (node && Number(node.attributes.limit ?? 30) === 30 && savedCenter !== 30) {
          setResultsPage(savedCenter, 0);
        }
      }
      const savedGroup = Number(maestroStorageGet(CENTER_GROUP_LIMIT_STORAGE_KEY));
      if (RESULTS_BATCH_SIZE_OPTIONS.some((value) => value === savedGroup)) setGroupBatchSize(savedGroup);
      const savedDescribe = Number(maestroStorageGet(RIGHT_PANEL_DESCRIBE_LIMIT_STORAGE_KEY));
      if (RIGHT_PANEL_DESCRIBE_LIMIT_OPTIONS.some((value) => value === savedDescribe)) setRecordDescriptionQueryLimit(savedDescribe);
      const savedPage = Number(maestroStorageGet(RIGHT_PANEL_PAGE_LIMIT_STORAGE_KEY));
      if (RIGHT_PANEL_PAGE_LIMIT_OPTIONS.some((value) => value === savedPage)) setRecordDescriptionPageSize(savedPage);
    });
    return () => { active = false; };
  }, []);

  const resultsPageSizeStorageInitialized = useRef(false);

  useEffect(() => {
    if (resultsPageSizeStorageInitialized.current) return;
    resultsPageSizeStorageInitialized.current = true;
    let active = true;
    void initializeMaestroStorage().then(() => {
      if (!active) return;
      const saved = maestroStorageGet(RESULTS_PAGE_SIZE_STORAGE_KEY);
      const savedSize = Number(saved);
      if (saved !== null && Number.isFinite(savedSize) && savedSize > 0) setResultsPageSize(savedSize);
      else maestroStorageSet(RESULTS_PAGE_SIZE_STORAGE_KEY, String(DEFAULT_RESULTS_PAGE_SIZE));
    });
    return () => { active = false; };
  }, []);

  const [leftPanelLimit, setLeftPanelLimitState] = useState<number>(DEFAULT_LEFT_PANEL_LIMIT);
  useEffect(() => {
    let active = true;
    void initializeMaestroStorage().then(() => {
      if (!active) return;
      const stored = Number(maestroStorageGet(LEFT_PANEL_LIMIT_STORAGE_KEY));
      const valid = RESULTS_BATCH_SIZE_OPTIONS.find((size) => size === stored);
      if (valid !== undefined) setLeftPanelLimitState(valid);
    });
    return () => { active = false; };
  }, []);
  const setLeftPanelLimit = useCallback((size: number) => {
    if (!RESULTS_BATCH_SIZE_OPTIONS.some((option) => option === size)) return;
    setLeftPanelLimitState(size);
    setGraphsPage(0);
    maestroStorageSet(LEFT_PANEL_LIMIT_STORAGE_KEY, String(size));
  }, []);

  // Independent query LIMITs. The shared historical preference is used only when migrating
  // previously saved settings; FACET_PAGE_SIZE remains an unrelated UI pagination size.
  const [leftWidgetLimits, setLeftWidgetLimits] = useState<Record<LeftWidgetLimitKey, number>>({
    categories: DEFAULT_LEFT_PANEL_LIMIT, graphs: DEFAULT_LEFT_PANEL_LIMIT,
    personalFacets: DEFAULT_LEFT_PANEL_LIMIT, properties: DEFAULT_LEFT_PANEL_LIMIT, roles: DEFAULT_LEFT_PANEL_LIMIT,
  });
  useEffect(() => {
    let active = true;
    void initializeMaestroStorage().then(() => {
      if (!active) return;
      const legacy = Number(maestroStorageGet(LEFT_PANEL_LIMIT_STORAGE_KEY));
      const fallback = Number.isFinite(legacy) && legacy > 0 ? legacy : DEFAULT_LEFT_PANEL_LIMIT;
      setLeftWidgetLimits((current) => {
        const next = { ...current };
        for (const key of LEFT_WIDGET_LIMIT_KEYS) {
          const value = Number(maestroStorageGet(leftWidgetLimitStorageKey(key)));
          next[key] = Number.isFinite(value) && value > 0 ? value : fallback;
        }
        return next;
      });
    });
    return () => { active = false; };
  }, []);
  const setLeftWidgetLimit = useCallback((key: LeftWidgetLimitKey, size: number) => {
    if (!LEFT_WIDGET_LIMIT_OPTIONS.some((option) => option === size)) return;
    setLeftWidgetLimits((current) => ({ ...current, [key]: size }));
    maestroStorageSet(leftWidgetLimitStorageKey(key), String(size));
    if (key === "graphs") setGraphsPage(0);
    if (key === "categories") setClassesPage(0);
    if (key === "properties") setPropertiesPage(0);
    if (key === "roles") setRolesPage(0);
  }, []);

  // Categories hierarchy is URL-level presentation state, never a query-tree
  // population constraint. ordinaryFctExecutionTree also strips the legacy
  // root attribute while old bookmarks/history entries are being migrated.
  const queryPopulationTree = useMemo(() => ordinaryFctExecutionTree(queryTree), [queryTree]);
  const populationExecutionXml = serializeFctQuery(queryPopulationTree);
  const queryXml = serializeFctQuery(queryTree);

  /** Apply the XML authored in the live-query inspector, then schedule one Results execution. */
  function applyLiveQueryXml(xml: string): void {
    const nextTree = parseFctQueryXml(xml);
    if (!nextTree) throw new Error("The edited live query must be well-formed FCT XML with a <query> root.");
    replaceQueryTree(nextTree);
    setResultsUiPage(0);
    setCentralTab("results");
    setSearchPipelineRun((current) => current + 1);
  }

  useLayoutEffect(()=>setGraphQueryHealthScope(queryXml),[queryXml]);
  // Status filters are ordinary, scope-local FCT nodes, just like <class>.
  // No separate React selection state and no bookmark-dependent Results mode.
  const statusFilterScopeId = getPropertyPath().at(-1)?.id ?? null;
  const statusScope = statusFilterScopeId ? findQueryNode(queryTree.children, statusFilterScopeId) : undefined;
  const scopeStatusNodes = (statusScope?.children ?? queryTree.children).filter((node) => node.name === "status");
  const selectedStatusFilters = new Set<StatusFacetName>(scopeStatusNodes
    .map((node) => (node.text ?? "").trim().replace("gttp://ggg.maestro.ecosys/ns/ui#", ""))
    .filter((name): name is StatusFacetName => name === "New" || name === "Seen" || name === "Starred" || name === "Hidden"));
  const toggleSelectedStatusFilter = useCallback((name: StatusFacetName) => {
    const uri = `gttp://ggg.maestro.ecosys/ns/ui#${name}`;
    const scope = statusFilterScopeId ? findQueryNode(queryTree.children, statusFilterScopeId) : undefined;
    const existing = (scope?.children ?? queryTree.children).find((node) => node.name === "status" && node.text?.trim() === uri);
    if (existing) guardedDeleteQueryNode(existing.id);
    else insertNode(statusFilterScopeId, { id: `status-${crypto.randomUUID()}`, name: "status", attributes: { type: "uri" }, text: uri, children: [] });
    setResultsUiPage(0);
    setResultsPage(resultsBatchSize, 0);
  }, [statusFilterScopeId, queryTree, deleteNode, insertNode, resultsBatchSize, setResultsPage]);

  // All Status choices are live-query FCT nodes. The list-status view
  // supplies the available URIs; this toggle has no hardcoded vocabulary.
  const toggleLiveStatusFilter = useCallback((uri: string) => {
    if (!/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(uri)) return;
    const scope = statusFilterScopeId ? findQueryNode(queryTree.children, statusFilterScopeId) : undefined;
    const existing = (scope?.children ?? queryTree.children).find(node => node.name === "status" && node.text?.trim() === uri);
    if (existing) guardedDeleteQueryNode(existing.id);
    else insertNode(statusFilterScopeId, { id: `status-${crypto.randomUUID()}`, name: "status", attributes: { type: "uri" }, text: uri, children: [] });
    setResultsUiPage(0);
    setResultsPage(resultsBatchSize, 0);
  }, [statusFilterScopeId, queryTree, deleteNode, insertNode, resultsBatchSize, setResultsPage]);

  const togglePolicyStatusFilter = useCallback((name: "Pending" | "Approved") => {
    const uri = `gttp://ggg.maestro.ecosys/ns/ui#${name}`;
    const isPolicyStatus = (node: FctQueryNode) => node.name === "status" &&
      (node.text?.trim() === "gttp://ggg.maestro.ecosys/ns/ui#Pending" ||
        node.text?.trim() === "gttp://ggg.maestro.ecosys/ns/ui#Approved");
    const selected = queryTree.children.filter(isPolicyStatus);
    const exists = selected.some(node => node.text?.trim() === uri);
    const retained = queryTree.children.filter(node => !(
      node.name === "status" && (!(node.text ?? "").trim() || isPolicyStatus(node))));
    const nextSelected = exists ? selected.filter(node => node.text?.trim() !== uri)
      : [...selected, { id: `policy-status-${name}`, name: "status", attributes: { type: "uri" }, text: uri, children: [] }];
    // Mutate the live FCT tree atomically. A bare <status/> is an existential
    // filter for any personal status, while checked siblings form an OR.
    replaceQueryTree({ ...queryTree, children: [
      ...retained,
      ...(nextSelected.length ? nextSelected : [{ id: "policy-status-any", name: "status", attributes: {}, text: "", children: [] }]),
    ] });
    setResultsUiPage(0);
    setResultsPage(resultsBatchSize, 0);
  }, [queryTree, replaceQueryTree, resultsBatchSize, setResultsPage]);

  // Standard vocabulary labels are local constants. External RDF vocabulary
  // dereferencing belongs to the OpenAPI service transport, not a lookup API.
  useEffect(() => { rememberNamespaceMetadata(NAMESPACE_METADATA); }, []);

  // Phase B: XState is the sole UI authority for bookmark membership and
  // personal-store capabilities. No React bookmark boolean or verification refs.
  useEffect(() => {
    // A temporary personal-store readiness gap during relogin/reseeding is not
    // a navigation event. Only a confirmed logout may leave the Providers view.
    if (!authRestoreComplete || authSession || personalStoreReady) return;
    const selection = queryViewController.getSelection();
    if (selection.tab === "browse" || (selection.tab === "analyze" && isPublicAnalysis(selection.selectedAnalysisUri))) return;
    queryViewController.select({ ...DEFAULT_QUERY_VIEW_SELECTION, viewPanel: "trail" });
  }, [authRestoreComplete, authSession, personalStoreReady, workspaceTab, selectedAnalysisUri, queryViewController]);
  const bookmarkQueryKey = canonicalQueryIdentityXml(queryXml);
  const autoConfigureScopeKey = `${canonicalQueryIdentityXml(populationExecutionXml)}\u0000${queryTree.attributes.addr ?? ""}\u0000${queryRefreshRevision}`;
  const accessCapabilities = selectMaestroCapabilities(accessSnapshot, {
    queryKey: bookmarkQueryKey,
    recordSelected: Boolean(selectedUri),
    providersActive: workspaceTab === "view" && viewPanel === "providers" && Boolean(viewProvider),
  });
  const verifiedQueryBookmarked = accessCapabilities.canShowStatusFacet;
  const matchingBookmarkId = accessCapabilities.bookmarkId;
  const confirmQueryBookmark = useCallback((bookmarkId: string) => {
    accessController.send({ type: "BOOKMARK_CONFIRMED", queryKey: bookmarkQueryKey, bookmarkId });
  }, [accessController, bookmarkQueryKey]);
  const revokeQueryBookmark = useCallback(() => {
    accessController.send({ type: "BOOKMARK_REVOKED", queryKey: bookmarkQueryKey });
  }, [accessController, bookmarkQueryKey]);
  useLayoutEffect(() => {
    accessController.send({ type: "QUERY_CHANGED", queryKey: bookmarkQueryKey });
  }, [accessController, bookmarkQueryKey]);
  useEffect(() => {
    if (!personalStoreReady || !graphRegistryReady || !urlStateInitialized) return;
    // The access actor owns the request and its abort lifecycle. This React
    // effect only supplies the current query/context and the transport adapter.
    accessController.send({
      type: "BOOKMARK_CHECK_REQUESTED", queryKey: bookmarkQueryKey, sessionKey: accessSessionKey,
      execute: async (signal) => {
        const response = await clientQueryFavorites({
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check", queryXml }),
          cache: "no-store", signal,
        });
        const payload = await response.json() as { bookmarked?: boolean; historyId?: string | null };
        if (!response.ok) throw new Error(`Bookmark verification HTTP ${response.status}`);
        return { bookmarked: payload.bookmarked === true,
          bookmarkId: payload.bookmarked ? payload.historyId ?? "" : "" };
      },
    });
  }, [bookmarkQueryKey, queryXml, urlStateInitialized, bookmarkCheckRevision,
    personalStoreReady, graphRegistryReady, accessSessionKey, accessController]);

  // Keep History navigation enabled state synchronized with the actual store.
  // With no loaded History item, the comparison cursor is the current time.
  useEffect(() => {
    if (!personalStoreReady) { setHistoryHasOlder(false); setHistoryHasNewer(false); return; }
    if (!urlStateInitialized || rootSearchExpanded) return;
    let active = true;
    // Preserve the currently displayed button states while the root search
    // field is open. They are refreshed only after the coalesced History write
    // has been persisted when the field closes.
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        // Query changes enqueue a History visit. Wait for that write, then ask
        // relative to the newly-current item rather than the previous cursor.
        await historyWriteQueueRef.current;
        if (!active) return;
        const currentId = historyVisitQueryRef.current === queryXml
          ? historyVisitIdRef.current
          : historyBookmarkId;
        // Attribute each availability query to the specific navigation button
        // whose enabled state it controls. Separate requests make the component
        // identity unambiguous in DevTools and server-side request logs.
        const [backResponse, forwardResponse] = await Promise.all([
          clientQueryFavorites( {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-maestro-debug-component": "HistoryBackButton",
            },
            body: JSON.stringify({ action: "availability", direction: "backward", historyId: currentId }),
            cache: "no-store",
            signal: controller.signal,
          }),
          clientQueryFavorites( {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-maestro-debug-component": "HistoryForwardButton",
            },
            body: JSON.stringify({ action: "availability", direction: "forward", historyId: currentId }),
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);
        const [backPayload, forwardPayload] = await Promise.all([
          backResponse.json() as Promise<{ older?: boolean }>,
          forwardResponse.json() as Promise<{ newer?: boolean }>,
        ]);
        if (active) {
          setHistoryHasOlder(backResponse.ok && backPayload.older === true);
          setHistoryHasNewer(forwardResponse.ok && forwardPayload.newer === true);
        }
      } catch {
        if (active) {
          setHistoryHasOlder(false);
          setHistoryHasNewer(false);
        }
      }
    }, 100);
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [urlStateInitialized, historyBookmarkId, queryXml, bookmarkCheckRevision, rootSearchExpanded, personalStoreReady]);

  useEffect(() => {
    if (!bookmarkDialogOpen) return;
    const timer = window.setTimeout(() => {
      bookmarkTitleInputRef.current?.focus();
      bookmarkTitleInputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [bookmarkDialogOpen]);

  // The main Results request must use the active view's server-side limit and offset.
  const queryResultsXml = serializeFctQuery(queryPopulationTree);
  const prettyQueryXml = xmlFormat(queryXml, { indentation: "  " });


  /** Commit the ordinary Browse query once; a blocked URL retains only its
   * requested UI destination in the wait actor, never a competing query. */
  function admitSavedUiState(restored: ShareableUiState | null, xml: string): ShareableUiState | null {
    restoredViewWaitController.send({ type: "RESET" });
    const tab = restored?.workspaceTab ?? "browse";
    if (!restored || tab === "browse") return restored;
    const access = accessController.getSnapshot();
    const current = queryViewController.getSnapshot();
    const analysisUri = typeof restored?.selectedAnalysisUri === "string" ? restored.selectedAnalysisUri : "";
    const sameQuery = canonicalQueryIdentityXml(xml) === canonicalQueryIdentityXml(queryXml);
    const addressed = Boolean(readGraphServerFromQueryXml(xml));
    const decision = decideRestoredViewEntry({
      tab, authRestored: authRestoreComplete, accessRestoring: access.value === "restoring",
      personalSessionPresent: access.value === "signedIn" && Boolean(access.context.sessionKey),
      personalReady: selectMaestroCapabilities(access).canUsePersonalStore,
      personalPolicyStage: access.context.policyStage,
      personalInitializing: personalInitialization.getSnapshot().matches("running"),
      queryReady: addressed && (!urlStateInitialized || !sameQuery || canExecuteMaestroQuery),
      queryFailed: urlStateInitialized && sameQuery && (operations.execution.queryPhase === "failed" || operations.execution.queryPhase === "restoreFailed" || operations.execution.graphPhase === "unavailable"),
      cancelled: current.matches("cancelled") || operations.controller.getSnapshot().query.globallyCancelled,
      selectedAnalysisUri: analysisUri, analysisBuiltIn: isPublicAnalysis(analysisUri),
      analysisEligible: sameQuery && workspaceTab === "analyze" && analysisDefinitions.some(item => item.uri === analysisUri),
    });
    if (decision.status === "admit") return restored;
    restoredViewWaitController.send({ type: "BEGIN", target: restored, reason: decision.reason, mode: decision.mode });
    return browseFallbackUiState(restored);
  }

  /** Apply only the saved ribbon and its presentation controls. A successful
   * wait must not re-commit q, reset facets, or recreate the page. */
  function restoreSavedRibbon(restored: ShareableUiState) {
    // Ribbon identity is the SHACL provider resource URI, never its label.
    const restoredViewSelection: Partial<typeof viewSelection> = {};
    if (restored.viewPanel === "trail" || restored.viewPanel === "perspectives" || restored.viewPanel === "providers") restoredViewSelection.viewPanel = restored.viewPanel;
    if (restored.selectedViewUri === "" || (typeof restored.selectedViewUri === "string" && restored.selectedViewUri.length <= 2048 && /^(?:https?:|gttp:|gttps:|urn:)/.test(restored.selectedViewUri))) restoredViewSelection.selectedViewUri = restored.selectedViewUri;
    if (restored.viewProvider === null || restored.viewProvider === "policies" || restored.viewProvider === "formats" || restored.viewProvider === "transcoders" || restored.viewProvider === "facet-widgets" || restored.viewProvider === "curators" || restored.viewProvider === "fsm-providers" || restored.viewProvider === "kinds" || restored.viewProvider === "perspectives") restoredViewSelection.viewProvider = restored.viewProvider;
    if (restored.selectedAnalysisUri === "" || (typeof restored.selectedAnalysisUri === "string" && restored.selectedAnalysisUri.length <= 2048 && /^(?:https?:|gttp:|gttps:|urn:)/.test(restored.selectedAnalysisUri))) restoredViewSelection.selectedAnalysisUri = restored.selectedAnalysisUri;
    if (typeof restored.analyzeHistogram === "boolean") restoredViewSelection.histogram = restored.analyzeHistogram;
    if (restored.workspaceTab === "browse" || restored.workspaceTab === "view" || restored.workspaceTab === "analyze") restoredViewSelection.tab = restored.workspaceTab;
    if (restoredViewSelection.selectedViewUri !== undefined)
      restoredViewSelection.selectedViewLabel = savedRibbonLabel(restored.selectedViewLabel, restoredViewSelection.selectedViewUri);
    if (restoredViewSelection.selectedAnalysisUri !== undefined)
      restoredViewSelection.selectedAnalysisLabel = savedRibbonLabel(restored.selectedAnalysisLabel, restoredViewSelection.selectedAnalysisUri);
    navigateQueryView(restoredViewSelection);
    // "query-tree" was a full-pane tab in older share links; it is now the
    // lower pane, so it maps to Results plus an open Query Tree pane.
    if (["results", "groups", "query-tree", "view-query", "chat"].includes(restored.centralTab ?? "")) {
      setCentralTab(restored.centralTab === "query-tree" || restored.centralTab === "chat" ? "results" : restored.centralTab!);
    }
    if (["xml", "sparql", "alphabet-xml", "alphabet-sparql", "list-values-xml", "list-values-sparql", "response", "perspectives-sparql", "providers-sparql", "analysis-sparql", "analysis-context-sparql"].includes(restored.querySourceFormat ?? "")) setQuerySourceFormat(restored.querySourceFormat as "xml" | "sparql" | "alphabet-xml" | "alphabet-sparql" | "list-values-xml" | "list-values-sparql" | "response" | "perspectives-sparql" | "providers-sparql" | "analysis-sparql" | "analysis-context-sparql");
  }

  /**
   * Apply a saved FCT query and its shareable UI state without navigating. The
   * initial URL restore and RDF History navigation both use this same path so
   * query listeners and every UI component are refreshed consistently.
   */
  function restoreQueryAndUiState(
    serializedQuery: string | null,
    restored: ShareableUiState | null,
    restoredHistoryId?: string | null,
    restoreAutoFillPreference = false,
  ): boolean {
    let restoredQueryFromUrl = false;
    if (serializedQuery) {
      const restoredTree = parseFctQueryXml(serializedQuery);
      if (restoredTree) {
        // Restore the authoritative query through the store so every existing
        // query listener sees the same tree as if the user had built it in the UI.
        // Do not call setSearch() on the provisional live tree. The restored
        // XML is committed once below; draft/UI fields are reconciled later.
        // The Name / All fields / Clear Terms control is derived from the
        // presence of this node and its `property` attribute. Preserve that
        // structure exactly, including a URL that intentionally has no <text>.
        // Keep the datasite field tied to the graph attribute in q, rather than
        // allowing a separately saved draft field to override the shared query.
        const restoredAddress = restoredTree.attributes.addr ?? "";
        // Do not select by a session-scoped registry ID here. The XState
        // selection actor observes the committed query addr, and resolves the
        // correct ID against whichever registry is currently available.
        const addressDelimiter = restoredAddress.indexOf("@");
        const incomingGraph = addressDelimiter >= 0 ? restoredAddress.slice(0, addressDelimiter) : "";
        // Three distinct address modes: empty graph triggers discovery,
        // $ALL$ explicitly disables graph scoping, an IRI selects that graph.
        const restoredGraph = incomingGraph;
        restoredTree.attributes.graph = restoredGraph;
        restoredTree.attributes.addr = addressDelimiter >= 0 ? `${restoredGraph}${restoredAddress.slice(addressDelimiter)}` : restoredAddress;
        // Leave graph-less share URLs untouched so the query preprocessor can
        // resolve their graph before dispatching normal queries.
        // A restored query owns a new Record lifetime. Do not carry a selected
        // resource from the previous query unless share state explicitly names it.
        if (typeof restored?.selectedUri !== "string") {
          setSelectedUri("");
          setExplicitBlankNodeAnchor(null);
        }
        replaceQueryTree(restoredTree);
        if (restoredHistoryId) {
          const liveXml = serializeFctQuery(workbenchQueryTreeApi.getTree());
          // A restored cursor belongs to the supplied snapshot, not to later edits.
          const exactSnapshot = serializedQuery.trim() === liveXml.trim();
          historyVisitQueryRef.current = exactSnapshot ? liveXml : serializedQuery;
          historyVisitIdRef.current = exactSnapshot ? restoredHistoryId : "";
          pendingHistoryVisitRef.current = null;
          setHistoryBookmarkId(historyVisitIdRef.current);
        }
        if (restoredGraph !== ALL_GRAPHS) lastManualGraphRef.current = restoredGraph;
        setGraphText(restoredGraph);
        restoredQueryFromUrl = true;
      }
    }
    if (restored) {
      restoreSavedRibbon(restored);
      // Endpoint selection is authoritative in the restored query addr.
      if (typeof restored.selectedFacet === "string" && restored.selectedFacet.length < 100) setSelectedFacet(restored.selectedFacet);
      if (typeof restored.propertiesPage === "number" && Number.isFinite(restored.propertiesPage)) setPropertiesPage(Math.max(0, Math.floor(restored.propertiesPage)));
      if (typeof restored.classesPage === "number" && Number.isFinite(restored.classesPage)) setClassesPage(Math.max(0, Math.floor(restored.classesPage)));
      if (typeof restored.graphsPage === "number" && Number.isFinite(restored.graphsPage)) setGraphsPage(Math.max(0, Math.floor(restored.graphsPage)));
      if (typeof restored.rolesPage === "number" && Number.isFinite(restored.rolesPage)) setRolesPage(Math.max(0, Math.floor(restored.rolesPage)));
      if (typeof restored.findEndpointsEnabled === "boolean") setFindEndpointsEnabled(restored.findEndpointsEnabled);
      const toolbarToggles = readToolbarToggleState(restored);
      setQueryTreeOpen(toolbarToggles.queryTreeOpen);
      setShowResultBadges(
        typeof restored.showResultBadges === "boolean" || typeof restored.badgesToggle === "boolean"
          ? toolbarToggles.showResultBadges
          : maestroStorageGet("maestro-show-result-badges") === "true",
      );
      if (restored.breadcrumbBadgeMode === "classes" || restored.breadcrumbBadgeMode === "records") {
        setBreadcrumbBadgeMode(restored.breadcrumbBadgeMode);
        maestroStorageSet("maestro-breadcrumb-badge-mode", restored.breadcrumbBadgeMode);
      }
      if (["facets", "personal", "community"].includes(restored.defaultLeftTab ?? "")) setDefaultLeftTab(restored.defaultLeftTab!);
      if (restored.focusListOrder === "Properties" || restored.focusListOrder === "Roles") setFocusListOrder(restored.focusListOrder);
      if (typeof restored.focusWidgetsSuppressed === "boolean") setFocusWidgetsSuppressed(restored.focusWidgetsSuppressed);
      // Group-by carrier, batch limit and offset are restored from the authoritative FCT <view>.
      if (typeof restored.resultsUiPage === "number" && Number.isFinite(restored.resultsUiPage)) setResultsUiPage(Math.max(0, Math.floor(restored.resultsUiPage)));
      if (typeof restored.groupUiPage === "number" && Number.isFinite(restored.groupUiPage)) setGroupUiPage(Math.max(0, Math.floor(restored.groupUiPage)));
      if (typeof restored.resultsPageSize === "number" && Number.isFinite(restored.resultsPageSize) && restored.resultsPageSize > 0) setResultsPageSize(restored.resultsPageSize);
      if (typeof restored.selectedUri === "string") setSelectedUri(isRecordFocus(restored.selectedUri) ? restored.selectedUri : "");
      // Clear Terms removes <text> from q, so preserve the hidden draft separately
      // to restore it when the user switches back to Name or All fields.
      const restoredNameProperties = Array.isArray(restored.selectedNamePropertyUris)
        ? restored.selectedNamePropertyUris.filter((uri): uri is string => typeof uri === "string" && uri.trim().length > 0)
        : typeof restored.selectedNamePropertyUri === "string" && restored.selectedNamePropertyUri.trim()
          ? restored.selectedNamePropertyUri.split(/[\s,]+/).filter(Boolean)
          : null;
      if (restoredNameProperties?.length) setSelectedNamePropertyUris(restoredNameProperties);
      else if (serializedQuery) {
        const textNode = parseFctQueryXml(serializedQuery)?.children.find(node => node.name === "text");
        setSelectedNamePropertyUris((textNode?.attributes.property ?? RDFS_LABEL_URI).split(/[\s,]+/).filter(Boolean));
      }
      if (typeof restored.savedSearchDraft === "string") {
        setSavedSearchDraft(restored.savedSearchDraft);
        if (!restoredQueryFromUrl && !restored.savedUriDraft) setSearchDraft(restored.savedSearchDraft);
      }
      if (typeof restored.savedUriDraft === "string") {
        setSavedUriDraft(restored.savedUriDraft);
        if (!restoredQueryFromUrl) setSearchDraft(restored.savedUriDraft);
      }
      // Auto-fill is a user-operated preference. The incoming page URL may
      // explicitly restore it ONCE, but an old History/bookmark snapshot must
      // not silently re-enable it while the user is browsing.
      if (restoreAutoFillPreference && typeof restored.graphAutoFill === "boolean") {
        setGraphAutoFill(restored.graphAutoFill);
      }
      if (typeof restored.graphText === "string" && restored.graphText !== ALL_GRAPHS) {
        lastManualGraphRef.current = restored.graphText;
        if (!restoredQueryFromUrl) {
          restoredGraphTextRef.current = restored.graphText;
          setGraphText(restored.graphText);
        }
      }
      if (typeof restored.rdfSourceUrl === "string") setRdfSourceUrl(restored.rdfSourceUrl);
      if (typeof restored.rdfTargetGraph === "string") setRdfTargetGraph(restored.rdfTargetGraph);
    }
    // Root breadcrumb: signal status plus the URI and search-text values saved with this History item.
    // The explicit saved fields win; items saved before they existed fall back to what the query itself implies.
    {
      const rootChildren = serializedQuery ? (parseFctQueryXml(serializedQuery)?.children ?? []) : [];
      const impliedUri = rootChildren.find((node) => node.name === "value" && node.attributes.datatype === "uri");
      const impliedText = rootChildren.find((node) => node.name === "text" && (node.uiKey === "query-text" || node.id === "query-text"));
      const impliedMode: "uri" | "exact" | "name" | "all" | "clear" = impliedUri ? "uri" : !impliedText ? "clear" : impliedText.attributes.property ? (impliedText.attributes.exact === "true" ? "exact" : "name") : "all";
      const savedMode = restored?.selectedSignalMode;
      const mode: "uri" | "exact" | "name" | "all" | "clear" | null = savedMode === "uri" || savedMode === "name" || savedMode === "exact" || savedMode === "all" || savedMode === "clear"
        ? savedMode
        : (serializedQuery ? impliedMode : null);
      if (mode) {
        selectedSignalModeRef.current = mode;
        setSelectedSignalMode(mode);
      }
      if (serializedQuery || restored) {
        const uriValue = typeof restored?.savedUriDraft === "string" ? restored.savedUriDraft : (impliedUri?.text ?? "");
        const textValue = typeof restored?.savedSearchDraft === "string" ? restored.savedSearchDraft : (impliedText?.text ?? "");
        setSavedUriDraft(uriValue);
        setSavedSearchDraft(textValue);
        const shown = typeof restored?.searchDraft === "string" ? restored.searchDraft : (mode === "uri" ? uriValue : mode === "clear" ? "" : textValue);
        searchDraftRef.current = shown;
        setSearchDraft(shown);
      }
    }
    return restoredQueryFromUrl;
  }

  useEffect(() => {
    if (urlStateInitialized) maestroStorageSet("maestro-show-result-badges", showResultBadges ? "true" : "false");
  }, [urlStateInitialized, showResultBadges]);

  const initialUrlRestoredRef = useRef(false);
  // Preserve the actual arrival URL. React/Next navigation must not reclassify
  // the visit merely because another subsystem wrote a URL while hydrating.
  const arrivalSearchRef = useRef<string | null>(null);
  if (!initialUrlRestoredRef.current && arrivalSearchRef.current === null && typeof window !== "undefined") {
    arrivalSearchRef.current = window.location.search;
  }

  // URL startup is a two-stage synchronous conveyor, not an authentication or
  // server-directory lifecycle. A well-formed q goes through unchanged. With
  // no q, first create a blank, unaddressed FCT tree; only an absent/incomplete
  // addr invokes a best-effort LOCAL lookup and finally DBpedia. Auth and
  // courtesy seeding may finish later; they never hold up a shared URL.
  useEffect(() => {
    if (initialUrlRestoredRef.current) return;
    try {
      const params = new URLSearchParams(arrivalSearchRef.current ?? window.location.search);
      const suppliedParam = params.get("q");
      const supplied = suppliedParam === null ? null : decodeShareQueryParameter(suppliedParam);
      const parsed = supplied?.trim() ? parseFctQueryXml(supplied) : createBlankStartupQuery();
      // A present but malformed q is not equivalent to a missing q. Reject it
      // visibly instead of silently discarding the user's saved filters.
      if (!parsed) throw new Error("The supplied q is not a well-formed FCT query.");

      // Register labels authored on derived facets once, from the arrival URL.
      // parseFctQueryXml has already expanded each property @iri using the
      // namespace declarations on its XML element, so these are canonical IRIs.
      if (supplied?.trim()) {
        const derivedFacetLabels: Array<{ uri: string; label: string }> = [];
        const collectDerivedFacetLabels = (nodes: typeof parsed.children) => {
          for (const node of nodes) {
            const uri = node.attributes.iri?.trim() ?? "";
            const label = node.attributes.label?.trim() ?? "";
            if (node.attributes.derive && uri && label) derivedFacetLabels.push({ uri, label });
            collectDerivedFacetLabels(node.children);
          }
        };
        collectDerivedFacetLabels(parsed.children);
        if (derivedFacetLabels.length) rememberShortforms(derivedFacetLabels);
      }

      const rawAddr = (parsed.attributes.addr ?? "").trim();
      const at = rawAddr.indexOf("@");
      const explicitServer = at >= 0 ? validGraphServerUrl(rawAddr.slice(at + 1)) : validGraphServerUrl(rawAddr);
      let prepared = parsed;
      if (!explicitServer) {
        const selected = chooseStartupGraphServer({
          preferredUrl: maestroStorageGet("maestro-last-graph-server-url") ?? "",
          loginPersonalUrl: authSession?.graphStore ?? "",
          personalEndpoints: authSession ? readCachedPersonalGraphServers(
            authSession.graphStore, authSession.userName ?? authSession.username ?? "") : [],
          directory: readGraphServerDirectory(),
        });
        if (selected.addedDefault) collectSharedGraphServer(selected.url);
        prepared = prepareInitialFctQuery(parsed, selected.url);
      } else if (at < 0) {
        // Preserve a legacy server-only addr, adding the required graph prefix.
        prepared = prepareInitialFctQuery(parsed, explicitServer);
      }

      const server = (prepared.attributes.addr ?? "").split("@").slice(1).join("@").trim();
      if (!validGraphServerUrl(server)) throw new Error("No valid graph-server address is available.");
      const initialXml = serializeFctQuery(prepared);
      const initialUiState = admitSavedUiState(readShareableUiState(arrivalSearchRef.current ?? undefined), initialXml);
      if (supplied?.trim() !== initialXml.trim()) params.delete("history");
      if (!restoreQueryAndUiState(initialXml, initialUiState, params.get("history"), true))
        throw new Error("The initial FCT query could not be restored.");
      // No menu ID, health actor or browser preference can override this commit.
      // Both URL synchronization and normal request effects observe its result.
      if (workbenchQueryTreeApi.getTree().attributes.addr !== prepared.attributes.addr)
        throw new Error("The FCT store did not retain the query's graph server.");

      if (!initialUiState) setShowResultBadges(maestroStorageGet("maestro-show-result-badges") === "true");
      initialUrlRestoredRef.current = true;
      arrivalSearchRef.current = null;
      setUrlRestoreError("");
      setUrlStateInitialized(true);
    } catch (error) {
      // The only exceptional branch is a malformed supplied q or a failed
      // canonical store commit. It is terminal, never an endless skeleton.
      restoredViewWaitController.send({ type: "RESET" });
      const message = error instanceof Error ? error.message : "The FCT query could not be restored.";
      browserLog.warn("url.restore.failed", error);
      setUrlRestoreError(sanitizeUpstreamDiagnostic(`${message}\nArrival URL: ${arrivalSearchRef.current ?? window.location.search}\nSelection: ${JSON.stringify(queryViewController.getSelection())}\n${error instanceof Error ? error.stack ?? "" : String(error)}`, Infinity));
    }
  // Run once for the arrival URL. Subsequent personal login/seed changes are
  // deliberately orthogonal and must not rerun or replace this FCT snapshot.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One authoritative serializer for the address bar, History and bookmarks.
  // Never save window.location.href as a snapshot of React state: the URL effect
  // can lag behind the user's most recent ribbon selection.
  function buildCurrentShareUrl(): string {
    const url = new URL(window.location.href);
    const params = url.searchParams;
    params.set("q", encodeShareQueryParameter(queryXml));
    // Publish the cursor only alongside the exact query it was committed for.
    // While an ordinary visit is being persisted, the URL contains q alone.
    if (historyVisitQueryRef.current === queryXml && historyVisitIdRef.current)
      params.set("history", historyVisitIdRef.current);
    else params.delete("history");
    params.set("tab", String(APPBAR_TAB_NUMBER[workspaceTab]));
    params.set("ribbonTab", String(VIEW_RIBBON_TAB_NUMBER[viewPanel]));
    params.set("ribbonButton", workspaceTab === "view" && viewPanel !== "providers" ? selectedViewUri : "");
    const ribbonButtonLabel = savedRibbonLabel(selectedViewLabel, params.get("ribbonButton") ?? "");
    if (ribbonButtonLabel) params.set("ribbonButtonLabel", ribbonButtonLabel);
    else params.delete("ribbonButtonLabel");
    const state: ShareableUiState = {
      selectedFacet,
      propertiesPage,
      classesPage,
      graphsPage,
      rolesPage,
      findEndpointsEnabled,
      centralTab,
      viewProvider,
      selectedAnalysisUri,
      selectedAnalysisLabel: savedRibbonLabel(selectedAnalysisLabel, selectedAnalysisUri),
      analyzeHistogram,
      queryToggle: queryTreeOpen,
      showResultBadges,
      badgesToggle: showResultBadges,
      querySourceFormat,
      defaultLeftTab,
      focusListOrder,
      focusWidgetsSuppressed,
      resultsUiPage,
      groupUiPage,
      resultsPageSize,
      selectedUri,
      graphText,
      graphAutoFill,
      rdfSourceUrl,
      rdfTargetGraph,
      selectedSignalMode,
      searchDraft,
      savedSearchDraft,
      savedUriDraft,
      selectedNamePropertyUris,
      breadcrumbBadgeMode,
    };
    params.set("state", JSON.stringify(state));
    return url.href;
  }

  // Phase C navigation actor owns the Providers Return destination.
  // See useMaestroOperations below; FCT/URL restoration remains authoritative.

  useLayoutEffect(() => {
    if (!urlStateInitialized) return;
    if (restoredViewWait.context.target) return;
    const url = new URL(buildCurrentShareUrl());
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [urlStateInitialized, queryXml, queryRevision, historyBookmarkId, selectedEndpointId, selectedFacet, propertiesPage, classesPage, graphsPage, rolesPage, findEndpointsEnabled, centralTab, workspaceTab, queryTreeOpen, showResultBadges, querySourceFormat, defaultLeftTab, focusListOrder, focusWidgetsSuppressed, resultsUiPage, groupUiPage, groupBatchSize, groupBatchOffset, resultsPageSize, selectedUri, graphText, graphAutoFill, rdfSourceUrl, rdfTargetGraph, savedSearchDraft, savedUriDraft, selectedNamePropertyUris, breadcrumbBadgeMode, selectedSignalMode, searchDraft, viewPanel, selectedViewUri, selectedViewLabel, viewProvider, selectedAnalysisUri, selectedAnalysisLabel, analyzeHistogram, restoredViewWait.context.target]);

  // Avoid writing the same restored History URL on every unrelated React
  // render, dependency refresh, or asynchronous provider validation. An
  // in-flight write is also deduplicated; only genuine UI-state changes write.
  const historySessionKeyRef = useRef(accessSessionKey);
  const [historyVisitFailure, setHistoryVisitFailure] = useState<{queryXml:string;sessionKey:string;message:string;revision:number} | null>(null);
  const lastHistoryIntentRef = useRef("");
  useLayoutEffect(() => {
    historySessionKeyRef.current = accessSessionKey;
    lastHistoryIntentRef.current = "";
  }, [accessSessionKey]);
  const persistedHistoryStateRef = useRef(new Map<string, string>());
  const pendingHistoryStateRef = useRef(new Map<string, Promise<void>>());
  async function persistChangedHistoryUrl(historyId: string, stateUrl: string): Promise<void> {
    if (!accessSessionKey || historySessionKeyRef.current !== accessSessionKey) throw new DOMException("History account changed", "AbortError");
    const visitUrl = new URL(stateUrl);
    visitUrl.searchParams.set("history", historyId);
    stateUrl = visitUrl.toString();
    if (persistedHistoryStateRef.current.get(historyId) === stateUrl) return;
    const key = `${historyId}\u0000${stateUrl}`;
    const pending = pendingHistoryStateRef.current.get(key);
    if (pending) return pending;
    const task = (async () => {
      const response = await clientQueryFavorites({
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "updateState", historyId, stateUrl }), cache: "no-store",
      });
      if (!response.ok) throw new Error(`History state update failed (HTTP ${response.status})`);
      persistedHistoryStateRef.current.set(historyId, stateUrl);
      if (persistedHistoryStateRef.current.size > 64)
        persistedHistoryStateRef.current.delete(persistedHistoryStateRef.current.keys().next().value!);
    })();
    pendingHistoryStateRef.current.set(key, task);
    try { await task; } finally { pendingHistoryStateRef.current.delete(key); }
  }

  /** Persist one History visit for a query snapshot, preserving queue ordering. */
  async function writeHistoryVisit(queryXmlSnapshot: string, stateUrlSnapshot: string, action: { operator: "+" | "-"; xpath: string; value?: string } | null) {
    if (!accessSessionKey || historySessionKeyRef.current !== accessSessionKey) throw new DOMException("History account changed", "AbortError");
    try {
    const visitUrl = new URL(stateUrlSnapshot, window.location.origin);
    // A newly minted visit must not initially save another visit's cursor.
    visitUrl.searchParams.delete("history");
    const response = await clientQueryFavorites( {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "visit", queryXml: queryXmlSnapshot, stateUrl: visitUrl.toString(), historyAction: action }), cache: "no-store",
    });
    const payload = await response.json() as { historyId?: string; error?: string };
    if (!response.ok || !payload.historyId) throw new Error(payload.error ?? `HTTP ${response.status}`);
    if (historySessionKeyRef.current !== accessSessionKey) throw new DOMException("History account changed", "AbortError");
    // Publish the association only if this is still the active query snapshot.
    // A stale queued write may complete after navigation to another query.
    if (historyVisitQueryRef.current === queryXmlSnapshot && serializeFctQuery(workbenchQueryTreeApi.getTree()) === queryXmlSnapshot) {
      historyVisitIdRef.current = payload.historyId;
      setHistoryBookmarkId(payload.historyId);
      setHistoryVisitFailure(null);
    }
    // Persist the URL captured for this exact query visit, not the current URL.
    visitUrl.searchParams.set("history", payload.historyId);
    const currentParams = new URLSearchParams(window.location.search);
    const currentQueryParam = currentParams.get("q");
    const currentQueryXml = currentQueryParam === null ? null : decodeShareQueryParameter(currentQueryParam);
    if (currentQueryXml === queryXmlSnapshot && historyVisitQueryRef.current === queryXmlSnapshot && historyVisitIdRef.current === payload.historyId) {
      currentParams.set("history", payload.historyId);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${currentParams.toString()}${window.location.hash}`);
    }
    await persistChangedHistoryUrl(payload.historyId, visitUrl.toString());
    return payload.historyId;
    } catch (error) {
      if (historySessionKeyRef.current === accessSessionKey && historyVisitQueryRef.current === queryXmlSnapshot && !historyVisitIdRef.current) {
        setHistoryVisitFailure({queryXml:queryXmlSnapshot,sessionKey:accessSessionKey,message:error instanceof Error ? error.message : String(error),revision:queryRefreshRevision});
      }
      throw error;
    }
  }

  /** Commit an actual visit for the exact snapshot before bookmarking.
   * Never pair a new query with an older History ID or force users to navigate
   * away and back. The same queue serializes regular and explicit writes. */
  async function ensureHistoryVisitForBookmark(): Promise<string> {
    const snapshot = queryXml;
    // A visit may have persisted successfully even if its subsequent optional
    // state-URL update failed. Check the exact committed association before
    // retrying; an old rejected queue must not permanently block Bookmarks.
    try { await historyWriteQueueRef.current; }
    catch (error) { browserLog.warn("history.bookmark-flush.retry", error); }
    if (historyVisitQueryRef.current === snapshot && historyVisitIdRef.current)
      return historyVisitIdRef.current;
    const pending = pendingHistoryVisitRef.current;
    if (pending?.queryXml === snapshot) pendingHistoryVisitRef.current = null;
    const url = buildCurrentShareUrl();
    const commit = async () => {
      if (historyVisitQueryRef.current !== snapshot || !historyVisitIdRef.current)
        await writeHistoryVisit(snapshot, url, pending?.queryXml === snapshot ? pending.action : null);
    };
    const queued = historyWriteQueueRef.current.then(commit, commit);
    historyWriteQueueRef.current = queued;
    await queued;
    if (historyVisitQueryRef.current !== snapshot || !historyVisitIdRef.current)
      throw new Error("The query changed while its History visit was being saved. Please bookmark the current query.");
    return historyVisitIdRef.current;
  }

  // Each distinct FCT query gets its own History record. While the root breadcrumb
  // search is visible, coalesce all query/UI changes and persist only the latest
  // snapshot after the search closes. Ribbon/perspective selections are UI-only
  // changes too: they must update the saved visit URL, not just the address bar.
  useEffect(() => {
    if (!urlStateInitialized) return;
    // Not logged in: never record History. Tracking refs stay untouched so the current query is recorded as a fresh visit after login.
    if (!personalStoreReady || templateHistoryFlushRef.current) return;
    const stateUrl = buildCurrentShareUrl();
    const intentKey = JSON.stringify([accessSessionKey,stateUrl,rootSearchExpanded,queryRefreshRevision]);
    if (lastHistoryIntentRef.current === intentKey) return;
    lastHistoryIntentRef.current = intentKey;
    const previousQueryXml = historyVisitQueryRef.current;
    const isNewQuery = previousQueryXml !== queryXml;
    const queryAction = isNewQuery ? deriveHistoryAction(previousQueryXml, queryXml) : null;
    historyVisitQueryRef.current = queryXml;
    if (isNewQuery) {
      // Invalidate the previous visit ID before the asynchronous new visit.
      historyVisitIdRef.current = "";
      setHistoryBookmarkId("");
    }

    const synchronize = async () => {
      if (historySessionKeyRef.current !== accessSessionKey) return;
      try {
        const retryFailedVisit=historyVisitFailure?.queryXml===queryXml && historyVisitFailure.sessionKey===accessSessionKey && historyVisitFailure.revision!==queryRefreshRevision;
        if (isNewQuery || retryFailedVisit) {
          // A failed visit has no persisted identity. Only a new query or
          // explicit refresh may retry it on the same serialized queue.
          if(!isNewQuery && (historyVisitQueryRef.current!==queryXml || historyVisitIdRef.current))return;
          if(retryFailedVisit)setHistoryVisitFailure(null);
          await writeHistoryVisit(queryXml, stateUrl, queryAction);
          return;
        }

        // On initial restoration, keep the selected History item as the cursor.
        // On UI-only state changes, update its URL without creating a new visit.
        const currentId = historyBookmarkId;
        // Never overwrite an older visit's URL with the URL for a newer query
        // while that newer query's History item is still being written.
        if (currentId && historyVisitIdRef.current === currentId && historyVisitQueryRef.current === queryXml) {
          await persistChangedHistoryUrl(currentId, stateUrl);
        }
      } catch (error) {
        browserLog.warn("history.synchronization.failed", error);
      }
    };

    if (rootSearchExpanded) {
      // No History writes while the root search field is visible. Only create a
      // pending snapshot once a query changes, then replace it with the latest
      // query/state whenever more changes occur.
      if (isNewQuery || pendingHistoryVisitRef.current) {
        const pendingPreviousXml = pendingHistoryVisitRef.current?.queryXml ?? previousQueryXml;
        pendingHistoryVisitRef.current = { queryXml, stateUrl, action: deriveHistoryAction(pendingPreviousXml, queryXml) };
      }
      return;
    }
    const pending = pendingHistoryVisitRef.current;
    if (pending) {
      pendingHistoryVisitRef.current = null;
      // Persist the final coalesced snapshot, not a separately reconstructed
      // value. Intermediate snapshots are discarded when the ref is cleared.
      const persistLatest = async () => {
        if (historySessionKeyRef.current !== accessSessionKey) return;
        if (rootSearchExpandedRef.current) {
          pendingHistoryVisitRef.current = { queryXml: pending.queryXml, stateUrl: pending.stateUrl, action: pending.action };
          return;
        }
        try {
          await writeHistoryVisit(pending.queryXml, pending.stateUrl, pending.action);
        } catch (error) {
          browserLog.warn("history.synchronization.failed", error);
        }
      };
      historyWriteQueueRef.current = historyWriteQueueRef.current.then(persistLatest, persistLatest);
      return;
    }
    const synchronizeWhenCollapsed = async () => {
      if (historySessionKeyRef.current !== accessSessionKey) return;
      if (rootSearchExpandedRef.current) {
        pendingHistoryVisitRef.current = { queryXml, stateUrl, action: queryAction };
        return;
      }
      await synchronize();
    };
    historyWriteQueueRef.current = historyWriteQueueRef.current.then(synchronizeWhenCollapsed, synchronizeWhenCollapsed);
    // Do not cancel queued writes in effect cleanup; pending History is flushed
    // when the root breadcrumb search field closes.
  }, [urlStateInitialized, personalStoreReady, queryXml, queryRevision, queryRefreshRevision, historyBookmarkId, selectedEndpointId, selectedFacet, propertiesPage, classesPage, graphsPage, rolesPage, findEndpointsEnabled, centralTab, workspaceTab, queryTreeOpen, showResultBadges, querySourceFormat, defaultLeftTab, focusListOrder, focusWidgetsSuppressed, resultsUiPage, groupUiPage, groupBatchSize, groupBatchOffset, resultsPageSize, selectedUri, graphText, graphAutoFill, rdfSourceUrl, rdfTargetGraph, savedSearchDraft, savedUriDraft, selectedNamePropertyUris, rootSearchExpanded, authSession, accessSessionKey, selectedSignalMode, viewPanel, selectedViewUri, selectedViewLabel, viewProvider, selectedAnalysisUri, selectedAnalysisLabel, analyzeHistogram]);

  // The graph text box may contain an unapplied draft distinct from the query's graph binding.
  // Restore that draft after the query-graph synchronization effect has run once.
  useEffect(() => {
    if (!urlStateInitialized || restoredGraphTextRef.current === null) return;
    setGraphText(restoredGraphTextRef.current);
    restoredGraphTextRef.current = null;
  }, [urlStateInitialized, queryRevision]);

  const activeViewPropertyFilters = getActiveViewPropertyFilters(queryTree);
  // In Groups mode the carrier itself is the selected relationship. Its
  // siblings (not the children of its <view>) remain the Group-by options.
  const groupingScope = findGroupCarrier(queryTree);
  const groupCandidates = getActiveViewPropertyFilters(queryTree);
  const groupPropertyCandidates = groupCandidates.filter((node) => node.name === "property");
  const groupRoleCandidates = getActiveViewRoleFilters(queryTree);
  const rdfTypePropertyNode = groupPropertyCandidates.find((node) => node.attributes.iri === RDF_TYPE_URI);
  const groupByOptions: GroupByOption[] = [
    { key: "", uri: "", direction: "forward", label: "none", nodeId: "" },
    // RDF type is permanent dropdown furniture, but it uses the ordinary forward-property grouping path.
    ...(rdfTypePropertyNode?.attributes.exclude?.trim().toLowerCase() === "yes" ? [] : [{ key: `forward:${RDF_TYPE_URI}`, uri: RDF_TYPE_URI, direction: "forward" as const, label: "Category", nodeId: rdfTypePropertyNode?.id ?? "group-by-rdf-type" }]),
    ...groupPropertyCandidates.flatMap((node) => {
      const uri = node.attributes.iri;
      if (typeof uri !== "string" || !uri || uri === RDF_TYPE_URI || node.attributes.exclude?.trim().toLowerCase() === "yes") return [];
      return [{ key: `forward:${uri}`, uri, direction: "forward" as const, label: relationshipNodeTitle(node), nodeId: node.id }];
    }),
    // Only reverse-role nodes explicitly selected in Focus belong in Group By.
    // A <property-of> ancestor that merely contains the active <view> is a
    // navigation/scope breadcrumb, not a checked relationship selection.
    ...groupRoleCandidates.flatMap((node) => {
      const uri = node.attributes.iri;
      if (typeof uri !== "string" || !uri || node.attributes.exclude?.trim().toLowerCase() === "yes") return [];
      return [{ key: `reverse:${uri}`, uri, direction: "reverse" as const, label: `${relationshipNodeTitle(node)} of`, nodeId: node.id }];
    }).filter((option, index, all) => all.findIndex((candidate) => candidate.key === option.key) === index),
    ...activeTransportedFacets(queryTree).filter(alias => alias.descendant).map(alias => ({
      key: `alias:${alias.id}`, uri: alias.target.attributes.iri,
      direction: alias.target.name === "property-of" ? "reverse" as const : "forward" as const,
      label: transportedPathLabel(alias.path),
      nodeId: alias.href, anchorId: alias.id, parentId: alias.parentId,
    })),
  ];
  const selectedGroupByOption = groupByOptions.find((option) => option.key !== "" && option.key === groupByPropertyUri) ?? null;
  // The FCT relationship, not the restored centerTab preference, determines
  // whether Browse is grouped. Restore this after History/share URL hydration
  // without clobbering intentional Code/Chat transitions.
  useEffect(() => {
    if (!urlStateInitialized || workspaceTab !== "browse") return;
    if (groupByPropertyUri && centralTab === "results") setCentralTab("groups");
    else if (!groupByPropertyUri && centralTab === "groups") setCentralTab("results");
  }, [urlStateInitialized, workspaceTab, groupByPropertyUri, centralTab, setCentralTab]);

  // Options are a transient, async projection of the current FCT scope.
  // Missing options must NEVER remove group="true" from the live query.
  // Explicit Group-by controls alone may call setGroupByPropertyUri("").
  useEffect(() => {
    if (groupByBeforeCodeViewRef.current && centralTab !== "view-query" && groupByOptions.some((option) => option.key === groupByBeforeCodeViewRef.current)) {
      groupByBeforeCodeViewRef.current = "";
    }
  }, [centralTab, groupByOptions.map((option) => option.key).join("|")]);
  
  
  
  
  const groupMemberRequestStates = useRef(new Map<string, "loading" | "loaded">());
  // Counts are derived from the member rows loaded for each visible group.
  // Keep the index and cards in the same descending-count order.
  // Order the WHOLE loaded set with the canonical comparator before paging, so page N of the cards, the group
  // index, and the grouped Personal facet widget (same comparator, same query) all list values in one order.
  const orderedGroupValues = groupValues.slice().sort(compareGroupValues);
  const pageGroupValues = orderedGroupValues.slice(groupUiPage * resultsPageSize, (groupUiPage + 1) * resultsPageSize);
  const visibleGroupValues = pageGroupValues;
  const groupedPersonalFacetUri = selectedGroupByOption?.direction === "forward"
    && selectedGroupByOption.uri !== RDF_TYPE_URI
    && personalWidgets.some((widget) => widget.uri === selectedGroupByOption.uri && !widget.excluded &&
      (!selectedGroupByOption.anchorId || widget.anchor?.id === selectedGroupByOption.anchorId))
    ? selectedGroupByOption.uri
    : null;
  const isGroupByCategory = selectedGroupByOption?.direction === "forward" && selectedGroupByOption.uri === RDF_TYPE_URI;
  const groupedRoleUri = selectedGroupByOption?.direction === "reverse"
    ? selectedGroupByOption.uri
    : null;
  const groupedFacetActive = Boolean(groupedPersonalFacetUri || groupedRoleUri || isGroupByCategory);

  // Entering Group by mode selects the matching facet pane once. Do not make
  // the pane depend continuously on groupBy state: users must still be able to
  // open Configure while grouping is active.
  useEffect(() => {
    if (!groupedFacetActive) return;
    setDefaultLeftTab("personal");
  }, [groupedFacetActive, isGroupByCategory, groupedPersonalFacetUri]);


  useEffect(() => {
    const pendingKey = pendingGroupScrollRef.current;
    if (!pendingKey || centralTab !== "groups") return;
    const target = groupCardRefs.current.get(pendingKey);
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      pendingGroupScrollRef.current = null;
    }
  }, [centralTab, groupUiPage, visibleGroupValues.map(groupValueKey).join("|")]);

  function scrollToGroupForFacetValue(value: FctResult) {
    if (centralTab !== "groups" || !selectedGroupByOption) return;
    const clickedKey = facetValueKey(value);
    let matchIndex = orderedGroupValues.findIndex((groupValue) => facetValueKey(groupValue) === clickedKey);
    // Fall back to the value's identity (URI/text + language) if term-type metadata differs between the two panes.
    if (matchIndex < 0) matchIndex = orderedGroupValues.findIndex((groupValue) => groupValue.uri === value.uri && (groupValue.lang ?? "") === (value.lang ?? ""));
    if (matchIndex < 0) return;
    const groupValue = orderedGroupValues[matchIndex];
    const key = `${selectedGroupByOption.key}::${groupValueKey(groupValue)}`;
    const targetPage = Math.floor(matchIndex / resultsPageSize);
    if (targetPage !== groupUiPage) {
      pendingGroupScrollRef.current = key;
      setGroupUiPage(targetPage);
      return;
    }
    groupCardRefs.current.get(key)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const sourceSparql = sparqlQuery || "# SPARQL will appear after the endpoint returns a query.";
  function navigatePropertyUsage(direction: PropertyUsageDirection, selection?: { value: FctValue; checked: boolean }) {
    // Pivot through the predicate selected in Results. A checkbox binds its
    // Subject/Values item to the new relationship, never the predicate itself.
    const next = propertyUsageNavigation(queryTree, direction, selection, selectedUri);
    if (next === queryTree) {
      toast.add({ title: "Select a property first", description: "Select a predicate resource in Results before navigating.", type: "error" });
      return;
    }
    replaceQueryTree(next);
    setCentralTab("results");
    setWorkspaceTab("browse");
  }
  // Kind menu state belongs to the active FCT view; its selected values also
  // survive component remounts and are carried by shareable view attributes.
  const [configurePropertyKind,setConfigurePropertyKindState]=useState("all");
  const [configureRoleKind,setConfigureRoleKindState]=useState("all");
  const kindsRevision = useSyncExternalStore(subscribeMaestroKinds, getMaestroKindsRevision, getMaestroKindsRevision);
  const propertyKindRevision = configurePropertyKind === "all" ? 0 : kindsRevision;
  const roleKindRevision = configureRoleKind === "all" ? 0 : kindsRevision;
  const activeKindView=useMemo(()=>{
    const find=(nodes:FctQueryNode[]):FctQueryNode|undefined=>{
      for(const node of nodes){if(node.name==="view")return node;const nested=find(node.children);if(nested)return nested;}
      return undefined;
    };
    return find(queryTree.children);
  },[queryTree]);
  // Share-URL FCT attributes take precedence over local preferences.
  const kindViewKey=`${activeKindView?.id??""}\u0000${activeKindView?.attributes.type??""}\u0000${activeKindView?.attributes["kind-property"]??""}\u0000${activeKindView?.attributes["kind-role"]??""}\u0000${activeKindView?.attributes["kindFilter-property"]??""}\u0000${activeKindView?.attributes["kindFilter-role"]??""}`;
  useEffect(()=>{
    const stored=(direction:"property"|"role")=>{
      try{return window.localStorage.getItem(`maestro:kind:${direction}`)||"all";}catch{return "all";}
    };
    const fromQuery=(direction:"property"|"role")=>{
      const expectedType=direction==="property"?FCT_VIEW_TYPES.PROPERTIES:FCT_VIEW_TYPES.PROPERTIES_IN;
      return activeKindView?.attributes.type===expectedType?activeKindView.attributes[`kind-${direction}`]:undefined;
    };
    const kind=(direction:"property"|"role")=>normalizeMaestroKind(fromQuery(direction)||stored(direction))||"all";
    setConfigurePropertyKindState(kind("property"));
    setConfigureRoleKindState(kind("role"));
  },[kindViewKey]);
  const setConfigureKind=(direction:"property"|"role",kind:string)=>{
    const normalized=kind === "string" ? "text" : kind === "anonymous" ? "anynomous" : kind;
    const filter=maestroKindFilter(normalized);
    if(normalized!=="all" && !filter){
      const message=`Kind ${normalized} requires its complete RDF provider definitions.`;
      if(direction==="property")setPropertyFacetError(message);else setRoleFacetError(message);
      return;
    }
    if(direction==="property"){setConfigurePropertyKindState(normalized);setPropertiesPage(0);}else{setConfigureRoleKindState(normalized);setRolesPage(0);}
    if(typeof window!=="undefined")try{window.localStorage.setItem(`maestro:kind:${direction}`,normalized);}catch{}
    const expectedType=direction==="property"?FCT_VIEW_TYPES.PROPERTIES:FCT_VIEW_TYPES.PROPERTIES_IN;
    if(activeKindView?.attributes.type===expectedType){
      const scoped=workbenchQueryTreeApi.setNodeAttribute(queryTree,activeKindView.id,`kind-${direction}`,normalized==="all"?null:normalized);
      const directionFilter=workbenchQueryTreeApi.setNodeAttribute(scoped,activeKindView.id,`kindFilter-${direction}`,filter||null);
      replaceQueryTree(directionFilter);
    }
  };
  const setConfigurePropertyKind=(kind:string)=>setConfigureKind("property",kind);
  const setConfigureRoleKind=(kind:string)=>setConfigureKind("role",kind);
  // A saved direction's executable condition is authoritative; provider
  // discovery is used only to construct a new condition for a UI preference.
  const resolvedConfigureFilter=(direction:"property"|"role",kind:string)=>{
    if(kind==="all")return "";
    const expectedType=direction==="property"?FCT_VIEW_TYPES.PROPERTIES:FCT_VIEW_TYPES.PROPERTIES_IN;
    if(activeKindView?.attributes.type===expectedType && activeKindView.attributes[`kind-${direction}`]===kind){
      const saved=activeKindView.attributes[`kindFilter-${direction}`];
      if(saved)return saved;
    }
    return maestroKindFilter(kind);
  };
  const propertyKindFilter=resolvedConfigureFilter("property",configurePropertyKind);
  const roleKindFilter=resolvedConfigureFilter("role",configureRoleKind);
  const queryWithoutPagingXml = useCallback(
  (viewType?: FctViewType, sortByCount = false, classTree = false) => {
    const source = ungroupForMembers(queryPopulationTree);
    const findCarrier = (nodes: FctQueryNode[], parentId: string): string | null => {
      for (const node of nodes) {
        if (node.name === "view") return parentId;
        const nested = findCarrier(node.children, node.id);
        if (nested) return nested;
      }
      return null;
    };
    const carrierId = findCarrier(source.children, source.attributes.id ?? "s1") ?? source.attributes.id ?? "s1";
    return serializeFctQuery(setQueryViewAttributes(source, {
      ...(viewType ? { type: viewType } : {}),
      "sort-asc": null,
      "sort-desc": sortByCount && !classTree ? `COUNT(DISTINCT ?${carrierId})` : null,
      kind: viewType === FCT_VIEW_TYPES.PROPERTIES ? configurePropertyKind
        : viewType === FCT_VIEW_TYPES.PROPERTIES_IN ? configureRoleKind : null,
      kindFilter: (viewType === FCT_VIEW_TYPES.PROPERTIES ? propertyKindFilter
        : viewType === FCT_VIEW_TYPES.PROPERTIES_IN ? roleKindFilter : "") || null,
      "kind-property": null, "kind-role": null, "kindFilter-property": null, "kindFilter-role": null,
      // tree="yes" adds every superclass up to the root, so the view returns one row per
      // (class, parent) edge and needs a much larger window than the flat list.
      limit: String(viewType === FCT_VIEW_TYPES.CLASSES ? leftWidgetLimits.categories
        : viewType === FCT_VIEW_TYPES.PROPERTIES ? leftWidgetLimits.properties
        : viewType === FCT_VIEW_TYPES.PROPERTIES_IN ? leftWidgetLimits.roles
        : viewType === FCT_VIEW_TYPES.GRAPHS ? leftWidgetLimits.graphs : leftPanelLimit),
      offset: "0",
      ...(classTree ? { tree: "yes" } : {}),
    }));
  },
  [queryPopulationTree, leftPanelLimit, leftWidgetLimits.categories, leftWidgetLimits.properties, leftWidgetLimits.roles, leftWidgetLimits.graphs, configurePropertyKind, configureRoleKind, propertyKindFilter, roleKindFilter],
);
  const lastEffectiveLanguageRef = useRef(preferredAlphabetLanguage);
  useEffect(() => {
    if (lastEffectiveLanguageRef.current === preferredAlphabetLanguage) return;
    lastEffectiveLanguageRef.current = preferredAlphabetLanguage;
    if (urlStateInitialized) setQueryRefreshRevision((revision) => revision + 1);
  }, [preferredAlphabetLanguage, urlStateInitialized]);

  // Snapshot the semantic facet requests. Effects depend on their serialized XML,
  // not queryWithoutPagingXml's callback identity (which changes on every tree edit).
  const propertyFacetQueryXml = queryWithoutPagingXml(FCT_VIEW_TYPES.PROPERTIES);
  // The flat Categories list is authoritative in both display modes. Tree mode only changes its arrangement.
  const classFacetQueryXml = queryWithoutPagingXml(FCT_VIEW_TYPES.CLASSES, isGroupByCategory, false);
  const [classFacetsResultKey, setClassFacetsResultKey] = useState("");
  const roleFacetQueryXml = queryWithoutPagingXml(FCT_VIEW_TYPES.PROPERTIES_IN);
  // For broad scans of large public endpoints, use the tested rdfs:label-only
  // alphabet query. Other label predicates in the former 17-way join made the
  // aggregation prohibitively expensive on the Virtuoso DBpedia demo.
  const alphabetLabelUris = "http://www.w3.org/2000/01/rdf-schema#label";
  // The Alphabet system facet queries a clone of the live scope and never
  // constrains its own counts by the currently selected letter.
  const alphabetQueryXml = serializeFctQuery(setQueryViewAttributes(queryPopulationTree, {
    type: FCT_VIEW_TYPES.ALPHABET, index: "", indexLabels: alphabetLabelUris, limit: "26", offset: "0",
  }));
  // Alphabet SPARQL is compiled only when its Code Block source is selected in the center pane.
  const currentView = (() => {
    const seek = (nodes: FctQueryNode[]): FctQueryNode | undefined => {
      for (const node of nodes) {
        if (node.name === "view") return node;
        const child = seek(node.children);
        if (child) return child;
      }
    };
    return seek(queryTree.children);
  })();
  const alphabetIndex = currentView?.attributes.index || "";
  
  
  
  
  
  // Ask FCT for the total independently of the current results page. The
  // count view uses the same active scope and filters, but never the page offset.
  const queryCountXml = serializeFctQuery(
    setQueryViewAttributes(queryPopulationTree, { type: FCT_VIEW_TYPES.TEXT, limit: "1000", offset: "0" }),
  );

  const resultsEnrichmentCacheRef = useRef(new BoundedValueCache<ScopeValue[]>(2500, 8 * 1024 * 1024));
  
  
  
  
  // Re-parsing our own serialized XML for its root address introduced an
  // independent DOMParser failure gate. The query-tree root owns addr; clones
  // used for counting and Results retain that same execution address.
  const queryGraphServer = graphRegistryReady ? authoritativeServerUrl : null;
  const resultsRequestScopeKey = JSON.stringify([queryGraphServer ?? "", queryCountXml, queryRefreshRevision, resultsBatchSize]);
  const [resultsRequestCursor,setResultsRequestCursor] = useState<{scopeKey:string;offset:number}|null>(null);
  const activeResultsRequestOffset = resultsRequestCursor?.scopeKey === resultsRequestScopeKey ? resultsRequestCursor.offset : resultsOffset;
  const previousResultsRequestScopeRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    const previous = previousResultsRequestScopeRef.current;
    previousResultsRequestScopeRef.current = resultsRequestScopeKey;
    if (urlStateInitialized && previous && previous !== resultsRequestScopeKey) setResultsRequestCursor({scopeKey:resultsRequestScopeKey,offset:0});
  }, [resultsRequestScopeKey, urlStateInitialized]);
  // Graph auto-fill is optional address enrichment, not graph-server health.
  // An inconclusive/failed discovery must not disable ordinary FCT queries.
  const graphAddress = queryTree.attributes.addr ?? "";
  useEffect(() => { setUriLabelQueryAddr(queryTree.attributes.addr ?? ""); }, [queryTree.attributes.addr]);
  const graphSeparator = graphAddress.indexOf("@");
  const graphAlreadySelected = graphSeparator > 0 && Boolean(graphAddress.slice(0, graphSeparator).trim());
  // Reuse the existing canonical query identity, which excludes pagination.
  // Results page changes must not restart a potentially expensive graph probe.
  const graphProbeIdentity = `${canonicalQueryIdentityXml(populationExecutionXml)}\u0000${queryGraphServer ?? ""}\u0000${queryRefreshRevision}`;
  const [graphProbe, setGraphProbe] = useState<{ identity: string; state: "empty" | "running" | "no-graph" | "error"; error?: string }>({ identity: "", state: "empty" });
  // Resolve by the live query URL first. On logout a newly loaded public
  // registry may assign a different UI ID, but the endpoint remains usable
  // throughout the XState reconciliation and must not blank Browse.
  const selectedRegisteredGraphServer = fctEndpoints.find((endpoint) => queryGraphServer &&
    graphServerUrlMatches(endpoint.url, queryGraphServer, endpoint.schemeInferred)) ??
    fctEndpoints.find((endpoint) => endpoint.id === selectedEndpointId);
  const queryServerMatchesSelection = Boolean(queryGraphServer && selectedRegisteredGraphServer &&
    graphServerUrlMatches(selectedRegisteredGraphServer.url, queryGraphServer, selectedRegisteredGraphServer.schemeInferred));
  const selectedServerProvenHealthy = Boolean(selectedEndpointStatus?.state === "ok" && selectedEndpointStatus.status === 200 &&
    queryGraphServer && graphServerUrlMatches(selectedEndpointStatus.testedUrl ?? "", queryGraphServer));
  const graphHealthReady = Boolean(selectedEndpointId && queryServerMatchesSelection && selectedServerProvenHealthy);
  const endpointReadyForQuery = Boolean(queryGraphServer);
  const sharedExecutionReady = urlStateInitialized && !urlRestoreError && endpointReadyForQuery && !viewActorSnapshot.matches("cancelled");

  const sharedScopeKey = JSON.stringify([queryCountXml, queryGraphServer, queryRefreshRevision]);
  const resultsPresentationReady=useSyncExternalStore(queryViewController.subscribe,()=>queryViewController.isScopeReady("results"),()=>false);
  const groupsPresentationReady=useSyncExternalStore(queryViewController.subscribe,()=>queryViewController.isScopeReady("groups"),()=>false);
  // Synchronize lifecycle evidence before passive producers can execute. The
  // shared query and authenticated account are independent of tab selection.
  useLayoutEffect(() => {
    queryViewController.observeScope("shared", sharedScopeKey, sharedExecutionReady);
    queryViewController.observeScope("results", sharedScopeKey, sharedExecutionReady);
    queryViewController.observeScope("groups", sharedScopeKey, sharedExecutionReady);
  }, [queryViewController, sharedScopeKey, sharedExecutionReady]);
  useEffect(() => {
    if (!urlStateInitialized || !graphHealthReady || !sharedExecutionReady || graphAlreadySelected || graphFieldEditing || !graphAutoFill) return;
    // The probe follows the canonical live FCT scope. A changed search or
    // graph address invalidates earlier results; changing pages does not.
    const controller = new AbortController();
    setGraphProbe({ identity: graphProbeIdentity, state: "running" });
    void (async () => {
      try {
        const response = await maestroQueryFetch("/proxy/api/fct", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "application/json", ...proxyDebugHeaders("graph-preprocess", "GraphPreprocessor") },
          body: JSON.stringify({ queryXml, discoverGraph: true }),
        });
        // Proxy errors outside the discovery branch can be XML. Inspect the
        // HTTP status first so a 504 does not become a misleading JSON error.
        const text = await response.text();
        let data: { graph?: string | null; found?: boolean; error?: string; selection?: string } = {};
        try { data = JSON.parse(text) as typeof data; } catch { /* A non-JSON error body is not a failed graph server. */ }
        if (!response.ok) {
          const timedOut = response.status === 504 || /timed? out|timeout|signal timed out/i.test(data.error ?? "");
          throw new Error(`${timedOut ? "Graph discovery timed out" : "Graph discovery unavailable"} (HTTP ${response.status}): ${sanitizeUpstreamDiagnostic([data.error, text, response.statusText].filter(Boolean).join("; "))}`);
        }
        if (controller.signal.aborted) return;
        if (data.selection === "first-match") {
          browserLog.info("graph.discovery.rank-fallback", { status: 200, optional: true });
        }
        if (!data.found) {
          setGraphProbe({ identity: graphProbeIdentity, state: "no-graph" });
        } else if (data.graph && /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^`\\]+$/.test(data.graph)) {
          // setQueryAttribute('graph') also rewrites the graph portion of addr
          // atomically, preserving the user's authoritative graph server.
          setGraphText(data.graph);
          setQueryAttribute("graph", data.graph);
        } else {
          throw new Error("Graph discovery returned an invalid graph URI.");
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof Error ? error.message : String(error);
          const timeout = /timed? out|timeout|signal timed out/i.test(message);
          browserLog[timeout ? "debug" : "warn"](timeout ? "graph.discovery.timeout" : "graph.discovery.unavailable",
            { status: timeout ? 504 : undefined, optional: true });
          // Do not block the live FCT pipeline: its unscoped/default-dataset
          // query is still valid when automatic graph selection is unavailable.
          setGraphProbe({ identity: graphProbeIdentity, state: "error", error: `${timeout ? "Graph discovery timed out" : "Graph discovery unavailable"}: ${describeUpstreamError(error)}` });
        }
      }
    })();
    return () => controller.abort();
  // The query XML is captured when the canonical identity changes. Paging
  // cannot alter the FCT scope used for graph discovery.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlStateInitialized, graphHealthReady, graphAlreadySelected, graphFieldEditing, graphAutoFill, graphProbeIdentity, sharedExecutionReady]);
  // Graph health and auto-fill are observational, not execution gates.
  // A stale green check, an unavailable health probe, or optional discovery
  // must not block Browse or reset its already-running data pipeline. URL
  // restoration and a selected, registered FCT endpoint remain authoritative.


  // History navigation holds the old pipeline suspended while the RDF History
  // item and potentially a different graph server are being restored.
  const historyRestoreInProgressRef = useRef(false);

  // Query pipeline barrier: cancel prior requests (including scheduler queue),
  // clear their clocks and incomplete statuses before new render effects fetch.
  // A results-page offset changes queryRevision but NOT the semantic query.
  // Never tear down Configure, Categories, or already-loaded batches for paging.
  // Refresh increments the query revision too, even when XML is unchanged.
  useLayoutEffect(() => {
    if (historyRestoreInProgressRef.current || operations.controller.getSnapshot().query.globallyCancelled) return;
    abortQueryScopedMaestroQueries();
    resumePendingMaestroQueries();

    resetMaestroIncompleteResults();
    // Clear visible data immediately, not after the next request settles.
    setResults([]);
    setResultsTotalCount(null);
    setResultsPageMatchCount(0);
    setResultsPageComplete(false);
    resultsLoadedQueryIdentityRef.current = "";
    resultsBatchRequestPending.current = false;
    // Aborted promises deliberately cannot publish to the replacement query.
    // Clear their old loading flags at this atomic query boundary, too.
    setIsSearching(false);
    setIsCountingResults(false);
    setGroupValues([]);
    setGroupMembers({});
    setGroupValuesError("");
    setPropertyFacetError("");
    setRoleFacetError("");
    setClassFacetError("");
    setIsLoadingProperties(endpointReadyForQuery);
    setIsLoadingRoles(endpointReadyForQuery);
    setIsLoadingClasses(endpointReadyForQuery);
    setIsLoadingCategoryTree(endpointReadyForQuery && categoriesTreeMode);
    // The Alphabet effect, not query-tree initialization, owns its loading
    // state. In particular, a canceled prior request must not leave letters
    // disabled while the next ASK preflight is being scheduled.
    // Alphabet retains its own query-scoped counts across letter toggles.
  // A registry ID may change on logout while the graph-server URL stays the
  // same. Never clear results or reset clocks for that administrative change.
  }, [queryCountXml, queryGraphServer, queryRefreshRevision]);


  
  // Selection is enough to initiate health verification. The selected entry
  // may be restored from local preferences *before* an empty FCT query gets an
  // addr; do not make that missing addr prevent the only check that would
  // reveal whether the server is usable. Once addr exists, its URL wins over
  // any stale preference until the selection actor catches up.
  useEffect(() => {
    const target = resolveSelectedGraphHealthTarget(fctEndpoints, selectedEndpointId, queryGraphServer);
    if (!target) return;
    const { endpoint: selected, testedUrl } = target;
    const previous = endpointStatuses[selected.id];
    if (previous?.state === "ok" && previous.status === 200 &&
        graphServerUrlMatches(previous.testedUrl ?? "", testedUrl)) return;
    // The URL is the actual server identity. Changing the selected server
    // starts a fresh probe, without restarting on query edits or pagination.
    const probeKey = `${selected.id}\u0000${testedUrl}`;
    if (lastPreflightRef.current === probeKey || preflightInFlightRef.current === probeKey) return;
    lastPreflightRef.current = probeKey;
    preflightInFlightRef.current = probeKey;
    setEndpointChecksCompleted(0);
    setEndpointChecksTotal(3);
    setIsCheckingEndpoints(true);
    const operationClock = createMaestroOperationClock();
    setEndpointCheckClock(operationClock);
    void (async () => {
      try {
        // Bounded retries absorb a cold proxy startup. They use the existing
        // FCT health route; they never run a Results query or change addr.
        let health: EndpointStatus | undefined;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (attempt > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, attempt * 900));
          if (preflightInFlightRef.current !== probeKey) return;
          health = await checkSelectedGraphServer(selected, false, testedUrl, operationClock);
          if (preflightInFlightRef.current !== probeKey) return;
          setEndpointChecksCompleted(attempt + 1);
          if (health.state === "ok" && health.status === 200) break;
        }
        if (preflightInFlightRef.current !== probeKey) return;
        if (health?.state !== "ok" || health.status !== 200) {
          setEndpointHealthToast({ endpointId: selected.id, message: formatGraphHealthToastMessage(
            health?.state === "probe-error"
              ? `The SPARQL health probe could not verify ${selected.label}'s response.`
              : `Could not confirm that graph server ${selected.label} is available (${health?.state ?? "unknown"}).`,
            health ?? { id: selected.id, status: null, state: "unreachable", testedUrl },
          ) });
        } else {
          setEndpointHealthToast(null);
        }
      } finally {
        operationClock.dispose();
        setEndpointCheckClock(current => current === operationClock ? null : current);
        if (preflightInFlightRef.current === probeKey) {
          preflightInFlightRef.current = "";
          setEndpointChecksCompleted(3);
          setIsCheckingEndpoints(false);
        }
      }
    })();
    // A published health result is observed by the XState health actor, but
    // merely publishing it must not restart the preflight. The source of
    // preflight identity is the resolved selected server and address only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEndpointId, fctEndpoints, queryGraphServer, queryRefreshRevision]);

  // A single grouped FCT alphabet request replaces the old ASK + 26 scalar
  // count-distinct requests. The server returns one (initial, COUNT(DISTINCT
  // focus)) row per available initial, all using the same query snapshot.
  useEffect(() => {
    if (!urlStateInitialized || !resultsPresentationReady) return;
    const controller = new AbortController();
    if (alphabetCountsQueryRef.current !== alphabetQueryXml) {
      alphabetCountsQueryRef.current = alphabetQueryXml;
      setAlphabetCounts({});
    }
    setAlphabetPreflight("checking");
    setIsLoadingAlphabet(false);
    setAlphabetError("");
    if (!queryGraphServer || !endpointReadyForQuery) {
      setAlphabetOperationClock(null);
      setAlphabetPreflight("unavailable");
      return () => controller.abort();
    }
    const operationClock = createMaestroOperationClock();
    setAlphabetOperationClock(operationClock);
    setIsLoadingAlphabet(true);
    void (async () => {
      try {
        const response = await cachedFetchFct("/proxy/api/fct", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: {"x-maestro-view-tab": "results", "x-maestro-view-ribbon": "presentation",  "Content-Type": "text/xml; charset=utf-8", "X-Maestro-Operation-Clock": operationClock.id, ...proxyDebugHeaders("alphabet-counts", "AlphabetGroupedCounts"), ...componentRetryHeaders(retryAlphabet) },
          body: alphabetQueryXml,
        });
        if (!response.ok) throw new Error(`Alphabet aggregate returned HTTP ${response.status}`);
        const payload = await readFctResponse(response);
        if (payload.viewType !== FCT_VIEW_TYPES.ALPHABET)
          throw new Error("Alphabet aggregate was incomplete or had the wrong view type.");
        const counts: Record<string, number> = {};
        for (const row of payload.rows) {
          const letter = row[0]?.value;
          const count = Number(row[1]?.value);
          if (typeof letter !== "string" || !/^[A-Z]$/.test(letter) ||
              !Number.isSafeInteger(count) || count < 0 || counts[letter] !== undefined)
            throw new Error("Alphabet aggregate returned an invalid or duplicated initial count.");
          counts[letter] = count;
        }
        if (controller.signal.aborted) return;
        setMaestroIncompleteResults("alphabet", { incomplete: payload.incomplete, requestId: "", message: payload.warning || payload.sqlMessage || "" });
        setAlphabetCounts(counts);
        setAlphabetPreflight(payload.incomplete || Object.values(counts).some(count => count > 0) ? "available" : "unavailable");
      } catch (error) {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "Could not load alphabet counts.";
        setAlphabetError(message);
        setMaestroIncompleteResults("alphabet", { incomplete: true, requestId: "", message });
        setAlphabetPreflight("unavailable");
        // Preserve last valid counts for the same alphabet scope on failure.
      } finally {
        if (!controller.signal.aborted) setIsLoadingAlphabet(false);
        operationClock.dispose();
        setAlphabetOperationClock(current => current === operationClock ? null : current);
      }
    })();
    return () => {
      controller.abort();
      operationClock.dispose();
      setAlphabetOperationClock(current => current === operationClock ? null : current);
      setIsLoadingAlphabet(false);
    };
  }, [alphabetQueryXml, queryGraphServer, endpointReadyForQuery, queryRefreshRevision, retryAlphabet, resultsPresentationReady]);

  useEffect(() => {
    // Keep the view's persisted index label predicates consistent with changes
    // to the user's selected root search label properties.
    if (alphabetIndex && (currentView?.attributes.indexLabels ?? "") !== alphabetLabelUris) setNodeAttribute("query-view", "indexLabels", alphabetLabelUris);
  }, [alphabetIndex, currentView?.attributes.indexLabels, alphabetLabelUris, preferredAlphabetLanguage]);

  // Keep the active request identity current for stale-response protection, but
  // do not clear widgets merely because arbitrary query state changed. The
  // coordinated clear is invoked only by the explicit view-navigation actions.
  useLayoutEffect(() => {
const queryIdentity = `${queryGraphServer ?? ""}\u0000${queryCountXml}`;
activeQueryIdentityRef.current = queryIdentity;
}, [queryCountXml, queryGraphServer]);

useEffect(() => {
  if (!urlStateInitialized || !endpointReadyForQuery) return;
  // Registry IDs change across sessions. Only the executable FCT addr and
  // query itself should count as a new Browse scope for reset/page navigation.
  const nextIdentity = `${queryGraphServer}\u0000${queryCountXml}`;
  const previousIdentity = previousResultsQueryIdentityRef.current;

  previousResultsQueryIdentityRef.current = nextIdentity;

  // Keep the initial load; reset only when an existing query changes.
  if (!previousIdentity || previousIdentity === nextIdentity) return;

  setResultsUiPage(0);
  setResults([]);
  resultsLoadedQueryIdentityRef.current = "";
  resultsBatchRequestPending.current = false;
  setResultsPageMatchCount(0);
  setResultsPageComplete(false);
  setResultsTotalCount(null);
  setSelectedUri("");
  setDescribedRecord([]);
  setRecordDescriptionPage(0);
  setSparqlQuery("");
  setSparqlExecutionAddr("");
  setSearchError("");

  // The request cursor is scoped independently from the live FCT tree. A new
  // query scope resets it in the layout phase; page navigation never mutates
  // the authoritative query or restarts unrelated query consumers.
}, [
  queryResultsXml,
  queryGraphServer,
  urlStateInitialized,
  endpointReadyForQuery,
  resultsOffset,
]);

  function clearWidgetsForViewChange() {
    setResultsUiPage(0);
    setResults([]);
    resultsLoadedQueryIdentityRef.current = "";
    resultsBatchRequestPending.current = false;
    setResultsPageMatchCount(0);
    setResultsPageComplete(false);
    setResultsTotalCount(null);
    // A navigation has not yet started either request. Do not retain loading
    // flags from the old query while the new FCT addr/XState scope reconciles.
    // Each Results/count effect turns its own flag on when it actually starts.
    setIsCountingResults(false);
    setIsSearching(false);
    setSearchError("");
    setSparqlQuery("");
  setSparqlExecutionAddr("");
    setSelectedUri("");
    setDescribedRecord([]);
    setIsDescribing(false);

    // Keep the persistent facet widget shells/headers; clear only their data.
    // Keep the last successful Configure lists visible while replacement requests
    // load. A transient health failure must not remove the Configure buttons.
    setClassFacets([]); setClassTreeEdges([]);
    setGraphFacets([]);
    setPropertyFacetSparql("");
    setRoleFacetSparql("");
    setPropertyFacetError("");
    setClassFacetError("");
    setRoleFacetError("");
    setIsLoadingProperties(endpointReadyForQuery);
    setIsLoadingClasses(endpointReadyForQuery);
    setIsLoadingRoles(endpointReadyForQuery);
    setIsLoadingGraphs(endpointReadyForQuery);

    setGroupUiPage(0);
    setGroupBatchOffset(0);
    setGroupHasMoreBatches(false);
    setGroupValues([]);
    setGroupValuesLoading(false);
    setGroupValuesError("");
    setGroupMembers({});
    setFocusWidgetsSuppressed(true);
    setPersonalWidgets([]);

    replaceFacetAutofillCandidates("property", []);
    replaceFacetAutofillCandidates("property-in", []);
    setFacetAutofillCandidates({ property: [], "property-in": [] });

    /* The new query scope resets the Results request cursor without editing the FCT tree. */
  }

  function navigateToPropertyPath(targetId: string) {
    const path = getPropertyPath();
    const currentPathId = path[path.length - 1]?.id ?? "query-root";
    if (targetId !== currentPathId) clearWidgetsForViewChange();
    navigateToPropertyPathRaw(targetId);
  }

  /** Root breadcrumb action, shared by its button and the Refresh fallback. */
  function handleRootBreadcrumbClick() {
    clearTutorialPreview();
    setDefaultLeftTab("personal");
    navigateToPropertyPath("query-root");
  }

  /** Use the breadcrumb's single navigation path for relationship crumbs. */
  function handleBreadcrumbClick(targetId: string) {
    clearTutorialPreview();
    setDefaultLeftTab("personal");
    navigateToPropertyPath(targetId);
  }

  /** Home always starts a fresh query pipeline, even if already at Home.
   * Reset the old transport and counters synchronously, before changing the
   * query tree; the revision also invalidates requests when the XML is equal. */
  function resetHomeQuery() {
    resumeMaestroPage();
    abortQueryScopedMaestroQueries();

    resetMaestroIncompleteResults();
    setIsLoadingAlphabet(false);
    setAlphabetPreflight("checking");
    setAlphabetCounts({});
    setAlphabetError("");
    alphabetCountsQueryRef.current = "";
    clearWidgetsForViewChange();
    resetQueryStore();
    setQueryRefreshRevision((revision) => revision + 1);
  }

  /** New root text search for RDF classes, initiated by the Categories header. */
  function startCategoryNameSearch() {
    // Search for classes by rdfs:label and then show their rdf:type subjects.
    // Preserve the selected graph server, but search across all of its graphs.
    const address = queryTree.attributes.addr ?? "";
    const server = address.includes("@") ? address.slice(address.indexOf("@") + 1) : "";
    const existingView = findQueryNode(queryTree.children, "query-view");
    const nextView: FctQueryNode = existingView
      ? clearFctSortAttributes(setMainBrowseViewType(existingView, FCT_VIEW_TYPES.TEXT))
      : { id: "query-view", name: "view", attributes: { type: FCT_VIEW_TYPES.TEXT, limit: "30", offset: "0" }, children: [] };
    resetHomeQuery();
    replaceQueryTree({
      ...queryTree,
      attributes: { ...queryTree.attributes, addr: `$ALL$@${server}` },
      children: [
        { id: "query-text", name: "text", text: "", attributes: { property: RDFS_LABEL_URI, exact: "false", type: "class" }, children: [] },
        { id: "query-category-type-role", name: "property-of", attributes: { iri: RDF_TYPE_URI }, children: [nextView] },
      ],
    });
    setSelectedNamePropertyUris([RDFS_LABEL_URI]);
    setSelectedSearchResourceTypes(["class"]);
    setSelectedSignalMode("name");
    selectedSignalModeRef.current = "name";
    searchDraftRef.current = "";
    setSearchDraft("");
    setSavedSearchDraft("");
    setDefaultLeftTab("personal");
    setCentralTab("results");
    setRootSearchExpanded(true);
    setNamePropertyMenuOpen(false);
    requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[aria-label="Search results"]')?.focus());
  }

  /** X: stop transport/queue work without refreshing or discarding loaded data. */
  function cancelMaestroPage() {
    // Latch before any observers, finalizers or deferred UI work can run.
    operations.controller.send({ type: "GLOBAL_CANCEL" });
    stopPendingMaestroQueries();
    setPersonalWidgets((current) => current.map(widget => widget.loading ? { ...widget, loading: false } : widget));
    setIsLoadingProperties(false);
    setIsLoadingRoles(false);
    setIsLoadingClasses(false);
    setIsLoadingCategoryTree(false);
    setIsLoadingGraphs(false);
    setIsLoadingAlphabet(false);
    setIsSearching(false);
    setIsCountingResults(false);
    setGroupValuesLoading(false);
    setLoadingRecordGraphs(false);
    setLoadingRecordAuthors(false);
    setIsLoadingRecordPolicy(false);
    setIsDescribing(false);

    navigationTransactions.cancel();
    facetRequests.reset();
    if (queryContextController.getSnapshot().value === "validating") queryContextController.clear();
    analyzeDiscoveryController.cancel();
    analysisProjectionController.cancel();
    browseValidationRequestRef.current?.abort();
    for (const controller of recordFormatterAbortControllersRef.current) controller.abort();
    recordLocalRerenderControllerRef.current?.abort();
    for (const controller of groupMemberRequestControllers.current.values()) controller.abort();
    groupMemberRequestControllers.current.clear();
    recordLifecycle.cancelPending();
    countController.cancel();
    viewDiscoveryController.cancel();
    viewRenderController.send({ type: "CATALOG_CANCELLED", key: viewRenderInputKey });
    if (providerCatalogKey) providerCatalogController.send({ type: "CATALOG_CANCELLED", key: providerCatalogKey });
    setIsValidatingRecord(false);
    setConfigureQueryTransition(false);
    resultsBatchRequestPending.current = false;
  }

  /** Re-execute every query-backed canvas surface without navigating or changing the browser URL. */
  function reexecuteCanvasState() {
    refreshQuery();
    setQueryRefreshRevision((revision) => revision + 1);
    setSearchPipelineRun((revision) => revision + 1);
  }

  /** Toolbar Refresh repeats the current query, checking only a non-green server. */
  function resumeMaestroPage() {
    if (!operations.controller.getSnapshot().query.globallyCancelled) return;
    resumePendingMaestroQueries();
    operations.controller.send({ type: "GLOBAL_RESUME" });
  }
  async function refreshMaestroPage() {
    const wasCancelled=operations.controller.getSnapshot().query.globallyCancelled;
    resumeMaestroPage();
    if(wasCancelled && authSession && !personalPoliciesReady && !loginTesting) void handleRetryPersonalInitialization();
    const selected = fctEndpoints.find((item) => item.id === selectedEndpointId);
    if (!selected) return;
    if (!selectedServerProvenHealthy) {
      const health = await checkSelectedGraphServer(selected);
      if (health.state !== "ok" || health.status !== 200) {
        setEndpointHealthToast({ endpointId: selected.id, message: formatGraphHealthToastMessage(
          `Could not verify graph server ${selected.label}.`, health,
        ) });
        return;
      }
      setEndpointHealthToast(null);
    }
    reexecuteCanvasState();
  }

  function refreshCurrentBreadcrumb() {
    const activeBreadcrumbButton = activeBreadcrumbButtonRef.current;
    if (activeBreadcrumbButton) {
      activeBreadcrumbButton.click();
      return;
    }
    const activeCrumb = displayedBreadcrumbPath[activeBreadcrumbIndex];
    if (activeCrumb) handleBreadcrumbClick(activeCrumb.id);
    else handleRootBreadcrumbClick();
  }

  function moveViewToSibling(currentFocusId: string, targetId: string) {
    if (currentFocusId !== targetId) clearWidgetsForViewChange();
    moveViewToSiblingRaw(currentFocusId, targetId);
  }
  
  
  // A short SPARQL result batch is the signal that this result stream has ended.
  // The separate scalar count is used for the overall pager, not as a substitute
  // for the actual result bindings returned by the current page query.
  
  // The FCT Results request is paged, so a short batch only says that this
  // page is the end of the stream; it must not override a larger scalar count
  // for the whole query (e.g. 930 matches but 14 rows in the current FCT view).
  // Use the completed result stream only as a fallback when scalar counting is
  // unavailable, and never let a stale/partial batch lower a valid total.
  const effectiveResultsTotalCount = resultsTotalCount === null
    ? (resultsPageComplete ? results.length : null)
    : Math.max(resultsTotalCount, results.length);
  const { blankNodeContext, chooseBlankNodeSibling, explicitBlankNodeAnchor, setExplicitBlankNodeAnchor, blankNodeResponse, setBlankNodeResponse, activeBlankNodeTab, setActiveBlankNodeTab, describedRecord, setDescribedRecord, describedRecordUri, setDescribedRecordUri, recordDescriptionSnapshot, setRecordDescriptionSnapshot, selectedRecordCategory, setSelectedRecordCategory, recordFacetsOnly, setRecordFacetsOnly, includeLinkedData, setIncludeLinkedData, linkedDataImportGraph, setLinkedDataImportGraph, linkedDataImportError, setLinkedDataImportError, recordGraphs, setRecordGraphs, selectedRecordGraph, setSelectedRecordGraph, selectedRecordAuthor, setSelectedRecordAuthor, recordGraphError, setRecordGraphError, loadingRecordGraphs, setLoadingRecordGraphs, loadingRecordAuthors, setLoadingRecordAuthors, recordAuthorError, setRecordAuthorError, recordGraphAuthors, setRecordGraphAuthors, recordGraphOptions, graphsInSelectedFamily, recordAuthors, recordGraphFamily } = useRecordCoreState();
  const { recordPolicies, setRecordPolicies, recordPolicy, setRecordPolicy, selectedRecordTemplateUri, setSelectedRecordTemplateUri, manualRecordFormatSelectionRef } = useRecordFormatSelection();
  // Format choices belong to the selected Category (rdf:type), never to an individual record.
  // Explicitly checked Categories take precedence when a resource has several types.
  const recordFormatCategory = (): string => {
    const path = getPropertyPath();
    const scopeId = path[path.length - 1]?.id ?? null;
    return resolveRecordFormatCategory(getClassesAtNode(scopeId), describedRecord);
  };
  const setRecordFormatPinned = (pinned: boolean) => {
    if (!recordFormatMemory.setPinned(pinned)) return;
    try { queryTreeHeightDbRef.current?.transaction("preferences", "readwrite").objectStore("preferences").put(pinned, "record-format-pinned"); }
    catch (error) { browserLog.warn("record.format.pin-persist-failed", error); }
  };
  const recordFormatMemoryEnabled = recordFormatMemory.isPinned;
  const captureRecordFormatMode = recordFormatMemory.captureMode;
  const recordFormatPreferenceKey = (kind: "policy" | "template"): string => {
    if (!recordFormatMemoryEnabled()) return "";
    const category = recordFormatCategory();
    return category ? `record-${kind}-category:${category}` : "";
  };
  
  
  
  const { recordValidation, setRecordValidation, isValidatingRecord, setIsValidatingRecord } = useRecordValidationState(recordLifecycle);
  const { formattedRecordHtml, setFormattedRecordHtml, formattedRecordButtonsHtml, setFormattedRecordButtonsHtml, recordFormatPreviews, setRecordFormatPreviews, recordFormatMenuOpen, setRecordFormatMenuOpen, recordControlsOpen, setRecordControlsOpen, recordFormatError, setRecordFormatError, bookmarkQueryDebugOpen, setBookmarkQueryDebugOpen, bookmarkQueryDebug, setBookmarkQueryDebug, recordServices, setRecordServices, recordServiceTab, setRecordServiceTab, recordServiceResults, setRecordServiceResults, recordServiceArguments, setRecordServiceArguments, recordServiceDom, setRecordServiceDom, recordDebug, setRecordDebug, activeServiceRecordRef, formattedRecordContainerRef } = useRecordPresentationState(recordLifecycle);
  const recordServiceInvocationRef = useRef(new Map<string,{controller:AbortController;clock:MaestroOperationClock}>());
  /** Download the RDF triples in the exact DESCRIBE snapshot shown in Record. */
  const downloadRecordDescribe = (format: RecordExportFormat = "ntriples") => downloadRecordDescribeSnapshot(
    recordDescriptionSnapshot,
    currentRecordDescriptionKey,
    selectedUri, format, recordDownloadTitle(describedRecord, selectedUri),
  );
  const { recordDescriptionPage, setRecordDescriptionPage, recordDescriptionPageSize, setRecordDescriptionPageSize, recordDescriptionQueryLimit, setRecordDescriptionQueryLimit, pendingRecordDescriptionLimit, setPendingRecordDescriptionLimit, pendingCenterBatchLimit, setPendingCenterBatchLimit, pendingLeftPanelLimit, setPendingLeftPanelLimit, pendingGroupsBatchLimit, setPendingGroupsBatchLimit } = useRecordPageSettings();
  const previousSettingsRevisionRef = useRef<string | null>(null);
  useEffect(() => {
    const semanticRevision = `${queryCountXml}\u0000${queryRefreshRevision}`;
    if (previousSettingsRevisionRef.current === null) {
      previousSettingsRevisionRef.current = semanticRevision;
      return;
    }
    if (previousSettingsRevisionRef.current === semanticRevision) return;
    previousSettingsRevisionRef.current = semanticRevision;
    if (pendingRecordDescriptionLimit !== null) {
      setRecordDescriptionQueryLimit(pendingRecordDescriptionLimit);
      setPendingRecordDescriptionLimit(null);
    }
    if (pendingCenterBatchLimit !== null) {
      setPendingCenterBatchLimit(null);
      // Apply the preference to the live view when another query change occurs.
      setResultsPage(pendingCenterBatchLimit, 0);
    }
    if (pendingLeftPanelLimit !== null) {
      setLeftPanelLimitState(pendingLeftPanelLimit);
      setGraphsPage(0);
      setPendingLeftPanelLimit(null);
    }
    if (pendingGroupsBatchLimit !== null) {
      setGroupBatchSize(pendingGroupsBatchLimit);
      setGroupBatchOffset(0);
      setGroupUiPage(0);
      setPendingGroupsBatchLimit(null);
    }
  }, [queryCountXml, queryRefreshRevision, pendingRecordDescriptionLimit, pendingCenterBatchLimit, pendingLeftPanelLimit, pendingGroupsBatchLimit, setResultsPage]);
  
  const RECORD_DESCRIPTION_PAGE_SIZE = recordDescriptionPageSize;
  
  // Record SELECT already applies the preferred-language filter. The exact same
  // rows are used by the table, XSLT formatter, and SHACL validation.
  const displayedRecord = describedRecord;

  // Group visible DESCRIBE triples by predicate and direction: outgoing
  // properties and incoming roles share the same paging sequence.
const describedProperties = Array.from(
  displayedRecord.reduce((grouped, item) => {
    const key = `${item.direction}\u0000${item.property}`;
    const values = grouped.get(key) ?? { property: item.property, direction: item.direction, values: [] as RecordValueTerm[] };
    values.values.push(item);
    grouped.set(key, values);
    return grouped;
  }, new Map<string, { property: string; direction: "property" | "property-of"; values: RecordValueTerm[] }>()),
  ([, item]) => item,
);
// A language change can shrink the visible property count. Clamp the
// displayed page without modifying the complete DESCRIBE snapshot.
const displayedRecordPageCount = Math.max(1, Math.ceil(describedProperties.length / RECORD_DESCRIPTION_PAGE_SIZE));
const displayedRecordPage = Math.min(recordDescriptionPage, displayedRecordPageCount - 1);
const describedPropertyPage = describedProperties.slice(
  displayedRecordPage * RECORD_DESCRIPTION_PAGE_SIZE,
  (displayedRecordPage + 1) * RECORD_DESCRIPTION_PAGE_SIZE,
);
const describedPropertyRows = describedPropertyPage.filter((item) => item.direction === "property");
const describedRoleRows = describedPropertyPage.filter((item) => item.direction === "property-of");
const describedPropertyCount = describedProperties.filter((item) => item.direction === "property").length;
const describedRoleCount = describedProperties.filter((item) => item.direction === "property-of").length;
  
  
  
  
  
  
  
  
  
  
  const [queryConcurrency, setQueryConcurrency] = useState<MaestroConcurrency>(() => readMaestroConcurrency());
  const [queryConcurrencyHydrated, setQueryConcurrencyHydrated] = useState(false);
  const [ribbonDiscoveryLimits,setRibbonDiscoveryLimits]=useState(readRibbonDiscoveryLimits);
  const setRibbonDiscoveryLimit=(key:keyof RibbonDiscoveryLimits,value:number)=>{
    setRibbonDiscoveryLimits(current=>{
      const next={...current,[key]:ribbonDiscoveryLimit(key,value)};
      writeRibbonDiscoveryLimits(next);return next;
    });
  };
  const [widgetTimeouts, setWidgetTimeouts] = useState<Record<MaestroTimeoutCategory, number>>(() => readMaestroWidgetTimeouts());
  
  
  // Group By member rows are not part of the ordinary Results page. Preserve
  // their RDF term type and badge-derived parent when opening their Record.
  const currentRecordIdentity = useMemo(() => {
    const result = results.find(item => item.uri === selectedUri);
    if (result) return result;
    for (const group of Object.values(groupMembers)) {
      const member = group.results.find(item => item.uri === selectedUri);
      if (member) return member;
    }
    return groupValues.find(item => item.uri === selectedUri);
  }, [results, groupMembers, groupValues, selectedUri]);
  // Use only the RDF type already reported by Results, or an explicitly
  // selected bnode value from the current URI Record. Never infer from _: text.
  const recordExplicitAnchor = explicitBlankNodeAnchor !== null && explicitBlankNodeAnchor.label === selectedUri && explicitBlankNodeAnchor.queryXml === queryXml;
  const blankNodeTerm = currentRecordIdentity?.termType === "bnode" || recordExplicitAnchor;
  // Only the Record path consults the blank-node parent. Reuse existing FCT
  // bindings and original Results columns; never start a Results probe.
  const blankNodePath = blankNodeTerm ? getPropertyPath() : [];
  const existingBlankNodeAnchor = blankNodeTerm ? boundBlankNodeAnchorFromFct(queryTree, blankNodePath) : undefined;
  const blankNodeFocus = blankNodePath.at(-1);
  const parentScopeId = blankNodePath.at(-2)?.id;
  const parentScope = parentScopeId ? findQueryNode(queryTree.children, parentScopeId) : queryTree;
  const resultColumnParent = blankNodeFocus && parentScope && !parentScope.children.some(node => node.name === "value") &&
    existingBlankNodeAnchor?.depth !== blankNodePath.length - 1
    ? blankNodeParentFromResultColumns(currentRecordIdentity?.columns, {
        predicate: blankNodeFocus.uri, direction: blankNodeFocus.name === "property-of" ? "reverse" : "forward", depth: blankNodePath.length - 1,
      }) : undefined;
  const blankNodeAnchor: BNodeRecordAnchor | null = recordExplicitAnchor && explicitBlankNodeAnchor
    ? { parent: explicitBlankNodeAnchor.parent, predicate: explicitBlankNodeAnchor.predicate, direction: explicitBlankNodeAnchor.direction }
    : resultColumnParent ?? existingBlankNodeAnchor ?? null;
  const immediateBlankNodeParent = recordExplicitAnchor || blankNodeAnchor?.depth === blankNodePath.length - 1
    ? blankNodeAnchor?.parent : undefined;
  const recordSelectionScope = [selectedUri, blankNodeTerm ? "bnode" : currentRecordIdentity?.termType ?? "uri", blankNodeAnchor?.parent ?? "", blankNodeAnchor?.predicate ?? "", blankNodeAnchor?.direction ?? "", blankNodeAnchor?.depth ?? "", currentRecordIdentity?.datatype ?? "", currentRecordIdentity?.lang ?? "", queryGraphServer, queryTree.attributes.addr ?? "",
    queryTree.attributes.graph ?? "", queryTree.attributes.inference ?? "", queryTree.attributes["same-as"] ?? "",
    selectedRecordGraph, selectedRecordAuthor, selectedRecordCategory, recordFacetsOnly, includeLinkedData, recordDescriptionQueryLimit, preferredAlphabetLanguage, blankNodeTerm ? JSON.stringify([queryXml, resultsUiPage, resultsPageSize, queryRefreshRevision]) : ""].join("\u0000");
  const currentRecordDescriptionKey = [recordSelectionScope, retryRecord].join("\u0000");
  const recordScopeKey = JSON.stringify([sharedScopeKey,currentRecordDescriptionKey]);
  const recordExecutionReady = useSyncExternalStore(queryViewController.subscribe,
    () => queryViewController.isScopeReady("record"), () => false);
  useLayoutEffect(() => {
    queryViewController.observeScope("record", recordScopeKey, sharedExecutionReady);
  }, [queryViewController,recordScopeKey,sharedExecutionReady]);


  const resultsCountSparql = buildFctCountSparql(queryPopulationTree);
  const rootUriWithoutPath = queryTree.children.some((node) => node.name === "value" && node.attributes.datatype === "uri") &&
    !queryTree.children.some((node) => node.name === "property" || node.name === "property-of");
  const resultsQueryHasStatuses = queryTreeHasStatuses(queryTree);
  const resultsRequestXml = serializeFctQuery(setQueryViewAttributes(queryPopulationTree, {
    type: rootUriWithoutPath ? FCT_VIEW_TYPES.LIST : FCT_VIEW_TYPES.TEXT,
    limit: String(resultsBatchSize),
    offset: String(activeResultsRequestOffset),
    // Normal Results query: no blank-node ancestry projection or preflight.
    // Optional list-values badges remain independent of Record identity.
    badges: getActiveViewRoleFilters(queryTree).length > 0 ? "yes" : "no",
  }));
  // Phase C: keyed graph/query/navigation XState actors orchestrate the
  // existing data-plane. The proxy scheduler remains the request authority.
  const operationGraphKey = queryGraphServer ?? "";
  const [committedResultsOperation,setCommittedResultsOperation]=useState("");
  const operationQueryKey = `${queryGraphServer}\u0000${resultsRequestXml}\u0000order:${orderResults}\u0000${queryCountXml}\u0000${queryRefreshRevision}\u0000${retryResults}\u0000${searchPipelineRun}`;
  const operations = useMaestroOperations({
    graphKey: operationGraphKey,
    graphRegistryReady,
    graphSelected: Boolean(queryGraphServer),
    graphReady: endpointReadyForQuery,
    querySourceReady: endpointReadyForQuery,
    graphFailed: false, // Network health is informative, never an XState execution gate for an explicit addr.
    queryKey: operationQueryKey,
    queryHydrated: urlStateInitialized,
    queryRestoreError: urlRestoreError,
    navigationKey: queryXml,
    navigationUrl: typeof window === "undefined" ? "" : buildCurrentShareUrl(),
    navigationTab: workspaceTab,
    navigationViewPanel: viewPanel,
    navigationIsProvider: Boolean(querySourceAttribute(queryTree)?.startsWith("urn:maestro:providers:")),
    restoringHistory: historyRestoreInProgressRef.current,
  });
  // A cooldown expiry re-executes the current canvas only when its authoritative
  // FCT address still points at the endpoint whose restriction just expired.
  // Explicit user cancellation remains authoritative.
  useEffect(() => subscribeEndpointCooldownExpiry((endpointId) => {
    const endpoint = fctEndpoints.find(item => item.id === endpointId);
    if (!endpoint || !queryGraphServer ||
      !graphServerUrlMatches(endpoint.url, queryGraphServer, endpoint.schemeInferred)) return;
    if (!sharedExecutionReady || operations.controller.getSnapshot().query.globallyCancelled) return;
    reexecuteCanvasState();
  }), [subscribeEndpointCooldownExpiry, fctEndpoints, queryGraphServer, sharedExecutionReady, operations.controller]);
  const canExecuteMaestroQuery = operations.execution.canExecuteQuery;
  // Debug-only control-plane trace for a restored Browse query that never
  // dispatches Results. This is an observation of existing gates, not another
  // lifecycle, request, timer, or source of truth. The compact code contains
  // booleans only: h=hydrated, r=registry, s=selected endpoint, m=query URL
  // matches registry, e=endpoint execution-ready, x=XState execution-ready.
  // Do not log query XML, graph IRIs, registry IDs or credentials.
  const resultsGateTraceCode = [
    `h${Number(urlStateInitialized)}`,
    `r${Number(graphRegistryReady)}`,
    `s${Number(Boolean(selectedEndpointId))}`,
    `m${Number(queryServerMatchesSelection)}`,
    `e${Number(endpointReadyForQuery)}`,
    `x${Number(canExecuteMaestroQuery)}`,
  ].join(".");
  const resultsGateTracePhase = `${operations.execution.graphPhase}.${operations.execution.queryPhase}`;
  const previousResultsGateTraceRef = useRef("");
  useEffect(() => {
    // Settings restore asynchronously from IndexedDB. Keep the first complete
    // gate snapshot available when Debug logging is enabled after hydration.
    if (!browserLogging || (browserLogLevel !== "debug" && browserLogLevel !== "trace")) return;
    const traceIdentity = `${resultsGateTraceCode}|${resultsGateTracePhase}`;
    if (previousResultsGateTraceRef.current === traceIdentity) return;
    previousResultsGateTraceRef.current = traceIdentity;
    browserLog.debug("browse.results.gate", {
      component: "ResultsGate", code: resultsGateTraceCode, kind: resultsGateTracePhase,
    });
  }, [resultsGateTraceCode, resultsGateTracePhase, browserLogging, browserLogLevel]);
  const returnShareUrl = operations.snapshot.navigation.returnUrl || null;
  const returnButtonVisible = operations.snapshot.navigation.returnVisible;
  const historyNavigationPending = operations.snapshot.navigation.historyPending;
  const resultsCountRequestIdentity = `${queryGraphServer ?? ""}\u0000${resultsCountSparql ?? ""}`;
  const completeFirstResultsPage = queryTree.children.some(node => node.name === "view") && resultsPageComplete && activeResultsRequestOffset === 0 &&
    resultsLoadedQueryIdentityRef.current === activeQueryIdentityRef.current;
  // One invoked job per population/count revision. Loading observations and
  // React rendering do not rearm a settled count.
  const [countController] = useState(() => createMaestroViewDiscoveryController<number>());
  const countSnapshot = useSyncExternalStore(countController.subscribe,countController.getSnapshot,countController.getSnapshot);
  const countKey = JSON.stringify([resultsCountRequestIdentity, queryCountXml, queryRefreshRevision, retryResults,retryResultsCount]);
  useEffect(()=>{countController.start();return()=>countController.stop();},[countController]);
  useEffect(() => {
    if (!urlStateInitialized || !endpointReadyForQuery || !canExecuteMaestroQuery || !sharedExecutionReady) return;
    if (completeFirstResultsPage) return;
    countController.discover(countKey, async signal => {
      const countQueryXml = serializeFctQuery(setQueryViewAttributes(queryTree, {
        type: FCT_VIEW_TYPES.COUNT_DISTINCT, limit: "1", offset: "0",
      }));
      const response = await cachedFetchFct("/proxy/api/fct", {
        method: "POST", cache: "no-store", signal,
        headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "application/json", ...proxyDebugHeaders("results-total-count", "ResultsTotalCount"),...componentRetryHeaders(retryResultsCount) },
        body: JSON.stringify({ queryXml: countQueryXml }),
      });
      const data=await readFctResponse(response);
      if(data.viewType!==FCT_VIEW_TYPES.COUNT_DISTINCT)throw new Error("Invalid FCT count-distinct projection.");
      signal.throwIfAborted();setMaestroIncompleteResults("ResultsTotalCount",{incomplete:data.incomplete,requestId:"",message:data.warning||data.sqlMessage||""});
      const total=Number(data.rows[0]?.[0]?.value);
      if(!Number.isSafeInteger(total)||total<0)throw new Error("Virtuoso returned an invalid scalar count.");
      return [total];
    });
  },[countController,countKey,urlStateInitialized,endpointReadyForQuery,canExecuteMaestroQuery,completeFirstResultsPage, sharedExecutionReady]);
  useEffect(()=>{
    if(completeFirstResultsPage){setMaestroIncompleteResults("ResultsTotalCount",{incomplete:false,requestId:"",message:""});setResultsTotalCount(results.length);setIsCountingResults(false);return;}
    if(countSnapshot.context.key!==countKey){setResultsTotalCount(null);setIsCountingResults(false);return;}
    if(countSnapshot.matches("loading")){setIsCountingResults(true);return;}
    setIsCountingResults(false);
    if(countSnapshot.matches("ready"))setResultsTotalCount(countSnapshot.context.items[0]??null);
    else if(countSnapshot.matches("failed")){setResultsTotalCount(null);browserLog.warn("results.count.failed",{error:countSnapshot.context.error});}
  },[countSnapshot,countKey,completeFirstResultsPage,results.length]);
  useEffect(() => {
    if (!resultsPageComplete || activeResultsRequestOffset !== 0 || isSearching || isCountingResults || resultsTotalCount === null || resultsLoadedQueryIdentityRef.current !== activeQueryIdentityRef.current) return;
    if (resultsTotalCount > results.length) {
      setMaestroIncompleteResults("results", { incomplete: true, requestId: "", message: `Results returned ${results.length} distinct rows, but the same-scope count is ${resultsTotalCount}. Refresh or inspect the executed query and raw response.` });
    }
  }, [resultsPageComplete, activeResultsRequestOffset, isSearching, isCountingResults, resultsTotalCount, results.length]);

  // Hydrate from the existing Maestro IndexedDB store (not the live query XML).
  useEffect(() => {
    let disposed = false;
    void initializeMaestroStorage().then(() => {
      if (!disposed) {setWidgetTimeouts(readMaestroWidgetTimeouts());setRibbonDiscoveryLimits(readRibbonDiscoveryLimits());}
    });
    return () => { disposed = true; };
  }, []);

  // Hydrate first, then publish the browser's limits. Login/restore changes
  // trigger a fresh sync; changes in Sheet update the proxy immediately.
  useEffect(() => {
    let disposed = false;
    void initializeMaestroStorage().then(() => {
      if (!disposed) { setQueryConcurrency(readMaestroConcurrency()); setQueryConcurrencyHydrated(true); }
    });
    return () => { disposed = true; };
  }, []);
  useEffect(() => {
    if (!queryConcurrencyHydrated) return;
    void syncMaestroConcurrency(queryConcurrency).catch(error => browserLog.warn("query.quota.sync-failed", error));
  }, [authSession, queryConcurrency, queryConcurrencyHydrated]);
  function changeQueryConcurrency(next: MaestroConcurrency) {
    const updated = { ...next, heavyPerServer: Math.min(next.heavyPerServer, next.lightPerServer) };
    setQueryConcurrency(updated);
    writeMaestroConcurrency(updated);
  }

  function changeWidgetTimeout(category: MaestroTimeoutCategory, seconds: number) {
    const next = { ...widgetTimeouts, [category]: seconds };
    setWidgetTimeouts(next);
    writeMaestroWidgetTimeouts(next);
  }

  
  

  // The authoritative <query> revision, not the asynchronous facet effects,
  // starts both Configure spinners. Keep a short visible interval even when
  // cached FCT responses complete before the next browser paint.
  
  const previousConfigureQueryRevisionRef = useRef(`${queryCountXml}\u0000${queryRefreshRevision}`);
  const previouslyVisibleConfigureButtonsRef = useRef({ properties: false, roles: false });
  useLayoutEffect(() => {
    const semanticRevision = `${queryCountXml}\u0000${queryRefreshRevision}`;
    if (previousConfigureQueryRevisionRef.current === semanticRevision) return;
    previousConfigureQueryRevisionRef.current = semanticRevision;
    setConfigureQueryTransition(true);
    const timer = window.setTimeout(() => setConfigureQueryTransition(false), 450);
    return () => window.clearTimeout(timer);
  }, [queryCountXml, queryRefreshRevision]);

  // Facet arrays can be cleared synchronously with a query change. Retain only
  // the buttons that were visible before that change until the spinner settles.
  if (propertyFacets.length > 0) previouslyVisibleConfigureButtonsRef.current.properties = true;
  if (roleFacets.length > 0) previouslyVisibleConfigureButtonsRef.current.roles = true;
  useEffect(() => {
    if (!configureQueryTransition && !isLoadingProperties) {
      previouslyVisibleConfigureButtonsRef.current.properties = propertyFacets.length > 0;
    }
    if (!configureQueryTransition && !isLoadingRoles) {
      previouslyVisibleConfigureButtonsRef.current.roles = roleFacets.length > 0;
    }
  }, [configureQueryTransition, isLoadingProperties, isLoadingRoles, propertyFacets.length, roleFacets.length]);
  const showConfigureProperties = propertyFacets.length > 0 ||
    (configureQueryTransition && previouslyVisibleConfigureButtonsRef.current.properties);
  const showConfigureRoles = roleFacets.length > 0 ||
    (configureQueryTransition && previouslyVisibleConfigureButtonsRef.current.roles);
  const showPropertiesSpinner = configureQueryTransition || isLoadingProperties;
  const showRolesSpinner = configureQueryTransition || isLoadingRoles;

  // Start the Configure count spinners as soon as the authoritative facet
  // requests change, before the next paint. Waiting for the asynchronous
  // request effects can briefly show counts from the previous query.
  
  useLayoutEffect(() => {
    const identity = `${queryGraphServer ?? ""}\u0000${endpointReadyForQuery ? "ready" : "not-ready"}\u0000${propertyFacetQueryXml}\u0000${roleFacetQueryXml}`;
    if (pendingConfigureFacetIdentityRef.current === identity) return;
    pendingConfigureFacetIdentityRef.current = identity;
    if (endpointReadyForQuery) {
      setIsLoadingProperties(true);
      setIsLoadingRoles(true);
    }
  }, [queryGraphServer, endpointReadyForQuery, propertyFacetQueryXml, roleFacetQueryXml]);

  // Mirror the Group By scroll behavior for Color By, including a selection
  // restored from a share URL after the Map perspective mounts.
  const [colorByScrollTarget, setColorByScrollTarget] = useState<{ direction: string; iri: string } | null>(null);
  useEffect(() => {
    const handleSelection = (event: Event) => {
      const { direction, iri } = (event as CustomEvent<{ direction: string; iri: string }>).detail ?? {};
      if (typeof iri === "string" && iri && ["forward", "reverse", "class", "alias"].includes(direction)) {
        setDefaultLeftTab("personal");
        setColorByScrollTarget({ direction, iri });
      }
    };
    window.addEventListener("maestro:colorby-selection", handleSelection);
    return () => window.removeEventListener("maestro:colorby-selection", handleSelection);
  }, [setDefaultLeftTab]);
  useEffect(() => {
    if (!colorByScrollTarget || defaultLeftTab !== "personal") return;
    const { direction, iri } = colorByScrollTarget;
    const loading = direction === "class" ? isLoadingClasses
      : direction === "reverse" ? isLoadingRoles : isLoadingProperties;
    if (loading) return;
    const target = direction === "class" ? categoriesWidgetRef.current
      : direction === "reverse" ? roleWidgetCardRefs.current.get(iri)
      : personalWidgetCardRefs.current.get(iri);
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    setColorByScrollTarget(null);
  }, [colorByScrollTarget, defaultLeftTab, isLoadingClasses, isLoadingRoles,
      isLoadingProperties, personalWidgets.map(widget => widget.key ?? widget.uri).join("|"),
      roleFacets.map(facet => facet.uri).join("|")]);

  // Scroll to the active Group by facet when that widget's own request settles.
  // Other facet widgets load independently and must not delay this scroll.
  useEffect(() => {
    const facetLoadKey = `${queryXml}\u0000${queryGraphServer ?? ""}\u0000${search}`;
    const targetLoading = isGroupByCategory
      ? isLoadingClasses
      : groupedRoleUri
        ? isLoadingRoles
        : isLoadingProperties;

    if (facetListsLoadKeyRef.current !== facetLoadKey) {
      facetListsLoadKeyRef.current = facetLoadKey;
      // A view change may already have set this widget's loading state before
      // this effect sees the new key. Remember that in-flight request so its
      // completion still triggers the scroll.
      facetListsLoadingObservedRef.current = targetLoading;
      return;
    }

    // Scroll as soon as the active Group by widget settles; unrelated facet
    // widgets must not delay it.
    if (targetLoading) {
      facetListsLoadingObservedRef.current = true;
      return;
    }
    if (!facetListsLoadingObservedRef.current || !groupedFacetActive || defaultLeftTab !== "personal") return;

    const target = isGroupByCategory
      ? categoriesWidgetRef.current
      : groupedRoleUri
        ? roleWidgetCardRefs.current.get(groupedRoleUri)
        : personalWidgetCardRefs.current.get(groupedPersonalFacetUri!);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [
    groupedFacetActive,
    isGroupByCategory,
    groupedPersonalFacetUri,
    groupedRoleUri,
    defaultLeftTab,
    queryXml,
    selectedEndpointId,
    search,
    personalWidgets.map((widget) => widget.uri).join("|"),
    roleFacets.map((facet) => facet.uri).join("|"),
    isLoadingClasses,
    isLoadingProperties,
    isLoadingRoles,
    isLoadingGraphs,
  ]);

  
  




  
  
  

  useEffect(() => {
    // URL restoration must finish before the initial browse decision is made.
    // In particular, never clear search text here: it may have been restored
    // from the shared URL or typed while the endpoint health check was running.
    if (!urlStateInitialized || !canExecuteMaestroQuery || initialBrowseTriggered) return;

    setInitialBrowseTriggered(true);

    // Results already subscribes to endpoint readiness and the restored query.
    // Do not advance searchPipelineRun here: it schedules a *second* identical
    // first-load request whenever the initial search text is empty.
  }, [urlStateInitialized, queryGraphServer, canExecuteMaestroQuery, initialBrowseTriggered, search]);

  useEffect(() => {
    let cancelled = false;
    // One controller owns both stages of this Results run. When the query,
    // endpoint, or page changes, cleanup aborts any in-flight client requests.
    const controller = new AbortController();
    let operationClock: MaestroOperationClock | null = null;
    const requestQueryIdentity = `${queryGraphServer ?? ""}\u0000${queryCountXml}`;

    // Do not fetch the default tree while a shared query is restoring, or
    // before the selected endpoint has passed the health check. Empty search
    // remains a valid query once both prerequisites are ready.
    const endpointReady = endpointReadyForQuery && canExecuteMaestroQuery && sharedExecutionReady;
    if (!urlStateInitialized || !endpointReady) {
      // A Share URL may have replaced a running query while the controller
      // has not yet observed the new query key. No request owns this spinner.
      setIsSearching(false);
      return;
    }
    const currentExecution = operations.controller.getSnapshot().query;
    if (currentExecution.key !== operationQueryKey || currentExecution.phase !== "readyToExecute") return;
    setSearchError("");
    // These two markers distinguish debounce starvation from an XState gate
    // that never opens. They use the established browser logger, which is
    // controlled by Sheet settings and redacts all query/server information.
    let timerFired = false;
    browserLog.debug("browse.results.debounce.armed", { component: "ResultsGate", code: "armed", timeoutMs: 350 });

    const timer = setTimeout(async () => {
      if (controller.signal.aborted) return;
      // Claim the execution in XState before dispatch; a repeated React
      // observation of the same settled/in-flight request is not a new run.
      const before = operations.controller.getSnapshot().query;
      if (before.key !== operationQueryKey || before.phase !== "readyToExecute") return;
      operations.controller.send({ type: "RESULTS_STARTED", key: operationQueryKey });
      const claimed = operations.controller.getSnapshot().query;
      if (claimed.key !== operationQueryKey || claimed.phase !== "executing") return;
      timerFired = true;
      operationClock = createMaestroOperationClock();
      setResultsOperationClock(operationClock);
      browserLog.debug("browse.results.debounce.fired", { component: "ResultsGate", code: "fired" });
      setIsSearching(true);
      setSearchError("");

      try {
        browserLog.debug("results.fct.started", {
          queryFingerprint: proxyDebugFingerprint(resultsRequestXml),
          queryLength: resultsRequestXml.length,
        });
        clearUrlBuilderRequest();
        const response = await (resultsQueryHasStatuses
          ? cachedFetchFct("/proxy/api/fct", {
              method: "POST", cache: "no-store", signal: controller.signal,
              headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query", "x-maestro-order-results": orderResults ? "true" : "false", "Content-Type": "text/xml; charset=utf-8", "X-Maestro-Operation-Clock": operationClock.id, "X-Maestro-URLBuilder-Trace": "1", ...componentRetryHeaders(retryResults) }, body: resultsRequestXml,
            })
          : cachedFetchFct("/proxy/api/fct", {
              method: "POST", cache: "no-store",
              headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query", "x-maestro-order-results": orderResults ? "true" : "false", "Content-Type": "text/xml; charset=utf-8", "X-Maestro-Operation-Clock": operationClock.id, "X-Maestro-URLBuilder-Trace": "1",
                ...proxyDebugHeaders("results-search", `ResultsSearch:${proxyDebugFingerprint(resultsRequestXml)}`), ...componentRetryHeaders(retryResults) },
              body: resultsRequestXml, signal: controller.signal,
            }));
        // The main Results request asks the proxy to report the exact URL that
        // URL Builder dispatched to the selected Graph Server.
        if (!cancelled) {
          const source = response.headers.get("X-Maestro-URLBuilder-Source");
          if (source === "network" || source === "cache") {
            publishUrlBuilderRequest({
              source,
              ...(response.headers.get("X-Maestro-URLBuilder-Request-URL")
                ? { url: response.headers.get("X-Maestro-URLBuilder-Request-URL")! } : {}),
            });
          }
        }
        // Preserve the actual FCT transport response for diagnosing discrepancies
        // between standalone SPARQL execution and Maestro's displayed records.
        const rawResponse = await response.clone().text();
        if (!cancelled) setResultsRawResponse(response.ok ? rawResponse.slice(0, 200_000) : rawResponse);
        if (!response.ok) {
          const failed = parseFctResponse(rawResponse);
          // Compilation is independent of Graph Server execution. Keep the
          // server-compiled query and its execution target visible in Code Block
          // even when the upstream endpoint returns HTTP 4xx/5xx.
          if (!cancelled && requestQueryIdentity === activeQueryIdentityRef.current) {
            setSparqlQuery(failed.sparql || "");
            setSparqlExecutionAddr(failed.executionAddr || "");
          }
          throw new Error(failed.error || rawResponse || `Results request failed (${response.status}).`);
        }
        const data = await readFctResponse(response);
        if (cancelled) return;
        rememberShortforms(data?.shortforms);
        // Results RDF term types are authoritative; optional role/badge data
        // never manufactures a Record anchor or identifies a blank node.
        const rawResults: FctResult[] = Array.isArray(data.results) ? data.results : [];
        const uniqueResults = new Map<string, FctResult>();
        for (const item of rawResults) {
          const previous = uniqueResults.get(item.uri);
          uniqueResults.set(item.uri, previous
            ? { ...previous, ...item, matches: [...previous.matches, ...item.matches] }
            : { ...item, matches: [...item.matches] });
        }
        // Badge enrichment is separate from Record identity.
        const nextResults = Array.from(uniqueResults.values());

        // Enrichment may take much longer than the FCT response. Never allow
        // a completed request for an older breadcrumb/endpoint to repopulate
        // the widgets after the coordinated transition has cleared them.
        if (cancelled || requestQueryIdentity !== activeQueryIdentityRef.current) return;

        resultsLoadedQueryIdentityRef.current = requestQueryIdentity;
        setSparqlQuery(data.sparql || "");
        setSparqlExecutionAddr(data.executionAddr || "");
        setResultsPageMatchCount(nextResults.length);
        setResultsPageComplete(!data.incomplete && rawResults.length < resultsBatchSize);
        setMaestroIncompleteResults("results", { incomplete: data.incomplete, requestId: "", message: data.warning || "" });
        setResults((current) => {
          if (activeResultsRequestOffset === 0) return nextResults;
          const merged = new Map(current.map((item) => [item.uri, item]));
          for (const item of nextResults) {
            const prior = merged.get(item.uri);
            merged.set(item.uri, prior ? { ...prior, ...item, scopeValues: prior.scopeValues?.length ? prior.scopeValues : item.scopeValues,
              matches: [...prior.matches, ...item.matches] } : item);
          }
          return Array.from(merged.values());
        });

        if (!recordSelectionClearedRef.current) setSelectedUri((current) => isRecordFocus(current) ? current : (nextResults.find(item => isRecordFocus(item.uri, item.termType))?.uri || ""));
        setCommittedResultsOperation(operationQueryKey);
        operations.controller.send({ type: "RESULTS_SUCCEEDED", key: operationQueryKey });
      } catch (error) {
        // A user pressing X must preserve already-loaded results.
        if (cancelled || controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
          if (!cancelled) operations.controller.send({ type: "RESULTS_CANCELLED", key: operationQueryKey });
          return;
        }

        setResults([]);
        resultsLoadedQueryIdentityRef.current = "";
        setResultsPageMatchCount(0);
        setSelectedUri("");
        setSearchError(
          presentServerError(error instanceof Error ? error.message : "Search failed."),
        );
        operations.controller.send({ type: "RESULTS_FAILED", key: operationQueryKey });
      } finally {
        resultsBatchRequestPending.current = false;
        if (!cancelled) setIsSearching(false);
        operationClock?.dispose();
        setResultsOperationClock(current => current === operationClock ? null : current);
      }
    }, 350);

    return () => {
      if (!timerFired) browserLog.debug("browse.results.debounce.cancelled", {
        component: "ResultsGate", code: "cancelled-before-dispatch",
      });
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
      operationClock?.dispose();
      setResultsOperationClock(current => current === operationClock ? null : current);
      // Cleanup runs before the replacement Results effect. A canceled old
      // request must not leave `isSearching` true if no new request can start.
      setIsSearching(false);
      if (timerFired) operations.controller.send({ type: "RESULTS_CANCELLED", key: operationQueryKey });
    };
  }, [urlStateInitialized, resultsRequestXml, resultsQueryHasStatuses, resultsBatchSize, queryCountXml, activeResultsRequestOffset, queryGraphServer, endpointReadyForQuery, canExecuteMaestroQuery, operationQueryKey, operations.controller, searchPipelineRun, sharedExecutionReady]);

  // Result badges are optional SPARQL enrichment. Keep this separate from the
  // FCT search pipeline so toggling badges never reloads/flickers the result set.
  // Enrichment values are server data, not transient loading UI. Retain them when
  // the same records reappear on another page or an unrelated facet rerenders.
  const resultBadgeUrisKey = results.map((item) => item.uri).join("\u0000");
  const resultBadgePropertiesKey = getActiveViewPropertyFilters(queryTree)
    .map((node) => node.attributes.iri)
    .filter((iri): iri is string => typeof iri === "string" && Boolean(iri))
    .filter((iri, index, all) => all.indexOf(iri) === index)
    .join("\u0000");
  const resultBadgeRolesKey = getActiveViewRoleFilters(queryTree)
    .map((node) => node.attributes.iri)
    .filter((iri): iri is string => typeof iri === "string" && Boolean(iri))
    .filter((iri, index, all) => all.indexOf(iri) === index)
    .join("\u0000");

  // Badge visibility is presentation state, never an edit to the live FCT query.
  // The separate list-values request receives its columns explicitly.
  // This is the same FCT XML supplied to Results list-values enrichment.
  // Its response carries both executed SPARQL statements (page + projections).
  const projectedPageTerms = results.filter(item => item.uri && item.termType !== "bnode").map(item => ({
    type: (item.termType === "literal" ? "literal" : "uri") as "uri" | "literal",
    value: item.uri, ...(item.datatype ? { datatype: item.datatype } : {}), ...(item.lang ? { lang: item.lang } : {}),
  }));
  const projectionColumns = [
    { property: RDF_TYPE_URI, direction: "forward" as const },
    ...(resultBadgePropertiesKey ? resultBadgePropertiesKey.split("\u0000").filter(uri => uri !== RDF_TYPE_URI).map(property => ({ property, direction: "forward" as const })) : []),
    ...(resultBadgeRolesKey ? resultBadgeRolesKey.split("\u0000").map(property => ({ property, direction: "reverse" as const })) : []),
  ];
  const resultsListValuesXml = (() => {
    if (!showResultBadges || !projectedPageTerms.length) return "";
    try {
      return mergeValuesQueryClone(populationExecutionXml, projectionColumns,
        projectedPageTerms.slice(0, LIST_VALUES_MAX_RESOURCES));
    } catch (error) {
      browserLog.warn("results.list-values.xml-build-failed", error);
      return "";
    }
  })();
  const projectionGraph = (queryTree.attributes.addr ?? "").split("@")[0];
  const resultsListValuesSparql = resultsListValuesXml && resultListValuesDebug?.xml === resultsListValuesXml
    ? resultListValuesDebug.sparql
    : resultsListValuesXml
      ? listValuesProjectionSparql(projectedPageTerms.slice(0, LIST_VALUES_MAX_RESOURCES), projectionColumns,
          projectionGraph === "$ALL$" ? "" : projectionGraph)
      : "";

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    // Transport batching is internal: a new page only enriches resources
    // missing from the scoped cache. Earlier pages are never re-requested.
    const selectedForward = [...new Set([
      RDF_TYPE_URI,
      ...(resultBadgePropertiesKey ? resultBadgePropertiesKey.split("\u0000") : []),
    ])];
    const selectedReverse = resultBadgeRolesKey ? resultBadgeRolesKey.split("\u0000") : [];
    if (!resultsPresentationReady || !showResultBadges || !endpointReadyForQuery || !results.length || !resultsListValuesXml) {
      // Enrichment is presentation data. Transient endpoint readiness and badge
      // visibility must not erase FCT-projected Record identity or cached badges.
      return () => controller.abort();
    }

    const relationships: ScopeValue[] = [
      ...selectedForward.map((property) => ({
        property, label: toLabel(property), direction: "forward" as const, values: [{ value: "-" }],
      })),
      ...selectedReverse.map((property) => ({
        property, label: toLabel(property), direction: "reverse" as const, values: [{ value: "-" }],
      })),
    ];
    const enrichmentScope = `list-values-projected-v2\u0000${queryGraphServer ?? ""}\u0000${serializeFctQuery(setQueryViewAttributes(queryPopulationTree, { offset: "0", limit: "0" }))}\u0000${resultBadgePropertiesKey}\u0000${resultBadgeRolesKey}\u0000`;
    const cache = resultsEnrichmentCacheRef.current;
    // The projection endpoint accepts URI and literal terms, not blank-node
    // display labels. Blank-node Record identity comes from the primary SELECT.
    const resources: ListValueResource[] = [...new Map<string, ListValueResource>(results.filter((item) => item.uri && item.termType !== "bnode")
      .map((item): [string, ListValueResource] => [item.uri, { type: item.termType === "literal" ? "literal" : "uri", value: item.uri,
        ...(item.datatype ? { datatype: item.datatype } : {}), ...(item.lang ? { lang: item.lang } : {}) }])).values()];
    const missing = resources.filter((term) => !cache.has(enrichmentScope + term.value));
    // Do not place '-' placeholder rows in authoritative Result state.
    // A previously loaded card must remain stable while enrichment is pending.
    setResults((current) => current.map((item) => {
      const saved = cache.get(enrichmentScope + item.uri);
      return saved && item.scopeValues !== saved ? { ...item, scopeValues: saved } : item;
    }));
    if (!missing.length) return () => { cancelled = true; controller.abort(); };

    void (async () => {
      try {
        // Keep this limit aligned with the proxy's request contract. It is
        // transport backpressure, not the FCT view limit or a Sheet setting.
        const maxResourcesPerRequest = LIST_VALUES_MAX_RESOURCES;
        for (let start = 0; start < missing.length; start += maxResourcesPerRequest) {
          if (cancelled || controller.signal.aborted) return;
          const batch = missing.slice(start, start + maxResourcesPerRequest);
          const queryXml = mergeValuesQueryClone(populationExecutionXml, projectionColumns, batch);
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST", cache: "no-store",
            headers: {"x-maestro-view-tab": "results", "x-maestro-view-ribbon": "presentation", 
              "Content-Type": "text/xml; charset=utf-8",
              ...proxyDebugHeaders("results-enrichment", `ResultsListValues:${proxyDebugFingerprint(`${resultBadgeUrisKey}:${resultBadgePropertiesKey}:${resultBadgeRolesKey}`)}:${start / maxResourcesPerRequest + 1}`),
            },
            body: queryXml,
            signal: controller.signal,
          });
          const xml = await response.text();
          if (!response.ok) throw new Error(`list-values batch ${start / maxResourcesPerRequest + 1} returned HTTP ${response.status}: ${sanitizeUpstreamDiagnostic(xml, Infinity)}`);
          const responseDocument = new DOMParser().parseFromString(xml, "application/xml");
          const executedSparql = Array.from(responseDocument.getElementsByTagName("*"))
            .find((node) => node.localName === "sparql")?.textContent || "";
          if (!cancelled) setResultListValuesDebug({ xml: queryXml,
            sparql: executedSparql || "# The list-values response did not include an executed SPARQL projection." });
          const parsed = parseListValuesXml(xml);
          if (cancelled) return;
          const liveBatch = new Map<string, ScopeValue[]>();
          for (const term of batch) {
            const projected = parsed.get(term.value) ?? [];
            const values = relationships.map((relationship) =>
              projected.find((value) => value.direction === relationship.direction && value.property === relationship.property)
              ?? { ...relationship, values: [{ value: "-" }] });
            liveBatch.set(term.value, values);
            cache.set(enrichmentScope + term.value, values);
          }

          setResults((current) => current.map((item) => {
            const saved = liveBatch.get(item.uri) ?? cache.get(enrichmentScope + item.uri);
            return saved && item.scopeValues !== saved ? { ...item, scopeValues: saved } : item;
          }));
        }
      } catch (error) {
        if (cancelled || controller.signal.aborted) return;
        setResultListValuesDebug({ xml: resultsListValuesXml,
          sparql: `${listValuesProjectionSparql(missing.slice(0, LIST_VALUES_MAX_RESOURCES).map(term => ({ ...term, type: term.type as "uri" | "literal" })), projectionColumns,
            projectionGraph === "$ALL$" ? "" : projectionGraph)}\n# Projection failed: ${error instanceof Error ? error.message : String(error)}` });
        browserLog.warn("results.badges.failed", error);
      }
    })();
    return () => { cancelled = true; controller.abort(); };
  }, [showResultBadges, resultBadgeUrisKey, resultBadgePropertiesKey, resultBadgeRolesKey, queryGraphServer, endpointReadyForQuery, resultsListValuesXml, resultsPresentationReady]);

  // Some Virtuoso endpoints return a successful grouped A-Z response while
  // omitting an initial visibly represented in the Results list. Verify such
  const lastGroupResetIdentityRef = useRef<string | null>(null);
  useEffect(() => {
    // Don't erase share-URL group position during the first successful restore.
    // Only changes after the initial ready identity reset grouping/pagination.
    if (!urlStateInitialized || !endpointReadyForQuery) return;
    const identity = `${queryCountXml}\0${selectedGroupByOption?.key ?? ""}\0${queryRefreshRevision}`;
    if (lastGroupResetIdentityRef.current === null) {
      lastGroupResetIdentityRef.current = identity;
      return;
    }
    if (lastGroupResetIdentityRef.current === identity) return;
    lastGroupResetIdentityRef.current = identity;
    setGroupUiPage(0);
    setGroupBatchOffset(0);
    setGroupHasMoreBatches(false);
    setGroupValues([]);
    setGroupMembers({});
    groupMemberRequestStates.current.clear();
    setGroupValuesError("");
  }, [urlStateInitialized, endpointReadyForQuery, queryCountXml, selectedGroupByOption?.key, queryRefreshRevision]);

  // Load group values through FCT itself. This query is a clone of the current
  // tree with the selected relationship used to enumerate its values.
  useEffect(() => {
    if (!groupsPresentationReady) return;
    let cancelled = false;
    if (centralTab !== "groups" || !selectedGroupByOption) {
      setGroupValuesLoading(false);
      setGroupValuesError("");
      return;
    }
    const controller = new AbortController();
    const operationClock = createMaestroOperationClock();
    setGroupValuesOperationClock(operationClock);
    setGroupValuesLoading(true);
    setGroupValuesError("");
    (async () => {
      try {
        // Keep the established FCT tree as the semantic source for both paths.
        // Ordinary property/role groups use its authoritative compiler to emit a
        // standalone aggregate SELECT; Categories and status-scoped/transported
        // groups retain the FCT value-list contract until their own projection
        // contracts can be carried across the direct SPARQL boundary.
        const groupTree = createGroupValuesQuery(queryTree, selectedGroupByOption, {
          limit: effectiveGroupBatchSize, offset: effectiveGroupBatchOffset,
        });
        const groupXml = serializeFctQuery(groupTree);
        let responseValues: FctResult[];
        let responseIncomplete = false;
        let responseWarning = '';
        const compiledGroup = !isGroupByCategory && !selectedGroupByOption.anchorId && !queryTreeHasStatuses(queryTree)
          ? compileFctXmlToSparql(groupXml)
          : null;
        // The direct Results SPARQL proxy has a strict public c1/ct projection
        // contract. Compiler-generated scoped aliases such as ?a_out_c1 are
        // valid SPARQL, but are not interchangeable with the proxy's required
        // ?c1/?ct bindings. Keep those queries on the established FCT transport.
        const hasDirectGroupProjection = Boolean(compiledGroup &&
          /\bAS\s+\?c1\b/i.test(compiledGroup.query) &&
          /\bAS\s+\?ct\b/i.test(compiledGroup.query));
        if (compiledGroup && hasDirectGroupProjection && compiledGroup.view === FCT_VIEW_TYPES.LIST &&
            compiledGroup.statusBindings.length === 0 && groupTree.attributes.addr) {
          const response = await maestroQueryFetch('/proxy/api/sparql', {
            method: 'POST', cache: 'no-store', signal: controller.signal,
            headers: {'x-maestro-view-tab': 'groups', 'x-maestro-view-ribbon': 'presentation',
              'Content-Type': 'application/json', 'X-Maestro-Operation-Clock': operationClock.id, ...proxyDebugHeaders('group-values-aggregate-sparql', 'GroupsAggregateSparql')},
            body: JSON.stringify({ addr: groupTree.attributes.addr, resultsQuery: { sparql: compiledGroup.query } }),
          });
          const payload = await response.json().catch(() => null);
          if (!response.ok) throw new Error(`Group aggregate SPARQL returned HTTP ${response.status}: ${payload?.error ?? response.statusText}`);
          responseValues = decodeSparqlAggregateGroupRows(payload, (uri) => toLabel(uri), effectiveResultsTotalCount);
          responseIncomplete = response.status === 206 || response.headers.get('X-Maestro-Incomplete') === 'true';
          responseWarning = response.headers.get('X-Maestro-Upstream-SQL-Message') ?? '';
        } else {
          const response = await cachedFetchFct('/proxy/api/fct', {
            method: 'POST', cache: 'no-store',
            headers: {'x-maestro-view-tab': 'groups', 'x-maestro-view-ribbon': 'presentation', 'Content-Type': 'text/xml; charset=utf-8', 'X-Maestro-Operation-Clock': operationClock.id, ...proxyDebugHeaders('group-values-fct', 'GroupsValues'), ...componentRetryHeaders(retryGroups) },
            body: groupXml,
            signal: controller.signal,
          });
          const data = await readFctResponse(response);
          rememberShortforms(data?.shortforms);
          responseIncomplete = data.incomplete;
          responseWarning = data.warning || data.sqlMessage || '';
          responseValues = decodeFctFacetGroupRows(
            Array.isArray(data.results) ? data.results : [],
            (uri) => toLabel(uri), effectiveResultsTotalCount,
          );
        }
        if (!cancelled) setMaestroIncompleteResults('groups', { incomplete: responseIncomplete, requestId: '', message: responseWarning });
        if (!cancelled) {
          // Virtuoso's classes facet can omit grouped rows although the same
          // Categories widget already has valid class/count pairs. Reuse the
          // existing facet projection only for Category grouping and only when
          // the group response is empty; do not fabricate zero-count groups.
          // Only established class and current result counts can fill an
          // unexpectedly empty grouped Categories response.
          const knownGroupClasses = new Map(classFacets
            .filter((item) => item.uri && Number.isFinite(item.count) && item.count >= 0)
            .map((item) => [item.uri, { uri: item.uri, label: item.label, count: item.count }]));
          if (effectiveResultsTotalCount !== null) {
            for (const iri of getClassesAtNode(getPropertyPath().at(-1)?.id ?? null)) {
              knownGroupClasses.set(iri, { uri: iri, label: knownGroupClasses.get(iri)?.label ?? toLabel(iri, "Class"), count: effectiveResultsTotalCount });
            }
          }
          const nextGroupValues: FctResult[] = responseValues.length || !isGroupByCategory
            ? responseValues
            : [...knownGroupClasses.values()]
                .slice(effectiveGroupBatchOffset, effectiveGroupBatchOffset + effectiveGroupBatchSize)
                .map((item): FctResult => ({
                  uri: item.uri, title: item.label || toLabel(item.uri, "Class"), termType: "uri", matches: [],
                  columns: [
                    { value: item.uri, termType: "uri", attributes: { datatype: "uri" }, raw: {} },
                    { value: String(item.count), datatype: "http://www.w3.org/2001/XMLSchema#integer", attributes: { var: "ct" }, raw: {} },
                  ],
                }));
          setGroupHasMoreBatches(nextGroupValues.length >= effectiveGroupBatchSize);
          setGroupValues((current) => {
            if (effectiveGroupBatchOffset === 0) return nextGroupValues;
            const merged = new Map(current.map((item) => [groupValueKey(item), item]));
            for (const item of nextGroupValues) merged.set(groupValueKey(item), item);
            return Array.from(merged.values());
          });
        }
      } catch (error) {
        if (cancelled || (error instanceof Error && error.name === "AbortError")) return;
        // An unsuccessful transient refresh must not erase previously loaded
        // groups. They remain visible until a successful response replaces them
        // or the authoritative grouping relationship actually changes.
        setGroupValuesError(presentServerError(error instanceof Error ? error.message : "Failed to load group values."));
      } finally {
        if (!cancelled) setGroupValuesLoading(false);
        operationClock.dispose();
        setGroupValuesOperationClock(current => current === operationClock ? null : current);
      }
    })();
    return () => { cancelled = true; controller.abort(); operationClock.dispose(); setGroupValuesOperationClock(current => current === operationClock ? null : current); };
  }, [centralTab, search, queryCountXml, groupByPropertyUri, selectedGroupByOption?.key, effectiveGroupBatchSize, effectiveGroupBatchOffset, queryRefreshRevision, retryGroups, classFacets, effectiveResultsTotalCount, getPropertyPath, groupsPresentationReady]);

  // Member lists are independently keyed by the committed group scope. A
  // Categories / provider refresh can clear the presentation state without
  // changing the list of group keys. The old effect was keyed only to those
  // list keys: after such a clear it never re-entered, leaving all cards with
  // "Group members have not been loaded." Do not tie request cancellation to
  // incidental React renders, transient facet changes, or list reordering.
  const groupMemberRequestControllers = useRef(new Map<string, AbortController>());
  const groupMemberRequestClocks = useRef(new Map<string, MaestroOperationClock>());
  const groupMemberScope = JSON.stringify([
    queryXml, selectedGroupByOption?.key ?? "", selectedGroupByOption?.nodeId ?? "",
    resultsBatchSize, queryRefreshRevision,
  ]);
  const activeGroupMemberScope = useRef(groupMemberScope);
  useEffect(() => {
    activeGroupMemberScope.current = groupMemberScope;
    for (const request of groupMemberRequestControllers.current.values()) request.abort();
    groupMemberRequestControllers.current.clear();
    for (const clock of groupMemberRequestClocks.current.values()) clock.dispose();
    groupMemberRequestClocks.current.clear();
    groupMemberRequestStates.current.clear();
    setGroupMembers({});
    return () => {
      for (const request of groupMemberRequestControllers.current.values()) request.abort();
      groupMemberRequestControllers.current.clear();
      for (const clock of groupMemberRequestClocks.current.values()) clock.dispose();
      groupMemberRequestClocks.current.clear();
      groupMemberRequestStates.current.clear();
    };
  }, [groupMemberScope, groupsPresentationReady]);

  const groupMemberPageKey = pageGroupValues.map(groupValueKey).join("|");
  // A vanished member state is itself a reason to start a request, even if the
  // group headings have not changed. This is what makes revisiting a valid
  // grouping self-healing instead of permanently displaying empty member rows.
  const missingGroupMemberKeys = centralTab === "groups" && selectedGroupByOption
    ? pageGroupValues
      .map(value => `${selectedGroupByOption.key}::${groupValueKey(value)}`)
      .filter(key => !groupMembers[key] && !groupMemberRequestControllers.current.has(key))
      .join("|")
    : "";
  useEffect(() => {
    if (!groupsPresentationReady || centralTab !== "groups" || !selectedGroupByOption || !pageGroupValues.length) return;
    const requestScope = groupMemberScope;
    for (const groupValue of pageGroupValues) {
      const key = `${selectedGroupByOption.key}::${groupValueKey(groupValue)}`;
      if (groupMemberRequestControllers.current.has(key) || groupMembers[key]) continue;
      const requestController = new AbortController();
      const operationClock = createMaestroOperationClock();
      groupMemberRequestControllers.current.set(key, requestController);
      groupMemberRequestClocks.current.set(key, operationClock);
      groupMemberRequestStates.current.set(key, "loading");
      setGroupMembers(current => ({ ...current, [key]: {
        results: current[key]?.results ?? [], loading: true, error: "", operationClock,
      } }));
      void (async () => {
        try {
          // Same FCT group-member derivation used by the original working
          // Group-by. The group relationship is bound in a derived clone;
          // neither this request nor a stale response mutates the live query.
          const memberTree = createGroupMemberQuery(ungroupForMembers(queryTree), selectedGroupByOption, groupValue);
          const memberXml = serializeFctQuery(setQueryViewAttributes(memberTree, {
            type: FCT_VIEW_TYPES.TEXT, limit: String(resultsBatchSize), offset: "0",
            badges: getActiveViewRoleFilters(memberTree).length ? "yes" : "no",
          }));
          setGroupMembers(current => ({ ...current, [key]: { ...current[key], queryXml: memberXml } }));
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST", cache: "no-store",
            headers: {"x-maestro-view-tab": "groups", "x-maestro-view-ribbon": "presentation",  "Content-Type": "text/xml; charset=utf-8", "X-Maestro-Operation-Clock": operationClock.id,
              ...proxyDebugHeaders("group-members-fct", "GroupsMembers") },
            body: memberXml, signal: requestController.signal,
          });
          const data = await readFctResponse(response);
          if (requestController.signal.aborted || activeGroupMemberScope.current !== requestScope) return;
          rememberShortforms(data?.shortforms);
          const uniqueResults = new Map<string, FctResult>();
          for (const item of (Array.isArray(data.results) ? data.results : []) as FctResult[]) {
            const previous = uniqueResults.get(item.uri);
            uniqueResults.set(item.uri, previous ? {
              ...previous, ...item,
              matches: [...previous.matches, ...item.matches],
            } : { ...item, matches: [...item.matches] });
          }
          groupMemberRequestStates.current.set(key, "loaded");
          setGroupMembers(current => ({ ...current, [key]: {
            results: Array.from(uniqueResults.values()), count: uniqueResults.size, loading: false, error: "",
            queryXml: memberXml, sparql: data.sparql, executionAddr: data.executionAddr, operationClock,
          } }));
        } catch (error) {
          if (requestController.signal.aborted || activeGroupMemberScope.current !== requestScope) return;
          groupMemberRequestStates.current.delete(key);
          setGroupMembers(current => ({ ...current, [key]: {
            ...current[key], results: [], loading: false,
            error: error instanceof Error ? error.message : "Failed to load group items.", operationClock,
          } }));
        } finally {
          if (groupMemberRequestControllers.current.get(key) === requestController)
            groupMemberRequestControllers.current.delete(key);
          if (groupMemberRequestClocks.current.get(key) === operationClock)
            groupMemberRequestClocks.current.delete(key);
          operationClock.dispose();
        }
      })();
    }
    // No cleanup on groupValues / UI-state changes: request controllers are
    // cancelled only when the authoritative query scope changes or unmounts.
  }, [centralTab, groupMemberScope, selectedGroupByOption?.key,
    selectedGroupByOption?.nodeId, groupMemberPageKey, missingGroupMemberKeys, groupsPresentationReady]);

  // Scope-wide side effects are separate from facet fetching. A facet request
  // must never cancel, wait for, or determine another facet's request lifecycle.
  useEffect(() => {
    const query = search.trim();
    if (!query && !endpointReadyForQuery) {
      // Do not discard previously loaded Configure lists during a transient
      // not-ready state; the next successful facet response replaces them.
      setClassFacets([]); setClassTreeEdges([]);
      setGraphFacets([]);
      setPropertyFacetSparql("");
      setRoleFacetSparql("");
      replaceFacetAutofillCandidates("property", []);
      replaceFacetAutofillCandidates("property-in", []);
      setFacetAutofillCandidates({ property: [], "property-in": [] });
      setFocusWidgetsSuppressed(false);
      return;
    }

    setFocusWidgetsSuppressed(false);
    // Graph pagination and Autofill are query-scope state, not facet request state.
    setGraphsPage(0);
    setGraphFacets([]);
    replaceFacetAutofillCandidates("property", []);
    replaceFacetAutofillCandidates("property-in", []);
    setFacetAutofillCandidates({ property: [], "property-in": [] });
  }, [search, queryCountXml, queryGraphServer, endpointReadyForQuery, queryRefreshRevision]);

  const categoryFacetScopeKey = JSON.stringify([classFacetQueryXml, queryGraphServer, queryRefreshRevision, retryCategories]);
  // Categories owns its own request, debounce, cancellation, data, error and
  // loading state. It does not wait for Properties or Roles.
  useEffect(() => {
    if (!sharedExecutionReady) return;
    if (!search.trim() && !endpointReadyForQuery) {
      setClassFacets([]); setClassTreeEdges([]);
      setClassFacetError("");
      setCategoriesIncomplete(false);
      setIsLoadingClasses(false);
      return;
    }
    let cancelled = false;
    const facetScopeKey = categoryFacetScopeKey;
    const controller = facetRequests.start("categories", facetScopeKey);
    setIsLoadingClasses(true);
    setClassFacetError("");
    setCategoriesIncomplete(false);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const loadCategories = async (xml: string, source: string) => {
            const startedAt = Date.now();
            const requestHeaders = {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", ...(facetRequests.getClock("categories") ? {"X-Maestro-Operation-Clock":facetRequests.getClock("categories")!.id} : {}), ...proxyDebugHeaders("facet-load", source), ...componentRetryHeaders(retryCategories) };
            const response = await cachedFetchFct("/proxy/api/fct", {
              method: "POST",
              headers: { ...requestHeaders, "x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query" },
              body: xml,
              signal: controller.signal,
            });
            const data = await readFctResponse(response, {body: xml, headers: requestHeaders, startedAt, selection: queryViewController.getSelection()});
            if (!response.ok || data.error) throw new Error(data.error ?? `Categories query failed with HTTP ${response.status}.`);
            return data;
          };
          let data: ParsedFctResponse | undefined;
          let usedSampleFallback = false;
          let originalIncomplete = false;
          let originalWarning = "";
          const isAnytimeError = (error: unknown) => /ANYTIME|S1TAT|time.?limit|incomplete results/i.test(error instanceof Error ? error.message : String(error));
          try {
            data = await loadCategories(classFacetQueryXml, "FacetLoader:classes");
            originalIncomplete = data.incomplete;
            originalWarning = data.warning || data.sqlMessage || "";
            // Preserve partial class rows. Only retry when none were returned.
          } catch (firstError) {
            if (!isAnytimeError(firstError)) throw firstError;
            originalIncomplete = true;
            originalWarning = firstError instanceof Error ? firstError.message : String(firstError);
            // Tree and flat aggregation can both be interrupted before producing
            // the first grouped result. Fall through to the bounded sample below.
          }
          if (!data || (data.classes.length === 0 && (data.incomplete || originalIncomplete))) {
            // A limited unaggregated scan can return class/resource pairs before
            // Virtuoso manages to complete a global GROUP BY. Counts are
            // sample frequencies, never represented as exact totals.
            const sampleXml = serializeFctQuery(setQueryViewAttributes(queryTree, {
              type: FCT_VIEW_TYPES.CLASSES, sample: "yes", tree: "", kind: null, kindFilter: null, "kind-property": null, "kind-role": null, "kindFilter-property": null, "kindFilter-role": null, offset: "0", limit: String(leftWidgetLimits.categories),
            }));
            const sampled = await loadCategories(sampleXml, "FacetLoader:classes-sample-fallback");
            const classSamples = new Map<string, { label: string; members: Set<string> }>();
            for (const columns of sampled.rows) {
              const iri = columns[0]?.value;
              const resource = columns[1]?.value;
              if (!iri || !resource) continue;
              const entry = classSamples.get(iri) ?? { label: columns[0]?.label || columns[0]?.shortform || toLabel(iri, "Class"), members: new Set<string>() };
              entry.members.add(resource);
              classSamples.set(iri, entry);
            }
            data = { ...sampled, classes: Array.from(classSamples, ([uri, item]) => ({ uri, label: item.label, count: item.members.size })) };
            usedSampleFallback = true;
          }
          if (cancelled) return;
          rememberShortforms(data?.shortforms);
          const classRows: FacetItem[] = Array.isArray(data.classes) ? data.classes : [];
          // Facet items and counts come exclusively from the flat Categories query.
          const uniqueClasses = new Map<string, FacetItem>();
          for (const row of classRows) if (!uniqueClasses.has(row.uri)) uniqueClasses.set(row.uri, row);
          setClassFacets(Array.from(uniqueClasses.values()));
          setClassFacetsResultKey(facetScopeKey);

		  setClassFacetWarning(data.warning || "");
          const incomplete = originalIncomplete || data.incomplete || usedSampleFallback;
          setCategoriesIncomplete(incomplete);
          const sampleNote = usedSampleFallback ? "Categories were recovered by a bounded non-aggregating scan. Counts reflect distinct resources in the returned sample, not complete class totals." : "";
          setMaestroIncompleteResults("categories", { incomplete, requestId: "", message: [originalWarning, data.warning || data.sqlMessage || "", sampleNote].filter(Boolean).join("; ") || "" });
        } catch (error) {
          if (cancelled) return;
          if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) { facetRequests.cancel("categories", facetScopeKey); return; }
          setClassFacets([]); setClassFacetsResultKey(facetScopeKey);
          setClassFacetError(facetLoadErrorMessage(error, "Failed to load classes facets."));
          facetRequests.settle("categories", facetScopeKey, facetLoadErrorMessage(error, "Failed to load classes facets."));
        } finally {
          if (!cancelled) setIsLoadingClasses(false);
          if (!cancelled) facetRequests.settle("categories", facetScopeKey);
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      facetRequests.cancel("categories", facetScopeKey);
      // A cancelled request skips its finally block; release this widget's
      // loading indicator during cleanup. A replacement effect sets it true.
      setIsLoadingClasses(false);
    };
  }, [search, classFacetQueryXml, queryGraphServer, endpointReadyForQuery, queryRefreshRevision, retryCategories, facetRequests, sharedExecutionReady]);

  // The tree request supplies relationships only, never additional category items or counts.
  // Its output is intersected with the authoritative flat class list at render time.
  useEffect(() => {
    if (!sharedExecutionReady) return;
    if (!categoriesTreeMode || (!search.trim() && !endpointReadyForQuery)) {
      setCategoryTreeClock(null);
      setIsLoadingCategoryTree(false);
      setClassTreeEdges([]);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const operationClock = createMaestroOperationClock();
    setCategoryTreeClock(operationClock);
    setIsLoadingCategoryTree(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST",
            headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", "X-Maestro-Operation-Clock": operationClock.id, ...proxyDebugHeaders("facet-load", "FacetLoader:classes-hierarchy"), ...componentRetryHeaders(retryCategories) },
            body: queryWithoutPagingXml(FCT_VIEW_TYPES.CLASSES, false, true),
            signal: controller.signal,
          });
          const data = await readFctResponse(response);
          if (!response.ok || data.error) throw new Error(data.error ?? `Category hierarchy query failed with HTTP ${response.status}.`);
          if (cancelled) return;
          setClassTreeEdges((data.classes ?? []).flatMap((row) => "parent" in row && typeof row.parent === "string" && row.parent ? [{ uri: row.uri, parent: row.parent }] : []));
          if (data.incomplete) {
            const previous = getMaestroIncompleteResults("categories");
            setCategoriesIncomplete(true);
            setMaestroIncompleteResults("categories", {
              incomplete: true,
              requestId: "",
              message: [previous?.message, "Category hierarchy was incomplete; only relationships between classes in the flat Categories list are shown.", data.warning || data.sqlMessage || ""].filter(Boolean).join("; "),
            });
          }
        } catch (error) {
          if (cancelled || controller.signal.aborted) return;
          // Optional hierarchy failure is not an Anytime result for Categories.
          setClassTreeEdges([]);
          browserLog.warn("categories.hierarchy.unavailable", error);
        } finally {
          if (!cancelled) setIsLoadingCategoryTree(false);
        }
      })();
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); controller.abort(); operationClock.dispose(); setCategoryTreeClock(current => current === operationClock ? null : current); setIsLoadingCategoryTree(false); };
  }, [categoriesTreeMode, classFacetQueryXml, queryGraphServer, endpointReadyForQuery, queryRefreshRevision, retryCategories, sharedExecutionReady]);

  // Properties has a completely separate request lifecycle from Categories and Roles.
  useEffect(() => {
    if (!sharedExecutionReady) return;
    if(configurePropertyKind!=="all" && !propertyKindFilter){
      setIsLoadingProperties(false);
      setPropertyFacetError(`Kind ${configurePropertyKind} requires its complete RDF provider definitions.`);
      return;
    }
    if (!search.trim() && !endpointReadyForQuery) {
      setIsLoadingProperties(false);
      return;
    }
    let cancelled = false;
    const facetScopeKey = JSON.stringify([propertyFacetQueryXml,queryGraphServer,queryRefreshRevision,retryProperties,propertyKindRevision]);
    const controller = facetRequests.start("properties", facetScopeKey);
    setIsLoadingProperties(true);
    setPropertyFacetError("");
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const startedAt = Date.now();
            const requestHeaders = {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", ...(facetRequests.getClock("properties") ? {"X-Maestro-Operation-Clock":facetRequests.getClock("properties")!.id} : {}), ...proxyDebugHeaders("facet-load", "FacetLoader:properties"), ...componentRetryHeaders(retryProperties) };
            const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST",
            headers: { ...requestHeaders, "x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query" },
            body: propertyFacetQueryXml,
            signal: controller.signal,
          });
          const data = await readFctResponse(response, {body: propertyFacetQueryXml, headers: requestHeaders, startedAt, selection: queryViewController.getSelection()});
          if (!response.ok && !data.incomplete) throw new Error(data.error ?? "Failed to load properties facets.");
          if (cancelled) return;
          rememberShortforms(data?.shortforms);
          autoConfigureLoadedScopeRef.current.property = autoConfigureScopeKey;
          setPropertyFacets(Array.isArray(data.properties) ? data.properties.filter((item) => item.uri !== RDF_TYPE_URI) : []);
		  setPropertyFacetWarning("");
          setMaestroIncompleteResults("properties", { incomplete: data.incomplete, requestId: "", message: data.warning || "" });
          setPropertyFacetSparql(typeof data.sparql === "string" ? data.sparql : "");
        } catch (error) {
          if (cancelled) return;
          if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) { facetRequests.cancel("properties", facetScopeKey); return; }
          autoConfigureLoadedScopeRef.current.property = autoConfigureScopeKey;
          setFacetAutofillCandidates(current => ({ ...current, property: [] }));
          setPropertyFacetError(facetLoadErrorMessage(error, "Failed to load properties facets."));
          facetRequests.settle("properties", facetScopeKey, facetLoadErrorMessage(error, "Failed to load properties facets."));
        } finally {
          if (!cancelled) setIsLoadingProperties(false);
          if (!cancelled) facetRequests.settle("properties", facetScopeKey);
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      facetRequests.cancel("properties", facetScopeKey);
      // The replacement request owns the loading flag; do not clear it on cancellation.
    };
  }, [search, propertyFacetQueryXml, queryGraphServer, endpointReadyForQuery, queryRefreshRevision, retryProperties, facetRequests, propertyKindRevision, configurePropertyKind, propertyKindFilter, sharedExecutionReady]);

  // Roles has a completely separate request lifecycle from Categories and Properties.
  useEffect(() => {
    if (!sharedExecutionReady) return;
    if(configureRoleKind!=="all" && !roleKindFilter){
      setIsLoadingRoles(false);
      setRoleFacetError(`Kind ${configureRoleKind} requires its complete RDF provider definitions.`);
      return;
    }
    if (!search.trim() && !endpointReadyForQuery) {
      // Preserve the last successful Role facets until a new response arrives.
      setIsLoadingRoles(false);
      return;
    }
    let cancelled = false;
    const facetScopeKey = JSON.stringify([roleFacetQueryXml,queryGraphServer,queryRefreshRevision,retryRoles,roleKindRevision]);
    const controller = facetRequests.start("roles", facetScopeKey);
    setIsLoadingRoles(true);
    setRoleFacetError("");
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const startedAt = Date.now();
            const requestHeaders = {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", ...(facetRequests.getClock("roles") ? {"X-Maestro-Operation-Clock":facetRequests.getClock("roles")!.id} : {}), ...proxyDebugHeaders("facet-load", "FacetLoader:roles"), ...componentRetryHeaders(retryRoles) };
            const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST",
            headers: { ...requestHeaders, "x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query" },
            body: roleFacetQueryXml,
            signal: controller.signal,
          });
          const data = await readFctResponse(response, {body: roleFacetQueryXml, headers: requestHeaders, startedAt, selection: queryViewController.getSelection()});
          if (!response.ok && !data.incomplete) throw new Error(data.error ?? "Failed to load roles facets.");
          if (cancelled) return;
          rememberShortforms(data?.shortforms);
          autoConfigureLoadedScopeRef.current.role = autoConfigureScopeKey;
          setRoleFacets(Array.isArray(data.roles) ? data.roles : []);
		  setRoleFacetWarning("");
          setMaestroIncompleteResults("roles", { incomplete: data.incomplete, requestId: "", message: data.warning || "" });
          setRoleFacetSparql(typeof data.sparql === "string" ? data.sparql : "");
        } catch (error) {
          if (cancelled) return;
          if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) { facetRequests.cancel("roles", facetScopeKey); return; }
          autoConfigureLoadedScopeRef.current.role = autoConfigureScopeKey;
          setFacetAutofillCandidates(current => ({ ...current, "property-in": [] }));
          setRoleFacetError(facetLoadErrorMessage(error, "Failed to load roles facets."));
          facetRequests.settle("roles", facetScopeKey, facetLoadErrorMessage(error, "Failed to load roles facets."));
        } finally {
          if (!cancelled) setIsLoadingRoles(false);
          if (!cancelled) facetRequests.settle("roles", facetScopeKey);
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      facetRequests.cancel("roles", facetScopeKey);
      // The replacement request owns the loading flag; do not clear it on cancellation.
    };
  }, [search, roleFacetQueryXml, queryGraphServer, endpointReadyForQuery, queryRefreshRevision, retryRoles, facetRequests, roleKindRevision, configureRoleKind, roleKindFilter, sharedExecutionReady]);

  const [graphListError, setGraphListError] = useState("");

  // Graphs is a bounded discovery widget, not an aggregate/count workload.
  // Display the graph URIs returned within the Sheet limit. If there are more
  // than the cap, the incomplete indicator explains that the list is bounded.
  // Never run COUNT(DISTINCT ?g) in parallel just to render the widget.
  useEffect(() => { setGraphTotalCount(null); }, [queryCountXml, leftWidgetLimits.graphs, queryGraphServer, queryRefreshRevision]);

  // Fetch only the graph page the user requested; never scan the entire result set.
  useEffect(() => {
    if (!sharedExecutionReady) return;
    if (!endpointReadyForQuery || !queryGraphServer) {
      setGraphFacets([]);
      setGraphListError("");
      setGraphListSparql("");
      setGraphHasMore(false);
      setGraphListIncomplete(false);
      setIsLoadingGraphs(false);
      return;
    }
    let cancelled = false;
    const facetScopeKey = JSON.stringify([leftWidgetLimits.graphs, queryCountXml, queryGraphServer, queryRefreshRevision,retryGraphs]);
    const controller = facetRequests.start("graphs", facetScopeKey);
    setIsLoadingGraphs(true);
    setGraphListError("");
    setGraphListIncomplete(false);
    setGraphListSparql("");
    async function loadGraphPage() {
      try {
        // Match Categories pagination: display at most ten graphs per page.
        const limit = leftWidgetLimits.graphs;
        const offset = 0;
        // Graphs must search across ALL named graphs containing this result
        // set, even after preprocessing has selected a graph in the live addr.
        // Only this clone is unscoped; the authoritative live query is untouched.
        const graphViewTree = setQueryViewAttributes(queryTree, {
          type: FCT_VIEW_TYPES.GRAPHS, limit: String(limit), offset: String(offset),
        });
        const liveAddr = graphViewTree.attributes.addr ?? "";
        const at = liveAddr.indexOf("@");
        if (at < 0) throw new Error("Graph-list query has no graph server address.");
        const graphQueryXml = serializeFctQuery({
          ...graphViewTree,
          attributes: {
            ...graphViewTree.attributes,
            addr: liveAddr.slice(at),
          },
        });
        const response = await maestroQueryFetch("/proxy/api/fct", {
          method: "POST", cache: "no-store",
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", ...(facetRequests.getClock("graphs") ? {"X-Maestro-Operation-Clock":facetRequests.getClock("graphs")!.id} : {}), ...proxyDebugHeaders("graph-list", "GraphList"), ...componentRetryHeaders(retryGraphs) },
          body: graphQueryXml,
          signal: controller.signal,
        });
        const responseText = await response.text();
        const data = parseFctResponse(responseText);
        if (!cancelled) rememberShortforms(data?.shortforms);
        if (!cancelled) setGraphListSparql(data.sparql ?? "");
        if (!cancelled) {
          setGraphListIncomplete(data.incomplete);
          setMaestroIncompleteResults("graphs", { incomplete: data.incomplete, requestId: "", message: data.warning || data.sqlMessage || "" });
        }
        if (data.error) throw new Error(data.error);
        if (!response.ok && !data.incomplete) throw new Error(`Graphs: FCT HTTP ${response.status} ${response.statusText}\n${responseText}`);
        if (cancelled) return;
        // Retain any rows Virtuoso emitted under Anytime, even when incomplete.
        // No retry is necessary: the primary graph projection has no blocking aggregate.
        //const graphs = Array.isArray(data.graphs) ? [...new Set(data.graphs.filter((value: unknown): value is string => typeof value === "string"))] : [];
       // setGraphFacets(graphs.map((uri: string) => ({ uri, label: uri, count: 0 })));

const graphs: FacetItem[] = Array.isArray(data.graphs)
  ? Array.from(
      new Map<string, FacetItem>(
        (data.graphs as FacetItem[])
          .filter((item) => item && typeof item.uri === "string")
          .map((item) => [
            item.uri,
            createFacetItem(
              item.uri,
              item.label || toLabel(item.uri, "Class"),
              item.count,
            ),
          ]),
      ).values(),
    )
  : [];
setGraphFacets(graphs);

        setGraphHasMore(typeof data.rowCount === "number" ? data.rowCount >= limit : graphs.length >= limit);
      } catch (error) {
        if (!cancelled && !(error instanceof DOMException && error.name === "AbortError")) {
          browserLog.warn("graph.page.failed", error);
          // Do not erase the last usable graph page because a subsequent
          // timeout or transient network failure returned no new rows.
          setGraphHasMore(false);
          setGraphListError(facetLoadErrorMessage(error, "Graph query did not complete."));
          facetRequests.settle("graphs", facetScopeKey, facetLoadErrorMessage(error, "Graph query did not complete."));
          // A hard failure is not an Anytime result. Keep the last usable page
          // and expose the failure in the same copyable UI as other facets.
          setGraphListIncomplete(false);
          setMaestroIncompleteResults("graphs", { incomplete: false, requestId: "", message: "" });
        }
      } finally {
        if (!cancelled) {
          setIsLoadingGraphs(false);
          facetRequests.settle("graphs", facetScopeKey);
        }
      }
    }
    void loadGraphPage();
    return () => { cancelled = true; facetRequests.cancel("graphs", facetScopeKey); };
  }, [leftWidgetLimits.graphs, queryCountXml, queryGraphServer, endpointReadyForQuery, queryRefreshRevision, retryGraphs, facetRequests, sharedExecutionReady]);


  // Defensively merge duplicate resource rows by URI. The API normally groups
  // these already, but this also protects the UI if the endpoint returns repeats.
  const visibleResults = useMemo(() => Array.from(
    results.reduce((grouped, item) => {
      const existing = grouped.get(item.uri);
      if (existing) {
        const seenExcerpts = new Set(
          existing.matches.map((match) => match.excerpt),
        );
        for (const match of item.matches) {
          if (!seenExcerpts.has(match.excerpt)) {
            existing.matches.push(match);
            seenExcerpts.add(match.excerpt);
          }
        }
        if ((!existing.title || existing.title === existing.uri) && item.title) {
          existing.title = item.title;
        }
      } else {
        grouped.set(item.uri, {
          ...item,
          matches: [...item.matches],
        });
      }
      return grouped;
    }, new Map<string, FctResult>()),
  ).map(([, item]) => item), [results]);
  // Shift-click can intentionally clear the single Record selection and show
  // the virtual common-values Record. Never let auto-pick immediately undo it.
  const [recordSelectionCleared,setRecordSelectionCleared]=useState(false);
  const recordSelectionClearedRef=useRef(false);
  const selectBrowseResult = (uri:string,shiftKey:boolean) => {
    if(shiftKey && selectedUri===uri){recordSelectionClearedRef.current=true;setRecordSelectionCleared(true);setSelectedUri("");return;}
    if(!shiftKey && isRecordFocus(uri)){setExplicitBlankNodeAnchor(null);recordSelectionClearedRef.current=false;setRecordSelectionCleared(false);setSelectedUri(uri);}
  };
  useEffect(()=>{recordSelectionClearedRef.current=false;setRecordSelectionCleared(false);},[queryXml]);
  useEffect(()=>{if(selectedUri){recordSelectionClearedRef.current=false;setRecordSelectionCleared(false);}},[selectedUri]);
  const allLoadedResults = visibleResults;
  // Match excerpts/counts are meaningful only for the root-level live <view>.
  // A nested view represents a focused path, not a root text-search result set.
  const isRootView = queryTree.children.some((node) => (node.uiKey === "query-view" || node.id === "query-view"));
  // The live query is the source of truth: without a <text> node there is no
  // text match to explain, whatever the search field happens to contain.
  const liveQueryHasText = queryTree.children.some((node) => node.name === "text");
  const visibleResultsPage = useMemo(() => allLoadedResults.slice(resultsUiPage * resultsPageSize, (resultsUiPage + 1) * resultsPageSize), [allLoadedResults, resultsUiPage, resultsPageSize]);
  // The lit Bookmark button is the sole client-side provider gate for Personal states.
  const recordStatus = usePersonalRecordStatus({ enabled: accessCapabilities.canShowRecordStatusActions, results: visibleResultsPage, selectedUri, queryXml, resultsReady: urlStateInitialized && !isSearching && endpointReadyForQuery && resultsLoadedQueryIdentityRef.current === activeQueryIdentityRef.current, pageIdentity: `${activeResultsRequestOffset}:${resultsUiPage}:${resultsPageSize}:${queryRefreshRevision}`,
    onHiddenChanged: refreshQuery, selectedStatuses: selectedStatusFilters, toggleSelectedStatus: toggleSelectedStatusFilter });
  // Save last *known* query-wide Results/New observations on the History visit.
  // Unavailable statistics are never converted to zero, and stale pipelines
  // cannot overwrite a newer query's visit.
  const historyMetricWriteKeyRef = useRef("");
  useEffect(() => {
    if (!personalStoreReady || !urlStateInitialized || isSearching || isCountingResults || effectiveResultsTotalCount === null) return;
    if(getMaestroIncompleteResults("ResultsTotalCount")?.incomplete||getMaestroIncompleteResults("results")?.incomplete)return;
    const historyId = historyVisitQueryRef.current === queryXml ? historyVisitIdRef.current : "";
    if (!historyId) return;
    const lastNewCount = recordStatus.enabled && recordStatus.countsReady && !recordStatus.loading && !recordStatus.error
      ? recordStatus.counts.New : null;
    const key = `${historyId}:${effectiveResultsTotalCount}:${lastNewCount ?? "unknown"}`;
    if (historyMetricWriteKeyRef.current === key) return;
    historyMetricWriteKeyRef.current = key;
    void clientQueryFavorites( {
      method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "updateMetrics", historyId,
        lastResultCount: effectiveResultsTotalCount, lastNewCount }),
    }).then(response => { if (!response.ok && historyMetricWriteKeyRef.current === key) historyMetricWriteKeyRef.current = ""; })
      .catch(() => { if (historyMetricWriteKeyRef.current === key) historyMetricWriteKeyRef.current = ""; });
  }, [personalStoreReady, urlStateInitialized, isSearching, isCountingResults, effectiveResultsTotalCount,
    queryXml, historyBookmarkId, recordStatus.enabled, recordStatus.countsReady,
    recordStatus.loading, recordStatus.error, recordStatus.counts.New]);

  useEffect(() => {
    // Group members can be selected even when they are not on the ordinary
    // Results page. Do not let Results-page auto-selection override that pick
    // while the Groups tab is active; restore page-local selection on return.
    if (!recordSelectionCleared && centralTab !== "groups" && !recordExplicitAnchor && visibleResultsPage.length > 0 && !visibleResultsPage.some((item) => item.uri === selectedUri && isRecordFocus(item.uri, item.termType))) {
      setSelectedUri(visibleResultsPage.find(item => isRecordFocus(item.uri, item.termType))?.uri ?? "");
    }
  }, [centralTab, activeResultsRequestOffset, resultsPageSize, resultsUiPage, visibleResultsPage, selectedUri, recordSelectionCleared, recordExplicitAnchor]);

  useEffect(() => {
    if (!urlStateInitialized || isSearching || !resultsPageComplete || results.length === 0) return;
    const lastLoadedPage = Math.max(0, Math.ceil(allLoadedResults.length / resultsPageSize) - 1);
    if (resultsUiPage > lastLoadedPage) setResultsUiPage(lastLoadedPage);
  }, [urlStateInitialized, isSearching, resultsPageComplete, results.length, resultsPageSize, resultsUiPage]);

  const selectedResult = visibleResultsPage.find((item) => item.uri === selectedUri);
  const selectedGroupRecord = groupValues.find((item) => item.uri === selectedUri);
  // Preserve RDF identity when Record is focused on a literal FCT result.
  useEffect(() => { setSelectedRecordCategory(""); }, [selectedUri, setSelectedRecordCategory]);
  const selectedRecordTerm = currentRecordIdentity ?? selectedResult ?? selectedGroupRecord;
  const selectedRecordTermType = blankNodeTerm ? "bnode" : selectedRecordTerm?.termType ?? "uri";
  const selectedRecordDatatype = selectedRecordTerm?.datatype;
  const selectedRecordLanguage = selectedRecordTerm?.lang;
  // A literal reached through a focused forward property is known to have
  // at least that incoming Role in the current query context. Retain this
  // predicate for a bounded fallback when a global Roles scan times out.
  const recordFocusNode = getPropertyPath().at(-1);
  const recordFocusPredicate = selectedRecordTermType === "literal" && recordFocusNode?.name === "property"
    ? recordFocusNode.uri : undefined;
  const recordFocusValueDatatype = selectedRecordDatatype && selectedRecordDatatype !== "string" ? selectedRecordDatatype : undefined;
  const recordRootDebugValue = `<value datatype="${escapeXmlText(selectedRecordTermType === "uri" ? "uri" : selectedRecordLanguage ? "string" : recordFocusValueDatatype ?? "string")}"${selectedRecordLanguage ? ` xml:lang="${escapeXmlText(selectedRecordLanguage)}"` : ""}>${escapeXmlText(selectedUri)}</value>`;
  const recordRootDebugQuery = `<?xml version="1.0" encoding="UTF-8"?><query xmlns="http://openlinksw.com/services/facets/1.0" addr="${escapeXmlText(queryTree.attributes.addr ?? "")}">${recordRootDebugValue}<view type="${FCT_VIEW_TYPES.DESCRIBE}" limit="${recordDescriptionQueryLimit}" offset="0"/></query>`;

  // The bound-node query is also the identity used by graph provenance.
  // A nodeID:// display label must never be interpolated as an RDF IRI; each
  // operation rebinds the node through the authoritative FCT property path.
  const blankNodeGraphQueryXml = useMemo(() => {
    if (selectedRecordTermType !== "bnode") return "";
    try {
      // A distant URI ancestor already belongs to the live FCT path. Preserve
      // its constraints and the Results page instead of resetting the offset.
      if ((!recordExplicitAnchor && !resultColumnParent) || !blankNodeAnchor) return unanchoredBlankNodeRecordQuery(resultsRequestXml,
        resultsPageSize, resultsUiPage * resultsPageSize);
      return blankNodeRecordListValuesQuery(queryXml, blankNodeAnchor.predicate, blankNodeAnchor.parent,
        readBlankNodeRecordLimits().window, recordExplicitAnchor,
        blankNodeAnchor.direction, blankNodeAnchor.depth);
    } catch { return ""; }
  }, [selectedRecordTermType, resultsRequestXml, queryXml, resultsPageSize, resultsUiPage,
    recordExplicitAnchor, resultColumnParent?.parent, blankNodeAnchor?.predicate, blankNodeAnchor?.parent,
    blankNodeAnchor?.direction, blankNodeAnchor?.depth, retryRecord]);

  // The graph membership request is independent of optional author metadata.
  // One Record lifecycle for URI, literal and blank-node selections. The
  // selection may arrive before the corresponding Results response during any
  // navigation (including History/Bookmarks, Providers, Back/Forward and URL
  // restore). Never start either Record SELECT or graph marshalling against
  // identity metadata from a previous live query. The query's existing Results
  // subscriber/cancellation pipeline supplies the barrier; no new tokens.
  const recordResultsReady = endpointReadyForQuery && operations.execution.queryPhase === "ready" && !isSearching &&
    resultsLoadedQueryIdentityRef.current === activeQueryIdentityRef.current;
  const recordGroupSelection = centralTab === "groups" && Boolean(selectedGroupRecord);
  const awaitingRecordIdentity = Boolean(selectedUri) &&
    !recordResultsReady && !recordGroupSelection && !recordExplicitAnchor;
  const recordIdentityPending = awaitingRecordIdentity && !operations.snapshot.query.globallyCancelled && ["restoring", "waitingForServer", "readyToExecute", "executing"].includes(operations.execution.queryPhase);

  useEffect(() => {
    if (awaitingRecordIdentity && ["failed", "restoreFailed", "cancelled"].includes(operations.execution.queryPhase)) setSelectedUri("");
  }, [awaitingRecordIdentity, operations.execution.queryPhase, setSelectedUri]);

  // Always send the authoritative query address; endpoint selection must not
  // diverge from the graph server in the live query address.
  const recordGraphIdentity = [selectedUri, selectedRecordTermType, queryGraphServer,
    bookmarkQueryKey, queryTree.attributes.addr ?? "", blankNodeGraphQueryXml ?? ""].join("\u0000");
  const lastRecordGraphIdentityRef = useRef("");
  useEffect(() => {
    if (!recordExecutionReady) return;
    if (lastRecordGraphIdentityRef.current !== recordGraphIdentity) {
      lastRecordGraphIdentityRef.current = recordGraphIdentity;
      setRecordGraphs([]);
      setRecordGraphAuthors([]);
      setSelectedRecordGraph("");
      setSelectedRecordAuthor("");
    }
    setRecordGraphError("");
    setRecordAuthorError("");
    // A server ID alone does not guarantee that its registry, health check,
    // and authoritative query address have settled after URL restoration.
    // Avoid a transient "server not configured" error during that interval.
    if (selectedRecordTermType === "bnode") {
      const scope = queryTree.attributes.addr?.split("@", 1)[0] ?? "";
      setRecordGraphs(scope && scope !== ALL_GRAPHS ? [scope] : []);
      setLoadingRecordGraphs(false);
      return; // A different response cannot identify the chosen blank node.
    }
    if (!isRecordFocus(selectedUri) || !endpointReadyForQuery || !queryGraphServer || awaitingRecordIdentity || selectedRecordTermType === "literal") {
      setLoadingRecordGraphs(false);
      return;
    }
    const controller = new AbortController();
    setLoadingRecordGraphs(true);
    void (async () => {
      try {
        const projection = recordGraphFctQuery({
          addr: queryTree.attributes.addr,
          uri: selectedUri,
          limits: readRecordGraphDiscoveryLimits(),
        });
        const graphs = await loadCompleteRecordGraphList(projection, async (pageXml) => {
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST", cache: "no-store", signal: controller.signal,
            headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "application/json", ...proxyDebugHeaders("record-graph-fct", "RecordGraphs") },
            body: JSON.stringify({ queryXml: pageXml }),
          });
          const raw = await response.text();
          const data = response.headers.get("content-type")?.includes("xml") || raw.trimStart().startsWith("<") ? parseFctResponse(raw) : null;
          if (!response.ok || data?.error) throw new Error(data?.error || `Record graph discovery HTTP ${response.status}\n${sanitizeUpstreamDiagnostic(raw, Infinity)}`);
          return raw;
        }, controller.signal);
        if (!controller.signal.aborted) {
          setRecordGraphs(graphs);
          // Refresh may invalidate a chosen family. Keep valid choices only.
          setSelectedRecordGraph(previous => validRecordGraphFamily(previous, graphs) ? previous : "");
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
          const reason=error instanceof Error && error.message.includes("Upstream response body:") ? sanitizeUpstreamDiagnostic(error.message, Infinity) : describeUpstreamError(error, "Could not discover record graphs.");
          const protectedDiscovery=/\bSR186\b|OAI\.DBA\.ASSISTANT_ID_TO_URI_INVERSE|permission.*denied|access.*denied/i.test(reason);
          // Virtuoso may prohibit anonymous GRAPH ?recordGraph enumeration.
          // This optional lookup must not discard an explicitly bound graph,
          // or suppress the independent Record SELECT / formatter.
          if (protectedDiscovery) {
            const scope = (queryTree.attributes.addr ?? "").split("@", 1)[0].trim();
            const explicitGraph = /^[a-z][a-z0-9+.-]*:[^\\s<>"{}|^`\\]+$/i.test(scope) && scope !== ALL_GRAPHS;
            setRecordGraphs(explicitGraph ? [scope] : []);
            setRecordGraphError("");
            browserLog.info("record.graph-discovery.restricted", { scope: explicitGraph ? scope : ALL_GRAPHS, reason });
          } else {
            setRecordGraphError(timedOut
              ? `Graph discovery timed out. Record data can still load without graph metadata: ${reason}`
              : reason);
          }
        }
      } finally {
        if (!controller.signal.aborted) setLoadingRecordGraphs(false);
      }
    })();
    return () => controller.abort();
  }, [selectedUri, selectedRecordTermType, blankNodeGraphQueryXml, queryGraphServer, endpointReadyForQuery, recordIdentityPending, awaitingRecordIdentity, queryTree.attributes.addr, queryRefreshRevision, recordGraphIdentity, recordExecutionReady]);

  // A graph proved by the executed FCT Record selection is displayed as a
  // fixed label, not a dropdown. It still has graph-authorship metadata.
  const boundRecordGraph = selectedRecordTermType === "bnode" && recordGraphs.length === 1 &&
    queryTree.attributes.addr?.split("@", 1)[0] === recordGraphs[0] ? recordGraphs[0] : "";

  // Load author provenance after a family is chosen, or once an explicit
  // Record graph binding has been verified by the FCT response.
  const authorScopeIdentity = `${recordGraphIdentity}\u0000${selectedRecordGraph || boundRecordGraph}`;
  const lastAuthorScopeRef = useRef("");
  useEffect(() => {
    if (!recordExecutionReady) return;
    if (lastAuthorScopeRef.current !== authorScopeIdentity) {
      lastAuthorScopeRef.current = authorScopeIdentity;
      setRecordGraphAuthors([]);
      setSelectedRecordAuthor("");
    }
    setRecordAuthorError("");
    if (selectedRecordTermType === "bnode" || awaitingRecordIdentity || (!selectedRecordGraph && !boundRecordGraph) || !graphsInSelectedFamily.length || !selectedUri) {
      setLoadingRecordAuthors(false);
      return;
    }
    const controller = new AbortController();
    setLoadingRecordAuthors(true);
    void (async () => {
      try {
        const authors = await readRecordGraphAuthors(queryTree.attributes.addr ?? "", graphsInSelectedFamily, controller.signal);
        if (!controller.signal.aborted) {
          setRecordGraphAuthors(authors);
          setSelectedRecordAuthor(previous => validRecordAuthorGraph(previous, authors) ? previous : "");
        }
      } catch (error) {
        if (!controller.signal.aborted) setRecordAuthorError(error instanceof Error ? error.message : "Could not discover graph authors.");
      } finally {
        if (!controller.signal.aborted) setLoadingRecordAuthors(false);
      }
    })();
    return () => controller.abort();
  }, [selectedUri, selectedRecordGraph, boundRecordGraph, recordGraphs, blankNodeGraphQueryXml, recordIdentityPending, awaitingRecordIdentity, queryTree.attributes.addr, queryRefreshRevision, authorScopeIdentity, recordExecutionReady]);

  // Membership discovery does not change an unfiltered DESCRIBE. Only selected
  // graph/author filters need the discovered list, avoiding a second record load.
  const filteredDescriptionGraphs = selectedRecordTermType !== "bnode" && (selectedRecordGraph || selectedRecordAuthor) ? recordGraphs : null;

  // Load the selected resource once through Record SELECT; pagination is local to
  // the returned property/value pairs and does not trigger another server query.
  useEffect(() => {
    if (!recordExecutionReady) return;
    const virtualCommon = recordSelectionCleared && !selectedUri;
    if (operations.controller.getSnapshot().query.globallyCancelled) { setIsDescribing(false); return; }
    blankNodeContext.select(selectedUri ? currentRecordDescriptionKey : "",
      selectedUri ? selectedRecordTermType : "literal");
    recordLifecycle.selectRecord(selectedUri || virtualCommon ? currentRecordDescriptionKey : "");
    if ((!isRecordFocus(selectedUri, selectedRecordTermType) && !virtualCommon) || !queryGraphServer) {
      setBlankNodeResponse(null);
      setActiveBlankNodeTab(-1);
      setDescribedRecord([]);
      setRecordDescriptionSnapshot(null);
      setRecordDescriptionPage(0);
      setIsDescribing(false);
      return;
    }
    if (awaitingRecordIdentity && !virtualCommon) {
      setBlankNodeResponse(null);
      setActiveBlankNodeTab(-1);
      setDescribedRecord([]);
      setRecordDescriptionSnapshot(null);
      // Wait for the matching FCT Results identity for every Record term type.
      // Do not emit a stale-selection error or begin graph marshalling.
      setRecordDescriptionError("");
      setRecordFormatError("");
      setIsDescribing(false);
      return;
    }
    let cancelled = false;
    const controller = recordLifecycle.scopedAbort(currentRecordDescriptionKey, "description");
    setBlankNodeResponse(null);
    setActiveBlankNodeTab(-1);
    setDescribedRecord([]);
    setRecordDescriptionSnapshot(null);
    setRecordDescribeIncomplete(false);
    setRecordDescriptionError("");
    if (selectedRecordTermType === "bnode") setRecordValidation(null);
    setDescribedRecordUri("");
    setRecordDescriptionPage(0);
    setFormattedRecordHtml("");
    setFormattedRecordButtonsHtml({});
    setRecordFormatError("");
    setRecordPolicyCheckedUri("");
    setIsDescribing(true);
    setRecordDebug({ xml: "", sparql: "", compiledSparql: "", diagnostic: "", formatterXml: "", formatterSparql: "", policyDiscovery: "", templateLookup: "", commonPopulationXml: "", commonCountSparql: "", commonValuesSparql: "" });
    async function loadDescription() {
      try {
        if (virtualCommon) {
          // Swap only the description data source. The standard Record
          // grouping, kind filter, Property/Role tables, and value actions
          // consume the same RecordValueTerm[] as an ordinary Record SELECT.
          const common = await readOverviewCommonProperties(queryXml, controller.signal);
          if (cancelled || controller.signal.aborted) return;
          const sharedRows: RecordValueTerm[] = common.properties.map(item => ({
            property: item.predicate, value: item.value, direction: "property" as const,
            termType: rdfBindingKind(item.termType),
            ...(item.datatype ? { datatype: item.datatype } : {}),
            ...(item.lang ? { lang: item.lang } : {}),
          }));
          setDescribedRecord(sharedRows);
          setDescribedRecordUri("");
          setRecordDescriptionSnapshot(null); // No real subject, no DESCRIBE RDF to export.
          setRecordDebug(current => ({ ...current, xml: queryXml,
            sparql: common.queries.count,
            commonPopulationXml: common.queries.populationXml,
            commonCountSparql: common.queries.count,
            commonValuesSparql: common.queries.values }));
          return;
        }
        let snapshotXml = "";
        let snapshotIncomplete = false;
        let rows: RecordValueTerm[] = [];
        let snapshotTerms: { subject: string; predicate: string; object: string; objectType: string; datatype?: string; lang?: string }[] = [];
        // The authoritative Record snapshot comes from one SPARQL SELECT.
        // The server filters language-tagged literals before applying the limit.
        // URI labels are fetched separately, without joining or multiplying triples.
        const selectedGraphs = selectedRecordAuthor
          ? [selectedRecordAuthor]
          : selectedRecordGraph
            ? (filteredDescriptionGraphs ?? []).filter((graph) => graph.split("#", 1)[0] === selectedRecordGraph)
            : [];
        if (selectedRecordTermType !== "bnode" && (selectedRecordGraph || selectedRecordAuthor) && !selectedGraphs.length) {
          throw new Error("No named graphs are available for the selected Record graph or author.");
        }
        if (selectedRecordTermType === "bnode") {
          if (!blankNodeContext.begin()) throw new Error("Blank-node Record access was rejected by its XState context.");
          const blankRecordQueryXml = blankNodeGraphQueryXml;
          if (!blankRecordQueryXml) throw new Error("The blank-node Record query is unavailable.");
          const response = await loadBlankNodeRecord({ queryXml: blankRecordQueryXml,
            immediateParent: immediateBlankNodeParent, preferredLanguage: preferredAlphabetLanguage,
            retryRevision: retryRecord, signal: controller.signal });
          const { incomplete, query } = response;
          const { records, index } = initialBlankNodeFamily(response.records, selectedUri);
          if (cancelled || controller.signal.aborted) return;
          // Restore ordinary Record navigation; labels are only a display
          // preference, and sibling membership is scoped to this response.
          const initial = blankNodeContext.received(currentRecordDescriptionKey, records, incomplete, index);
          const node = records[initial];
          if (!node) throw new Error("No blank-node Record returned for the reconstructed Results scope.");
          setBlankNodeResponse({ key: currentRecordDescriptionKey, records });
          setActiveBlankNodeTab(initial);
          setDescribedRecord(node.rows);
          setRecordDescriptionSnapshot({ key: currentRecordDescriptionKey, uri: selectedUri,
            xml: materializeBlankNodeRecord(node, incomplete), incomplete });
          setDescribedRecordUri(selectedUri);
          setRecordDescribeIncomplete(incomplete);
          setRecordDebug(current => ({ ...current, xml: response.sourceXml, compiledSparql: response.compiledSparql, sparql: query }));
          return;
        }
        let record = await loadRecordDescription({
          queryXml: serializeFctQuery(queryTree), value: selectedUri,
          termType: selectedRecordTermType as "uri" | "literal",
          datatype: selectedRecordDatatype, lang: selectedRecordLanguage,
          focusPredicate: recordFocusPredicate,
          typeFilter: selectedRecordCategory || undefined,
          facetProjection: recordFacetsOnly && selectedRecordTermType === "uri" ? recordFacetProjectionFromQuery(serializeFctQuery(queryTree)) : undefined,
          includeLinkedData, graphs: selectedGraphs, limit: recordDescriptionQueryLimit,
          preferredLanguage: preferredAlphabetLanguage, signal: controller.signal,
          retryRevision: retryRecord,
        });
        let displayRows = record.rows;
        let displayXml = record.xml;
        setLinkedDataImportError("");
        if (includeLinkedData && selectedRecordTermType === "uri") {
          if (record.dereferencedData?.status !== "complete") {
            setLinkedDataImportGraph("");
            setLinkedDataImportError(record.dereferencedData?.error || "Dereferenced data retrieval did not complete; the graph-server Record remains available.");
            displayRows = record.rows.filter(row => row.sources?.includes("graph-server"));
            displayXml = record.xml.replace(/<fct:row sources="dereferenced-data">[\s\S]*?<\/fct:row>/g, "");
          } else {
            try {
              const graphIri = await persistLinkedDataRecordImport(selectedUri, record.dereferencedTripleDelta, controller.signal);
              if (cancelled || controller.signal.aborted) return;
              setLinkedDataImportGraph(graphIri);
              const categoryMatched = selectedRecordCategory && record.rows.some(row =>
                row.direction === "property" && row.property === "http://www.w3.org/1999/02/22-rdf-syntax-ns#type");
              if (categoryMatched) {
                const categoryRecord = await loadRecordDescription({
                  queryXml: serializeFctQuery(queryTree), value: selectedUri,
                  termType: selectedRecordTermType as "uri" | "literal",
                  datatype: selectedRecordDatatype, lang: selectedRecordLanguage,
                  focusPredicate: recordFocusPredicate, typeFilter: selectedRecordCategory || undefined,
                  facetProjection: recordFacetsOnly && selectedRecordTermType === "uri" ? recordFacetProjectionFromQuery(serializeFctQuery(queryTree)) : undefined,
                  includeLinkedData: false, linkedDataGraph: graphIri,
                  graphs: selectedGraphs, limit: recordDescriptionQueryLimit,
                  preferredLanguage: preferredAlphabetLanguage, signal: controller.signal,
                  retryRevision: retryRecord,
                });
                if (cancelled || controller.signal.aborted) return;
                if (categoryRecord.personalGraphError) {
                  setLinkedDataImportError(categoryRecord.personalGraphError);
                } else {
                  displayRows = categoryRecord.rows;
                  displayXml = categoryRecord.xml;
                  record = { ...categoryRecord, dereferencedData: record.dereferencedData,
                    dereferencedTripleDelta: record.dereferencedTripleDelta };
                }
              }
            } catch (error) {
              if (cancelled || controller.signal.aborted) return;
              setLinkedDataImportGraph("");
              setLinkedDataImportError(error instanceof Error ? error.message : String(error));
              displayRows = record.rows.filter(row => row.sources?.includes("graph-server"));
              displayXml = record.xml.replace(/<fct:row sources="dereferenced-data">[\s\S]*?<\/fct:row>/g, "");
            }
          }
        } else {
          setLinkedDataImportGraph("");
        }
        if (!cancelled) {
          setRecordDescribeIncomplete(record.incomplete);
          setRecordDebug(current => ({ ...current, xml: record.debug, compiledSparql: "", sparql: record.query }));
          setRecordDescriptionSnapshot({ key: currentRecordDescriptionKey, uri: selectedUri,
            xml: displayXml, incomplete: record.incomplete });
          setDescribedRecord(displayRows);
          setDescribedRecordUri(selectedUri);
        }
      } catch (error) {
        if (!cancelled && !controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
          blankNodeContext.fail(currentRecordDescriptionKey);
          browserLog.warn("record.description.failed", error);
          const message = error instanceof Error ? error.message : String(error);
          setRecordDescriptionError(`Record SELECT failed: ${message}`);
          setRecordFormatError(`Record SELECT failed: ${message}`);
          setDescribedRecord([]);
          setRecordDescriptionSnapshot(null);
          setRecordDescribeIncomplete(false);
        }
      } finally {
        recordLifecycle.releaseAbort(currentRecordDescriptionKey, "description", controller);
        if (!cancelled && !controller.signal.aborted) setIsDescribing(false);
      }
    }
    void loadDescription();
    return () => { cancelled = true; controller.abort(); recordLifecycle.releaseAbort(currentRecordDescriptionKey, "description", controller); };
  }, [selectedUri, selectedRecordTermType, selectedRecordDatatype, selectedRecordLanguage, recordFocusPredicate, blankNodeAnchor?.parent, blankNodeAnchor?.predicate, blankNodeAnchor?.depth, queryGraphServer, selectedRecordGraph, selectedRecordAuthor, selectedRecordCategory, filteredDescriptionGraphs, queryTree.attributes.addr, queryTree.attributes.graph, queryTree.attributes.inference, queryTree.attributes["same-as"], currentRecordDescriptionKey, recordDescriptionQueryLimit, preferredAlphabetLanguage, queryRefreshRevision, resultsRequestXml, blankNodeGraphQueryXml, recordIdentityPending, awaitingRecordIdentity, recordSelectionCleared, queryXml, recordExecutionReady]);

  // Record URI labels use Browse's display-label query and shared URI cache.
  // This is supplementary and never blocks the authoritative Record DESCRIBE.
  useEffect(() => {
    if (!recordExecutionReady || !selectedUri || describedRecordUri !== selectedUri ||
        isDescribing || !describedRecord.length || !queryGraphServer || !endpointReadyForQuery) return;
    const controller = new AbortController();
    void loadSharedUriLabels({
      addr: queryTree.attributes.addr ?? "",
      uris: [selectedUri, ...describedRecord.filter(row => row.termType === "uri").map(row => row.value)],
      preferredLanguage: preferredAlphabetLanguage,
      signal: controller.signal,
    }).catch(error => {
      if (!controller.signal.aborted) browserLog.debug("record.labels.unavailable", { optional: true, error });
    });
    return () => controller.abort();
  }, [selectedUri, describedRecordUri, describedRecord, isDescribing, queryGraphServer,
      endpointReadyForQuery, queryTree.attributes.addr, preferredAlphabetLanguage, recordExecutionReady]);

  // Result cards share the same opportunistic URI-label service as Record.
  // Resolve only the visible page; label lookup never delays or changes FCT Results.
  useEffect(() => {
    if (!urlStateInitialized || isSearching || !endpointReadyForQuery || !queryGraphServer ||
        resultsLoadedQueryIdentityRef.current !== activeQueryIdentityRef.current || !visibleResultsPage.length) return;
    const uris = visibleResultsPage.filter(item => item.termType === "uri").map(item => item.uri);
    if (!uris.length) return;
    const controller = new AbortController();
    void loadSharedUriLabels({
      addr: queryTree.attributes.addr ?? "",
      uris,
      preferredLanguage: preferredAlphabetLanguage,
      signal: controller.signal,
    }).catch(error => {
      if (!controller.signal.aborted) browserLog.debug("results.labels.unavailable", { optional: true, error });
    });
    return () => controller.abort();
  }, [urlStateInitialized, isSearching, endpointReadyForQuery, queryGraphServer,
      resultsLoadedQueryIdentityRef.current, activeQueryIdentityRef.current, visibleResultsPage,
      queryTree.attributes.addr, preferredAlphabetLanguage]);

  // Update generic URI text in prepared XSLT output when the shared cache changes.
  useEffect(() => {
    const root = formattedRecordContainerRef.current;
    if (!root || !formattedRecordHtml) return;
    for (const element of Array.from(root.querySelectorAll<HTMLElement>("[data-maestro-record-uri]"))) {
      if (element.dataset.maestroPreserveFormattedLabel === "true") continue;
      const uri = element.getAttribute("data-maestro-record-uri") ?? "";
      const label = knownUriLabel(uri);
      if (label) element.textContent = label;
    }
  }, [uriLabelRevision, formattedRecordHtml, selectedUri]);
  // A manual format is a choice for this visit, not unpinned category memory.
  useEffect(() => {
    const manual = manualRecordFormatSelectionRef.current;
    if (manual && (manual.recordUri !== selectedUri || manual.queryXml !== queryXml)) manualRecordFormatSelectionRef.current = null;
  }, [selectedUri, queryXml]);
  // Discover a record's class policy from the personal SPARQL server after its DESCRIBE data identifies rdf:type values.
  useEffect(() => {
    if (!recordExecutionReady) return;
    if (!recordFormatPreferenceLoaded) return;
    if (!personalStoreReady) { setRecordPolicy(null); setRecordPolicies([]); setSelectedRecordTemplateUri(""); setRecordPolicyError(""); setIsLoadingRecordPolicy(false); setRecordPolicyCheckedUri(selectedUri); return; }
    // Never discover against a partially reloaded policy graph.
    if (!personalPoliciesReady) {
      setRecordPolicy(null);
      setRecordPolicies([]);
      setIsLoadingRecordPolicy(!personalPoliciesSeedError);
      setRecordPolicyError(personalPoliciesSeedError ? `Personal policy graph load failed: ${personalPoliciesSeedError}` : "");
      return;
    }
    if (!selectedUri || selectedRecordTermType === "bnode" || !personalSparqlEndpoint) {
      setRecordPolicy(null);
      setRecordPolicies([]);
      setSelectedRecordTemplateUri("");
      setRecordPolicyError("");
      setRecordValidation(null);
      setFormattedRecordHtml("");
      setRecordFormatError("");
      setIsLoadingRecordPolicy(false);
      setRecordPolicyCheckedUri("");
      return;
    }
    // Wait for this record's DESCRIBE before deciding its formatter. Do not
    // clear the prior policy during a temporary empty/loading transition.
    if (isDescribing || describedRecordUri !== selectedUri || !describedRecord.length) return;
    const rdfTypeUri = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
    const knownResultClassIris = (selectedResult?.uri === selectedUri || selectedGroupRecord?.uri === selectedUri)
      ? getClassesAtNode(getPropertyPath().at(-1)?.id ?? null)
      : [];
    const actualRecordTypes = Array.from(new Set(describedRecord
      .filter((item) => item.direction === "property" && item.property === rdfTypeUri && /^[a-z][a-z0-9+.-]*:/i.test(item.value))
      .map((item) => item.value)));
    const recordTypes = Array.from(new Set([
      ...actualRecordTypes,
      // When the partial DESCRIBE does not include rdf:type, the current
      // Results query's class constraint still identifies this matched record.
      ...knownResultClassIris,
    ]));
    if (!recordTypes.length) {
      setRecordPolicy(null);
      setRecordPolicies([]);
      setSelectedRecordTemplateUri("");
      setRecordPolicyError("");
      setIsLoadingRecordPolicy(false);
      setRecordPolicyCheckedUri(selectedUri);
      return;
    }
    const controller = recordLifecycle.scopedAbort(currentRecordDescriptionKey, "policy");
    setIsLoadingRecordPolicy(true);
    // Retain the current selection while the next record's policy is resolved;
    // the record-keyed render guard prevents showing stale formatted HTML.
    setRecordPolicyError("");
    clientRecordPolicyResponse({
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...proxyDebugHeaders("record-policy-discover", "RecordPolicyDiscovery") },
      body: JSON.stringify({ action: "discover", recordTypes, recordUri: selectedUri, queryXml,
        triples: describedRecord.filter(item => item.direction === "property").map(item => ({
          subject: selectedUri, predicate: item.property, object: item.value,
          objectType: item.termType, ...(item.datatype ? { datatype: item.datatype } : {}),
        })),
        historyUri: historyVisitQueryRef.current === queryXml ? historyVisitIdRef.current : undefined }),
      signal: controller.signal,
    }).then(async (response) => {
      const payload = await response.json() as { policies?: { uri: string; label: string; recordShape: string; matchedClasses?: string[]; templates: { uri: string; label: string }[] }[]; error?: string; debugSparql?: string };
      if (!controller.signal.aborted) setRecordDebug((current) => ({ ...current, policyDiscovery: payload.debugSparql ?? `Browser ClassPolicy / SHACL discovery via personal SPARQL\n${JSON.stringify({ recordTypes }, null, 2)}` }));
      if (!response.ok) throw new Error(payload.error || `Policy lookup returned HTTP ${response.status}.`);
      if (!controller.signal.aborted) {
        const hasSavedHistoryQuery = describedRecord.some((item) => item.property === "https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#historyQueryXML" && item.value.trim().length > 0);
        const policies = (payload.policies ?? []).map((item) => {
          // The query-results format is meaningful only for records that actually carry a saved FCT query.
          const templates = (item.templates ?? []).filter((template) =>
            !template.uri.endsWith("BookmarkQueryResultsTemplate") || hasSavedHistoryQuery,
          );
          return { ...item, matchedClasses: item.matchedClasses ?? [], templates, template: templates[0]?.uri ?? null };
        }).filter((item) => item.templates.length > 0);
        setRecordPolicies(policies);
        let preferredPolicy = policies.find(policy => policy.templates.length > 0) ?? policies[0] ?? null;
        let preferredTemplate = preferredPolicy?.templates[0]?.uri ?? "";
        let remembered = false;
        let rememberedDefault = false;
        try {
          const db = queryTreeHeightDbRef.current;
          if (db && selectedUri && recordFormatMemoryEnabled()) {
            const memoryLease = captureRecordFormatMode();
            const store = db.transaction("preferences", "readonly").objectStore("preferences");
            const policyKey = recordFormatPreferenceKey("policy");
            const templateKey = recordFormatPreferenceKey("template");
            const readPreference = (key: string) => new Promise<string | undefined>((resolve) => {
              if (!key) { resolve(undefined); return; }
              const req = store.get(key);
              req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : undefined);
              req.onerror = () => resolve(undefined);
            });
            // Schedule both IndexedDB reads before awaiting either one so
            // the readonly transaction cannot auto-close between requests.
            const [savedPolicy, savedTemplate] = await Promise.all([
              readPreference(policyKey), readPreference(templateKey),
            ]);
            if (memoryLease.pinned && memoryLease.isCurrent()) {
              const saved = policies.find((item) => item.uri === savedPolicy);
              rememberedDefault = savedTemplate === "";
              remembered = rememberedDefault || Boolean(saved && saved.templates.some(item => item.uri === savedTemplate));
              if (remembered) {
                preferredPolicy = saved ?? preferredPolicy;
                preferredTemplate = rememberedDefault ? "" : savedTemplate ?? "";
              }
            }
          }
        } catch { /* Use the first available policy/format when no saved preference is available. */ }
        // The XML query is authoritative. Only classes directly in the active
        // view scope participate; never consult classes from unrelated branches.
        // Test every scoped class against every actual rdf:type, then prefer a
        // discovered policy whose mui:forClass matches that shared class.
        const activePath = getPropertyPath();
        const scopeClasses = getClassesAtNode(activePath.at(-1)?.id ?? null);
        const recordTypeSet = new Set(actualRecordTypes);
        const matchingClass = scopeClasses.find((iri) =>
          recordTypeSet.has(iri) && policies.some((policy) => policy.matchedClasses.includes(iri)));
        const queryClassPolicy = matchingClass
          ? policies.find((policy) => policy.templates.length > 0 && policy.matchedClasses.includes(matchingClass)) ?? null
          : null;
        const explicitSelection = manualRecordFormatSelectionRef.current;
        const sameRecord = explicitSelection?.recordUri === selectedUri && explicitSelection.queryXml === queryXml;
        const manualPolicy = sameRecord
          ? policies.find((policy) => policy.uri === explicitSelection.policyUri &&
              policy.templates.some((template) => template.uri === explicitSelection.templateUri)) ?? null
          : null;
        const manualDefault = sameRecord && explicitSelection?.templateUri === "";
        if (manualDefault) {
          preferredTemplate = "";
        } else if (manualPolicy && explicitSelection) {
          preferredPolicy = manualPolicy;
          preferredTemplate = explicitSelection.templateUri;
        } else if (queryClassPolicy && !(recordFormatMemoryEnabled() && remembered)) {
          preferredPolicy = queryClassPolicy;
          preferredTemplate = queryClassPolicy.templates[0]?.uri ?? "";
        }
        if (controller.signal.aborted) return;
        if (recordFormatMemoryEnabled() && !remembered && !manualDefault && !manualPolicy) preferredTemplate = "";
        setRecordPolicy(preferredPolicy);
        setSelectedRecordTemplateUri(preferredTemplate);
        setRecordFormatEnabled(Boolean(preferredTemplate));
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        setRecordPolicyError(error instanceof Error ? error.message : "Could not look up the record policy.");
      }
    }).finally(() => {
      recordLifecycle.releaseAbort(currentRecordDescriptionKey, "policy", controller);
      if (!controller.signal.aborted) { setIsLoadingRecordPolicy(false); setRecordPolicyCheckedUri(selectedUri); }
    });
    return () => { controller.abort(); recordLifecycle.releaseAbort(currentRecordDescriptionKey, "policy", controller); };
  }, [selectedUri, selectedRecordTermType, personalSparqlEndpoint, describedRecord, describedRecordUri, isDescribing, recordFormatPreferenceLoaded, authSession, personalPoliciesReady, personalPoliciesSeedError, selectedResult?.uri, selectedGroupRecord?.uri, queryXml, historyBookmarkId, recordExecutionReady]);


  const browseValidationRequestRef = useRef<AbortController | null>(null);
  const recordValidationIdentityRef = useRef(currentRecordDescriptionKey);
  recordValidationIdentityRef.current = currentRecordDescriptionKey;
  useEffect(() => () => { browseValidationRequestRef.current?.abort(); }, [currentRecordDescriptionKey,recordExecutionReady]);
  async function validateSelectedRecord(policyOverride: RecordPolicyOption | null = recordPolicy) {
    if (!queryViewController.isScopeReady("record") || !selectedUri || !policyOverride || !personalPoliciesReady) return;
    browseValidationRequestRef.current?.abort();
    const controller = new AbortController();
    browseValidationRequestRef.current = controller;
    const validationKey = currentRecordDescriptionKey;
    const current = () => !controller.signal.aborted &&
      browseValidationRequestRef.current === controller && recordValidationIdentityRef.current === validationKey;
    setIsValidatingRecord(true);
    setRecordValidation(null);
    setRecordPolicyError("");
    try {
      // Validate the *same* immutable DESCRIBE snapshot used by the formatter.
      // A second query would allow validation to pass a different dataset.
      const snapshot = recordDescriptionSnapshot;
      if (!snapshot || snapshot.key !== currentRecordDescriptionKey || snapshot.uri !== selectedUri || isDescribing) {
        throw new Error("The record description must finish loading before validation.");
      }
      const report = await validateRecordSnapshot(policyOverride, snapshot, controller.signal);
      if (!current()) return;
      setRecordValidation(report);
      // Validate is the sole trigger for ingesting SHACL-discovered Personal facets.
      // Query clones preserve the live scope but cannot mutate its view.
      try {
        // Shape discovery is an FCT view over the same live focus scope.
        // Its compiler joins the W3C SHACL Core target declarations inside
        // the personal SHACL GRAPH. No precomputed TypeScript candidate lists,
        // parallel SHACL SPARQL service or generated-SPARQL manipulation.
        const validateTree = setQueryViewAttributes(workbenchQueryTreeApi.getDataTree(), {
          type: FCT_VIEW_TYPES.VALIDATE, limit: "1000", offset: "0",
        });
        const validateQueryXml = serializeFctQuery(validateTree);
        const facetResponse = await maestroQueryFetch("/proxy/api/fct", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "application/xml", ...proxyDebugHeaders("record-shacl-fct-validate", "RecordShaclFacets") },
          body: validateQueryXml,
        });
        const facetXml = await facetResponse.text();
        if (!current()) return;
        if (!facetResponse.ok) throw new Error(`SHACL FCT validate returned HTTP ${facetResponse.status}: ${sanitizeUpstreamDiagnostic(facetXml, Infinity)}`);
        const facetPayload = parseFctResponse(facetXml);
        if (facetPayload.error) throw new Error(facetPayload.error);
        if (facetPayload.incomplete) throw new Error("SHACL discovery was incomplete; retry validation with a narrower scope or longer timeout.");
        if (facetPayload.viewType !== FCT_VIEW_TYPES.VALIDATE) throw new Error("Expected an FCT validate view response.");
        const queuedFacets = Array.from(new Map(facetPayload.rows.flatMap((row) => {
          const path = row[2];
          if (path?.termType !== "uri" || !/^[a-z][a-z0-9+.-]*:/i.test(path.value) || path.value === RDF_TYPE_URI) return [];
          const direction = row[3]?.value === "reverse" ? "reverse" as const : "forward" as const;
          const facet = { uri: path.value, direction, label: "" };
          return [[`${direction}:${path.value}`, facet] as const];
        })).values());
        if (!queuedFacets.length) {
          setRecordPolicyError("Validation completed, but the FCT validate query returned no supported SHACL property paths in this focus scope.");
        } else {
          // Use the *current* authoritative snapshot, not the tree captured
          // before the asynchronous validation and SHACL requests began.
          const liveTree = workbenchQueryTreeApi.getTree();
          const scopePath = getPropertyPath();
          const scopeId = scopePath[scopePath.length - 1]?.id ?? null;
          const findScope = (tree: FctQueryTree): FctQueryNode[] | null => {
            if (!scopeId) return tree.children;
            const find = (nodes: FctQueryNode[]): FctQueryNode | null => {
              for (const node of nodes) {
                if (node.id === scopeId) return node;
                const nested = find(node.children);
                if (nested) return nested;
              }
              return null;
            };
            return find(tree.children)?.children ?? null;
          };
          const scopeChildren = findScope(liveTree);
          if (!scopeChildren || !scopeChildren.some((node) => (node.uiKey === "query-view" || node.id === "query-view"))) {
            throw new Error("The current FCT view changed while SHACL facets were being discovered. Please Validate again.");
          }
          let queuedTree = liveTree;
          let changed = false;
          for (const facet of queuedFacets) {
            const nodeName = facet.direction === "reverse" ? "property-of" : "property";
            const existing = findScope(queuedTree)?.find((node) =>
              node.name === nodeName && node.attributes.iri === facet.uri,
            );
            if (existing) continue;
            const newNode: FctQueryNode = {
              id: facet.direction === "reverse"
                ? `role-filter-${scopeId ? `${encodeURIComponent(scopeId)}-` : "root-"}${encodeURIComponent(facet.uri)}`
                : `property-filter-${scopeId ? `${encodeURIComponent(scopeId)}-` : "root-"}${encodeURIComponent(facet.uri)}`,
              name: nodeName,
              attributes: { iri: facet.uri },
              children: [],
            };
            queuedTree = workbenchQueryTreeApi.insertNode(queuedTree, scopeId, newNode);
            changed = true;
          }
          // Exactly one authoritative publication for all queued relationships.
          if (changed) replaceQueryTree(queuedTree);
          setFocusWidgetsSuppressed(false);
          setDefaultLeftTab("personal");
        }
      } catch (facetError) {
        if (!current()) return;
        browserLog.warn("record.validation.facets.failed", facetError);
        setRecordPolicyError(facetError instanceof Error ? `Validation completed, but SHACL facet ingestion failed: ${facetError.message}` : "SHACL facet ingestion failed.");
      }
    } catch (error) {
      if (current()) {
        const message = error instanceof Error ? error.message : "Could not validate this record.";
        setRecordPolicyError(message);
        recordLifecycle.send({ type: "OP_FAILED", key: validationKey, operation: "validation", error: message });
      }
    } finally {
      if (current()) setIsValidatingRecord(false);
      if (browseValidationRequestRef.current === controller) browseValidationRequestRef.current = null;
    }
  }

  // A formatter result belongs to one record and one selected template. Async
  // responses for older selections may finish later and must never repaint it.
  const currentRecordFormatKey = `${currentRecordDescriptionKey}\u0000${recordPolicy?.uri ?? ""}\u0000${selectedRecordTemplateUri}`;
  const latestRecordFormatKeyRef = useRef(currentRecordFormatKey);
  latestRecordFormatKeyRef.current = currentRecordFormatKey;
  // Abort obsolete Record formatter traffic when the selected Record, graph,
  // policy, or template changes. Previews share the same lifecycle.
  const recordFormatterAbortControllersRef = useRef(new Set<AbortController>());
  const recordLocalRerenderControllerRef = useRef<AbortController | null>(null);
  const latestUriLabelRevisionRef = useRef(uriLabelRevision);
  latestUriLabelRevisionRef.current = uriLabelRevision;
  // Preserve only the selected Record's already-approved XSLT and prepared XML.
  // Late URI labels can then rerender the formatted card entirely in the browser,
  // without another DESCRIBE, policy lookup, enrichment query, or Commons request.
  const recordPreparedTemplateRef = useRef<{
    key: string;
    templateUri: string;
    payload: Awaited<ReturnType<typeof loadClientPolicyTemplate>>;
  } | null>(null);
  const recordPreparedFormatXmlRef = useRef<{
    key: string;
    templateUri: string;
    sourceXml: string;
    queryXml: string;
    selectedUri: string;
    labelRevision: number;
    commonsImages: Array<{url: string; credit?: string; license?: string; source?: string; title?: string}>;
  } | null>(null);
  useEffect(() => () => {
    for (const controller of recordFormatterAbortControllersRef.current) controller.abort();
    recordFormatterAbortControllersRef.current.clear();
    recordLocalRerenderControllerRef.current?.abort();
    recordLocalRerenderControllerRef.current = null;
    recordPreparedFormatXmlRef.current = null;
    recordPreparedTemplateRef.current = null;
  }, [currentRecordFormatKey,recordExecutionReady]);
  
  
  const currentFormattedRecordHtml = formattedRecordKey === currentRecordFormatKey ? formattedRecordHtml : "";

  
  async function formatSelectedRecord(templateOverride?: string, preview = false, enrichLinkedResources = false, localRerender = false): Promise<string | null> {
    if (!queryViewController.isScopeReady("record") || !recordPolicy || !personalPoliciesReady) return null;
    const labelsOnly = localRerender;
    const prepared = labelsOnly ? recordPreparedFormatXmlRef.current : null;
    const preparedTemplate = labelsOnly ? recordPreparedTemplateRef.current : null;
    if (labelsOnly && (!prepared || prepared.key !== currentRecordFormatKey ||
        prepared.selectedUri !== selectedUri || !preparedTemplate ||
        preparedTemplate.key !== currentRecordFormatKey ||
        preparedTemplate.templateUri !== prepared.templateUri)) return null;
    const templateUri = prepared?.templateUri || templateOverride || selectedRecordTemplateUri || recordPolicy.template;
    if (!templateUri) {
      if (!preview) { setRecordFormatError("This policy does not identify an XSLT template yet."); setFormattedRecordHtml(""); }
      return null;
    }
    if (!recordDescriptionSnapshot || recordDescriptionSnapshot.uri !== selectedUri ||
        recordDescriptionSnapshot.key !== currentRecordDescriptionKey ||
        describedRecordUri !== selectedUri || isDescribing) return null;
    const requestKey = currentRecordFormatKey;
    const formatMode = captureRecordFormatMode();
    const controller = new AbortController();
    if (localRerender) {
      recordLocalRerenderControllerRef.current?.abort();
      recordLocalRerenderControllerRef.current = controller;
    }
    recordFormatterAbortControllersRef.current.add(controller);
    const isCurrentRequest = () => !controller.signal.aborted && latestRecordFormatKeyRef.current === requestKey;
    let formatStage = "Record formatting";
    if (!preview && !enrichLinkedResources && !localRerender && isCurrentRequest()) {
      setRecordFormatError(""); setFormattedRecordHtml(""); setFormattedRecordButtonsHtml({}); setFormattedRecordKey("");
      recordLifecycle.operation("format", "OP_STARTED", currentRecordDescriptionKey, requestKey);
    }
    try {
      if (!preview && !enrichLinkedResources && !localRerender) {
        formatStage = "Record SHACL validation";
        const checked = await validateRecordSnapshot(recordPolicy, recordDescriptionSnapshot);
        if (!isCurrentRequest()) return null;
        setRecordValidation(checked);
        if (!checked.complete || !checked.conforms) {
          throw new Error(`The selected format was not loaded because its SHACL validation did not pass. ${checked.message} ${checked.violations.map((v) => v.message).join(" ")}`.trim());
        }
      }
      formatStage = "Record template discovery (personal SPARQL)";
      const templatePayload = labelsOnly ? preparedTemplate!.payload : await loadClientPolicyTemplate(templateUri, controller.signal);
      if (!preview && !localRerender && isCurrentRequest()) setRecordDebug((current) => ({ ...current, templateLookup: templatePayload.debugSparql }));
      const hasInlineSandboxPlan = /<xsl:param\b[^>]*\bname\s*=\s*["']maestroPhase["']/.test(templatePayload.templateXslt);
      const hasDeferredEnrichment = Boolean(templatePayload.enrichmentXslt) || hasInlineSandboxPlan;
      if (!preview && !enrichLinkedResources && !localRerender && isCurrentRequest()) setFormatterHasEnrichment(hasDeferredEnrichment);
      if (!isCurrentRequest()) return null;
      formatStage = "Record formatting preparation";
      // Formatting never issues a second DESCRIBE. The snapshot is exactly the
      // data the default Record table received, including its completion status.
      // Do not transform a previous resource/graph selection while the new one loads.
      const snapshot = recordDescriptionSnapshot;
      if (!snapshot || snapshot.uri !== selectedUri || snapshot.key !== currentRecordDescriptionKey ||
          describedRecordUri !== selectedUri || isDescribing) {
        if (!preview && isCurrentRequest()) setRecordFormatError("The record description is not ready yet.");
        return null;
      }
      const sourceXml = new DOMParser().parseFromString(prepared?.sourceXml ?? snapshot.xml, "application/xml");
      if (sourceXml.querySelector("parsererror") || sourceXml.documentElement.localName !== "facets") {
        throw new Error("The Record viewer's DESCRIBE snapshot is not valid FCT XML.");
      }
      if (!preview && !localRerender && isCurrentRequest()) {
        setRecordDebug((current) => ({ ...current,
          formatterXml: current.xml,
          formatterSparql: current.sparql,
        }));
      }
      // A formatter can declare an optional XSLT query transformation in RDF.
      // This is generic template execution: predicates, relationships, and
      // presentation are owned by the selected stylesheet, not by Maestro.
      if (!preview && !localRerender && enrichLinkedResources && templatePayload.enrichmentXslt) {
        formatStage = "Record enrichment (Maestro SaxonJS)";
        const enrichmentQueryDocument = await transformMaestroQueryXslt(
          templatePayload.enrichmentXslt, sourceXml, serializeFctQuery(queryTree), selectedUri, controller.signal,
        );
        const enrichmentRoot = enrichmentQueryDocument.documentElement;
        if (!enrichmentRoot || enrichmentRoot.localName !== "query") throw new Error("Formatter enrichment XSLT did not produce an FCT query.");
        if (Array.from(enrichmentRoot.getElementsByTagName("*")).some((element) => element.localName === "view")) {
        // Only an explicitly selected Record graph/author may scope a
        // formatter enrichment request. In "All graphs", the Record's
        // DESCRIBE can come from a Project graph while a linked Result's DOI
        // is asserted in another named graph. Picking recordGraphs[0] here
        // silently removed those Result triples from merge-values.
        const activeGraph = selectedRecordAuthor || (selectedRecordGraph
          ? recordGraphs.find((uri) => uri.split("#", 1)[0] === selectedRecordGraph) ?? selectedRecordGraph
          : "");
        const originalAddr = enrichmentRoot.getAttribute("addr") || queryTree.attributes.addr || "";
        const delimiter = originalAddr.indexOf("@");
        if (activeGraph && delimiter >= 0) enrichmentRoot.setAttribute("addr", `${activeGraph}@${originalAddr.slice(delimiter + 1)}`);
        const enrichmentResponse = await cachedFetchFct("/proxy/api/fct", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("record-template-enrichment", "RecordTemplateEnrichment") },
          body: new XMLSerializer().serializeToString(enrichmentQueryDocument),
        });
        const enrichmentXml = await enrichmentResponse.text();
        if (!enrichmentResponse.ok) throw new Error(`Formatter enrichment query returned HTTP ${enrichmentResponse.status}: ${sanitizeUpstreamDiagnostic(enrichmentXml, Infinity)}`);
        const enrichmentDocument = new DOMParser().parseFromString(enrichmentXml, "application/xml");
        if (enrichmentDocument.querySelector("parsererror")) throw new Error("Invalid formatter enrichment response XML.");
        const namespace = "http://openlinksw.com/services/facets/1.0/";
        const targetResult = Array.from(sourceXml.getElementsByTagNameNS(namespace, "result"))
          .find((element) => element.getAttribute("type") === FCT_VIEW_TYPES.DESCRIBE);
        if (targetResult) {
          const insertTriple = (subject: string, predicate: string, object: Element) => {
            if (!subject || !predicate || !object.textContent?.trim()) return;
            const row = sourceXml.createElementNS(namespace, "fct:row");
            const subjectColumn = sourceXml.createElementNS(namespace, "fct:column");
            subjectColumn.setAttribute("datatype", "uri"); subjectColumn.textContent = subject;
            const predicateColumn = sourceXml.createElementNS(namespace, "fct:column");
            predicateColumn.setAttribute("datatype", "uri"); predicateColumn.textContent = predicate;
            const objectColumn = sourceXml.createElementNS(namespace, "fct:column");
            for (const attribute of Array.from(object.attributes)) objectColumn.setAttribute(attribute.name, attribute.value);
            objectColumn.textContent = object.textContent;
            row.append(subjectColumn, predicateColumn, objectColumn);
            targetResult.appendChild(row);
          };
          for (const row of Array.from(enrichmentDocument.getElementsByTagNameNS(namespace, "row"))) {
            const columns = Array.from(row.children).filter((node) => node.localName === "column");
            const resource = columns[0]?.textContent?.trim() ?? "";
            if (!resource) continue;
            const projections = new Map<string, Element[]>();
            for (const column of columns.slice(2)) {
              const path = column.getAttribute("path") || "";
              if (!path) continue;
              projections.set(path, Array.from(column.children).filter((node) => node.localName === "value"));
            }
            for (const [path, values] of projections) {
              const predicates = path.split(/\s+/);
              if (predicates.length !== 1) continue;
              for (const value of values) insertTriple(resource, predicates[0], value);
            }
            for (const [path, values] of projections) {
              const predicates = path.split(/\s+/);
              if (predicates.length !== 2) continue;
              for (const parent of projections.get(predicates[0]) ?? []) {
                const parentUri = parent.textContent?.trim() ?? "";
                for (const value of values) insertTriple(parentUri, predicates[1], value);
              }
            }
          }
        }
        } // A template with no applicable query view needs no enrichment.
      }
      if (!isCurrentRequest()) return null;
      // Optional Commons discovery is added to the READ-ONLY XML envelope.
      // The XSLT still selects and lays out every photograph using XPath.
      let commonsImages: Array<{url: string; credit?: string; license?: string; source?: string; title?: string}> = prepared?.commonsImages ?? [];
      if (!preview && !localRerender && templateUri.includes("DbpediaPlaceRecordTemplate")) {
        const rdfsLabel = "http://www.w3.org/2000/01/rdf-schema#label";
        const fctNs = "http://openlinksw.com/services/facets/1.0/";
        const label = Array.from(sourceXml.getElementsByTagNameNS(fctNs, "row"))
          .filter((row) => Array.from(row.children).filter((child) => child.localName === "column")[1]?.textContent?.trim() === rdfsLabel)
          .map((row) => Array.from(row.children).filter((child) => child.localName === "column")[2]?.textContent?.trim() ?? "")
          .find(Boolean) || selectedUri?.split("/").pop()?.replace(/_/g," ") || "";
        if (label) {
          try {
            const data = await callOpenApiService<{ query?: { pages?: Record<string, {title?: string; imageinfo?: Array<{thumburl?: string; url?: string; descriptionurl?: string; extmetadata?: Record<string, {value?: string}>}>}> } }>(
              "commons", "searchImages", {
                action: "query", format: "json", generator: "search", gsrnamespace: "6",
                gsrsearch: `filetype:bitmap intitle:"${label.slice(0, 120).replace(/["\\]/g, " ")}"`,
                gsrlimit: "6", prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "1280",
              }, AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]));
            const plain = (value: string | undefined) => (value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
            commonsImages = Object.values(data.query?.pages ?? {}).flatMap(page => {
              const info = page.imageinfo?.[0];
              const url = info?.thumburl ?? info?.url ?? "";
              if (!/^https:\/\/upload\.wikimedia\.org\//i.test(url)) return [];
              const source = info?.descriptionurl ?? "";
              return [{ url, credit: plain(info?.extmetadata?.Artist?.value), license: plain(info?.extmetadata?.LicenseShortName?.value),
                source: source.startsWith("https://commons.wikimedia.org/wiki/") ? source : "", title: plain(page.title) }];
            }).slice(0, 6);
          } catch (error) {
            if (controller.signal.aborted) return null;
            browserLog.debug("commons.images.unavailable", error);
          }
        }
      }
      if (!isCurrentRequest()) return null;
      // Apply the existing Record URI label cache to the prepared FCT XML.
      // EURIO's domain XSLT reads fct:column/@label for acronyms, parties,
      // and money, not only for generic links in the resulting HTML.
      for (const object of Array.from(sourceXml.getElementsByTagNameNS("http://openlinksw.com/services/facets/1.0/", "column"))) {
        if (object.getAttribute("datatype") !== "uri" && object.getAttribute("termType") !== "uri") continue;
        const uri = object.textContent?.trim() ?? "";
        if (!uri) continue;
        const label = knownUriLabel(uri);
        if (label) object.setAttribute("label", label);
      }
      const preparedXmlForReuse = new XMLSerializer().serializeToString(sourceXml);
      const inputLabelRevision = latestUriLabelRevisionRef.current;
      const queryXmlForFormat = prepared?.queryXml ?? serializeFctQuery(queryTree);
      formatStage = "Record formatting (Maestro SaxonJS)";
      const renderStarted = performance.now();
      const document = await transformMaestroRecordXslt(
        templatePayload.templateXslt,
        sourceXml,
        queryXmlForFormat,
        selectedUri,
        controller.signal,
        commonsImages,
        (preview || enrichLinkedResources) ? "complete" : "initial",
      );
      reportRecordPerformance("record-formatter-total", renderStarted, enrichLinkedResources ? "enriched" : "initial");
      if (!isCurrentRequest()) return null;
      formatStage = "Record template rendering";
      const templateRoot = document.body.firstElementChild;
      if (!templateRoot || templateRoot.tagName.toLowerCase() !== "section" || templateRoot.id !== "maestro-record-viewer") {
        throw new Error('The XSLT result must have a root <section id="maestro-record-viewer"> so it can replace the default Record viewer content.');
      }
      const validateTemplateElementIds = (phase: string) => {
        const sourceIds = new Set<string>();
        for (const element of Array.from(templateRoot.querySelectorAll("*"))) {
          const id = element.getAttribute("id");
          if (!id) {
            const ancestry: string[] = [];
            let current: Element | null = element;
            while (current && ancestry.length < 8) {
              const currentId = current.getAttribute("id");
              const classes = (current.getAttribute("class") ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).join(".");
              const description = current.tagName.toLowerCase() + (currentId ? "#" + currentId : "") + (classes ? "." + classes : "");
              ancestry.unshift(description);
              if (current === templateRoot) break;
              current = current.parentElement;
            }
            throw new Error("Template element <" + element.tagName.toLowerCase() + "> is missing its required id during " + phase + " for " + templateUri + "; DOM ancestry: " + ancestry.join(" > ") + ".");
          }
          if (sourceIds.has(id)) throw new Error("Template contains duplicate id \"" + id + "\" during " + phase + " for " + templateUri + ".");
          sourceIds.add(id);
        }
      };
      // Identify whether the missing element originates in XSLT output or
      // is introduced by Maestro while normalizing the rendered DOM.
      validateTemplateElementIds("XSLT output");
      // Use the same npm package/version notation used by registry dependency metadata.
      const frameworkRequirement = (templateRoot.getAttribute("mui:framework") ?? "").trim();
      const frameworkMatch = /^([a-z0-9@/._-]+)@\^(\d+)\.(\d+)\.(\d+)$/.exec(frameworkRequirement);
      if (!frameworkMatch) throw new Error('The template must declare a package requirement such as mui:framework="next@^16.4.0".');
      if (frameworkMatch[1] !== templatePayload.nextName) throw new Error(`Template framework package "${frameworkMatch[1]}" does not match the installed package "${templatePayload.nextName || "(unknown)"}".`);
      const installedVersion = /^(\d+)\.(\d+)\.(\d+)/.exec(templatePayload.nextVersion ?? "");
      if (!installedVersion) throw new Error("Maestro could not determine the installed Next.js version to check this template.");
      const requiredVersion = frameworkMatch.slice(2).map(Number);
      const actualVersion = installedVersion.slice(1).map(Number);
      const versionIsOlder = actualVersion[0] !== requiredVersion[0]
        ? actualVersion[0] < requiredVersion[0]
        : actualVersion[1] !== requiredVersion[1]
          ? actualVersion[1] < requiredVersion[1]
          : actualVersion[2] < requiredVersion[2];
      if (actualVersion[0] !== requiredVersion[0] || versionIsOlder) {
        throw new Error(`This template requires ${frameworkRequirement}; the installed version is ${templatePayload.nextVersion}.`);
      }
      // Resolve URI-valued card fields to RDF labels using the same graph server,
      // while preserving the URI for Maestro's root-value navigation.
      // Some older templates emit URI objects as plain <dd> text. Promote
      // those individual values to URI-aware links instead of requiring every
      // graph-stored stylesheet to be rewritten for Maestro navigation.
      for (const field of Array.from(document.body.querySelectorAll<HTMLElement>("dd[id]"))) {
        if (field.querySelector("[data-maestro-record-uri]")) continue;
        const text = (field.textContent ?? "").trim();
        if (!/^https?:\/\//i.test(text)) continue;
        const values = text.split(/,\s+(?=https?:\/\/)/i).filter(Boolean);
        if (!values.every((value) => /^https?:\/\//i.test(value))) continue;
        field.replaceChildren(...values.flatMap((value, index) => {
          const anchor = document.createElement("a");
          anchor.id = `${field.id}-link-${index + 1}`;
          anchor.setAttribute("data-maestro-record-uri", value);
          anchor.setAttribute("href", "#");
          anchor.textContent = value;
          if (index === 0) return [anchor];
          const separator = document.createElement("span");
          separator.id = `${field.id}-separator-${index + 1}`;
          separator.textContent = " · ";
          return [separator, anchor];
        }));
      }
      for (const term of Array.from(document.body.querySelectorAll<HTMLElement>("[data-maestro-property-value]"))) {
        if (!term.hasAttribute("resource") && !term.hasAttribute("data-maestro-record-uri")) {
          term.dataset.maestroShiftOnly = "true";
        }
      }
      const uriTargets = Array.from(document.body.querySelectorAll<HTMLElement>("[data-maestro-record-uri]"));
      // URI display labels are enriched separately in discovered graphs;
      // the authoritative Record SELECT never joins those label triples.
      for (const target of uriTargets) {
        // Provider-authored website / DOI links are external actions, not
        // RDF value pivots. Keep their URL, text, and target intact.
        if (target.matches("[data-maestro-external-link]")) continue;
        const uri = target.getAttribute("data-maestro-record-uri") ?? "";
        if (!uri) continue;
        if (target.getAttribute("data-maestro-preserve-formatted-label") !== "true") {
          target.textContent = knownUriLabel(uri) ?? toLabel(uri);
        }
        target.setAttribute("title", uri);
        target.setAttribute("href", "#");
        target.classList.add("cursor-pointer", "text-sky-700", "hover:underline", "dark:text-sky-400");
      }
      // Both views share this snapshot. Surface partial DESCRIBE responses rather
      // than imply that an omitted profile field was absent from the graph.
      if (recordDescriptionSnapshot.incomplete) {
        const warning = document.createElement("p");
        warning.id = "maestro-record-partial-warning";
        warning.className = "border-t bg-muted/40 px-5 py-2 text-xs text-muted-foreground";
        warning.textContent = "This record description is incomplete. Some fields may be missing.";
        templateRoot.querySelector("#record-fields")?.insertAdjacentElement("afterend", warning);
      }
      if (!preview && !enrichLinkedResources && !localRerender && hasDeferredEnrichment) {
        // Complete DESCRIBE-backed sections are already interactive. The next
        // XState-scoped formatting pass fills the remaining optional fields.
        const section = document.createElement("section");
        section.id = "maestro-record-enrichment-skeleton";
        section.className = "animate-pulse space-y-3 border-t border-border pt-5";
        section.setAttribute("role", "status");
        section.setAttribute("aria-label", "Loading additional record details");
        const heading = document.createElement("div");
        heading.id = "maestro-record-enrichment-skeleton-heading";
        heading.className = "h-3 w-32 rounded bg-muted";
        const first = document.createElement("div");
        first.id = "maestro-record-enrichment-skeleton-values";
        first.className = "h-3 w-3/4 rounded bg-muted";
        section.append(heading, first);
        templateRoot.appendChild(section);
      }
      validateTemplateElementIds("Maestro DOM normalization");
      const queryDefinitions = new Map<string, Element>();
      templateRoot.querySelectorAll("query[id]").forEach((element) => {
        const id = element.getAttribute("id");
        if (id) queryDefinitions.set(id, element);
      });
      // Keep XML query definitions and all their IDs in a hidden template area so repeated HTML components do not duplicate those IDs.
      const queryDefinitionContainer = document.createElement("div");
      queryDefinitionContainer.hidden = true;
      queryDefinitionContainer.setAttribute("aria-hidden", "true");
      queryDefinitionContainer.setAttribute("data-maestro-query-definitions", "true");
      for (const queryDefinition of queryDefinitions.values()) queryDefinitionContainer.appendChild(queryDefinition);
      if (queryDefinitions.size > 0) document.body.appendChild(queryDefinitionContainer);
      const xpathValues = (xml: XMLDocument, expression: string): string[] => {
        const resolver = (prefix: string | null) => prefix === "fct" ? "http://openlinksw.com/services/facets/1.0/" : null;
        try {
          const result = xml.evaluate(expression, xml.documentElement, resolver, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
          const values: string[] = [];
          for (let index = 0; index < result.snapshotLength; index += 1) {
            const node = result.snapshotItem(index);
            const value = node?.nodeType === Node.ATTRIBUTE_NODE ? node.nodeValue : node?.textContent;
            if (value?.trim()) values.push(value.trim());
          }
          if (values.length) return values;
          const scalar = xml.evaluate(expression, xml.documentElement, resolver, XPathResult.STRING_TYPE, null).stringValue;
          return scalar.trim() ? [scalar.trim()] : [];
        } catch {
          // A malformed or unmatched template XPath must never leak into the rendered record.
          return [];
        }
      };
      const sanitize = (root: Element) => {
        root.querySelectorAll("script, iframe, object, embed, form, base, link, style, meta[http-equiv]").forEach((element) => element.remove());
        for (const element of [root, ...Array.from(root.querySelectorAll("*"))]) {
          for (const attribute of Array.from(element.attributes)) {
            const name = attribute.name.toLowerCase();
            if (/^on/i.test(name) || name === "srcdoc") element.removeAttribute(attribute.name);
            else if (["href", "src", "action", "formaction", "xlink:href"].includes(name) && /^\s*javascript:/i.test(attribute.value)) element.removeAttribute(attribute.name);
          }
        }
      };
      const setBoundValue = (element: Element, values: string[]) => {
        let value = values.join(", ");
        // Render bookmark creation timestamps as a readable local date/time.
        if (element.getAttribute("mui:data") === "http://purl.org/dc/terms/created" && values[0]) {
          const parsedDate = new Date(values[0]);
          if (!Number.isNaN(parsedDate.getTime())) {
            value = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(parsedDate);
          }
        }
        const tagName = element.tagName.toLowerCase();
        if (tagName === "input") element.setAttribute("value", value);
        else if (tagName === "a" && element.hasAttribute("mui:data")) {
          const safeUrl = values[0] ?? "";
          if (/^(https?:\/\/|\/(?!\/)|\.{1,2}\/|\?|#)/i.test(safeUrl)) {
            element.setAttribute("href", safeUrl);
            element.setAttribute("target", element.id === "bookmark-title-link" ? "_self" : "_blank");
            element.setAttribute("rel", "noopener noreferrer");
          } else element.removeAttribute("href");
          element.textContent = value;
        } else if (element.getAttribute("mui:data") === "maestro:bookmark-tags") {
          element.replaceChildren(...values.map((tag) => {
            const badge = document.createElement("span");
            badge.className = "inline-flex items-center rounded-full border bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground";
            badge.textContent = tag;
            return badge;
          }));
        } else element.textContent = value;
      };
      const bindingExpression = (binding: string): string => {
        if (binding.startsWith("xpath:")) return binding.slice(6).trim();
        // Backward compatibility for existing templates that still bind by predicate IRI.
        const escaped = binding.replace(/&/g, "&amp;").replace(/'/g, "&apos;");
        // Match the predicate wherever it appears in a DESCRIBE row and read the row's final column as its object.
      // This avoids assuming that every FCT response shape places predicate/object in columns 2 and 3.
      return `/fct:facets/fct:result[@type='describe']/fct:row[fct:column[.='${escaped}']]/fct:column[last()]`;
      };
      const bindValues = (root: Element, xml: XMLDocument) => {
        for (const element of [root, ...Array.from(root.querySelectorAll("*"))]) {
          const binding = element.getAttribute("mui:data");
          if (binding) setBoundValue(element, xpathValues(xml, bindingExpression(binding)));
          const hrefBinding = element.getAttribute("mui:href");
          if (hrefBinding) {
            const href = xpathValues(xml, bindingExpression(hrefBinding))[0] ?? "";
            element.removeAttribute("mui:href");
            if (/^(https?:\/\/|\/(?!\/)|\.{1,2}\/|\?|#)/i.test(href)) {
              element.setAttribute("href", href);
              element.setAttribute("target", element.id === "bookmark-title-link" ? "_self" : "_blank");
              element.setAttribute("rel", "noopener noreferrer");
            } else {
              element.setAttribute("href", "");
            }
          }
        }
      };

      // Templates may declare controls with mui:parent="<id>". Remove those controls
      // from the record body and render them into the matching application button bar.
      const templateButtonsByParent: Record<string, string[]> = {};
      for (const button of Array.from(document.body.querySelectorAll("[mui\\:parent], [id$='-record-heading-icon']"))) {
        const parentId = (button.getAttribute("mui:parent") ?? (button.id.endsWith("-record-heading-icon") ? "record_title_icon" : "")).trim();
        button.removeAttribute("mui:parent");
        if (!parentId) throw new Error("A template control with mui:parent must name its target element id.");
        if (parentId === "record_title_icon" && (button.localName !== "svg" || button.namespaceURI !== "http://www.w3.org/2000/svg")) {
          throw new Error("The Record title icon slot only accepts SVG artwork.");
        }
        sanitize(button);
        (templateButtonsByParent[parentId] ??= []).push(button.outerHTML);
        button.remove();
      }

      const queryComponents = Array.from(document.body.querySelectorAll("[mui\\:query]"))
        .filter((element) => !element.closest("[data-maestro-query-definitions]"));
      const elementDepth = (element: Element) => { let depth = 0; for (let parent = element.parentElement; parent; parent = parent.parentElement) depth += 1; return depth; };
      queryComponents.sort((left, right) => elementDepth(right) - elementDepth(left));
      let queryInstanceCounter = 0;
      const makeInstanceIdsUnique = (root: Element) => {
        const elements = [root, ...Array.from(root.querySelectorAll("*"))];
        const replacements = new Map<string, string>();
        for (const element of elements) {
          const id = element.getAttribute("id");
          if (!id) continue;
          const uniqueId = `${id}--maestro-instance-${++queryInstanceCounter}`;
          replacements.set(id, uniqueId);
          element.setAttribute("id", uniqueId);
        }
        for (const element of elements) {
          for (const attributeName of ["for", "aria-labelledby", "aria-describedby", "aria-controls", "aria-owns", "headers", "list", "form"]) {
            const value = element.getAttribute(attributeName);
            if (!value) continue;
            const rewritten = value.split(/\s+/).map((id) => replacements.get(id) ?? id).join(" ");
            element.setAttribute(attributeName, rewritten);
          }
          const href = element.getAttribute("href");
          if (href?.startsWith("#") && replacements.has(href.slice(1))) element.setAttribute("href", `#${replacements.get(href.slice(1))}`);
        }
      };
      for (const component of queryComponents) {
        const queryId = component.getAttribute("mui:query") ?? "";
        const queryDefinition = queryDefinitions.get(queryId);
        if (!queryDefinition) throw new Error(`Template component references missing query id \"${queryId}\".`);
        const queryXml = queryDefinition.outerHTML;
        if (queryXml.length > 100000 || !/^\s*<query\b/i.test(queryXml) || !/openlinksw\.com\/services\/facets\/1\.0/.test(queryXml)) {
          throw new Error(`Embedded query \"${queryId}\" is not a valid bounded Maestro FCT query.`);
        }
        const queryResponse = await cachedFetchFct("/proxy/api/fct", {
          method: "POST", cache: "no-store",
          signal: controller.signal, headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("record-template-query", "RecordTemplateQuery") },
          body: queryXml,
        });
        const queryData = await readFctResponse(queryResponse);
        if (!isCurrentRequest()) return null;
        const results = queryData.results.slice(0, 100);
        const replacements: Element[] = [];
        for (const result of results) {
          if (!result.uri || result.termType !== "uri") continue;
          const clone = component.cloneNode(true) as Element;
          clone.removeAttribute("mui:query");
          clone.setAttribute("data-result-uri", result.uri);
          clone.setAttribute("data-maestro-query-instance", "true");
          makeInstanceIdsUnique(clone);
          // The removed per-resource DESCRIBE helper is not available here.
          // Bind from the already loaded Record snapshot instead.
          bindValues(clone, sourceXml);
          sanitize(clone);
          replacements.push(clone);
        }
        if (replacements.length) component.replaceWith(...replacements);
        else component.replaceWith(document.createTextNode(""));
      }

      // Evaluate XPath bindings against the actual fct:facets XML returned by DESCRIBE.
      const currentDocument = sourceXml;
      // Run the exact saved FCT query with a five-row window, then clone that XML
      // and change only the view type to count so the count uses identical filters.
      const historyQueryXml = xpathValues(currentDocument, "/fct:facets/fct:result[@type='describe']/fct:row[fct:column[.='https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#historyQueryXML']]/fct:column[last()]" )[0];
      const historyCountElement = document.body.querySelector("[mui\\:history-query-count]");
      const historyResultsElement = document.body.querySelector("[mui\\:history-query-results]");
      if ((historyCountElement || historyResultsElement) && historyQueryXml && /^\s*(?:<\?xml[^>]*>\s*)?<query\b/i.test(historyQueryXml)) {
        const savedQueryDocument = new DOMParser().parseFromString(historyQueryXml, "application/xml");
        if (savedQueryDocument.querySelector("parsererror")) throw new Error("The Bookmark's saved FCT query XML is malformed.");
        // addr is authoritative: its first @ separates graph from graph
        // server, and any later @ belongs to the graph-server portion.
        const savedQueryRoot = savedQueryDocument.documentElement;
        const existingAddress = savedQueryRoot.getAttribute("addr") ?? "";
        const addressDelimiter = existingAddress.indexOf("@");
        const endpointHint = addressDelimiter >= 0 ? existingAddress.slice(addressDelimiter + 1).trim() : "";
        // A bookmark executes where its own saved addr says, including Shared
        // endpoints. Never change a saved HTTP/HTTPS URI through registry aliases.
        if (!/^https?:\/\//i.test(endpointHint))
          throw new Error("The Bookmark's saved query addr has no HTTP(S) graph server.");
		
		
        const savedView = Array.from(savedQueryDocument.getElementsByTagName("*")).find((element) => element.localName === "view");
        if (!savedView) throw new Error("The Bookmark's saved FCT query has no view element.");
        savedView.setAttribute("limit", "5");
        savedView.setAttribute("offset", "0");
        const boundedQuery = new XMLSerializer().serializeToString(savedQueryDocument);
        const savedTree = parseFctQueryXml(new XMLSerializer().serializeToString(savedQueryDocument));
        if (!savedTree) throw new Error("Could not compile the saved query count.");
        const countXml = serializeFctQuery(setQueryViewAttributes(savedTree, {
          type: FCT_VIEW_TYPES.COUNT_DISTINCT, limit: "1", offset: "0",
        }));
        const [queryResponse, countResponse] = await Promise.all([
          cachedFetchFct("/proxy/api/fct", { method: "POST", cache: "no-store", signal: controller.signal,
            headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("bookmark-history-query-results", "BookmarkHistoryQueryResults") }, body: boundedQuery }),
          cachedFetchFct("/proxy/api/fct", { method: "POST", cache: "no-store", signal: controller.signal,
            headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "application/json", ...proxyDebugHeaders("bookmark-history-query-count", "BookmarkHistoryQueryCount") },
            body: JSON.stringify({ queryXml: countXml }) }),
        ]);
        const [queryResponseText, countResponseText] = await Promise.all([queryResponse.clone().text(), countResponse?.clone().text() ?? Promise.resolve("Count unavailable")]);
        if (!isCurrentRequest()) return null;
        const queryData = await readFctResponse(queryResponse);
        // Scalar COUNT is evaluated over the entire saved FCT scope, never
        // a second result window with LIMIT 100000.
        let total: number | null = null;
        if (countResponse?.ok) {
          try {
            const data = await readFctResponse(countResponse.clone());
            const n = data.incomplete || data.viewType !== FCT_VIEW_TYPES.COUNT_DISTINCT
              ? NaN : Number(data.rows[0]?.[0]?.value ?? NaN);
            if (Number.isSafeInteger(n) && n >= 0) total = n;
          } catch { /* Preserve preview when count is unavailable. */ }
        }
        const sparqlMatch = queryResponseText.match(/<fct:sparql>([\s\S]*?)<\/fct:sparql>/i);
        setBookmarkQueryDebug({ xml: boundedQuery, sparql: sparqlMatch ? sparqlMatch[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&") : "SPARQL was not included in the FCT response.", response: queryResponseText, countResponse: countResponseText });
        if (historyCountElement) {
          historyCountElement.removeAttribute("mui:history-query-count");
          historyCountElement.textContent = total !== null
            ? `${shortenCount(total)} matching result${total === 1 ? "" : "s"}; showing up to five.`
            : `${shortenCount(queryData.results.length)} result${queryData.results.length === 1 ? "" : "s"} returned; showing up to five (count unavailable).`;
        }
        if (historyResultsElement) {
          historyResultsElement.removeAttribute("mui:history-query-results");
          const itemTemplate = historyResultsElement.querySelector("li");
          historyResultsElement.replaceChildren();
          for (const result of queryData.results.slice(0, 5)) {
            const item = itemTemplate?.cloneNode(true) as HTMLLIElement | undefined ?? document.createElement("li");
            item.textContent = result.title || result.uri;
            item.removeAttribute("id");
            if (result.uri && result.termType === "uri") {
              const link = document.createElement("a");
              link.href = result.uri; link.target = "_blank"; link.rel = "noopener noreferrer";
              link.textContent = result.title || result.uri; link.className = "underline underline-offset-2";
              item.replaceChildren(link);
            }
            historyResultsElement.appendChild(item);
          }
          if (!queryData.results.length) {
            const item = document.createElement("li"); item.textContent = "No results returned.";
            historyResultsElement.appendChild(item);
          }
        }
      } else {
        if (historyCountElement) historyCountElement.textContent = historyQueryXml ? "The saved query could not be run." : "No saved FCT query is stored on this Bookmark.";
        if (historyResultsElement) historyResultsElement.replaceChildren();
      }
      for (const element of Array.from(document.body.querySelectorAll("[mui\\:data], [mui\\:href]"))) {
        if (element.closest("[data-maestro-query-instance]")) continue;
        const binding = element.getAttribute("mui:data");
        if (binding === "maestro:bookmark-tags") {
          const tagValues = [
            ...xpathValues(currentDocument, "/fct:facets/fct:result[@type='describe']/fct:row[fct:column[.='http://purl.org/dc/terms/subject']]/fct:column[last()]"),
            ...xpathValues(currentDocument, "/fct:facets/fct:result[@type='describe']/fct:row[fct:column[.='http://rdfs.org/scot/ns#has_tag']]/fct:column[last()]"),
            ...xpathValues(currentDocument, "/fct:facets/fct:result[@type='describe']/fct:row[fct:column[.='http://www.w3.org/2004/02/skos/core#prefLabel']]/fct:column[last()]"),
          ].filter((value) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(value));
          setBoundValue(element, [...new Set(tagValues)]);
        } else if (binding) setBoundValue(element, xpathValues(currentDocument, bindingExpression(binding)));
        const hrefBinding = element.getAttribute("mui:href");
        if (hrefBinding) {
          const href = xpathValues(currentDocument, bindingExpression(hrefBinding))[0] ?? "";
          element.removeAttribute("mui:href");
          if (/^(https?:\/\/|\/(?!\/)|\.{1,2}\/|\?|#)/i.test(href)) {
            element.setAttribute("href", href);
            element.setAttribute("target", element.id === "bookmark-title-link" ? "_self" : "_blank");
            element.setAttribute("rel", "noopener noreferrer");
          } else {
            // Do not expose unresolved XPath expressions or retain a stale destination.
            element.setAttribute("href", "");
          }
        }
      }
      // XSLT may emit declarative template calls. Interpret them against query
      // clones, not the authoritative live tree. A live-scope call is queued
      // until the full stylesheet and all sandbox queries have completed.
      // Grammar:
      //   <mui:template-call scope="sandbox" action="fctQueryTreeApi.setSearchText(undefined, 'cat')"
      //                      execute="true" target="template-results" />
      //   <mui:template-call scope="live" action="fctQueryTreeApi.addClass(undefined, null, 'http://example.org/Cat')" />
      // Optional direct <query> children of a sandbox call may be emitted by
      // xsl:copy-of from /mctx:context/mctx:query/fct:query.
      const templateCalls = Array.from(document.body.querySelectorAll("mui\\:template-call"));
      if (templateCalls.length > 64) throw new Error("The XSLT template exceeds the limit of 64 query calls.");
      const templateApi = workbenchQueryTreeApi as unknown as Record<string, (...args: unknown[]) => unknown>;
      let sandboxTree = workbenchQueryTreeApi.getTree(queryTree);
      let queuedLiveTree = workbenchQueryTreeApi.getTree(queryTree);
      const liveSnapshots: string[] = [];
      let executedSandboxQueries = 0;
      for (const call of templateCalls) {
        const scope = (call.getAttribute("scope") ?? "sandbox").trim();
        if (scope !== "sandbox" && scope !== "live") throw new Error("XSLT template call scope must be sandbox or live.");
        const action = (call.getAttribute("action") ?? "").trim();
        const explicitQuery = call.querySelector("query");
        if (scope === "live" && explicitQuery) throw new Error("Live template calls must use the approved query-edit API, not raw query XML.");
        if (action) {
          const parsedAction = parsePolicyQueryAction(action, call, selectedUri);
          const startingTree = scope === "live" ? queuedLiveTree : sandboxTree;
          const result = templateApi[parsedAction.method](startingTree, ...parsedAction.args.slice(1));
          if (!result || typeof result !== "object") throw new Error(`Template operation ${parsedAction.method} did not produce a query tree.`);
          const nextTree = workbenchQueryTreeApi.getTree(result as typeof startingTree);
          if (scope === "live") {
            queuedLiveTree = nextTree;
            liveSnapshots.push(serializeFctQuery(nextTree));
          } else sandboxTree = nextTree;
        } else if (!explicitQuery) {
          throw new Error("An XSLT template call must have an approved action or a cloned query.");
        }

        if (call.getAttribute("execute") === "true") {
          if (scope !== "sandbox") throw new Error("Only sandboxed template queries may execute before the live queue is flushed.");
          if (++executedSandboxQueries > 4) throw new Error("The XSLT template exceeds four sandbox query executions.");
          let queryXml = explicitQuery ? explicitQuery.outerHTML : serializeFctQuery(sandboxTree);
          const isolatedQuery = new DOMParser().parseFromString(snapshotFctQueryXml(queryXml, "data"), "application/xml");
          if (isolatedQuery.querySelector("parsererror") || isolatedQuery.documentElement.localName !== "query") {
            throw new Error("Sandbox template query is not a valid FCT XML query.");
          }
          const address = isolatedQuery.documentElement.getAttribute("addr") ?? "";
          const currentAddress = queryTree.attributes.addr ?? "";
          // Templates may change filters and view settings, but must not
          // silently redirect credentials/requests to a different graph server.
          if (!address || address.slice(address.indexOf("@") + 1) !== currentAddress.slice(currentAddress.indexOf("@") + 1)) {
            throw new Error("A sandbox query must use the live query's graph server.");
          }
          for (const view of Array.from(isolatedQuery.getElementsByTagName("*")).filter((element) => element.localName === "view")) {
            const limit = Number(view.getAttribute("limit") ?? 30);
            if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) view.setAttribute("limit", "100");
            view.setAttribute("offset", "0");
          }
          queryXml = new XMLSerializer().serializeToString(isolatedQuery);
          if (queryXml.length > 100000) throw new Error("Sandbox FCT query is too large.");
          if (!preview) {
            const response = await cachedFetchFct("/proxy/api/fct", {
              method: "POST", cache: "no-store",
              signal: controller.signal, headers: {"x-maestro-view-tab": "record", "x-maestro-view-ribbon": "session",  "Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("record-xslt-sandbox", "RecordXsltSandbox") },
              body: queryXml,
            });
            const results = (await readFctResponse(response)).results.slice(0, 100);
            if (!isCurrentRequest()) return null;
            const targetId = (call.getAttribute("target") ?? "").trim();
            const target = targetId ? document.getElementById(targetId) : null;
            if (target) {
              // Preserve the first child as a styled result prototype when present.
              const prototype = target.firstElementChild?.cloneNode(true) as Element | undefined;
              target.replaceChildren();
              for (const result of results) {
                const child = prototype?.cloneNode(true) as Element | undefined ?? document.createElement("div");
                child.removeAttribute("id");
                child.textContent = result.title || result.uri;
                target.appendChild(child);
              }
            }
          }
        }
        call.remove();
      }

      if (!preview && !isCurrentRequest()) return null;
      if (!preview && liveSnapshots.length) {
        // Save every intermediate History snapshot in queue order, but do not
        // publish any intermediate tree. Only the final replaceTree notifies
        // Maestro's FCT subscribers and causes a query to execute.
        const finalXml = liveSnapshots[liveSnapshots.length - 1];
        if (authSession && personalStoreReady) {
          templateHistoryFlushRef.current = true;
          try {
            await historyWriteQueueRef.current;
            let previousXml = serializeFctQuery(queryTree);
            let finalVisitId = historyVisitQueryRef.current === previousXml ? historyVisitIdRef.current : "";
            for (const snapshot of liveSnapshots) {
              if (snapshot === previousXml) continue;
              const url = new URL(window.location.href);
              url.searchParams.set("q", encodeShareQueryParameter(snapshot));
              finalVisitId = await writeHistoryVisit(snapshot, url.toString(), deriveHistoryAction(previousXml, snapshot));
              previousXml = snapshot;
            }
            // The loop already persisted the final query; publish its actual ID.
            if (finalVisitId && previousXml === finalXml) {
              historyVisitQueryRef.current = finalXml;
              historyVisitIdRef.current = finalVisitId;
              setHistoryBookmarkId(finalVisitId);
            }
          } catch (cause) {
            browserLog.warn("history.queued-edits.failed", cause);
            // Let Maestro's ordinary History effect record the final query if
            // an intermediate History write fails.
            historyVisitQueryRef.current = "";
            historyVisitIdRef.current = "";
            setHistoryBookmarkId("");
          } finally {
            templateHistoryFlushRef.current = false;
          }
        }
        // Live template calls are based on a snapshot captured before their
        // asynchronous sandbox queries. Preserve the current root-level strict
        // void-variable setting so a Sheet edit made while the formatter was
        // running cannot be overwritten when its queued tree is published.
        const currentLiveTree = workbenchQueryTreeApi.getTree();
        const queuedAttributes = { ...queuedLiveTree.attributes };
        delete queuedAttributes["strict-void-variable-checking"];
        delete queuedAttributes["disable-void-variable-checking"];
        const currentStrictSetting = currentLiveTree.attributes["strict-void-variable-checking"];
        if (currentStrictSetting !== undefined) queuedAttributes["strict-void-variable-checking"] = currentStrictSetting;
        queuedLiveTree = { ...queuedLiveTree, attributes: queuedAttributes };
        replaceQueryTree(queuedLiveTree);
      }

      sanitize(document.body);
      // Embedded XML query definitions remain present with their IDs in the hidden template area.
      document.querySelectorAll("query").forEach((element) => { element.setAttribute("hidden", ""); element.setAttribute("aria-hidden", "true"); });
      if (preview) {
        const previewRoot = document.body.firstElementChild;
        if (previewRoot) {
          previewRoot.querySelectorAll("[id]").forEach((element) => element.setAttribute("id", `preview-${templateUri.replace(/[^a-z0-9]/gi, "-")}-${element.id}`));
          if (previewRoot.id) previewRoot.id = `preview-${templateUri.replace(/[^a-z0-9]/gi, "-")}-${previewRoot.id}`;
        }
        return document.body.innerHTML;
      }
      if (!isCurrentRequest()) return null;
      // Store the already-transformed input and approved stylesheet only after
      // the current request has produced a valid, sanitized Record card.
      if (!preview && !localRerender) {
        recordPreparedTemplateRef.current = { key: requestKey, templateUri, payload: templatePayload };
        recordPreparedFormatXmlRef.current = {
          key: requestKey, templateUri, sourceXml: preparedXmlForReuse,
          queryXml: queryXmlForFormat, selectedUri, 
          labelRevision: inputLabelRevision, commonsImages,
        };
      }
      setFormattedRecordButtonsHtml(Object.fromEntries(Object.entries(templateButtonsByParent).map(([parentId, buttons]) => [parentId, buttons.join("")])));
      const initialRecordHtml = document.body.innerHTML;
      setFormattedRecordHtml(initialRecordHtml);
      setFormattedRecordKey(requestKey);
      if (!preview && !enrichLinkedResources && !localRerender && formatMode.ready && !formatMode.pinned && formatMode.isCurrent()) setRecordControlsOpen(false);
      return initialRecordHtml;
    } catch (error) {
      if (controller.signal.aborted || !isCurrentRequest() ||
          (error instanceof Error && error.name === "AbortError")) return null;
      const detail = error instanceof Error ? error.message : "Unknown error";
      const message = `${formatStage} failed: ${detail}`;
      if (!preview && !enrichLinkedResources && !localRerender) {
        setRecordFormatError(message);
        setFormattedRecordHtml("");
        setFormattedRecordKey("");
        setFormattedRecordButtonsHtml({});
      }
      if (enrichLinkedResources) {
        browserLog.warn("record.stylesheet.enrichment.failed", message);
        if (isCurrentRequest()) {
          // The initial DESCRIBE-backed Record remains usable even when its
          // optional enrichment fails. Replace the skeleton with a bounded
          // notice instead of leaving an indefinite loading animation.
          setFormattedRecordHtml(current => {
            if (!current.includes('id="maestro-record-enrichment-skeleton"')) return current;
            const parsed = new DOMParser().parseFromString(current, "text/html");
            const pending = parsed.querySelector("#maestro-record-enrichment-skeleton");
            if (!pending) return current;
            const notice = parsed.createElement("p");
            notice.id = "maestro-record-enrichment-unavailable";
            notice.className = "border-t border-border pt-3 text-xs text-muted-foreground";
            notice.textContent = "Some additional record details are unavailable.";
            pending.replaceWith(notice);
            return parsed.body.innerHTML;
          });
        }
      } else if (localRerender) {
        browserLog.warn("record.stylesheet.local-rerender.failed", { error });
      }
      return null;
    } finally {
      if (!preview && !enrichLinkedResources && !localRerender && !isCurrentRequest()) {
        recordLifecycle.operation("format", "OP_CANCELLED", currentRecordDescriptionKey, requestKey);
      }
      recordFormatterAbortControllersRef.current.delete(controller);
      if (recordLocalRerenderControllerRef.current === controller) recordLocalRerenderControllerRef.current = null;
    }
  }

  // A late label batch changes only the Record presentation. Rerender from the
  // saved prepared XML and approved stylesheet; do not query the graph again.
  useEffect(() => {
    if (!recordExecutionReady) return;
    const prepared = recordPreparedFormatXmlRef.current;
    if (!prepared || prepared.key !== currentRecordFormatKey ||
        prepared.selectedUri !== selectedUri || !currentFormattedRecordHtml ||
        prepared.labelRevision >= uriLabelRevision) return;
    prepared.labelRevision = uriLabelRevision;
    void formatSelectedRecord(undefined, false, false, true);
    return () => { recordLocalRerenderControllerRef.current?.abort(); };
  }, [recordExecutionReady, uriLabelRevision, currentRecordFormatKey, currentFormattedRecordHtml, selectedUri]);

  // Formatters may request a second, bounded enrichment pass through their
  // graph-declared XSLT query pivot. This pipeline is independent of domain.
  
  useEffect(() => {
    if (!recordExecutionReady) return;
    if (!formatterHasEnrichment || !currentFormattedRecordHtml ||
        !recordDescriptionSnapshot || recordDescriptionSnapshot.key !== currentRecordDescriptionKey ||
        !selectedUri || isDescribing) return;
    const key = currentRecordFormatKey;
    if (attemptedFormatterEnrichmentRef.current === key) return;
    attemptedFormatterEnrichmentRef.current = key;
    void formatSelectedRecord(undefined, false, true);
  }, [recordExecutionReady, formatterHasEnrichment, currentFormattedRecordHtml, currentRecordFormatKey, recordDescriptionSnapshot, currentRecordDescriptionKey, selectedUri, isDescribing]);

  useEffect(() => {
    if (!recordExecutionReady) return;
    if (!recordFormatMenuOpen || !recordPolicy || !selectedUri || recordPolicyCheckedUri !== selectedUri || recordPolicies.flatMap((policy) => policy.templates).length < 1) { setRecordFormatPreviews({}); return; }
    let cancelled = false;
    void (async () => {
      const previews: Record<string, string> = {};
      for (const template of recordPolicy.templates) {
        const html = await formatSelectedRecord(template.uri, true);
        if (html) previews[template.uri] = html;
        if (cancelled) return;
      }
      if (!cancelled) setRecordFormatPreviews(previews);
    })();
    return () => { cancelled = true; };
  }, [recordExecutionReady, recordFormatMenuOpen, recordPolicy?.uri, recordPolicies.map((policy) => `${policy.uri}:${policy.templates.map((template) => template.uri).join(",")}`).join("|"), selectedUri, personalSparqlEndpoint, recordPolicyCheckedUri]);

  useEffect(() => {
    if (!recordExecutionReady) return;
    if (!recordFormatPreferenceLoaded || !recordFormatEnabled || !recordPolicy || !selectedUri || isDescribing || isLoadingRecordPolicy || recordPolicyCheckedUri !== selectedUri || currentFormattedRecordHtml || !recordDescriptionSnapshot || recordDescriptionSnapshot.key !== currentRecordDescriptionKey || describedRecordUri !== selectedUri) return;
    const requestKey = currentRecordFormatKey;
    if (activeFormatterRequestRef.current === requestKey) return;
    activeFormatterRequestRef.current = requestKey;
    void formatSelectedRecord().finally(() => {
      if (activeFormatterRequestRef.current === requestKey) activeFormatterRequestRef.current = "";
    });
  }, [recordExecutionReady, recordFormatPreferenceLoaded, recordFormatEnabled, recordPolicy?.uri, selectedRecordTemplateUri, selectedUri, isDescribing, isLoadingRecordPolicy, recordPolicyCheckedUri, currentFormattedRecordHtml, recordDescriptionSnapshot, currentRecordDescriptionKey, describedRecordUri]);

  // Read service metadata from the SHACL policy graph. The formatter never
  // contains a list of APIs, and there are no service-specific branches here.
  useEffect(() => {
    if (!recordExecutionReady) return;
    const key = `${selectedUri}\u0000${currentRecordDescriptionKey}\u0000${selectedRecordTemplateUri}`;
    activeServiceRecordRef.current = key;
    setRecordServices([]);
    setRecordServiceTab("");
    setRecordServiceArguments({});
    setRecordServiceResults({});
    if (!personalStoreReady || !selectedUri || describedRecordUri !== selectedUri || isDescribing ||
        recordDescriptionSnapshot?.key !== currentRecordDescriptionKey) return;
    const recordTypes = Array.from(new Set(describedRecord.filter((item) =>
      item.direction === "property" && item.property === "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" &&
      /^https?:\/\//i.test(item.value)).map((item) => item.value)));
    // A class constrained by the authoritative query remains valid scope
    // context if the Record SELECT was partial and omitted its rdf:type row.
    const scopeTypes = getClassesAtNode(getPropertyPath().at(-1)?.id ?? null);
    const types = Array.from(new Set([...recordTypes, ...scopeTypes]));
    if (!types.length) return;
    const controller = new AbortController();
    void discoverRecordServices(types,controller.signal).then((services) => {
      if (!controller.signal.aborted && activeServiceRecordRef.current === key) setRecordServices(services);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) browserLog.info("record.services.discovery-unavailable", error);
    });
    return () => { controller.abort(); for (const request of recordServiceInvocationRef.current.values()) { request.controller.abort(); request.clock.dispose(); } recordServiceInvocationRef.current.clear(); };
  }, [recordExecutionReady, selectedUri, currentRecordDescriptionKey, selectedRecordTemplateUri, describedRecordUri, isDescribing, personalStoreReady, recordDescriptionSnapshot?.key]);

  // The stylesheet opts a text field into the generic expandable-text behavior.
  // Maestro never needs to know its RDF domain or its template-specific element IDs.
  useEffect(() => {
    const root = formattedRecordContainerRef.current;
    if (!root || !currentFormattedRecordHtml) return;
    const summaries = Array.from(root.querySelectorAll<HTMLElement>("[data-maestro-expandable]"));
    if (!summaries.length) return;
    const cleanups: Array<() => void> = [];

    for (const summary of summaries) {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "mt-1 inline-flex min-h-7 items-center text-xs font-medium text-current underline underline-offset-2 opacity-75 transition-opacity hover:opacity-100 focus-visible:rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
      toggle.textContent = "more…";
      toggle.setAttribute("aria-controls", summary.id);
      toggle.setAttribute("aria-expanded", "false");
      toggle.hidden = true;
      summary.insertAdjacentElement("afterend", toggle);
      const oldOverflow = summary.style.overflow;
      const oldMaxHeight = summary.style.maxHeight;
      const oldMaskImage = summary.style.maskImage;
      const oldTransition = summary.style.transition;
      let expanded = false;
      let wasLong = false;
      const sync = () => {
        const styles = window.getComputedStyle(summary);
        const fontSize = Number.parseFloat(styles.fontSize) || 14;
        const lineHeight = styles.lineHeight === "normal"
          ? fontSize * 1.5
          : Number.parseFloat(styles.lineHeight) || fontSize * 1.5;
        const collapsedHeight = Math.ceil(lineHeight * 8);
        const naturalHeight = summary.scrollHeight;
        wasLong = naturalHeight > collapsedHeight + 2;
        toggle.hidden = !wasLong;
        if (!wasLong) {
          summary.style.maxHeight = "";
          summary.style.maskImage = "";
          summary.style.overflow = "";
          return;
        }
        summary.style.overflow = "hidden";
        summary.style.maxHeight = `${expanded ? naturalHeight : collapsedHeight}px`;
        summary.style.maskImage = expanded ? "none" : "linear-gradient(to bottom, black 52%, transparent 100%)";
        toggle.textContent = expanded ? "less…" : "more…";
        toggle.setAttribute("aria-expanded", String(expanded));
      };
      summary.style.transition = "max-height 250ms ease, mask-image 250ms ease";
      const click = () => { expanded = !expanded; sync(); };
      toggle.addEventListener("click", click);
      const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
      observer?.observe(root);
      sync();
      cleanups.push(() => {
        observer?.disconnect();
        toggle.removeEventListener("click", click);
        toggle.remove();
        summary.style.overflow = oldOverflow;
        summary.style.maxHeight = oldMaxHeight;
        summary.style.maskImage = oldMaskImage;
        summary.style.transition = oldTransition;
      });
    }
    return () => { for (const cleanup of cleanups) cleanup(); };
  }, [currentFormattedRecordHtml]);

  // XSLT stylesheets may declare a service host using generic data attributes.
  // Portals preserve React event handling without rewriting template content.
  useEffect(() => {
    const root = formattedRecordContainerRef.current;
    const tabs = root?.querySelector<HTMLElement>("[data-maestro-services-tabs]");
    const host = root?.querySelector<HTMLElement>("[data-maestro-services-host]");
    if (!root || !tabs || !host || !currentFormattedRecordHtml) { setRecordServiceDom(null); return; }
    setRecordServiceDom((previous) => previous?.tabs === tabs && previous?.host === host ? previous : {tabs,host});
    const props = root.querySelector<HTMLElement>("[data-maestro-services-properties]");
    const propsButton = root.querySelector<HTMLButtonElement>("[data-maestro-services-properties-tab]");
    if (props) props.hidden = Boolean(recordServiceTab);
    if (propsButton) {
      propsButton.setAttribute("aria-selected", String(!recordServiceTab));
      propsButton.classList.toggle("bg-accent", !recordServiceTab);
      propsButton.onclick = () => setRecordServiceTab("");
    }
    return () => { if (propsButton) propsButton.onclick = null; };
  }, [currentFormattedRecordHtml, recordServiceTab]);

  async function invokeRecordService(service: RecordService, operation: RecordService["operations"][number]) {
    const snapshot = recordDescriptionSnapshot;
    if (!snapshot || snapshot.uri !== selectedUri || snapshot.key !== currentRecordDescriptionKey ||
        describedRecordUri !== selectedUri) return;
    const key = `${selectedUri}\u0000${currentRecordDescriptionKey}\u0000${selectedRecordTemplateUri}`;
    const argumentsForService = recordServiceArguments[service.uri] ?? {};
    if (operation.requires.some((name) => !argumentsForService[name])) return;
    const previousRequest = recordServiceInvocationRef.current.get(service.uri);
    previousRequest?.controller.abort(); previousRequest?.clock.dispose();
    const controller = new AbortController();
    const operationClock = createMaestroOperationClock();
    recordServiceInvocationRef.current.set(service.uri,{controller,clock:operationClock});
    setRecordServiceResults((previous) => ({...previous,[service.uri]:{html:"",error:"",loading:true,name:operation.label,operationClock}}));
    try {
      const result = await invokeClientRecordService({
        service:service.uri,operation:operation.uri,recordUri:selectedUri,
        queryXml,fctXml:snapshot.xml,arguments:argumentsForService,
      },controller.signal,operationClock.id);
      if (activeServiceRecordRef.current !== key) return;
      if (result.values) setRecordServiceArguments((previous) => ({...previous,
        [service.uri]:{...previous[service.uri],...result.values}}));
      // Sanitize graph-authored response HTML before it reaches React's
      // dangerouslySetInnerHTML: no script, embedded resources, handlers or URLs.
      const doc = new DOMParser().parseFromString(result.html ?? "", "text/html");
      const allowed = new Set(["SECTION","DIV","SPAN","P","H3","H4","TABLE","THEAD","TBODY","TR","TH","TD","UL","LI","OL","DETAILS","SUMMARY","STRONG","EM","PRE","CODE","BR"]);
      const clean = (node: Node): void => {
        for (const child of Array.from(node.childNodes)) {
          if (child.nodeType !== Node.ELEMENT_NODE) continue;
          const element = child as HTMLElement;
          if (!allowed.has(element.tagName)) { element.replaceWith(...Array.from(element.childNodes).filter((item) => item.nodeType === Node.TEXT_NODE)); continue; }
          for (const attr of Array.from(element.attributes)) if (attr.name !== "class") element.removeAttribute(attr.name);
          clean(element);
        }
      };
      clean(doc.body);
      setRecordServiceResults((previous) => ({...previous,[service.uri]:{html:doc.body.innerHTML,error:"",loading:false,name:operation.label}}));
    } catch (error) {
      if (activeServiceRecordRef.current === key) setRecordServiceResults((previous) => ({...previous,
        [service.uri]:{html:"",error:error instanceof Error?error.message:"Service failed.",loading:false,name:operation.label}}));
    } finally {
      if (recordServiceInvocationRef.current.get(service.uri)?.clock === operationClock) recordServiceInvocationRef.current.delete(service.uri);
      operationClock.dispose();
    }
  }

  // Template actions are parsed as a restricted API-call grammar, then dispatched through Maestro's existing query-update API.
  useEffect(() => {
    const root = formattedRecordContainerRef.current;
    if (!root || !formattedRecordHtml) return;
    const handleTemplateAction = (event: Event) => {
      // DOM addEventListener exposes Event; a click has MouseEvent modifiers.
      const shiftClick = event instanceof MouseEvent && event.shiftKey;
      const target = event.target;
      if (!(target instanceof Element)) return;
      // Providers may request that the user bookmark the calling FCT query.
      // This is a presentation signal only: it neither saves the query nor
      // changes policy state, and is available to any trusted XSLT provider.
      const bookmarkRequest = target.closest('[mui\\:request="bookmark-query"]');
      if (bookmarkRequest) {
        event.preventDefault();
        window.dispatchEvent(new Event("maestro:bookmark-query-request"));
        return;
      }
      const carouselButton = target.closest("[data-maestro-carousel]");
      if (carouselButton) {
        event.preventDefault();
        const carousel = carouselButton.closest("#record-carousel");
        const track = carousel?.querySelector<HTMLElement>("#record-carousel-track");
        if (track) {
          const direction = carouselButton.getAttribute("data-maestro-carousel") === "previous" ? -1 : 1;
          track.scrollBy({ left: track.clientWidth * direction, behavior: "smooth" });
        }
        return;
      }
      // Record-formatter chips can request the same property navigation as
      // result-card badges, with an explicit lexical contains comparison.
      const propertyChip = target.closest("[data-maestro-filter-property]");
      if (propertyChip) {
        event.preventDefault();
        const predicate = propertyChip.getAttribute("data-maestro-filter-property") ?? "";
        const value = propertyChip.getAttribute("data-maestro-filter-value") ?? "";
        const operator = propertyChip.getAttribute("data-maestro-filter-op") === "contains" ? "contains" : "=";
        if (/^https?:\/\//.test(predicate) && value.trim()) {
          navigateResultBadge(predicate, { value, type: "literal" }, "forward", false, operator);
        }
        return;
      }
      // Explicit formatter actions always win over the default hyperdata link.
      // In particular: Bookmark's saved-query link, Movie's Year chip, custom
      // mui:action calls, carousel controls, and ordinary external links that
      // do not represent a value in this Record.
      if (target.closest("#bookmark-title-link, [mui\\:href], [data-maestro-filter-property], [data-maestro-external-link]")) return;

      // Plain URI-value click opens that resource as a new query (the same
      // action as the Record title). Shift-click retains predicate/value search.
      // A literal cannot be a URI-root query, so preserve its typed lookup.
      const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
      const explicitAction = target.closest("[mui\\:action]");
      const link = explicitAction ? null : target.closest<HTMLAnchorElement>("a[href]");
      const recordUriLink = target.closest<HTMLElement>("[data-maestro-record-uri]");
      const linkedUri = recordUriLink?.getAttribute("data-maestro-record-uri")?.trim() ?? "";
      const href = link?.getAttribute("href") ?? "";
      const hrefIsResource = /^https?:\/\//i.test(href);
      // Do not hijack external actions (shopping, source links, share links).
      if (link && !recordUriLink && href !== "#" && !hrefIsResource) return;

      const candidates = describedRecord.filter((row) => row.termType !== "bnode" &&
        (row.direction === "property" || row.direction === "property-of"));
      const addr = queryTree.attributes.addr ?? "";
      const matchesFor = (text: string, explicitUri: string) => candidates.filter((row) => {
        if (explicitUri) return row.termType === "uri" && row.value === explicitUri;
        if (normalize(row.value) === text) return true;
        if (row.termType !== "uri") return false;
        const label = knownUriLabel(row.value);
        return (label && normalize(label) === text) ||
          normalize((row.value.split(/[\/#]/).pop() ?? "").replace(/_/g, " ")) === text;
      });
      // Start with the smallest visible value element. Never treat a whole
      // paragraph/table/section as a value merely because it contains one.
      let clickedValue: Element | null = explicitAction ? null : recordUriLink || link || target;
      let matches: typeof candidates = [];
      while (clickedValue && clickedValue !== root) {
        const name = clickedValue.tagName.toLowerCase();
        // Leaf divs sometimes contain a literal directly; container divs are
        // not values and must never become click targets wholesale.
        if (["section", "article", "table", "tbody", "tr", "dl"].includes(name) ||
            (name === "div" && clickedValue.children.length > 0)) break;
        const display = normalize(clickedValue.textContent ?? "");
        const valueUri = clickedValue === recordUriLink ? linkedUri :
          clickedValue === link && hrefIsResource ? href : "";
        if (display || valueUri) matches = matchesFor(display, valueUri);
        if (matches.length) break;
        clickedValue = clickedValue.parentElement;
      }
      // When the same lexical value occurs under multiple predicates, use
      // the nearest property label where possible. Never guess an RDF relation.
      if (matches.length > 1) {
        const row = target.closest("dd, td, li");
        const labelText = normalize(row?.previousElementSibling?.textContent ??
          row?.parentElement?.querySelector("dt, th")?.textContent ?? "").toLowerCase();
        if (labelText) {
          const compact = (iri: string) => iri.split(/[\/#]/).pop()?.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ").toLowerCase() ?? "";
          const narrowed = matches.filter((candidate) =>
            labelText === normalize(toLabel(candidate.property)).toLowerCase() ||
            labelText === compact(candidate.property));
          if (narrowed.length) matches = narrowed;
        }
      }
      const unique = new Map(matches.map((row) => [
        `${row.direction}\u0000${row.property}\u0000${row.value}\u0000${row.datatype ?? ""}\u0000${row.lang ?? ""}`, row,
      ]));
      if (unique.size === 1) {
        const row = [...unique.values()][0];
        if (!shiftClick && row.termType !== "uri") return;
        event.preventDefault();
        if (!shiftClick && row.termType === "uri") {
          applyRecordAsRootValue(row.value);
          return;
        }
        navigateResultBadge(row.property, {
          value: row.value, type: row.termType,
          ...(row.datatype ? { datatype: row.datatype } : {}),
          ...(row.lang ? { lang: row.lang } : {}),
        }, row.direction === "property-of" ? "reverse" : "forward",
          row.direction === "property" && row.property === RDF_TYPE_URI);
        return;
      }
      // Preserve the existing fallback for URI links not in the Record's
      // predicate/value bindings. Never replace an explicit specialized action.
      if (recordUriLink) {
        if (/^https?:\/\//i.test(linkedUri)) {
          event.preventDefault();
          if (!shiftClick) applyRecordAsRootValue(linkedUri);
          else openRecordPropertyUri(linkedUri);
        }
        return;
      }
      const actionElement = target.closest("[mui\\:action]");
      if (!actionElement) return;
      event.preventDefault();
      const source = actionElement.getAttribute("mui:action") ?? "";
      try {
        const { method, args } = parsePolicyQueryAction(source, actionElement, selectedUri);
        const api = workbenchQueryTreeApi as unknown as Record<string, (...values: unknown[]) => unknown>;
        api[method](...args);
        setRecordFormatError("");
      } catch (error) {
        setRecordFormatError(error instanceof Error ? error.message : "The template action was rejected.");
      }
    };
    root.addEventListener("click", handleTemplateAction);
    return () => root.removeEventListener("click", handleTemplateAction);
  }, [formattedRecordHtml, selectedUri, describedRecord, queryGraphServer, queryTree.attributes.addr,
      queryTree.attributes.graph, navigateResultBadge, applyRecordAsRootValue]);

  // The active scope is the property-path node that currently contains the
  // authoritative <view>; at the root, scope is represented by null.
// The active scope is the property-path node that currently contains the
// authoritative <view>; at the root, scope is represented by null.
const activePropertyPath = getPropertyPath();

const activeLeafId: string | null =
  activePropertyPath.length > 0
    ? activePropertyPath[activePropertyPath.length - 1].id
    : null;

  // Perspective-supplied facets belong to the context in which its RDF class
  // is declared, not wherever the user later moves the view. In particular,
  // navigating into dcterms:created must never introduce a tag requirement there.
  useEffect(() => {
    if(!foregroundCapabilities.perspective) return;
    const controller=new AbortController();
    void queryViewController.execute({tab:"view",ribbon:`perspectives:${selectedViewUri}`},async signal=>{
    const bookmarkPerspective = selectedViewUri === "gttp://ggg.maestro.ecosys/shacl/provider/bookmarks-perspective";
    const historyPerspective = selectedViewUri === "gttp://ggg.maestro.ecosys/shacl/provider/history-perspective";
    if (!bookmarkPerspective && !historyPerspective) return;
    const bookmarkClass = "http://www.w3.org/2002/01/bookmark#Bookmark";
    const historyClass = "https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#QueryHistoryVisit";
    type Scope = { parentId: string | null; siblings: typeof queryTree.children; kind: "bookmark" | "history" };
    const findClassContext = (siblings: typeof queryTree.children, parentId: string | null): Scope | null => {
      // For History's perspective a bookmark is also a history visit; use the
      // property actually stored on that bookmark, dcterms:created.
      const declaredBookmark = siblings.some(node => node.name === "class" && node.attributes.iri === bookmarkClass);
      if (declaredBookmark) return { parentId, siblings, kind: "bookmark" };
      const declaredHistory = siblings.some(node => node.name === "class" && node.attributes.iri === historyClass);
      if (historyPerspective && declaredHistory) return { parentId, siblings, kind: "history" };
      for (const node of siblings) {
        if (node.name !== "property" && node.name !== "property-of") continue;
        const nested = findClassContext(node.children, node.id);
        if (nested) return nested;
      }
      return null;
    };
    const context = findClassContext(queryTree.children, null);
    if (!context || (bookmarkPerspective && context.kind !== "bookmark")) return;
    const existing = new Set(context.siblings.filter(node => node.name === "property").map(node => node.attributes.iri));
    const tagUris = [
      "http://www.w3.org/2004/02/skos/core#prefLabel",
      "http://purl.org/dc/terms/subject",
      "http://rdfs.org/scot/ns#has_tag",
    ];
    const preferredTag = bookmarkTagVocabulary === "dcterms" ? tagUris[1]
      : bookmarkTagVocabulary === "scot" ? tagUris[2] : tagUris[0];
    const required: string[] = [];
    if (bookmarkPerspective && !tagUris.some(uri => existing.has(uri))) required.push(preferredTag);
    const temporalProperty = context.kind === "bookmark"
      ? "http://purl.org/dc/terms/created"
      : "https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#historyCreated";
    if (!existing.has(temporalProperty)) required.push(temporalProperty);
    if (!required.length) return;
    // Discovery or a restored selectedViewUri never authorizes query editing.
    // Verify approval on the personal graph server at the moment of execution.
      try {
        const approvals = await readClientPolicyApprovals([selectedViewUri], signal, "PerspectiveFacetApproval",{tab:"view",ribbon:`perspectives:${selectedViewUri}`});
        if (approvals[0]?.status !== "Approved" || signal.aborted) return;
        let next = queryTree;
        for (const uri of required) {
      next = workbenchQueryTreeApi.addProperty(next, uri, context.parentId);
      // Resolve in the *same* declared class scope, not the current view scope.
      const siblingsForContext = context.parentId
        ? (function find(nodes: typeof queryTree.children): typeof queryTree.children | null {
            for (const node of nodes) {
              if (node.id === context.parentId) return node.children;
              const child = find(node.children);
              if (child) return child;
            }
            return null;
          })(next.children)
        : next.children;
      const added = siblingsForContext?.find(node => node.name === "property" && node.attributes.iri === uri);
      if (!added) continue;
      // The provider's insertion is an ordinary, authoritative relationship.
      // Its IRI may be recorded for human-readable provenance only.
      next = workbenchQueryTreeApi.setNodeAttribute(next, added.id, "src", selectedViewUri);
    }
        if (!signal.aborted) replaceQueryTree(next);
      } catch { /* A failed approval check must never modify the live query. */ }
    },controller.signal,viewActorSnapshot.context.generation).catch(()=>{/* revoked */});
    return () => controller.abort();
  }, [foregroundCapabilities.perspective,viewActorSnapshot.context.generation,selectedViewUri, queryTree, bookmarkTagVocabulary, replaceQueryTree]);

const displayedBreadcrumbPath =
  activePropertyPath.length <= breadcrumbTrail.length &&
  activePropertyPath.every(
    (crumb, index) => crumb.id === breadcrumbTrail[index]?.id,
  )
    ? breadcrumbTrail
    : activePropertyPath;

const activeBreadcrumbIndex = activePropertyPath.length - 1;
// The same getPath validation determines both the visible Shift-hover path and
// the actual Shift-click mutation. Only an ancestor can be previewed.
const transportedPreview = shiftKeyDown && hoveredTransportedTargetId
  ? transportedAnchorPath(queryTree, hoveredTransportedTargetId) : null;
const transportedPreviewIds = new Set(transportedPreview?.ids ?? []);
const transportedPreviewTone = (id: string) => transportedPreview?.tones.get(id);
const transportedFocusAtRoot = Boolean(transportedPreview && hoveredTransportedTargetId === queryTree.attributes.id);
const hoveredTransportedAnchor = (targetId: string) => {
  // Track the pointer independent of Shift. Pressing or releasing Shift while
  // already hovering an ancestor immediately shows or hides the green path.
  setHoveredTransportedTargetId(transportedAnchorPath(queryTree, targetId) ? targetId : null);
};
const toggleTransportedAnchorAt = (targetId: string, shiftHeld: boolean): boolean => {
  if (!shiftHeld) return false;
  const next = toggleTransportedAnchor(queryTree, targetId);
  if (next !== queryTree) replaceQueryTree(next);
  setHoveredTransportedTargetId(null);
  return true;
};

const tutorialBreadcrumbPath = tutorialMode && facetHoverPreview?.kind === "facet" && facetHoverPreview.successorNodeId
  ? [
      ...displayedBreadcrumbPath.slice(0, activeBreadcrumbIndex + 1),
      {
        id: facetHoverPreview.successorNodeId,
        uri: facetHoverPreview.uri,
        name: facetHoverPreview.direction === "forward" ? "property" : "property-of",
      },
    ]
  : displayedBreadcrumbPath;
const tutorialBreadcrumbTargetId = tutorialMode && facetHoverPreview?.kind === "facet"
  ? facetHoverPreview.successorNodeId ?? null
  : null;
const breadcrumbPreviewPathKey = `query-root|${displayedBreadcrumbPath.map((crumb) => crumb.id).join("|")}`;
const makeBreadcrumbScopedTree = (
  targetId: string,
  // Predecessor records the badge chain has already resolved. Each is bound as a
  // <value> on its own node, so the target scope can only return values reached
  // from that exact record (R0 -p1-> R1 -p2-> R2 ...).
  pins: { nodeId: string; uri: string }[] = [],
  viewType: typeof FCT_VIEW_TYPES.TEXT | typeof FCT_VIEW_TYPES.CLASSES = FCT_VIEW_TYPES.TEXT,
): FctQueryTree | null => {
  // Metadata queries are clones of the live query. Only the active <view> is
  // moved to the target scope and normalized to one result at offset zero.
  const cloned = JSON.parse(JSON.stringify(queryTree)) as FctQueryTree;
  const existingView = findQueryNode(queryTree.children, "query-view");
  const removeViews = (nodes: FctQueryNode[]) => {
    for (const node of nodes) {
      node.children = node.children.filter((child) => child.name !== "view");
      removeViews(node.children);
    }
  };
  cloned.children = cloned.children.filter((node) => node.name !== "view");
  removeViews(cloned.children);
  const pinValue = (nodeId: string, uri: string): FctQueryNode => ({
    id: `badge-pin-${nodeId}`,
    name: "value",
    attributes: { datatype: "uri" },
    text: uri,
    children: [],
  });
  const alreadyBound = (nodes: FctQueryNode[], uri: string) =>
    nodes.some((node) => node.name === "value" && node.text === uri);
  for (const pin of pins) {
    if (pin.nodeId === "query-root") {
      if (!alreadyBound(cloned.children, pin.uri)) cloned.children.push(pinValue(pin.nodeId, pin.uri));
      continue;
    }
    const pinTarget = (nodes: FctQueryNode[]): FctQueryNode | undefined => {
      for (const node of nodes) {
        if (node.id === pin.nodeId) return node;
        const nested = pinTarget(node.children);
        if (nested) return nested;
      }
      return undefined;
    };
    const target = pinTarget(cloned.children);
    if (target && !alreadyBound(target.children, pin.uri)) target.children.push(pinValue(pin.nodeId, pin.uri));
  }
  const viewNode: FctQueryNode = {
    id: "query-view",
    name: "view",
    attributes: { ...(existingView?.attributes ?? {}), type: viewType, limit: viewType === FCT_VIEW_TYPES.CLASSES ? "30" : "1", offset: "0" },
    children: [],
  };
  const attach = (nodes: FctQueryNode[]): boolean => {
    for (const node of nodes) {
      if (node.id === targetId) {
        node.children.push(viewNode);
        return true;
      }
      if (attach(node.children)) return true;
    }
    return false;
  };
  if (targetId === "query-root") {
    cloned.children.push(viewNode);
    return cloned;
  }
  return attach(cloned.children) ? cloned : null;
};
const metadataRegistryKey = (tree: FctQueryTree) => `${queryGraphServer ?? ""}\u0000${serializeFctQuery(tree)}`;

// When the center-pane result set finishes loading, register its first item and
// total count under the same one-result scoped query used by breadcrumb metadata.
useEffect(() => {
  const expectedLoadedIdentity = `${queryGraphServer ?? ""}\u0000${queryCountXml}`;
  if (!endpointReadyForQuery || isSearching || isCountingResults) return;
  if (resultsLoadedQueryIdentityRef.current !== expectedLoadedIdentity) return;
  // If the center pane did not obtain a usable total, leave the registry empty
  // so the breadcrumb fallback can fetch its own count rather than caching null.
  if (effectiveResultsTotalCount === null) return;
  const activeScopeId = activeLeafId ?? "query-root";
  const scopedTree = makeBreadcrumbScopedTree(activeScopeId);
  if (!scopedTree) return;
  const first = results[0];
  // A positive COUNT with no returned text row is an incomplete example lookup,
  // not proof that the result set is empty. Let the scoped preview retry.
  if (!first && effectiveResultsTotalCount > 0) return;
  const summary: FctUiResultSummary = {
    label: first ? (first.label?.trim() || first.title?.trim() || toLabel(first.uri)) : "—",
    count: effectiveResultsTotalCount,
    ...(first ? { uri: first.uri, termType: first.termType ?? "uri" } : {}),
  };
  metadataRegistryRef.current.set(metadataRegistryKey(scopedTree), summary);
  // Bound the in-memory registry so navigating across many queries cannot grow it indefinitely.
  if (metadataRegistryRef.current.size > 300) {
    const oldestKey = metadataRegistryRef.current.keys().next().value;
    if (oldestKey) metadataRegistryRef.current.delete(oldestKey);
  }
}, [activeLeafId, effectiveResultsTotalCount, endpointReadyForQuery, isCountingResults, isSearching, queryCountXml, queryTree, results, queryGraphServer]);

useEffect(() => {
  if (!endpointReadyForQuery || !sharedExecutionReady) {
    setBreadcrumbPreviewSummaries(current => reconcileBreadcrumbSummaries(current, {}));
    setBreadcrumbPreviewPendingIds(current => reconcileBreadcrumbPendingIds(current, new Set()));
    return;
  }
  const controller = new AbortController();
  let cancelled = false;
  const targetCrumbs = [{ id: "query-root", uri: "" }, ...displayedBreadcrumbPath.map((crumb) => ({ id: crumb.id, uri: crumb.uri }))];
  const activeScopeId = activeLeafId ?? "query-root";
  const centerPaneIsLoading = isSearching || isCountingResults;
  const cachedSummary = (tree: FctQueryTree) => metadataRegistryRef.current.get(metadataRegistryKey(tree));
  const request = async (xml: string, component: string) => {
    const response = await cachedFetchFct("/proxy/api/fct", {
      method: "POST",
      cache: "no-store",
      headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("breadcrumb-preview", component) },
      body: xml,
      signal: controller.signal,
    });
    return await readFctResponse(response);
  };
  // A positive count can coexist with an empty/partial text view on a busy
  // graph server. The simpler list view supplies an independent first resource
  // for the e.g. badge without inventing an example from the count.
  const firstExample = async (tree: FctQueryTree, textData: ParsedFctResponse, component: string): Promise<FctResult | undefined> => {
    if (textData.results[0]) return textData.results[0];
    if (controller.signal.aborted) return undefined;
    try {
      const listTree = setQueryViewAttributes(tree, { type: FCT_VIEW_TYPES.LIST, limit: "1", offset: "0", order: "no" });
      const listData = await request(serializeFctQuery(listTree), `${component}:list-fallback`);
      if (listData.error) return undefined;
      return listData.results[0];
    } catch (error) {
      if (!controller.signal.aborted) browserLog.info("example.badges.fallback", { component, error });
      return undefined;
    }
  };
  const recordSummary = (first: FctResult | undefined, count: number | null): FctUiResultSummary => ({
    label: first ? (first.label?.trim() || first.title?.trim() || toLabel(first.uri)) : count !== null && count > 0 ? "Example unavailable" : "—",
    count,
    ...(first ? { uri: first.uri, termType: first.termType ?? "uri" } : {}),
  });
  /** Whole-scope first record plus result count (the same query the center pane runs). */
  const fetchScopeSummary = async (tree: FctQueryTree, crumbId: string): Promise<FctUiResultSummary | null> => {
    try {
      const countXml = serializeFctQuery(setQueryViewAttributes(tree, {
        type: FCT_VIEW_TYPES.COUNT_DISTINCT, limit: "1", offset: "0",
      }));
      const [textData, countResponse] = await Promise.all([
        request(serializeFctQuery(tree), `BreadcrumbPreview:${crumbId}:text`),
        cachedFetchFct("/proxy/api/fct", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "application/json", ...proxyDebugHeaders("breadcrumb-preview-count", `BreadcrumbPreview:${crumbId}:count`) },
          body: JSON.stringify({ queryXml: countXml }),
        }),
      ]);
      let count: number | null = null;
      if (countResponse.ok) {
        const data = await readFctResponse(countResponse);
        const parsedCount = Number(data.rows[0]?.[0]?.value);
        if (!data.incomplete && data.viewType === FCT_VIEW_TYPES.COUNT_DISTINCT && Number.isSafeInteger(parsedCount) && parsedCount >= 0) count = parsedCount;
      }
      const first = count !== 0
        ? await firstExample(tree, textData, `BreadcrumbPreview:${crumbId}`)
        : textData.results[0];
      const summary = recordSummary(first, count);
      if (first || count === 0) metadataRegistryRef.current.set(metadataRegistryKey(tree), summary);
      return summary;
    } catch (error) {
      if (!controller.signal.aborted) browserLog.info("breadcrumb.preview.failed", { crumb: crumbId, error });
      return null;
    }
  };
  /** First record only, for a scope whose predecessors are pinned to specific records. */
  const fetchChainRecord = async (tree: FctQueryTree, crumbId: string): Promise<FctUiResultSummary | null> => {
    try {
      const textData = await request(serializeFctQuery(tree), `BreadcrumbPreview:${crumbId}:chain`);
      const first = await firstExample(tree, textData, `BreadcrumbPreview:${crumbId}:chain`);
      const summary = recordSummary(first, null);
      if (first) metadataRegistryRef.current.set(metadataRegistryKey(tree), summary);
      return summary;
    } catch (error) {
      if (!controller.signal.aborted) browserLog.info("breadcrumb.chain.failed", { crumb: crumbId, error });
      return null;
    }
  };

  // Walk the breadcrumb left to right so every label comes from ONE record path:
  // the root badge shows record R0, and each next badge shows the first value of
  // that crumb's property (or property-of) on the previous badge's record. The ct
  // stays the size of the whole result set at that node. With fetchMissing=false
  // this only reads caches and never awaits, so it completes synchronously.
  const walkChain = async (fetchMissing: boolean, onStep?: (id: string, summary: FctUiResultSummary) => void) => {
    const resolved: Record<string, FctUiResultSummary> = {};
    if (breadcrumbBadgeMode === "classes") {
      for (let index = 0; index < targetCrumbs.length; index += 1) {
        const crumb = targetCrumbs[index];
        const scopeTree = makeBreadcrumbScopedTree(crumb.id, [], FCT_VIEW_TYPES.CLASSES);
        if (!scopeTree) continue;
        let scope = cachedSummary(scopeTree);
        if (!scope && fetchMissing) {
          try {
            const data = await request(serializeFctQuery(scopeTree), `BreadcrumbPreview:${crumb.id}:classes`);
            if (data.error) throw new Error(data.error);
            if (data.classes && data.classes.length > 0) {
              const firstClass = data.classes[0];
              scope = {
                label: firstClass.label || toLabel(firstClass.uri),
                count: firstClass.count,
                zeroClasses: false,
                uri: firstClass.uri,
                termType: "uri",
              };
            } else {
              scope = {
                label: "No category",
                count: 0,
                zeroClasses: true,
              };
            }
            metadataRegistryRef.current.set(metadataRegistryKey(scopeTree), scope);
          } catch (error) {
            if (!controller.signal.aborted) browserLog.info("breadcrumb.classes.failed", { crumb: crumb.id, error });
          }
        }
        if (cancelled || controller.signal.aborted) return resolved;
        if (scope) {
          resolved[crumb.id] = scope;
          onStep?.(crumb.id, scope);
        }
      }
      return resolved;
    }

    // undefined = not known yet, null = no usable record (empty set / not a resource).
    const records: Array<FctUiResultSummary | null | undefined> = [];
    for (let index = 0; index < targetCrumbs.length; index += 1) {
      const crumb = targetCrumbs[index];
      const scopeTree = makeBreadcrumbScopedTree(crumb.id);
      if (!scopeTree) { records[index] = undefined; continue; }
      let scope = cachedSummary(scopeTree);
      if (!scope && fetchMissing && !(crumb.id === activeScopeId && centerPaneIsLoading)) {
        // The center pane registers its own scope; don't race it with a duplicate request.
        scope = (await fetchScopeSummary(scopeTree, crumb.id)) ?? undefined;
      }
      if (cancelled || controller.signal.aborted) return resolved;

      if (index === 0) {
        records[0] = scope ?? undefined;
        if (scope) { resolved[crumb.id] = scope; onStep?.(crumb.id, scope); }
        continue;
      }
      const previous = records[index - 1];
      if (previous === undefined) { records[index] = undefined; continue; }
	  /*
      if (previous === null || previous.termType !== "uri" || !previous.uri) {
        // A literal or empty set has no properties to follow.
        records[index] = null;
        resolved[crumb.id] = { label: "—", count: scope?.count ?? null };
        onStep?.(crumb.id, resolved[crumb.id]);
        continue;
      }*/
	  if (previous === null || previous.termType !== "uri" || !previous.uri) {
  // The previous result cannot be used to follow this path.
  // Still display the first result from this crumb's own result set.
  records[index] = null;

  resolved[crumb.id] = scope?.uri
    ? scope
    : { label: "—", count: scope?.count ?? null };

  onStep?.(crumb.id, resolved[crumb.id]);
  continue;
}
      const pins: { nodeId: string; uri: string }[] = [];
      for (let earlier = 0; earlier < index; earlier += 1) {
        const record = records[earlier];
        if (record?.uri) pins.push({ nodeId: targetCrumbs[earlier].id, uri: record.uri });
      }
      const chainTree = makeBreadcrumbScopedTree(crumb.id, pins);
      if (!chainTree) { records[index] = undefined; continue; }
      let chained = cachedSummary(chainTree);
      if (!chained && fetchMissing) chained = (await fetchChainRecord(chainTree, crumb.id)) ?? undefined;
      if (cancelled || controller.signal.aborted) return resolved;
      if (!chained) { records[index] = undefined; continue; }
      records[index] = chained.uri ? chained : null;
      resolved[crumb.id] = { label: chained.label, count: scope?.count ?? null, ...(chained.uri ? { uri: chained.uri, termType: chained.termType } : {}) };
      onStep?.(crumb.id, resolved[crumb.id]);
    }
    return resolved;
  };

  // Show whatever the caches already resolve; only the rest is "Loading…".
  // With fetchMissing=false walkChain never reaches an await, so this callback
  // fills syncResolved synchronously, before the lines below read it.
  const syncResolved: Record<string, FctUiResultSummary> = {};
  void walkChain(false, (id, summary) => { syncResolved[id] = summary; });
  setBreadcrumbPreviewSummaries(current => mergeBreadcrumbSummaries(current, syncResolved));
  setBreadcrumbPreviewPendingIds(current => reconcileBreadcrumbPendingIds(current,
    new Set(targetCrumbs.filter((crumb) => !syncResolved[crumb.id]).map((crumb) => crumb.id))));

  const timer = window.setTimeout(() => {
    void walkChain(true, (id, summary) => {
      if (cancelled || controller.signal.aborted) return;
      setBreadcrumbPreviewSummaries(current => mergeBreadcrumbSummaries(current, { [id]: summary }));
      setBreadcrumbPreviewPendingIds((current) => {
        if (!current.has(id)) return current;
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }).then((resolved) => {
      if (cancelled || controller.signal.aborted) return;
      // Drop summaries for crumbs that no longer exist or could not be resolved.
      setBreadcrumbPreviewSummaries(current => reconcileBreadcrumbSummaries(current, resolved));
      setBreadcrumbPreviewPendingIds(current => reconcileBreadcrumbPendingIds(current,
        new Set(centerPaneIsLoading && !resolved[activeScopeId] ? [activeScopeId] : [])));
    });
  }, 120);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
    controller.abort();
  };
}, [activeLeafId, breadcrumbPreviewPathKey, effectiveResultsTotalCount, isCountingResults, isSearching, queryRevision, queryTree, results, queryGraphServer, endpointReadyForQuery, breadcrumbBadgeMode]);

// Derive checked state from the authoritative query tree, including path
  // properties left at the root when a breadcrumb moves the view elsewhere.
  const activePropertyFilters = getActiveViewPropertyFilters(queryTree);
  const activeRoleFilters = getActiveViewRoleFilters(queryTree);
  const personalRoleFacetNodes = getPersonalRoleFacetNodes(queryTree);
  // Checkbox state is local to the active view's scope. Filters selected in
  // another query-tree branch must not appear checked when navigating here.
  const selectedProperties = new Set(
    activePropertyFilters
      .map((node) => node.attributes.iri)
      .filter((iri): iri is string => typeof iri === "string"),
  );
  const selectedRoles = new Set(
    activeRoleFilters
      .map((node) => node.attributes.iri)
      .filter((iri): iri is string => typeof iri === "string"),
  );
  const configureSelectedProperties = new Set(selectedProperties);
  const configureSelectedRoles = new Set(selectedRoles);

  const selectedClassesKey = JSON.stringify(getClassesAtNode(activeLeafId));
  const selectedClasses = useMemo(() => new Set<string>(JSON.parse(selectedClassesKey)), [selectedClassesKey]);
  // Keep query-selected Categories visible even if the classes endpoint omits
  // them from its current candidate list. Only current-scope <class> nodes are
  // considered; classes from another query-tree branch are deliberately ignored.
  // Only actual FCT rows carry counts. Query-selected classes absent from a
  // limited/paged facet response belong in Selected, but not in enumeration or
  // its totals as invented count=0 rows.
  const classDisplayFacets = classFacets;
  const visibleClassDisplayFacets = classDisplayFacets;
  const selectedClassDisplayFacets = useMemo(() => Array.from(selectedClasses, (uri) =>
    classFacets.find((item) => item.uri === uri) ?? { uri, label: uri, count: 0 }), [selectedClasses,classFacets]);
  const unselectedClassDisplayFacets = useMemo(() => classDisplayFacets.filter((item) => !selectedClasses.has(item.uri)), [classDisplayFacets,selectedClasses]);
  const categoryMetadataUrisKey = [...new Set([...classDisplayFacets.map((item) => item.uri), ...selectedClasses])].sort().join("\n");
  // Keep the shared RDF label cache populated for every URI-backed facet surface.
  // This is display-only: query identities and FCT result titles remain unchanged.
  const facetLabelUrisKey = [...new Set([
    ...propertyFacets.map(item => item.uri),
    ...roleFacets.map(item => item.uri),
    ...classDisplayFacets.map(item => item.uri),
    ...selectedClasses,
    ...personalWidgets.flatMap(widget => [widget.uri, ...widget.values.filter(value => value.termType === "uri").map(value => value.uri)]),
  ].filter(Boolean))].sort().join("\n");
  useEffect(() => {
    const addr = queryTree.attributes.addr ?? "";
    if (!endpointReadyForQuery || !addr.trim() || !facetLabelUrisKey) return;
    const controller = new AbortController();
    const uris = facetLabelUrisKey.split("\n").filter(Boolean);
    void (async () => {
      for (let offset = 0; offset < uris.length; offset += 128) {
        if (controller.signal.aborted) return;
        await loadSharedUriLabels({
          addr,
          uris: uris.slice(offset, offset + 128),
          preferredLanguage: preferredAlphabetLanguage,
          signal: controller.signal,
        });
      }
    })().catch(error => {
      if (!controller.signal.aborted) browserLog.debug("facets.labels.unavailable", { optional: true, error });
    });
    return () => controller.abort();
  }, [facetLabelUrisKey, endpointReadyForQuery, queryTree.attributes.addr, preferredAlphabetLanguage]);
  useEffect(() => {
    if (!personalStoreReady || !viewActorSnapshot.matches("foreground") || !categoryMetadataUrisKey || workspaceTab === "analyze" || (workspaceTab === "view" && viewPanel === "providers")) return;
    const controller = new AbortController();
    const uris = categoryMetadataUrisKey.split("\n").filter(Boolean);
    const batches: string[][] = [];
    for (let offset = 0; offset < uris.length; offset += 100) batches.push(uris.slice(offset, offset + 100));
    const {owner,generation} = viewActorSnapshot.context;
    void queryViewController.execute(owner, async signal => {
      const discovered: OntologyClassMetadata[] = [];
      for (const batch of batches) {
        signal.throwIfAborted();
        discovered.push(...await readOntologyMetadata(batch, signal));
      }
      signal.throwIfAborted();
      setOntologyClassMetadata((current) => {
        const next: Record<string, OntologyClassMetadata> = {};
        for(const uri of uris)if(current[uri])next[uri]=current[uri];
        for (const item of discovered) if (item?.uri && item.ontology) next[item.uri] = item;
        return next;
      });
    }, controller.signal, generation).catch((error: unknown) => {
      if (!controller.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) browserLog.info("category.ontology.discovery-incomplete", error);
    });
    return () => controller.abort();
  }, [categoryMetadataUrisKey, personalStoreReady, viewActorSnapshot.value, workspaceTab, viewPanel, viewActorSnapshot.context.generation, queryViewController]);
  useEffect(() => {
    // Endpoint configuration is part of the authenticated client session.
    // Only ontology ingestion (a cross-origin RDF fetch) needs a trusted server.
    setPersonalSparqlEndpoint(authSession?.graphStore ?? "");
  }, [authSession]);

  const pagedUnselectedClasses = unselectedClassDisplayFacets.slice(classesPage * FACET_PAGE_SIZE, (classesPage + 1) * FACET_PAGE_SIZE);
  // These two lists are disjoint by construction. The visualization takes their
  // direct union; do not deduplicate or re-query the selected list.
  // The selectable checkbox page remains unselected-only.
  const categoryTreeItems = useMemo(() => [...selectedClassDisplayFacets, ...unselectedClassDisplayFacets], [selectedClassDisplayFacets,unselectedClassDisplayFacets]);
  const buildCategoryRoots = (categoryTreeItems: readonly FacetItem[]): CategoryTreeNode[] => {
    // The hierarchy comes from the query itself (rdfs:subClassOf edges of the result-set classes up to the
    // root). A class with several parents is listed under each of them, with its own subtree repeated.
    const itemByUri = new Map(categoryTreeItems.map((item) => [item.uri, item]));
    const parentsOf = new Map<string, Set<string>>();
    for (const edge of classTreeEdges) {
      if (edge.uri === edge.parent || !itemByUri.has(edge.uri) || !itemByUri.has(edge.parent)) continue;
      (parentsOf.get(edge.uri) ?? parentsOf.set(edge.uri, new Set()).get(edge.uri)!).add(edge.parent);
    }
    // Where the query returned no subclass edge, fall back to the ontology store's recorded parent.
    for (const item of categoryTreeItems) {
      if (parentsOf.has(item.uri)) continue;
      const fallback = ontologyClassMetadata[item.uri]?.parent;
      if (fallback && fallback !== item.uri && itemByUri.has(fallback)) parentsOf.set(item.uri, new Set([fallback]));
    }
    const childrenOf = new Map<string, string[]>();
    for (const [uri, parents] of parentsOf) for (const parent of parents) (childrenOf.get(parent) ?? childrenOf.set(parent, []).get(parent)!).push(uri);
    const byLabel = (a: CategoryTreeNode, b: CategoryTreeNode) => toLabel(a.item.uri, "Class", true).localeCompare(toLabel(b.item.uri, "Class", true));
    // Repeating a multi-parent subtree can grow quickly; bound the total rendered nodes.
    // Reserve a slot for every distinct class before repeating any subtree.
    // The display budget may exceed 2000 only when the actual distinct classes do.
    let repeatBudget = Math.max(0, 2000 - itemByUri.size);
    const reachable = new Set<string>();
    const build = (uri: string, path: ReadonlySet<string>): CategoryTreeNode => {
      if (reachable.has(uri)) repeatBudget--;
      reachable.add(uri);
      const nextPath = new Set(path).add(uri);
      const children: CategoryTreeNode[]=[];
      // Bound recursion depth as well as repeated occurrences; skipped distinct
      // classes are surfaced as roots, not silently dropped.
      if(path.size<128)for(const child of childrenOf.get(uri)??[]) {
        if(nextPath.has(child)||(reachable.has(child)&&repeatBudget<=0))continue;
        children.push(build(child,nextPath));
      }
      children.sort(byLabel);
      return {item:itemByUri.get(uri)!,children};
    };
    const roots: CategoryTreeNode[]=[];
    for(const item of categoryTreeItems)if(!parentsOf.has(item.uri)&&!reachable.has(item.uri))roots.push(build(item.uri,new Set()));
    for(const item of categoryTreeItems)if(!reachable.has(item.uri))roots.push(build(item.uri,new Set()));
    roots.sort(byLabel);
    return roots;
  };
  // Each selectable tree is built from its own partition, not pruned after
  // pagination. The combined hierarchy remains available to visual providers.
  const categoryTreeRoots: CategoryTreeNode[] = useMemo(() => buildCategoryRoots(categoryTreeItems),[categoryTreeItems,classTreeEdges,ontologyClassMetadata]);
  const selectedCategoryTreeRoots = useMemo(() => categoriesTreeMode ? buildCategoryRoots(selectedClassDisplayFacets) : [],[categoriesTreeMode,selectedClassDisplayFacets,classTreeEdges,ontologyClassMetadata]);
  const availableCategoryTreeRoots = useMemo(() => categoriesTreeMode ? buildCategoryRoots(unselectedClassDisplayFacets) : [],[categoriesTreeMode,unselectedClassDisplayFacets,classTreeEdges,ontologyClassMetadata]);
  const categoryTreePages = useMemo(() => categoriesTreeMode ? paginateCategoryTree(availableCategoryTreeRoots) : [],[categoriesTreeMode,availableCategoryTreeRoots]);
  const categoryTreeParentKeys = useMemo(() => categoriesTreeMode ? [...collectCategoryTreeParentKeys(selectedCategoryTreeRoots), ...collectCategoryTreeParentKeys(availableCategoryTreeRoots)] : [],[categoriesTreeMode,selectedCategoryTreeRoots,availableCategoryTreeRoots]);
  const categoryTreeAllCollapsed = categoryTreeParentKeys.length > 0 && categoryTreeParentKeys.every((key) => !expandedCategoryNodes.has(key));
  // A total from a separate aggregate does not establish that a partial
  // graph-list page contains its promised ten members. Never advertise a
  // precise Page X of Y in that situation.
  // The Sheet controls the query LIMIT; ten is only the number displayed per UI page.
  // Graphs are fetched once up to leftPanelLimit and paged locally, just like the other facets.
  const graphPageCount = Math.max(1, Math.ceil(graphFacets.length / FACET_PAGE_SIZE));
  useEffect(() => {
    if (graphPageCount !== null) setGraphsPage((current) => Math.min(current, graphPageCount - 1));
  }, [graphPageCount]);
  const categoryPageCount = categoriesTreeMode
    ? Math.max(1, categoryTreePages.length)
    : Math.max(1, Math.ceil(unselectedClassDisplayFacets.length / FACET_PAGE_SIZE));
  useEffect(() => {
    setClassesPage((current) => Math.min(current, categoryPageCount - 1));
  }, [categoryPageCount]);
  const autoConfigureFacetCount =
    facetAutofillCandidates.property.filter((uri) => uri !== RDF_TYPE_URI && !selectedProperties.has(uri)).length +
    facetAutofillCandidates["property-in"].filter((uri) => !selectedRoles.has(uri)).length;
  const selectedPropertyKey = Array.from(selectedProperties).sort().join("|");
  const selectedRoleKey = Array.from(selectedRoles).sort().join("|");

  // Auto-configure candidates are the intersection of frequently added facets
  // and the current FCT facet results. The FCT response already represents the
  // active query scope, so a second SPARQL request is unnecessary and can fail
  // on endpoints that expose FCT but restrict their SPARQL service.
  useEffect(() => {
    if (typeof window === "undefined" || isLoadingProperties || autoConfigureLoadedScopeRef.current.property !== autoConfigureScopeKey) return;
    const counts = readFacetAddCounts();
    const highFrequency = new Set(
      Object.entries(counts.property)
        .filter(([, count]) => count >= 3)
        .map(([uri]) => uri),
    );
    const applicable = propertyFacets
      .map((facet) => facet.uri)
      .filter((uri) => highFrequency.has(uri) && !selectedProperties.has(uri));
    const candidates = replaceFacetAutofillCandidates("property", applicable);
    setFacetAutofillCandidates((current) =>
      current.property.length === candidates.length &&
      current.property.every((uri, index) => uri === candidates[index])
        ? current
        : { ...current, property: candidates },
    );
  }, [isLoadingProperties, propertyFacets, facetUsageRevision, selectedPropertyKey, autoConfigureScopeKey]);

  useEffect(() => {
    if (typeof window === "undefined" || isLoadingRoles || autoConfigureLoadedScopeRef.current.role !== autoConfigureScopeKey) return;
    const counts = readFacetAddCounts();
    const highFrequency = new Set(
      Object.entries(counts["property-in"])
        .filter(([, count]) => count >= 3)
        .map(([uri]) => uri),
    );
    const applicable = roleFacets
      .map((facet) => facet.uri)
      .filter((uri) => highFrequency.has(uri) && !selectedRoles.has(uri));
    const candidates = replaceFacetAutofillCandidates("property-in", applicable);
    setFacetAutofillCandidates((current) =>
      current["property-in"].length === candidates.length &&
      current["property-in"].every((uri, index) => uri === candidates[index])
        ? current
        : { ...current, "property-in": candidates },
    );
  }, [isLoadingRoles, roleFacets, facetUsageRevision, selectedRoleKey, autoConfigureScopeKey]);
  // Shared lookup for relationship paths. Direction selects the RDF edge tag;
  // the ID prefix distinguishes a path node from an ordinary filter node.
  function findRelationshipPathNode(
    uri: string,
    direction: RelationshipDirection,
  ): FctQueryNode | null {
    const tag = direction === "forward" ? "property" : "property-of";
    const idPrefix = direction === "forward" ? "property-path-" : "role-filter-";
    function visit(nodes: FctQueryNode[]): FctQueryNode | null {
      for (const node of nodes) {
        if (node.name === tag && node.id.startsWith(idPrefix) && node.attributes.iri === uri) return node;
        const nested = visit(node.children);
        if (nested) return nested;
      }
      return null;
    }
    return visit(queryTree.children);
  }

  /**
   * Finds a node to highlight for a tutorial preview. Unlike path navigation,
   * this may return an ordinary relationship filter when no path node exists.
   */
  function findRelationshipPreviewNode(
    uri: string,
    direction: RelationshipDirection,
  ): FctQueryNode | null {
    const pathNode = findRelationshipPathNode(uri, direction);
    if (pathNode) return pathNode;
    const tag = direction === "forward" ? "property" : "property-of";
    function visit(nodes: FctQueryNode[]): FctQueryNode | null {
      for (const node of nodes) {
        if (node.name === tag && node.attributes.iri === uri) return node;
        const nested = visit(node.children);
        if (nested) return nested;
      }
      return null;
    }
    return visit(queryTree.children);
  }

  function findPropertyPathNode(uri: string): FctQueryNode | null {
    return findRelationshipPathNode(uri, "forward");
  }

  function setAutoConfiguredFacet(kind: "property" | "property-in", uri: string, enabled: boolean) {
    const key = `${kind}::${uri}`;
    let next = new Set(autoConfiguredFacetKeys);
    try {
      const raw = window.localStorage.getItem(AUTO_CONFIGURED_FACETS_STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) next = new Set(parsed.filter((item): item is string => typeof item === "string"));
      }
    } catch {
      // Fall back to this session's state when browser storage is unavailable.
    }
    if (enabled) next.add(key);
    else next.delete(key);
    setAutoConfiguredFacetKeys(next);
    try {
      window.localStorage.setItem(AUTO_CONFIGURED_FACETS_STORAGE_KEY, JSON.stringify(Array.from(next)));
    } catch {
      // The UI marker is still useful for this session if storage is unavailable.
    }
  }

  // Add every pending Auto-configure candidate. A facet whose registry exclude
  // boolean is true is written to the live query with exclude="yes".
  const runAutoConfigure = () => {
    // Transient candidates must have been collected from both current-scope
    // FCT responses. Persisted usage preferences are not query selection.
    if (!canApplyAutoConfigure({
      scope: autoConfigureScopeKey, propertySource: autoConfigureLoadedScopeRef.current.property,
      roleSource: autoConfigureLoadedScopeRef.current.role, ready: endpointReadyForQuery,
      propertiesLoading: isLoadingProperties, rolesLoading: isLoadingRoles,
    })) return;
    executeAutoConfigure({
    facetAutofillCandidates,
    selectedProperties,
    selectedRoles,
    getPropertyPath,
    handlePropertyCheckboxChange,
    handleRoleCheckboxChange,
    setAutoConfiguredFacet,
    setNodeAttribute,
    });
  };

  // Single source of truth for both checkbox changes and property-label clicks.
  function handlePropertyCheckboxChange(uri: string, checked: boolean, trackUsage = true) {
    // rdf:type may still be needed in the authoritative query for Result Badges
    // and Group By Category, but must never create a Personal facet widget.
    if (uri === RDF_TYPE_URI && checked) {
      addProperty(activeLeafId, uri);
      return;
    }
    if (trackUsage) setAutoConfiguredFacet("property", uri, false);
    if (checked) {
      addProperty(activeLeafId, uri);
      const facet = propertyFacets.find((item) => item.uri === uri);
      setPersonalWidgets((current) =>
        current.some((widget) => widget.uri === uri)
          ? current
          : [
              ...current,
              {
                uri,
                label: toLabel(uri, "Property"),
                excluded: false,
                values: [],
                selectedValues: [],
                page: 0,
                loading: true,
                error: "",
              },
            ],
      );
    } else {
      const pathNode = findPropertyPathNode(uri);
      if (pathNode) {
        // The API relocates the view safely if this path currently contains it.
        if (!guardedDeleteQueryNode(pathNode.id)) return;
      } else {
        removeProperty(activeLeafId, uri);
      }
      setPersonalWidgets((current) =>
        current.filter((widget) => widget.uri !== uri),
      );
    }
  }

  function handleFacetShiftClick(
    group: "Properties" | "Classes" | "Roles",
    uri: string,
    currentlySelected: boolean,
  ) {
    const activePath = getPropertyPath();
    const scopeParentId = activePath[activePath.length - 1]?.id ?? null;
    const findNode = (nodes: FctQueryNode[], id: string): FctQueryNode | null => {
      for (const node of nodes) {
        if (node.id === id) return node;
        const nested = findNode(node.children, id);
        if (nested) return nested;
      }
      return null;
    };
    const scopeParent = scopeParentId ? findNode(queryTree.children, scopeParentId) : null;
    const scopeNodes = scopeParent ? scopeParent.children : queryTree.children;
    const nodeName = group === "Properties" ? "property" : group === "Roles" ? "property-of" : "class";
    let facetNode = scopeNodes.find((node) =>
      node.name === nodeName && node.attributes.iri === uri &&
      (group !== "Properties" || (node.uiKey ?? node.id).startsWith("property-filter-")) &&
      (group !== "Roles" || (node.uiKey ?? node.id).startsWith("role-filter-")),
    );

    if (currentlySelected && facetNode) {
      setNodeAttribute(facetNode.id, "exclude", facetNode.attributes.exclude === "yes" ? null : "yes");
      return;
    }

    if (group === "Properties") {
      handlePropertyCheckboxChange(uri, true);
      facetNode = { id: `property-filter-${encodeURIComponent(uri)}`, name: "property", attributes: { iri: uri }, children: [] };
    } else if (group === "Classes") {
      toggleClass(uri, true);
      facetNode = { id: `class-${scopeParentId ? `${encodeURIComponent(scopeParentId)}-` : "root-"}${encodeURIComponent(uri)}`, name: "class", attributes: { iri: uri }, children: [] };
    } else {
      handleRoleCheckboxChange(uri, true);
      facetNode = { id: `role-filter-${scopeParentId ? `${encodeURIComponent(scopeParentId)}-` : "root-"}${encodeURIComponent(uri)}`, name: "property-of", attributes: { iri: uri }, children: [] };
    }
    setNodeAttribute(facetNode.id, "exclude", "yes");
  }

  function isFacetExcluded(group: "Properties" | "Classes" | "Roles", uri: string): boolean {
    const activePath = getPropertyPath();
    const scopeParentId = activePath[activePath.length - 1]?.id ?? null;
    const findNode = (nodes: FctQueryNode[], id: string): FctQueryNode | null => {
      for (const node of nodes) {
        if (node.id === id) return node;
        const nested = findNode(node.children, id);
        if (nested) return nested;
      }
      return null;
    };
    const scopeParent = scopeParentId ? findNode(queryTree.children, scopeParentId) : null;
    const nodeName = group === "Properties" ? "property" : group === "Roles" ? "property-of" : "class";
    return (scopeParent ? scopeParent.children : queryTree.children).some((node) =>
      node.name === nodeName && node.attributes.iri === uri && node.attributes.exclude === "yes" &&
      (group !== "Properties" || (node.uiKey ?? node.id).startsWith("property-filter-")) &&
      (group !== "Roles" || (node.uiKey ?? node.id).startsWith("role-filter-")),
    );
  }

  function toggleClass(uri: string, checked: boolean) {
    if (checked && !isAbsoluteFacetIri(uri)) {
      setClassFacetWarning(`Cannot select relative Category IRI ${uri}; the server must return the complete RDF class IRI.`);
      return;
    }
    if (checked) addClass(activeLeafId, uri);
    else removeClass(activeLeafId, uri);
  }

  // Graph selection is a query-wide binding, independent of the text-search node.
  // Keep the toolbar's Graph field synchronized with the query graph attribute.
  useEffect(() => {
    const activeGraph = queryTree.attributes.graph ?? "";
    if (activeGraph !== ALL_GRAPHS && activeGraph) lastManualGraphRef.current = activeGraph;
    setGraphText(activeGraph);
  }, [queryTree.attributes.graph]);

  // Every query's addr is authoritative. The graph scope, HTTP scheme and
  // server URI are never rewritten by endpoint-menu changes or logout.
  // Only an explicit menu action may replace the server in the query.

  function bindGraph(uri: string) {
    setGraphFieldEditing(false);
    lastManualGraphRef.current = uri;
    setGraphText(uri);
    recordGraphNavigation(uri);
    setQueryAttribute("graph", uri);
    clearTutorialPreview();
  }

  function startHistoryActionHover(direction: "backward" | "forward") {
    if (historyHoverTimerRef.current) clearTimeout(historyHoverTimerRef.current);
    historyHoverTimerRef.current = setTimeout(() => {
      setHistoryActionMenu(direction);
      setHistoryActionItems([]);
      void clientQueryFavorites( {
        method: "POST", headers: { "Content-Type": "application/json", ...proxyDebugHeaders("query-history-actions", "HistoryActionMenu") },
        // Radiate from the loaded History item: earlier items for Back, later items for Forward.
        body: JSON.stringify({ action: "recentActions", direction, historyId: historyVisitQueryRef.current === queryXml ? (historyVisitIdRef.current || historyBookmarkId || undefined) : (historyBookmarkId || undefined) }), cache: "no-store",
      }).then(async (response) => {
        const payload = await response.json() as { items?: Array<{ historyId: string; created: string; action: { operator: "+" | "-"; xpath: string; value?: string } | null }> };
        if (response.ok && Array.isArray(payload.items)) setHistoryActionItems(payload.items);
      }).catch((error) => browserLog.info("history.recent-actions.failed", error));
    }, 1500);
  }

  function stopHistoryActionHover() {
    if (historyHoverTimerRef.current) clearTimeout(historyHoverTimerRef.current);
    historyHoverTimerRef.current = setTimeout(() => setHistoryActionMenu(null), 250);
  }

  const restoreHistoryActionItem = createHistoryActionRestorer({
    synchronizeFctEndpointSelection,
    restoreQueryAndUiState,
    historyVisitQueryRef,
    historyVisitIdRef,
    clearPendingHistoryVisit: () => { pendingHistoryVisitRef.current = null; },
    setRootSearchExpanded,
    setHistoryActionMenu,
  });

  function formatHistoryAction(action: { operator: "+" | "-"; xpath: string; value?: string } | null, direction: "backward" | "forward") {
    if (!action) return "Query state changed";
    const operator = direction === "backward" ? (action.operator === "+" ? "−" : "+") : action.operator;
    return `${operator} ${action.xpath}${operator === "+" && action.value ? ` = ${action.value}` : ""}`;
  }

  function navigateQueryHistory(direction: "backward" | "forward") {
    resumeMaestroPage();
    if (operations.controller.getSnapshot().navigation.historyPending !== null) return;
    navigationTransactions.cancel(); // Also cancel a pending Providers endpoint pivot.
    operations.controller.send({ type: "HISTORY_NAVIGATION_PENDING", direction });
    historyRestoreInProgressRef.current = true;
    navigationTransactions.run(`history:${direction}:${historyBookmarkId}`, async (signal) => {
      try {
      const response = await clientQueryFavorites( {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-maestro-debug-component": direction === "backward" ? "HistoryBackButton" : "HistoryForwardButton",
        },
        body: JSON.stringify({ action: "navigate", direction, historyId: historyBookmarkId }), cache: "no-store", signal,
      });
      if (signal.aborted) return;
      const payload = await response.json() as { found?: boolean; stateUrl?: string; queryXml?: string; historyId?: string; error?: string };
      if (signal.aborted) return;
      if (!response.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
      if (!payload.found) {
        toast.add({ title: `No ${direction === "backward" ? "earlier" : "later"} query in History`, type: "info" });
        return;
      }
      if (!payload.queryXml || !payload.historyId) {
        throw new Error("The selected History item does not contain a saved query.");
      }

      // stateUrl is RDF-stored metadata, not a navigation target. Read its
      // serialized UI state, but apply the query XML returned by the RDF result
      // set as the authoritative query. The shared restore function updates the
      // query store and all related UI state without reloading the page.
      const savedUrl = payload.stateUrl ? new URL(payload.stateUrl, window.location.href) : null;
      const restoredUiState = savedUrl ? readShareableUiState(savedUrl.search) : null;
      const restoredTree = parseFctQueryXml(payload.queryXml);
      if (!restoredTree) throw new Error("The selected History item contains invalid FCT query XML.");
      const graphServerId = readGraphServerFromQueryXml(payload.queryXml);
      if (!graphServerId) throw new Error("The History item does not identify a graph server in addr.");
      await synchronizeFctEndpointSelection(graphServerId);
      if (signal.aborted) return;

      // History navigation is a new query pipeline, not a pagination operation.
      // Commit teardown only after the History item and endpoint are validated.
    stopPendingMaestroQueries();

    resetMaestroIncompleteResults();
    setResults([]);
    setResultsTotalCount(null);
    setResultsPageMatchCount(0);
    setResultsPageComplete(false);
    resultsLoadedQueryIdentityRef.current = "";
    resultsBatchRequestPending.current = false;
    setGroupValues([]);
    setGroupMembers({});
    setPropertyFacets([]);
    setRoleFacets([]);
    setClassFacets([]);
    setClassTreeEdges([]);
    setGraphFacets([]);
    setPropertyFacetError("");
    setRoleFacetError("");
    setClassFacetError("");
    setIsLoadingProperties(false);
    setIsLoadingRoles(false);
    setIsLoadingClasses(false);
    setIsLoadingCategoryTree(false);
    setIsLoadingGraphs(false);
    setIsLoadingAlphabet(false);
    setAlphabetCounts({});
    setAlphabetPreflight("checking");
    setIsSearching(false);
    setIsCountingResults(false);
    setGroupValuesLoading(false);
    setConfigureQueryTransition(false);

      pendingHistoryVisitRef.current = null;
      setRootSearchExpanded(false);
      restoreQueryAndUiState(payload.queryXml, restoredUiState, payload.historyId);
      // Even the same serialized query must start a new execution generation.
      setQueryRefreshRevision((revision) => revision + 1);

      // Keep the current browser URL synchronized without navigating. The URL
      // remains a reflection of app state; it is not the source used to restore it.
      const params = new URLSearchParams(window.location.search);
      params.set("q", encodeShareQueryParameter(serializeFctQuery(workbenchQueryTreeApi.getTree())));
      if (historyVisitIdRef.current) params.set("history", historyVisitIdRef.current);
      else params.delete("history");
      if (savedUrl?.searchParams.has("state")) params.set("state", savedUrl.searchParams.get("state")!);
      if (savedUrl) copyRibbonUrlParams(savedUrl.searchParams, params);
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
      } finally {
        historyRestoreInProgressRef.current = false;
        operations.controller.send({ type: "HISTORY_NAVIGATION_PENDING", direction: null });
      }
    });
  }

  const navigationFailedKeyRef = useRef("");
  useEffect(() => {
    return navigationTransactions.subscribe(() => {
      const snapshot = navigationTransactions.getSnapshot();
      if (snapshot.value !== "failed" || snapshot.context.key === navigationFailedKeyRef.current) return;
      navigationFailedKeyRef.current = snapshot.context.key;
      if (snapshot.context.key.startsWith("providers:")) operations.controller.send({ type: "PROVIDERS_ENTRY_CANCELLED" });
      toast.add({ title: "Could not navigate query", description: snapshot.context.error, type: "error" });
    });
  }, [navigationTransactions, operations.controller]);

  /** A Providers button replaces the single authoritative live FCT query,
   * exactly like navigating to a saved History query. No shadow provider query:
   * Trail, left facets, Results, and the Providers cards read this same tree. */
  const providerNavigationSequenceRef = useRef(0);
  async function selectViewProvider(providerKind: ProviderKind | null) {
    if (!providerKind) { navigationTransactions.cancel(); operations.controller.send({ type: "PROVIDERS_ENTRY_CANCELLED" }); setViewProvider(null); return; }
    // The graph-seeding XState capability is authoritative, not authSession.
    if (!personalStoreReady) return;
    ++providerNavigationSequenceRef.current;
    // A ribbon click alone does not displace Browse. XState commits Return
    // atomically only after the replacement query has been restored.
    const displacedQueryKey = queryXml;
    const displacedAddress = queryTree.attributes.addr ?? "";
    const isSourceStillCurrent = () =>
      serializeFctQuery(workbenchQueryTreeApi.getTree()) === displacedQueryKey;
    // If the necessary constraints already exist, this is just a ribbon
    // selection. Do not reset the live FCT query, endpoint, pagination,
    // breadcrumbs, filters, or user edits.
    navigationTransactions.run(`providers:${providerKind}`, async (signal) => {
      const payload = providerCatalogGraph(authSession, providerKind);
      if (signal.aborted) return;
      // A providerKind query is recognized only at its own graph address; a
      // similarly named filter on another graph is not a providerKind query.
      if (hasProviderFctFilters(queryTree, providerKind, payload.graph, payload.personalEndpointUrl)) {
        // This changes the ribbon only, not the authoritative live query.
        operations.controller.send({ type: "PROVIDERS_ENTRY_CANCELLED" });
        navigateQueryView({ tab: "view", viewProvider: providerKind, viewPanel: "providers" });
        setCentralTab("results");
        return;
      }
      // Validate the selected server before the live-query transaction, but do
      // not publish an endpoint-only intermediate state (it can rewrite addr).
      const personalEndpoint = fctEndpoints.find((item) =>
        graphServerUrlMatches(item.url, payload.personalEndpointUrl, item.schemeInferred));
      if (!personalEndpoint) throw new Error("The Providers query personal graph server is not registered.");
      if (signal.aborted || !isSourceStillCurrent() || queryTree.attributes.addr !== displacedAddress) return;
      const tree = providerFctQuery(queryTree, providerKind, payload.graph, personalEndpoint.url, resultsBatchSize);
      const xml = serializeFctQuery(tree);
      // Home-style teardown before installing the one authoritative query;
      // do not reset the store to an intermediate empty query.
      abortQueryScopedMaestroQueries();

      resetMaestroIncompleteResults();
      clearWidgetsForViewChange();
      // Capture the exact displaced query before the authoritative store
      // changes. XState prefers an existing Browse Return owner, but permits
      // a Bookmarks Perspective source if no Browse Return is pending.
      operations.controller.send({ type: "PROVIDERS_ENTRY_REQUESTED", fromUrl: buildCurrentShareUrl() });
      if (signal.aborted || !isSourceStillCurrent()) {
        operations.controller.send({ type: "PROVIDERS_ENTRY_CANCELLED" });
        return;
      }
      if (!restoreQueryAndUiState(xml, null)) {
        operations.controller.send({ type: "PROVIDERS_ENTRY_CANCELLED" });
        throw new Error("Could not restore the Providers FCT query.");
      }
      // Commit the pending source synchronously before any new observation.
      operations.controller.send({ type: "BROWSE_QUERY_DISPLACED", sourceKey: displacedQueryKey });
      // Switching the ribbon is a live-query navigation, even when the
      // preceding tab was Bookmarks or another personal perspective.
      navigateQueryView({ tab: "view", viewProvider: providerKind, viewPanel: "providers" });
      setSearchDraft("");
      setSavedSearchDraft("");
      setCentralTab("results");
      setControlsSheetOpen(false);
    });
  }

  /** Pinned Provider bookmarks are in-app query navigations, NOT page reloads.
   * All share parameters still use the canonical URL-restore pipeline; the
   * existing navigation actor captures the displaced Browse context first. */
  function openPinnedShareUrl(value: string, onFailure?: (diagnostic: string) => void): boolean {
    let stage = "URL parsing";
    const trace: Record<string, unknown> = { source: "Saved link", url: value, selection: queryViewController.getSelection(), liveQuery: queryXml };
    const fail = (error?: unknown) => {
      onFailure?.(sanitizeUpstreamDiagnostic(`The saved link could not be restored as a Maestro query.\n${JSON.stringify({ ...trace, stage, error: error instanceof Error ? { name: error.name, message: error.message, stack: error.stack, cause: describeUpstreamError(error) } : error }, null, 2)}`, Infinity));
      return false;
    };
    try {
    let destination: URL;
    try { destination = new URL(value, window.location.origin); }
    catch (error) { return fail(error); }
    stage = "Origin validation";
    if (destination.origin !== window.location.origin || !/^https?:$/.test(destination.protocol)) return fail();
    stage = "FCT XML parsing";
    const queryParam = destination.searchParams.get("q");
    const xml = queryParam === null ? null : decodeShareQueryParameter(queryParam);
    trace.originalXml = xml;
    trace.parameters = Array.from(destination.searchParams.entries());
    const parsed = xml?.trim() ? parseFctQueryXml(xml) : null;
    if (!parsed) return fail();
    stage = "Address preparation";
    trace.originalAddress = parsed.attributes.addr;
    trace.originalVersion = parsed.attributes.version;
    const savedAddr = (parsed.attributes.addr ?? "").trim();
    const at = savedAddr.indexOf("@");
    const savedServer = at >= 0 ? validGraphServerUrl(savedAddr.slice(at + 1)) : validGraphServerUrl(savedAddr);
    let prepared = parsed;
    if (!savedServer) {
      const selected = chooseStartupGraphServer({
        preferredUrl: maestroStorageGet("maestro-last-graph-server-url") ?? "",
        loginPersonalUrl: authSession?.graphStore ?? "",
        personalEndpoints: authSession ? readCachedPersonalGraphServers(
          authSession.graphStore, authSession.userName ?? authSession.username ?? "") : [],
        directory: readGraphServerDirectory(),
      });
      if (selected.addedDefault) collectSharedGraphServer(selected.url);
      prepared = prepareInitialFctQuery(parsed, selected.url);
    } else if (at < 0) {
      prepared = prepareInitialFctQuery(parsed, savedServer);
    }
    const preparedXml = serializeFctQuery(prepared);
    trace.preparedXml = preparedXml;
    trace.preparedAddress = prepared.attributes.addr;
    trace.preparedVersion = prepared.attributes.version;
    stage = "Address validation";
    if (!validGraphServerUrl((prepared.attributes.addr ?? "").split("@").slice(1).join("@"))) return fail();
    stage = "Prepared XML validation";
    if (!parseFctQueryXml(preparedXml)) return fail();
    stage = "UI state admission";
    const restored = admitSavedUiState(readShareableUiState(destination.search), preparedXml);
    trace.restoredUiState = restored;
    stage = "Navigation transaction";
    const tab = restored?.workspaceTab ?? "browse";
    // Entering a ribbon always saves exactly the original Browse query;
    // subsequent ribbon switches never overwrite that XState snapshot.
    resumeMaestroPage();
    if (tab !== "browse") operations.controller.send({
      type: "RIBBON_ENTRY_FROM_BROWSE", sourceKey: queryXml, fromUrl: buildCurrentShareUrl(),
    });
    ++providerNavigationSequenceRef.current;
    navigationTransactions.cancel();
    abortQueryScopedMaestroQueries();

    resetMaestroIncompleteResults();
    clearWidgetsForViewChange();
    stage = "Store restoration";
    if (!restoreQueryAndUiState(preparedXml, restored, xml?.trim() === preparedXml.trim() ? destination.searchParams.get("history") : null)) {
      restoredViewWaitController.send({ type: "RESET" });
      return fail();
    }
    // Legacy bookmark URLs can contain only q (no tab/state). In that case
    // restoreQueryAndUiState() has no tab to apply: explicitly enter Browse
    // rather than inheriting the Bookmarks Perspective that opened the link.
    if (!restored?.workspaceTab) setWorkspaceTab("browse");
    setQueryRefreshRevision((revision) => revision + 1);
    return true;
    } catch (error) { return fail(error); }
  }

  /** Restore the displaced user's context. XState owns the Return capability;
   * the query's addr, not the toolbar's previous selection, chooses the server. */
  function returnToPreviousContext() {
    const urlValue = operations.controller.getSnapshot().navigation.returnUrl;
    if (!urlValue) return false;
    let previous: URL;
    try { previous = new URL(urlValue, window.location.origin); }
    catch { return false; }
    if (previous.origin !== window.location.origin) return false;
    const queryParam = previous.searchParams.get("q");
    const xml = queryParam === null ? null : decodeShareQueryParameter(queryParam);
    if (!xml || !parseFctQueryXml(xml)) return false;
    const restored = readShareableUiState(previous.search);
    resumeMaestroPage();
    navigationTransactions.cancel();
    abortQueryScopedMaestroQueries();

    resetMaestroIncompleteResults();
    clearWidgetsForViewChange();
    if (!restoreQueryAndUiState(xml, restored)) return false;
    // Keep the source tab/ribbon, including a displaced Bookmarks Perspective.
    // restoreQueryAndUiState above owns the original endpoint and controls.
    if (!restored || restored.workspaceTab === "browse") {
      navigateQueryView({ tab: "browse", viewProvider: null, viewPanel: "trail" });
      setCentralTab("results");
    }
    operations.controller.send({ type: "CONTEXT_RETURNED" });
    setQueryRefreshRevision((revision) => revision + 1);
    return true;
  }

  /** Explicit View > Features entry activates a persistent Return session.
   * The navigation actor owns the saved source and button visibility. */
  function enterViewFeatures() {
    operations.controller.send({ type: "FEATURES_ENTERED", fromUrl: buildCurrentShareUrl() });
  }

  /** Switching tabs does not dismiss Return. Only clicking Return does. */
  function navigateWorkspaceTab(tab: "browse" | "view" | "analyze") {
    restoredViewWaitController.send({ type: "RESET" });
    // Leaving View cancels an in-flight Provider navigation before it can
    // replace a later Browse or Analyze query with a stale personal query.
    // This is the same XState request-ownership rule as History navigation.
    if (tab !== "view") {
      ++providerNavigationSequenceRef.current;
      navigationTransactions.cancel();
      operations.controller.send({ type: "PROVIDERS_ENTRY_CANCELLED" });
    }
    if (tab !== "browse") {
      operations.controller.send({
        type: "RIBBON_ENTRY_FROM_BROWSE", sourceKey: queryXml,
        fromUrl: buildCurrentShareUrl(),
      });
    }
    // Entering View defaults to the Perspectives ribbon. A restored URL is
    // handled by restoreQueryAndUiState(), not by this user navigation action.
    navigateQueryView(tab === "view" && workspaceTab !== "view"
      ? { tab, viewPanel: "perspectives", viewProvider: null } : { tab });
  }

  function openPerspectiveFromRecord(uri: string) {
    navigateQueryView({ tab: "view", viewPanel: "perspectives", viewProvider: null, selectedViewUri: uri });
  }

  function selectPerspective(uri: string, explicit = true) {
    const kind = personalPerspectiveFromUri(uri);
    if (kind && explicit) {
      if (!personalPerspectiveMatchesQuery(uri, queryTree)) { void loadHistoryQuery(kind === "bookmarks"); return; }
      operations.controller.send({ type: "PERSONAL_PERSPECTIVE_ENTERED", fromUrl: buildCurrentShareUrl() });
    }
    if (!explicit && queryViewController.getSelection().viewPanel === "trail") {
      navigateQueryView({ selectedViewUri: uri, viewProvider: null });
      return;
    }
    navigateQueryView({ viewPanel: "perspectives", selectedViewUri: uri, viewProvider: null });
  }

  async function loadHistoryQuery(includeFavorites = false) {
    if (!personalStoreReady || isLoadingHistoryQuery) return;
    // An explicit Show action invalidates an outstanding asynchronous Provider
    // navigation. A late provider load must never route back to Providers.
    ++providerNavigationSequenceRef.current;
    navigationTransactions.cancel();
    operations.controller.send({ type: "PROVIDERS_ENTRY_CANCELLED" });
    // Keep the current Browse/Return owner intact while resolving the personal
    // endpoint. A failed Show must not navigate away or clear the ribbon.
    setHistoryLoadingTarget(includeFavorites ? "bookmarks" : "history");
    setIsLoadingHistoryQuery(true);
    try {
      // Use the server-resolved SITE_HISTORY graph rather than duplicating its
      // default in client code, so .env.local remains authoritative.
      const payload = historyGraph(authSession);

      // History and Bookmarks live in the personal SPARQL store, so opening either
      // view selects the personal graph server in the toolbar (and the proxy cookie).
      // The addr-sync effect rewrites the query's addr from the selected server, so
      // leaving the previous server selected would silently redirect this query.
      const normalizeEndpointUrl = (value: string) => {
        const url = new URL(value);
        url.hash = "";
        url.pathname = url.pathname.replace(/\/+$/u, "") || "/";
        return url.toString().replace(/\/$/u, "");
      };
      // Show Bookmarks/History must not race the login registration effect.
      // Register the exact authenticated endpoint in the personal RDF directory
      // before replacing the live FCT query; never borrow a courtesy alias.
      await ensureLoggedInPersonalServer();
      const synced = await listPersonalGraphServers();
      const actual = synced.find(entry => {
        try { return normalizeEndpointUrl(entry.url) === normalizeEndpointUrl(payload.personalEndpointUrl!); }
        catch { return false; }
      });
      if (!actual) throw new Error("The authenticated personal SPARQL endpoint was not found after registration.");
      setManagedEndpoints(synced.map(asEndpointOption));
      const personalEndpoint = asEndpointOption(actual);
      // Build the History query as a complete FCT query, then pass it through
      // the same restore path used by URL state. That path updates the live
      // query store through its API, notifying the query tree, breadcrumbs,
      // facets, results, and URL-state listeners together.
      // The generated History query carries its selected server in addr.
      // Do not publish a different toolbar server before restoring the query.
      const baseHistoryGraph = payload.historyGraph.replace(/#.*$/, "");
      const graphIri = `${baseHistoryGraph}#${includeFavorites ? "bookmarks" : "history"}`;
      const historyQueryXml = includeFavorites
        ? createPersonalBookmarksQuery(graphIri, personalEndpoint.url)
        : createPersonalHistoryQuery(graphIri, personalEndpoint.url);
      // Sheet's Show actions enter an actual, SHACL-discovered Perspective.
      // As with View ribbon entry, preserve the original Browse context once,
      // before replacing the authoritative FCT query. A later ribbon action
      // must not replace the already saved Browse Return owner.
      if (workspaceTab === "browse") operations.controller.send({
        type: "RIBBON_ENTRY_FROM_BROWSE", sourceKey: queryXml,
        fromUrl: buildCurrentShareUrl(),
      });
      operations.controller.send({ type: "PERSONAL_PERSPECTIVE_ENTERED", fromUrl: buildCurrentShareUrl() });
      if (!restoreQueryAndUiState(historyQueryXml, null)) {
        throw new Error("Could not restore the generated History query.");
      }
      // The current History/Bookmarks FCT query remains authoritative; only
      // the presentation changes from Browse Results to its matching View
      // Perspective. Reuse the exact provider URIs used by the ribbon/URL.
      navigateQueryView({ tab: "view", viewProvider: null, viewPanel: "perspectives",
        selectedViewUri: includeFavorites ? PERSONAL_PERSPECTIVE_URI.bookmarks : PERSONAL_PERSPECTIVE_URI.history });

      setSearchDraft("");
      setSavedSearchDraft("");
      setCentralTab("results");
      setControlsSheetOpen(false);
      toast.add({
        title: includeFavorites ? "Bookmarks loaded" : "History loaded",
        description: includeFavorites
          ? "Showing Bookmarks in View → Perspectives."
          : "Showing History in View → Perspectives.",
        type: "success",
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load query History.";
      toast.add({ title: "Could not load query History", description: message, type: "error" });
    } finally {
      setIsLoadingHistoryQuery(false);
      setHistoryLoadingTarget(null);
    }
  }

  async function deleteCurrentQueryHistory() {
    if (isDeletingCurrentHistory || !historyBookmarkId) return;
    setIsDeletingCurrentHistory(true);
    try {
      await historyWriteQueueRef.current;
      const response = await clientQueryFavorites( {
        method: "POST",
        headers: { "Content-Type": "application/json", ...proxyDebugHeaders("query-history", "DeleteCurrentHistory") },
        body: JSON.stringify({ action: "deleteCurrentHistory", historyId: historyBookmarkId }),
        cache: "no-store",
      });
      const payload = await response.json() as { deleted?: boolean; nextHistoryId?: string; queryXml?: string; stateUrl?: string; error?: string };
      if (!response.ok || !payload.deleted) throw new Error(payload.error ?? `HTTP ${response.status}`);
      historyVisitQueryRef.current = "";
      historyVisitIdRef.current = "";
      pendingHistoryVisitRef.current = null;
      if (payload.nextHistoryId && payload.queryXml) {
        const savedUrl = payload.stateUrl ? new URL(payload.stateUrl, window.location.href) : null;
        const restoredTree = parseFctQueryXml(payload.queryXml);
        if (!restoredTree) throw new Error("The next earlier History item contains invalid FCT query XML.");
        const restoredUiState = savedUrl ? readShareableUiState(savedUrl.search) : null;
        restoreQueryAndUiState(payload.queryXml, restoredUiState, payload.nextHistoryId);
        const params = new URLSearchParams(window.location.search);
        params.set("q", encodeShareQueryParameter(serializeFctQuery(workbenchQueryTreeApi.getTree())));
        if (historyVisitIdRef.current) params.set("history", historyVisitIdRef.current);
        else params.delete("history");
        if (savedUrl?.searchParams.has("state")) params.set("state", savedUrl.searchParams.get("state")!);
      if (savedUrl) copyRibbonUrlParams(savedUrl.searchParams, params);
        else params.delete("state");
        window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
      } else {
        setHistoryBookmarkId("");
      }
      setBookmarkCheckRevision((revision) => revision + 1);
      toast.add({ title: "History item deleted", description: payload.nextHistoryId ? "Restored the next earlier History item." : "The current History item was deleted; no earlier item remains.", type: "success" });
    } catch (error) {
      toast.add({ title: "Could not delete History item", description: error instanceof Error ? error.message : "The History item could not be deleted.", type: "error" });
    } finally {
      setIsDeletingCurrentHistory(false);
    }
  }

  
  
  

  async function exportBookmarks() {
    if (isExportingBookmarks) return;
    setIsExportingBookmarks(true);
    try {
      const response = await clientQueryFavorites( {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", ...proxyDebugHeaders("query-bookmark", "ExportBookmarks") },
        body: JSON.stringify({ action: "exportBookmarks" }),
      });
      if (!response.ok) { const payload = await response.json() as {error?:string}; throw new Error(payload.error ?? `HTTP ${response.status}`); }
      const count=Number(response.headers.get("X-Maestro-Archive-Count"));
      const batches=Number(response.headers.get("X-Maestro-Archive-Batches"));
      const blob=await response.blob();
      if(blob.type!=="application/zip"||!response.headers.has("X-Maestro-Archive-Count")||!Number.isSafeInteger(count)||count<0||!Number.isSafeInteger(batches)||batches<1)throw new Error("Invalid Bookmarks archive response.");
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = `maestro-bookmarks-${new Date().toISOString().slice(0, 10)}.zip`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } finally { URL.revokeObjectURL(url); }
      toast.add({ title: "Bookmarks exported", description: `${count} RDF triples exported in ${batches} batches.`, type: "success" });
    } catch (error) {
      toast.add({ title: "Could not export Bookmarks", description: error instanceof Error ? error.message : String(error), type: "error" });
    } finally { setIsExportingBookmarks(false); }
  }

  async function importBookmarks(file: File) {
    if (isImportingBookmarks) return;
    setIsImportingBookmarks(true);
    try {
      if (file.size > 4_000_000) throw new Error("Bookmark import files must be smaller than 4 MB.");
      const imported = JSON.parse(await file.text()) as unknown;
      const response = await clientQueryFavorites( {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", ...proxyDebugHeaders("query-bookmark", "ImportBookmarks") },
        body: JSON.stringify({ action: "importBookmarks", archive: imported }),
      });
      const payload = await response.json() as { imported?: number; error?: string };
      if (!response.ok || typeof payload.imported !== "number") throw new Error(payload.error ?? `HTTP ${response.status}`);
      setBookmarkCheckRevision((revision) => revision + 1);
      toast.add({ title: "Bookmarks imported", description: `${payload.imported} RDF triples imported into your personal Bookmarks graph.`, type: "success" });
    } catch (error) {
      toast.add({ title: "Could not import Bookmarks", description: error instanceof Error ? error.message : String(error), type: "error" });
    } finally { setIsImportingBookmarks(false); }
  }

  async function deleteBookmarks() {
    if (isDeletingHistory) return;
    setIsDeletingHistory(true);
    try {
      const response = await clientQueryFavorites( {
        method: "POST", headers: { "Content-Type": "application/json", ...proxyDebugHeaders("query-bookmark", "DeleteBookmarks") },
        body: JSON.stringify({ action: "deleteBookmarks" }), cache: "no-store",
      });
      const payload = await response.json() as { deleted?: boolean; error?: string };
      if (!response.ok || !payload.deleted) throw new Error(payload.error ?? `HTTP ${response.status}`);
      setBookmarkCheckRevision((revision) => revision + 1);
      toast.add({ title: "Bookmarks deleted", description: "Bookmark records were deleted. Ordinary History visits were preserved.", type: "success" });
    } catch (error) {
      toast.add({ title: "Could not delete Bookmarks", description: error instanceof Error ? error.message : "The Bookmark records could not be deleted.", type: "error" });
    } finally { setIsDeletingHistory(false); }
  }

  async function deleteQueryHistory() {
    if (isDeletingHistory) return;
    setIsDeletingHistory(true);
    try {
      const response = await clientQueryFavorites( {
        method: "POST",
        headers: { "Content-Type": "application/json", ...proxyDebugHeaders("query-history", "DeleteHistory") },
        body: JSON.stringify({ action: "deleteHistory" }),
        cache: "no-store",
      });
      const payload = await response.json() as { deleted?: boolean; error?: string };
      if (!response.ok || !payload.deleted) throw new Error(payload.error ?? `HTTP ${response.status}`);
      historyVisitQueryRef.current = "";
      historyVisitIdRef.current = "";
      pendingHistoryVisitRef.current = null;
      setHistoryBookmarkId("");
      const params = new URLSearchParams(window.location.search);
      params.delete("history");
      window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}${window.location.hash}`);
      setHistoryHasOlder(false);
      setHistoryHasNewer(false);
      operations.controller.send({ type: "HISTORY_NAVIGATION_PENDING", direction: null });
      setDeleteHistoryDialogOpen(false);
      toast.add({ title: "History deleted", description: "Query History visits were removed from your RDF store. Saved bookmarks were preserved.", type: "success" });
    } catch (error) {
      toast.add({ title: "Could not delete History", description: error instanceof Error ? error.message : "The History records could not be deleted.", type: "error" });
    } finally {
      setIsDeletingHistory(false);
    }
  }

  function navigateGraphHistory(nextIndex: number) {
    const graph = graphNavigationHistory[nextIndex];
    if (graph === undefined) return;
    setGraphNavigationIndex(nextIndex);
    setGraphText(graph);
    setQueryAttribute("graph", graph || null);
    clearTutorialPreview();
  }

  function recordGraphNavigation(graph: string) {
    const prefix = graphNavigationHistory.slice(0, graphNavigationIndex + 1);
    if (prefix[prefix.length - 1] === graph) {
      setGraphNavigationHistory(prefix);
      return;
    }
    const next = [...prefix, graph];
    setGraphNavigationHistory(next);
    setGraphNavigationIndex(next.length - 1);
  }

  async function openGraphInfo() {
    const graph = graphText.trim();
    const requestId = ++graphInfoRequestRef.current;
    const isCurrent = () => graphInfoRequestRef.current === requestId;
    setGraphInfoOpen(true);
    const validIri = /^https?:\/\/[^\s<>"{}|\\^`]+$/i.test(graph);
    if (!validIri) {
      setGraphInfo({ graph, subjectCount: null, subjectCountLoading: false, subjectCountError: graph ? "Not a valid graph IRI." : "Enter a graph URI first.", access: null, accessLoading: false, accessError: "" });
      return;
    }
    setGraphInfo({ graph, subjectCount: null, subjectCountLoading: true, subjectCountError: "", access: null, accessLoading: true, accessError: "" });

    const loadCount = async () => {
      try {
        const sparql = `SELECT (COUNT(DISTINCT ?s) AS ?ct) WHERE { GRAPH <${graph}> { ?s ?p ?o } }`;
        const response = await attributedSparqlFetch("/proxy/api/sparql", {
          method: "POST", cache: "no-store",
          headers: { "Content-Type": "application/json", ...proxyDebugHeaders("graph-info-count", "GraphInfo:count") },
          body: JSON.stringify({ facetValueCount: { sparql, addr: queryTree.attributes.addr } }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok || typeof data.count !== "number") throw new Error(data.error ?? `Subject count failed (HTTP ${response.status}).`);
        if (isCurrent()) setGraphInfo((current) => ({ ...current, subjectCount: data.count, subjectCountLoading: false }));
      } catch (error) {
        if (isCurrent()) setGraphInfo((current) => ({ ...current, subjectCountLoading: false, subjectCountError: facetLoadErrorMessage(error, "Subject count failed.") }));
      }
    };
    const loadAccess = async () => {
      try {
        const data = await probeGraphWriteAccess(graph);
        if (isCurrent()) setGraphInfo((current) => ({ ...current, access: data.access, accessLoading: false, accessError: data.access ? "" : String(data.error ?? "") }));
      } catch (error) {
        if (isCurrent()) setGraphInfo((current) => ({ ...current, access: false, accessLoading: false, accessError: facetLoadErrorMessage(error, "Access test failed.") }));
      }
    };
    await Promise.all([loadCount(), loadAccess()]);
  }

  function applyGraphText() {
    setGraphFieldEditing(false);
    const graph = graphText.trim();
    if (graph && graph !== ALL_GRAPHS) lastManualGraphRef.current = graph;
    recordGraphNavigation(graph);
    setQueryAttribute("graph", graph || null);
    clearTutorialPreview();
  }

  function clearGraph() {
    setGraphFieldEditing(false);
    // X switches only graph scope, never the search signal or text constraint.
    const current = graphText.trim();
    if (current && current !== ALL_GRAPHS) lastManualGraphRef.current = current;
    const nextGraph = graphAutoFill ? ALL_GRAPHS : "";
    setGraphText(nextGraph);
    recordGraphNavigation(nextGraph);
    setQueryAttribute("graph", nextGraph || null);
    clearTutorialPreview();
  }

  function exitEverywhere() {
    setGraphFieldEditing(true);
    // Restore the user's last manual graph without touching the text signal.
    // If none was entered, leave an editable blank field for a new graph.
    const restored = lastManualGraphRef.current;
    setGraphText(restored);
    recordGraphNavigation(restored);
    setQueryAttribute("graph", restored || null);
    clearTutorialPreview();
  }

  function handleRoleCheckboxChange(uri: string, checked: boolean, trackUsage = true) {
    if (trackUsage) setAutoConfiguredFacet("property-in", uri, false);
    setRoleFilter(uri, checked);
  }

  /** Facet headers navigate the live ball-carrier through the same FCT
   * relationship pipeline as Properties and Roles. This changes the view
   * focus (and therefore breadcrumbs), never just the facet presentation. */
  function navigateFacetHeaderToProperty(iri: string) {
    // Route from the *current* focus, even when an ancestor already carries
    // this predicate. Keep the one existing view ID and all sibling filters.
    const next = navigateFacetHeaderQuery(queryTree, iri);
    if (next === queryTree) return;
    clearTutorialPreview();
    clearWidgetsForViewChange();
    replaceQueryTree(next);
    setDefaultLeftTab("personal");
    setCentralTab("results");
    setWorkspaceTab("browse");
  }

  function navigateIntoRelationship(uri: string, direction: RelationshipDirection) {
    const existingPath = findRelationshipPathNode(uri, direction);
    if (existingPath) {
      navigateToPropertyPath(existingPath.id);
      return;
    }

    // Adding a relationship path relocates the active <view>, so clear all
    // query-scoped widget results as part of this explicit view transition.
    clearWidgetsForViewChange();
    if (direction === "forward") {
      // Preserve Properties behavior: ensure its filter is selected before the
      // query API promotes it into a forward path.
      if (!selectedProperties.has(uri)) handlePropertyCheckboxChange(uri, true);
      addNestedProperty(uri);
    } else {
      // The query API promotes an existing role filter, or creates the reverse
      // path directly, and places the active view inside the <property-of>.
      addNestedPropertyOf(uri);
    }
  }

  const changeResultsPage = useCallback((delta: number) => {
    const nextPage = Math.max(0, resultsUiPage + delta);
    // An unknown total is not a one-page result set. Continue paging while a
    // loaded page is available or the server has not returned a final short batch.
    const knownTotalPages = effectiveResultsTotalCount === null
      ? null
      : Math.max(1, Math.ceil(effectiveResultsTotalCount / resultsPageSize));
    const hasLoadedNextPage = results.length > nextPage * resultsPageSize;
    const canRequestNextBatch = !resultsPageComplete && results.length > 0;
    if (nextPage === resultsUiPage || (knownTotalPages !== null
      ? nextPage >= knownTotalPages
      : !hasLoadedNextPage && !canRequestNextBatch)) return;
    setResultsUiPage(nextPage);
    const requiredResultCount = (nextPage + 1) * resultsPageSize;
    if (requiredResultCount > results.length &&
        results.length < (effectiveResultsTotalCount ?? Number.POSITIVE_INFINITY) &&
        !resultsPageComplete && !isSearching && !resultsBatchRequestPending.current) {
      resultsBatchRequestPending.current = true;
      setResultsRequestCursor({scopeKey:resultsRequestScopeKey,offset:activeResultsRequestOffset + Math.max(1, resultsPageMatchCount)});
      // This is a new upstream Results execution even though the live FCT query
      // and mounted Results panel remain unchanged. Start a fresh elapsed clock.

      retryMaestroComponent("results");
    }
  }, [resultsUiPage, effectiveResultsTotalCount, resultsPageSize, results.length, resultsPageComplete, isSearching, resultsBatchSize, activeResultsRequestOffset, resultsRequestScopeKey, resultsPageMatchCount]);

  useEffect(() => {
    if (centralTab !== "results") return;
    const handleResultsArrowKeys = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && (
        target.isContentEditable ||
        target.closest("input, textarea, select, [contenteditable='true']")
      )) return;
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "ArrowLeft") {
        changeResultsPage(-1);
        return;
      }
      if (event.key === "ArrowRight") {
        changeResultsPage(1);
        return;
      }
      if (allLoadedResults.length === 0) return;
      const currentIndex = allLoadedResults.findIndex((item) => item.uri === selectedUri);
      const nextIndex = currentIndex < 0
        ? (event.key === "ArrowDown" ? 0 : allLoadedResults.length - 1)
        : currentIndex + (event.key === "ArrowDown" ? 1 : -1);
      if (nextIndex < 0 || nextIndex >= allLoadedResults.length) return;
      setSelectedUri(isRecordFocus(allLoadedResults[nextIndex].uri, allLoadedResults[nextIndex].termType) ? allLoadedResults[nextIndex].uri : "");
      setResultsUiPage(Math.floor(nextIndex / resultsPageSize));
    };
    window.addEventListener("keydown", handleResultsArrowKeys);
    return () => window.removeEventListener("keydown", handleResultsArrowKeys);
  }, [centralTab, allLoadedResults, selectedUri, resultsPageSize, changeResultsPage]);

  useEffect(() => {
    if (centralTab !== "results") return;
    const container = document.querySelector<HTMLElement>("#central-panel-results [data-results-scroll]");
    const card = container?.querySelector<HTMLElement>('[data-result-selected="true"]');
    if (!container || !card) return;
    const viewport = container.getBoundingClientRect();
    const bounds = card.getBoundingClientRect();
    if (bounds.top < viewport.top) container.scrollTop += bounds.top - viewport.top;
    else if (bounds.bottom > viewport.bottom && bounds.height <= viewport.height) container.scrollTop += bounds.bottom - viewport.bottom;
  }, [centralTab, selectedUri, resultsUiPage, resultsPageSize, activeResultsRequestOffset]);


  function compactIri(value: string): string {
    return toLabel(value);
  }

  function classBreadcrumbLabels(parentId: string | null): string[] {
    const scope = parentId ? findQueryNode(queryTree.children, parentId) : null;
    const statuses = (scope?.children ?? queryTree.children).filter((item) => item.name === "status")
      .map((item) => (item.text ?? "").split("#").pop() ?? "").filter(Boolean);
    return [...getClassesAtNode(parentId).map((iri) => toLabel(iri, "Class")), ...statuses];
  }

  function getBreadcrumbSiblings(targetId: string): FctQueryNode[] {
    const isRelationship = (node: FctQueryNode) =>
      node.name === "property" || node.name === "property-of";

    let target: FctQueryNode | undefined;
    let targetParent: FctQueryNode | FctQueryTree | undefined;

    const visit = (
      nodes: FctQueryNode[],
      parent: FctQueryNode | FctQueryTree,
    ): boolean => {
      for (const node of nodes) {
        if (node.id === targetId) {
          target = node;
          targetParent = parent;
          return true;
        }
        if (visit(node.children, node)) return true;
      }
      return false;
    };
    visit(queryTree.children, queryTree);
    if (!target || !targetParent) return [];

    const parentChildren = "children" in targetParent ? targetParent.children : [];
    const parentSiblings = parentChildren.filter(
      (node, index, all) =>
        isRelationship(node) &&
        node.id !== targetId &&
        all.findIndex((candidate) => candidate.id === node.id) === index,
    );
    if (parentSiblings.length > 0) return parentSiblings;

    return [];

  }

  function breadcrumbSiblingLabel(node: FctQueryNode): string {
    const iri = node.attributes.iri ?? node.attributes.property ?? node.attributes.role;
    const baseLabel = (node.attributes.label || (iri ? toLabel(iri) : queryNodeLabel(node))) +
      (node.name === "property-of" ? " of" : "");
    return baseLabel;
  }

  /**
   * Pop the selected relationship from the displayed breadcrumb stack.
   * If this relationship has siblings, keep the stack slot and expose the
   * first remaining sibling there. This also handles auto-added ghost crumbs:
   * they represent real selected relationships even when the live <view> is
   * still at their parent.
   */
  function popBreadcrumbNode(crumb: { id: string; uri: string; name: string }) {
    const siblings = getBreadcrumbSiblings(crumb.id);
    const replacement = siblings[0];

    // Delete only this relationship (and its descendants) from the query.
    if (!guardedDeleteQueryNode(crumb.id)) return;

    setBreadcrumbTrail((current) => {
      const crumbIndex = current.findIndex((entry) => entry.id === crumb.id);
      if (crumbIndex < 0) return current;

      // A sibling replaces the popped entry in the stack. Otherwise remove
      // this entry and the descendant suffix that belonged to it.
      const prefix = current.slice(0, crumbIndex);
      if (!replacement) return prefix;
      return [
        ...prefix,
        {
          id: replacement.id,
          uri: replacement.attributes.iri ?? "",
          name: replacement.name,
        },
      ];
    });
  }

  /** Bound <value> children of a relationship node, in query order. */
  function hasValueRange(value: FctQueryNode): boolean {
    return value.attributes.rangeStart !== undefined || value.attributes.rangeEnd !== undefined;
  }

  function boundValueNodes(node: FctQueryNode | undefined): FctQueryNode[] {
    return (node?.children ?? []).filter((child) => child.name === "value" && (child.attributes.op !== "regex" || child.attributes.enabled === "true") && (Boolean(child.text) || hasValueRange(child) || Boolean(child.attributes.from || child.attributes.fromView)));
  }

  function boundValueLabel(value: FctQueryNode): string {
    const ref=value.attributes.from ?? value.attributes.fromView;
    if (ref) {
      const target=findQueryNode(queryTree.children,ref);
      return `${value.attributes.from ? "from" : "fromView"}: ${target?.attributes.label || target?.attributes.iri && toLabel(target.attributes.iri) || ref}`;
    }
    if (hasValueRange(value)) {
      return `(${value.attributes.rangeStart ?? ""}, ${value.attributes.rangeEnd ?? ""})`;
    }
    const text = value.text ?? "";
    const lang = value.attributes["xml:lang"];
    const base = value.attributes.datatype === "uri" ? toLabel(text) : text;
    return lang ? `${base} @${lang}` : base;
  }

  /** Lazy, real example/count for a submenu node, never the predicate display name. */
  async function loadBreadcrumbMenuPreview(nodeId: string) {
    if (breadcrumbPreviewSummaries[nodeId] || breadcrumbMenuPreviewSummaries[nodeId] || breadcrumbMenuPreviewPendingRef.current.has(nodeId)) return;
    const scoped = makeBreadcrumbScopedTree(nodeId);
    if (!scoped || !endpointReadyForQuery || !sharedExecutionReady) return;
    breadcrumbMenuPreviewPendingRef.current.add(nodeId);
    try {
      const countXml = serializeFctQuery(setQueryViewAttributes(scoped, {
        type: FCT_VIEW_TYPES.COUNT_DISTINCT, limit: "1", offset: "0",
      }));
      const [response, countResponse] = await Promise.all([
        cachedFetchFct("/proxy/api/fct", {
          method: "POST", cache: "no-store",
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("breadcrumb-menu-preview", `BreadcrumbMenu:${nodeId}`) },
          body: serializeFctQuery(scoped),
        }),
        cachedFetchFct("/proxy/api/fct", {
          method: "POST", cache: "no-store",
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "application/json", ...proxyDebugHeaders("breadcrumb-menu-count", `BreadcrumbMenu:${nodeId}:count`) },
          body: JSON.stringify({ queryXml: countXml }),
        }),
      ]);
      const parsed = await readFctResponse(response);
      const first = parsed.results[0];
      let count: number | null = null;
      if (countResponse.ok) {
        const data = await readFctResponse(countResponse);
        const n = Number(data.rows[0]?.[0]?.value);
        if (!data.incomplete && data.viewType === FCT_VIEW_TYPES.COUNT_DISTINCT && Number.isSafeInteger(n) && n >= 0) count = n;
      }
      setBreadcrumbMenuPreviewSummaries((current) => ({ ...current, [nodeId]: {
        label: first?.label?.trim() || first?.title?.trim() || (first ? toLabel(first.uri, "OBJECT") : "—"),
        count,
        ...(first ? { uri: first.uri, termType: first.termType ?? "uri" } : {}),
      } }));
    } catch (error) {
      browserLog.info("submenu.example.failed", { nodeId, error });
    } finally {
      breadcrumbMenuPreviewPendingRef.current.delete(nodeId);
    }
  }

  /** Breadcrumb menu's first item is the example itself, never the relationship label. */
  function renderBreadcrumbMenuHeader(
    summary: FctUiResultSummary | undefined,
    ariaLabel: string,
    onActivate: () => void,
    boundValues: FctQueryNode[],
  ): ReactNode {
    return (
      <DropdownMenuItem
        aria-label={ariaLabel}
        onSelect={onActivate}
        className="mb-1 rounded-b-none border-b pb-1.5 text-xs font-medium text-foreground"
      >
        <span className="max-w-56 truncate">
          {summary?.label && summary.label !== "—" ? `${fctExamplePrefix(boundValues)} ${ellipsize(summary.label, 40).replace(/[’']s$/u, "")}` : "Example loading…"}
        </span>
      </DropdownMenuItem>
    );
  }

  /**
   * One breadcrumb dropdown entry. A node with child relationships becomes a submenu whose contents are that
   * node's own children (recursively); a leaf is a plain item. Every entry, and every submenu header, runs
   * onSelectNode(node.id) - the same navigation a normal menu item performs.
   */
  function renderBreadcrumbNodeMenuItem(
    node: FctQueryNode,
    onSelectNode: (nodeId: string) => void,
  ): ReactNode {
    const childRelationshipNodes = (node.children ?? []).filter(
      (c) => c.name === "property" || c.name === "property-of"
    );
    const isChildBearing = childRelationshipNodes.length > 0;
    const iri = node.attributes?.iri || "";
    const directionSuffix = (node.name === "property-of" || (node.uiKey ?? node.id).startsWith("role-filter-")) ? " of" : "";
    const baseLabel = (node.attributes.label || toLabel(iri, directionSuffix ? "Role" : "Property")) + directionSuffix;
    const isExcluded = node.attributes?.exclude?.trim().toLowerCase() === "yes";
    const boundValues = boundValueNodes(node);
    const summary = breadcrumbPreviewSummaries[node.id] ?? breadcrumbMenuPreviewSummaries[node.id];

    const nodeContent = (
      <span className="flex items-center gap-1.5 flex-1 min-w-0">
        {isExcluded && <CircleSlash className="size-3.5 shrink-0 text-destructive" aria-label="Excluded" />}
        <span className="truncate">{baseLabel}</span>
        {boundValues.map((v) => (
          <span key={v.id} className="ml-1 inline-flex items-baseline gap-0.5 text-xs text-muted-foreground">
            {renderValueOperator(v, "size-3")}
            <span>
              {boundValueLabel(v)}
            </span>
          </span>
        ))}
      </span>
    );

    if (isChildBearing) {
      return (
        <DropdownMenuSub key={node.id} onOpenChange={(open) => { if (open) void loadBreadcrumbMenuPreview(node.id); }}>
          <DropdownMenuSubTrigger
            onClick={() => onSelectNode(node.id)}
            className="whitespace-normal break-words flex items-center justify-between"
          >
            {nodeContent}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="z-50 w-max min-w-44 max-w-[calc(100vw-2rem)]">
            {renderBreadcrumbMenuHeader(summary, `Move view to ${baseLabel}`, () => onSelectNode(node.id), boundValues)}
            {childRelationshipNodes.map((child) => renderBreadcrumbNodeMenuItem(child, onSelectNode))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      );
    }

    return (
      <DropdownMenuItem
        key={node.id}
        onSelect={() => onSelectNode(node.id)}
        className="whitespace-normal break-words"
      >
        {nodeContent}
      </DropdownMenuItem>
    );
  }

  /**
   * A relationship's bound values sit on the stack just above it: the first
   * pop removes the most recent binding, and only when none remain does the
   * next pop remove the relationship itself.
   */
  function popBreadcrumbOrBinding(crumb: { id: string; uri: string; name: string }) {
    const values = boundValueNodes(findQueryNode(queryTree.children, crumb.id));
    if (values.length > 0) {
      guardedDeleteQueryNode(values[values.length - 1].id);
      return;
    }
    popBreadcrumbNode(crumb);
  }

  function queryNodeLabel(node: FctQueryNode): string {
    const iri = node.attributes.iri;
    if (node.attributes.derive && node.attributes.label?.trim()) return node.attributes.label.trim();
    if (node.name === "query") return "query";
    if ((node.uiKey === "query-everything" || node.id === "query-everything")) return "Everything";
    if (node.name === "text" || (node.uiKey === "query-text" || node.id === "query-text"))
      return node.text || "Everything";
    if (node.name === "view" || (node.uiKey === "query-view" || node.id === "query-view")) {
      return `Focus · limit ${node.attributes.limit ?? "30"} · offset ${node.attributes.offset ?? "0"}`;
    }
    if (node.name === "value")
      return boundValueLabel(node) || "Value";
    if (node.name === "property-of") {
      // Depending on the source XML, reverse relationships may expose their
      // predicate through iri, property, role, or text. Prefer the Roles facet
      // label, but never fall back to the generic XML tag name.
      const roleIri = iri ?? node.attributes.property ?? node.attributes.role;
      const roleText = typeof node.text === "string" ? node.text.trim() : "";
      return node.attributes.label || (roleIri ? toLabel(roleIri, "Role") : "") || roleText || "Role";
    }
    if (node.name === "property") {
      // Keep the full IRI in the query tree; use a concise label only for display.
      // Literal bindings are not wired into the UI yet, but display them if present
      // in the query model/XML (e.g. iri="...date" literal="5/23/92").
      const propertyLabel = node.attributes.derive && node.attributes.label?.trim()
        ? node.attributes.label.trim()
        : node.attributes.label || (iri ? toLabel(iri, "Property") : "Property");
      const literal = node.attributes.literal ?? node.attributes.value;
      return literal !== undefined && literal !== ""
        ? `${propertyLabel} = ${literal}`
        : propertyLabel;
    }
    if (node.name === "class") return iri ? `Class: ${toLabel(iri, "Class")}` : "Any class";
    if (node.name === "status") return (node.text ?? "").trim() ? `Status: ${(node.text ?? "").split("#").pop()}` : "Any state";
    return node.name;
  }


  
  // Query Tree link editing is the one UI for existing <value> nodes.
  // No new history or reference snapshot schema is introduced.
  function findValueOwner(nodes:FctQueryNode[],id:string):FctQueryNode|undefined {for(const n of nodes){if((n.name==="property"||n.name==="property-of")&&n.children.some(v=>v.name==="value"&&v.id===id))return n;const found=findValueOwner(n.children,id);if(found)return found;}return undefined;}
  function referenceTuple(parent:FctQueryNode|undefined,value?:FctQueryNode):ReferenceTuple {
    return {valueId:value?.id??null,mode:value?.attributes.from!==undefined?"from":value?.attributes.fromView!==undefined?"fromView":"constant",
      targetId:value?.attributes.from??value?.attributes.fromView??"",text:value?.text??"",datatype:value?.attributes.datatype??"string",
      lang:value?.attributes["xml:lang"]??"",op:value?.attributes.op??"=",uid:value?.attributes.uid??"",prototypical:Boolean(value&&parent&&prototypeValues(parent).some(v=>v.id===value.id))};
  }
  function openValueReferenceEditor(parentId:string,value?:FctQueryNode,propertyEditor=false) {
    setValueReferenceError("");const parent=findQueryNode(queryTree.children,parentId);
    const values=propertyEditor?boundValueNodes(parent):value?[value]:[];
    const tuples=values.length?values.map(v=>referenceTuple(parent,v)):[referenceTuple(parent)];
    if(!propertyEditor&&!value)tuples[0].mode="from";
    referencePicker.open({parentId,...tuples[0],tuples,activeTuple:0,propertyEditor,sourceXml:queryXml});
  }
  function changeReferenceTuple(index:number,patch:Partial<ReferenceTuple>) {
    const editor=valueReferenceEditor;if(!editor)return;
    const tuples=(editor.tuples??[editor]).map((r,i)=>i===index?{...r,...patch}:r);
    referencePicker.change({...tuples[editor.activeTuple??0],tuples});
  }
  const valueReferenceCandidates: Array<{id:string;label:string}> = [];
  if (queryTree.attributes.id) valueReferenceCandidates.push({id:queryTree.attributes.id,label:`Root (${queryTree.attributes.id})`});
  const collectReferenceCandidates = (nodes:FctQueryNode[]) => {
    for (const candidate of nodes) {
      if ((candidate.name === "property" || candidate.name === "property-of") && candidate.id)
        valueReferenceCandidates.push({id:candidate.id,label:`${candidate.attributes.label || toLabel(candidate.attributes.iri ?? "", candidate.name === "property" ? "Property" : "Role")} (${candidate.id})`});
      collectReferenceCandidates(candidate.children);
    }
  };
  collectReferenceCandidates(queryTree.children);
  function captureReferenceTargetClick(event: React.MouseEvent<HTMLElement>) {
    if (!pickingReferenceTarget) return;
    event.preventDefault();
    event.stopPropagation();
    const rawTarget = event.target;
    const node = rawTarget instanceof Element ? rawTarget.closest<HTMLElement>("[data-maestro-query-node]") : null;
    const id = node?.dataset.maestroQueryNode === "query-everything"
      ? queryTree.attributes.id ?? "" : node?.dataset.maestroQueryNode ?? "";
    if (!valueReferenceCandidates.some(candidate => candidate.id === id)) {
      setValueReferenceError("Choose a relationship (property or role) or the root node.");
      return;
    }
    if (id === valueReferenceEditor?.parentId) {
      setValueReferenceError("A reference cannot target its own relationship node.");
      return;
    }
    setValueReferenceError("");
    referencePicker.selectTarget(id);
  }
  function buildValueReferenceDraft() {
    const editor=valueReferenceEditor;if(!editor)throw new Error("No value editor is open.");
    if(editor.sourceXml!==undefined&&serializeFctQuery(workbenchQueryTreeApi.getTree())!==editor.sourceXml)throw new Error("The query changed; reopen the editor.");
    const original=findQueryNode(queryTree.children,editor.parentId);if(!original)throw new Error("Property no longer exists.");
    let next=queryTree;const proposed=prospectiveFctUnion(next);const rows=editor.tuples??[editor];
    for(const row of rows) {
      if(row.mode!=="constant"&&(!row.targetId||row.targetId===editor.parentId))throw new Error("Select another query node to reference.");
      if(row.mode==="constant"&&!row.text.trim()){if(!row.valueId&&!row.prototypical&&!row.uid&&editor.propertyEditor&&rows.length===1)continue;throw new Error("Enter a value, or choose from/fromView.");}
      if(row.prototypical&&(row.mode!=="constant"||row.op!=="="))throw new Error("A prototype must be a constant equality binding.");
      const parent=findQueryNode(next.children,editor.parentId)!;
      const prior=parent.children.find(v=>v.id===row.valueId),initial=referenceTuple(original,prior);
      if (Boolean(row.prototypical)!==Boolean(initial.prototypical) && !queryViewController.isAxisAuthoringAuthorized(viewActorSnapshot.context.generation)) throw new Error("The approved Axis authoring context changed; reopen the editor.");
      const changed=!prior||(["mode","text","datatype","lang","op","targetId"] as const).some(k=>initial[k]!==row[k]);
      let id=row.valueId;
      if(changed){
        const payload=row.mode==="constant"?{text:row.text,datatype:row.datatype||"string",op:row.op,...(row.lang?{lang:row.lang}:{})}:{text:"",attributes:{[row.mode]:row.targetId}};
        next=workbenchQueryTreeApi.upsertValueBinding(next,editor.parentId,id,payload);
        if(!id)id=findQueryNode(next.children,editor.parentId)?.children.find(n=>n.name==="value"&&!parent.children.some(old=>old.id===n.id))?.id??null;
      }
      if(!id)throw new Error("Value was not allocated.");
      const valueId=id;
      next=updateAuthoringNode(next,editor.parentId,p=>({...p,children:p.children.map(v=>v.id===valueId?{...v,attributes:unionMembershipAttributes(v.attributes,row.uid)}:v)}));
      const after=findQueryNode(next.children,editor.parentId)!;
      const existingWeight=childNamed(after,"axis")?.children.find(w=>w.name==="weight"&&w.attributes.feature===valueId);
      if(row.prototypical&&!existingWeight)next=setPrototypicalValue(next,editor.parentId,valueId);
      else if(!row.prototypical&&existingWeight)next=setCompulsoryValue(next,editor.parentId,valueId);
    }
    const counter=committedUnionCounter(next,proposed,rows.map(r=>r.uid));
    next={...next,attributes:{...next.attributes,...(counter?{uctr:counter}:{})}};
    inspectFctValueReferences(next);return pruneUnusedAxes(next);
  }
  function commitValueReferenceEditor() {
    try {const next=buildValueReferenceDraft();replaceQueryTree(next);referencePicker.close();setValueReferenceError("");}
    catch(error){setValueReferenceError(error instanceof Error?error.message:String(error));}
  }
  /** Re-use the operating-system-style dependency warning for every deletion
   * path; the underlying tree API independently rejects orphaning mutations. */
  function guardedDeleteQueryNode(nodeId:string):boolean {
    try {
      deleteNode(nodeId);
      return true;
    } catch(error) {
      if (error instanceof FctNodeInUseError) {
        const hrefLabels = Object.fromEntries(error.dependents.flatMap(ref => {
          if (ref.kind !== "href") return [];
          const resolved = getTransportedQueryTreePath(ref.anchorId, ref.targetId);
          return [[ref.anchorId, resolved ? pathLabel(resolved.path) : `Personal facet ${ref.anchorId} (target ${ref.targetId})`]];
        }));
        setBlockedReferenceDeletion({nodeId:error.nodeId,dependents:error.dependents,hrefLabels,expectedQueryXml:queryXml});
        return false;
      }
      toast.add({title:"Cannot delete query node",description:error instanceof Error?error.message:String(error),type:"error"});
      return false;
    }
  }
  function applyProviderAxis(next:FctQueryTree,expectedXml:string) {
    if (!queryViewController.isAxisAuthorized(viewActorSnapshot.context.generation) || serializeFctQuery(workbenchQueryTreeApi.getTree()) !== expectedXml) throw new Error("The approved provider or live query changed; reopen the editor.");
    inspectFctValueReferences(next);
    replaceQueryTree(next);referencePicker.close();setProviderAxisNodeId(null);
  }
  function highlightProviderQueryNode(id:string) {
    if(!id){setProviderHighlightedNodeId("");return;}
    if(queryViewController.isAxisAuthorized(viewActorSnapshot.context.generation) && (id===queryTree.attributes.id||findQueryNode(queryTree.children,id)))setProviderHighlightedNodeId(id);
  }
  function bindProviderQueryResource(id:string,featureId:string,uri:string) {
    if(!queryViewController.isAxisAuthorized(viewActorSnapshot.context.generation)||!isValidRdfIri(uri))throw new Error("The approved Axis editor or resource is unavailable.");
    const tree=workbenchQueryTreeApi.getTree();
    const node=findQueryNode(tree.children,id);
    if(!node||!(node.name==="property"||node.name==="property-of")||!axisFeatureIds(node).includes(featureId))throw new Error("The prototype feature is no longer present.");
    const value=node.children.find(n=>n.name==="value"&&n.id===featureId);
    if(value&&!prototypeValues(node).some(v=>v.id===value.id))throw new Error("Cannot replace a hard constraint with a prototype.");
    let next=workbenchQueryTreeApi.upsertValueBinding(tree,id,value?.id??null,{text:uri,datatype:"uri",op:"="});
    if(!value){
      const updated=findQueryNode(next.children,id);const added=updated?.children.find(n=>n.name==="value"&&!node.children.some(old=>old.id===n.id));
      if(!added)throw new Error("Prototype resource was not allocated.");
      next=setPrototypicalValue(next,id,added.id);
    }
    inspectFctValueReferences(next);replaceQueryTree(next);
  }
  function renderValueReferenceDialog():ReactNode {
    const editor=valueReferenceEditor;
    const editedProperty = editor?.propertyEditor ? findQueryNode(queryTree.children,editor.parentId) : null;
    const propertyFlag = (name:string) => ["true","yes","1"].includes((editedProperty?.attributes[name]??"").trim().toLowerCase());
    const propertyVisible = !["false","no","0"].includes((editedProperty?.attributes.isVisible??"true").trim().toLowerCase());
    const setPropertyFlag = (attribute:string,enabled:boolean) => {
      if (!editor?.propertyEditor) return;
      setNodeAttribute(editor.parentId,attribute,
        attribute === "isVisible" ? (enabled ? null : "false")
          : attribute === "exclude" ? (enabled ? "yes" : null)
          : (enabled ? "true" : null));
      // These switches update the live XML immediately. Advance the editor's
      // optimistic source snapshot too, so Apply still validates unrelated
      // value edits against the query version containing those flag changes.
      referencePicker.change({sourceXml:serializeFctQuery(workbenchQueryTreeApi.getTree())});
    };
    const axisAvailable = foregroundCapabilities.axisAuthoring;
    const axisConfigured = Boolean(editor && ((editor.tuples??[editor]).some(row=>row.valueId||row.prototypical||row.text.trim()||row.targetId) || hasScoredDescendants(findQueryNode(queryTree.children,editor.parentId)??{children:[]})));
    return <>
      <Dialog open={Boolean(editor) && !pickingReferenceTarget} onOpenChange={open=>{if(!open && !pickingReferenceTarget) {referencePicker.close();setValueReferenceError("");}}}>
        <DialogContent className="w-[calc(100vw-2rem)] min-w-0 grid-cols-[minmax(0,1fr)] max-w-3xl">
          <DialogHeader className="sr-only"><DialogTitle>{editor?queryNodeLabel(findQueryNode(queryTree.children,editor.parentId)??{id:"",name:"property",attributes:{},children:[]}):"Edit property"}</DialogTitle>
            <DialogDescription>Compare this value to another query node in the same solution, to a relocated-view population, or to a constant. Node IDs remain stable in History.</DialogDescription>
          </DialogHeader>
          {editor && <div className="space-y-3">
            {editor.propertyEditor && editedProperty && <section aria-label="Property settings" className="space-y-3 rounded-md border p-3">
              {([
                ["isLabel","Use as resource label","Use this property to provide human-readable labels for IRIs."],
                ["isVisible","Visible","Include this property in generated projection columns."],
                ["isOptional","Optional","Keep the resource when this relationship has no matching value."],
                ["exclude","Exclude","Exclude resources matching this relationship."],
              ] as const).map(([attribute,label,description]) => {
                const checked = attribute === "isVisible" ? propertyVisible : propertyFlag(attribute);
                return <label key={attribute} className="flex items-center justify-between gap-4">
                  <span className="min-w-0 space-y-0.5">
                    <span className="block text-sm font-medium">{label}</span>
                    <span className="block text-xs text-muted-foreground">{description}</span>
                  </span>
                  <Switch
                    checked={checked}
                    onCheckedChange={next => setPropertyFlag(attribute,next)}
                    disabled={attribute === "isLabel" && editedProperty.name === "property-of"}
                    aria-label={label}
                  />
                </label>;
              })}
            </section>}
            {(editor.tuples??[editor]).map((row,index)=><div key={row.valueId??`new-${index}`} className={`space-y-2 ${index ? "border-t pt-3" : ""}`}>
            {axisAvailable&&(row.prototypical||row.mode==="constant"&&row.op==="=")&&<div className="space-y-1"><label className="flex items-center gap-2 text-sm"><Switch checked={Boolean(row.prototypical)} onCheckedChange={checked=>{if(checked)changeReferenceTuple(index,{prototypical:true});else setPrototypeRemoval({index,sourceXml:queryXml});}}/>Prototypical</label></div>}
            <InputGroup className="flex-nowrap overflow-hidden">
              <MaestroSelect aria-label="Value source" className="h-9 min-w-0 flex-[2] border-0 bg-transparent px-2 text-sm font-medium" value={row.mode}
                onChange={event=>changeReferenceTuple(index,{mode:event.target.value as "from"|"fromView"|"constant",targetId:""})}>
                <option value="from">from</option>
                <option value="fromView">fromView</option>
                <option value="constant">{queryNodeLabel(findQueryNode(queryTree.children,editor.parentId)??{id:"",name:"property",attributes:{},children:[]})}</option>
              </MaestroSelect>
              <Separator orientation="vertical" className="my-1"/>
              {row.mode === "constant" ? <>
                <Select value={row.op} onValueChange={op=>changeReferenceTuple(index,{op})}>
                  <SelectTrigger className="h-9 w-auto shrink-0 rounded-none border-0 shadow-none" aria-label="Value comparison operator"><SelectValue placeholder="Choose operator" /></SelectTrigger>
                  <SelectContent>
                    {([ ["=", "equals"], ["contains", "contains"], ["regex", "regular expression"],
                      ["<", "less than"], ["<=", "less than or equal"], [">", "greater than"], [">=", "greater than or equal"] ] as const).map(([op,label])=>(
                        <SelectItem key={op} value={op}><span className="inline-flex items-center gap-2">{renderValueOperator({id:"",name:"value",attributes:{op},children:[]})}<span>{label}</span></span></SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <Separator orientation="vertical" className="my-1"/>
                <InputGroupInput aria-label="Value" value={row.text} onChange={event=>changeReferenceTuple(index,{text:event.target.value})}/>
              </> : <>
                <span className="px-2" aria-label="Equals">=</span><Separator orientation="vertical" className="my-1"/>
                <InputGroupButton className="min-w-0 flex-1 truncate" type="button" onClick={() => { setValueReferenceError(""); referencePicker.change({...row,activeTuple:index}); referencePicker.beginPicking(); }}>{valueReferenceCandidates.find(candidate=>candidate.id === row.targetId)?.label ?? "Choose from Query Tree"}</InputGroupButton>
              </>}
            </InputGroup>
            {row.mode === "constant" && <>
              <label className="block space-y-1 text-sm"><span>Datatype</span><Input value={row.datatype} onChange={event=>changeReferenceTuple(index,{datatype:event.target.value})}/></label>
              <label className="block space-y-1 text-sm"><span>Language (optional)</span><Input value={row.lang} onChange={event=>changeReferenceTuple(index,{lang:event.target.value})}/></label>
            </>}
            <label className="block space-y-1 text-sm">Union group<MaestroSelect className="w-full rounded-md border bg-background px-2 py-2" value={row.uid??""} onChange={e=>changeReferenceTuple(index,{uid:e.target.value})}>
              <option value="">None (AND)</option>
              {[...new Set([...(findQueryNode(queryTree.children,editor.parentId)?.children.filter(v=>v.name==="value").map(v=>v.attributes.uid)??[]),...(editor.tuples??[]).map(v=>v.uid)].filter(Boolean))].map(uid=><option key={uid} value={uid}>{uid}</option>)}
              {editor.propertyEditor&&!(editor.tuples??[]).some(v=>v.uid===prospectiveFctUnion(queryTree).id)&&<option value={prospectiveFctUnion(queryTree).id}>New OR condition ({prospectiveFctUnion(queryTree).id})</option>}
            </MaestroSelect></label>
            </div>)}
            {editor.propertyEditor&&<Button type="button" variant="outline" onClick={()=>referencePicker.change({tuples:[...(editor.tuples??[editor]),referenceTuple(undefined)]})}>Add +</Button>}
            {valueReferenceError && <p role="alert" className="text-sm text-destructive">{valueReferenceError}</p>}
            <DialogFooter><Button variant="outline" onClick={()=>referencePicker.close()}>Cancel</Button>
              <Button onClick={commitValueReferenceEditor}>Apply</Button></DialogFooter>
          {axisAvailable&&axisConfigured&&<section aria-label="Axis settings" className="space-y-2 border-t pt-3"><h3 className="text-sm font-medium">Axis</h3>{!providerAxisEditorEnabled?<p role="status" className="text-sm text-muted-foreground">Apply property changes first. Axis parameters become available when the approved Perspective is ready.</p>:(()=>{try{const staged=buildValueReferenceDraft();return <TensorAxisEditor tree={staged} sourceXml={editor.sourceXml??queryXml} nodeId={editor.parentId} onApply={next=>applyProviderAxis(next,editor.sourceXml??queryXml)} onCancel={()=>referencePicker.close()}/>;}catch(e){return <p role="alert" className="text-sm text-destructive">{e instanceof Error?e.message:String(e)}</p>;}})()}</section>}
          </div>}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(providerAxisNodeId)&&providerAxisEditorEnabled} onOpenChange={open=>{if(!open)setProviderAxisNodeId(null);}}>
        <DialogContent className="min-w-0 grid-cols-[minmax(0,1fr)] max-w-lg"><DialogHeader><DialogTitle>{providerAxisNodeId===queryTree.attributes.id?"Root":queryNodeLabel(findQueryNode(queryTree.children,providerAxisNodeId??"")??{id:"",name:"property",attributes:{},children:[]})}</DialogTitle><DialogDescription>Configure the comparison specification on this canonical Query Tree node.</DialogDescription></DialogHeader>
          {providerAxisNodeId&&providerAxisEditorEnabled&&<Tabs defaultValue="axis" className="min-w-0"><div className="flex justify-center"><TabsList><TabsTrigger value="axis">Axis</TabsTrigger></TabsList></div><TabsContent value="axis" className="min-w-0"><TensorAxisEditor key={providerAxisNodeId} tree={queryTree} nodeId={providerAxisNodeId} onApply={applyProviderAxis} onCancel={()=>setProviderAxisNodeId(null)}/></TabsContent></Tabs>}
        </DialogContent>
      </Dialog>
      <AlertDialog open={Boolean(prototypeRemoval)} onOpenChange={open=>{if(!open)setPrototypeRemoval(null);}}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Make binding compulsory?</AlertDialogTitle><AlertDialogDescription>This binding becomes an obligatory SPARQL population constraint. It no longer contributes to resemblance, and its feature weight will be removed.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={()=>{if(prototypeRemoval?.sourceXml===queryXml)changeReferenceTuple(prototypeRemoval.index,{prototypical:false});setPrototypeRemoval(null);}}>Make compulsory</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <AlertDialog open={Boolean(blockedReferenceDeletion)} onOpenChange={open=>{if(!open)setBlockedReferenceDeletion(null)}}>
        <AlertDialogContent><AlertDialogHeader>
          <AlertDialogTitle>Cannot delete a node that is in use</AlertDialogTitle>
          <AlertDialogDescription>Node {blockedReferenceDeletion?.nodeId} or its descendants are used by the following query references or Personal facets. Remove All removes these dependent facets, value links and feature weights, then the selected node or subtree. You can restore your query from History.</AlertDialogDescription>
        </AlertDialogHeader>
        <ul aria-label="Dependent query nodes" className="max-h-60 space-y-2 overflow-y-auto rounded-md border p-3 text-sm">{blockedReferenceDeletion?.dependents.map(ref=><li key={deletionReferenceId(ref)}>
          {ref.kind === "href" ? (
            <span className="flex min-w-0 items-start gap-2" title={`Facet ${ref.anchorId} → ${ref.targetId}`}>
              <ExternalLink className={`mt-0.5 size-4 shrink-0 ${queryTreeRelationshipIconColor(queryTreePathIndex.byId.get(ref.targetId))}`} aria-hidden="true"/>
              <span className="min-w-0 break-words">{blockedReferenceDeletion?.hrefLabels[ref.anchorId]}</span>
            </span>
          ) : ref.kind === "feature" ? <span className="break-all font-mono text-xs">{describeDeletionReference(ref)}</span> : <button type="button" className="break-all text-left font-mono text-xs text-primary underline underline-offset-2"
            onClick={() => {
              const parent = findQueryNode(queryTree.children, ref.sourceId);
              const value = parent?.children.find(child => child.name === "value" && child.id === ref.valueId);
              if (!parent || !value) return;
              setBlockedReferenceDeletion(null);
              openValueReferenceEditor(parent.id, value);
            }}>
            {describeDeletionReference(ref)}
          </button>}
        </li>)}</ul>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="default" onClick={() => {
            if (!blockedReferenceDeletion) return;
            try {
              deleteNode(blockedReferenceDeletion.nodeId, { removeDependents: true, expectedQueryXml: blockedReferenceDeletion.expectedQueryXml });
              setBlockedReferenceDeletion(null);
            } catch (error) {
              setBlockedReferenceDeletion(null);
              toast.add({title:"Cannot remove query dependencies",description:error instanceof Error?error.message:String(error),type:"error"});
            }
          }}>Remove All</AlertDialogAction>
        </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>;
  }

  const rootClassNodes = queryTree.children.filter((node) => node.name === "class");
  const rootStatusNodes = queryTree.children.filter((node) => node.name === "status");
  // Prefer the Text node, otherwise attach root classes to a root Value node.
  const rootClassCarrierId = queryTree.children.find((node) => node.name === "text")?.id
    ?? queryTree.children.find((node) => node.name === "value")?.id
    ?? queryTree.attributes.id ?? "query-everything";
  const classLabelsForQueryNode = (node: FctQueryNode): string[] => {
    const nested = node.children.filter((child) => child.name === "class").map((child) => child.attributes.iri).filter((iri): iri is string => Boolean(iri));
    const rootStack = node.id === rootClassCarrierId
      ? rootClassNodes.map((classNode) => classNode.attributes.iri).filter((iri): iri is string => Boolean(iri))
      : [];
    const scopedStatuses = node.children.filter((child) => child.name === "status")
      .map((child) => (child.text ?? "").trim() ? (child.text ?? "").split("#").pop() ?? "" : "Any state");
    const rootStatuses = node.id === rootClassCarrierId ? rootStatusNodes.map((child) => (child.text ?? "").trim() ? (child.text ?? "").split("#").pop() ?? "" : "Any state") : [];
    return [...Array.from(new Set([...nested, ...rootStack])).map((uri) => toLabel(uri, "Class")), ...scopedStatuses, ...rootStatuses].filter(Boolean);
  };

  // Cached once for the Query Tree. <a> labels and the left Personal facet
  // derive from the identical parent-indexed getPath resolver.
  // When an anchor's old focus is no longer active, keep its Query Tree label
  // readable by resolving the full chain from the query root.
  const queryTreePathIndex = indexFctPaths<FctQueryTree | FctQueryNode>(queryTree);
  function relationshipNodeTitle(node: FctQueryNode): string {
    const authoredLabel = node.attributes.label?.trim();
    if (authoredLabel) return authoredLabel;
    const iri = node.attributes.iri ?? node.attributes.property ?? node.attributes.role ?? "";
    return iri ? toLabel(iri, node.name === "property-of" ? "Role" : "Property") : "Property";
  }
  function transportedPathLabel(path: { id: string; iri: string; direction: "forward" | "reverse" }[]): string {
    return path.map(hop => {
      const relationship = findQueryNode(queryTree.children, hop.id);
      const title = relationship ? relationshipNodeTitle(relationship) : toLabel(hop.iri, hop.direction === "reverse" ? "Role" : "Property");
      return `${title}${hop.direction === "reverse" ? " of" : ""}`;
    }).join(" › ");
  }
  const pathLabel = (path: { id: string; iri: string; direction: "forward" | "reverse" }[]) =>
    transportedPathLabel(path);
  const getTransportedQueryTreePath = (anchorId: string, href: string) => {
    const anchor = queryTreePathIndex.byId.get(anchorId);
    const owner = anchor ? queryTreePathIndex.parents.get(anchor) : null;
    return owner ? getReferencePath(queryTreePathIndex, owner, href) : null;
  };
  const queryTreeRelationshipIconColor = (node: FctQueryTree | FctQueryNode | undefined) =>
    node?.children.some(child => child.name === "view")
      ? "text-emerald-600 dark:text-emerald-400"
      : node?.name === "property" || node?.name === "property-of"
        ? "text-red-600 dark:text-red-400" : "text-muted-foreground";
  const rootPreviewNodeId = queryTree.children.find((node) => node.name === "value" && node.attributes.datatype === "uri")?.id
    ?? queryTree.children.find((node) => node.name === "text")?.id
    ?? queryTree.attributes.id ?? "query-everything";
  const renderQueryNode = (
    node: FctQueryNode,
    depth = 0,
  ): ReactNode => {
    // A nested <view> is the focus marker for its parent, not a separate tree row.
    if (node.name === "axis" || node.name === "view" || node.uiKey === "query-view" || node.id === "query-view") return null;
    const transportedPath = node.name === "a" ? getTransportedQueryTreePath(node.id, node.attributes.href ?? "") : null;
    const transportedAnchorLabel = node.name === "a"
      ? pathLabel(transportedPath?.path ?? []) || "Transported facet"
      : null;
    const protectedNode = node.name === "text" || (node.uiKey === "query-text" || node.id === "query-text") || (node.uiKey === "query-view" || node.id === "query-view") || (node.uiKey === "query-everything" || node.id === "query-everything") || node.name === "query";
    const rootHasFocusView = queryTree.children.some((child) => child.name === "view");
    const isRoot = depth === 0;
    // A <view> belongs to its immediate parent. Color that parent's icon green
    // wherever it occurs in the tree; at the root, the standalone view focuses
    // the root search/value node instead.
    const hasAttachedFocusView = node.children.some((child) => child.name === "view");
    const isRootFocusCarrier = isRoot && rootHasFocusView && (node.name === "text" || (node.uiKey === "query-text" || node.id === "query-text") || (node.uiKey === "query-everything" || node.id === "query-everything") || node.name === "query" || node.name === "value");
    const isFocusCarrier = hasAttachedFocusView || isRootFocusCarrier;
    const inTransportedPreview = transportedPreviewIds.has(node.id) || (isRoot && transportedFocusAtRoot && isRootFocusCarrier && node.id === rootClassCarrierId);
    const isRootUriValue = isRoot && node.name === "value" && node.attributes.datatype === "uri";
    const SearchModeIcon = signalOptions.find((option) => option.mode === effectiveCommittedSignal)?.Icon ?? Signal;
    const transportedDirection = transportedPath?.path.at(-1)?.direction;
    const NodeIcon = (node.name === "text" || node.uiKey === "query-text" || node.id === "query-text")
      ? SearchModeIcon
      : (node.uiKey === "query-everything" || node.id === "query-everything" || node.name === "query")
        ? SearchModeIcon
        : (node.uiKey === "query-view" || node.id === "query-view")
        ? null
        : node.name === "a"
          ? ExternalLink
          : node.name === "property"
          ? BetweenHorizontalStart
          : node.name === "property-of"
            ? BetweenHorizontalEnd
            : node.name === "class"
              ? Shapes
              : node.name === "value"
                ? isRootUriValue ? GlobeCode : Tag
                : null;
    const nodeIconColor = node.name === "a"
      ? queryTreeRelationshipIconColor(queryTreePathIndex.byId.get(node.attributes.href ?? ""))
      : isFocusCarrier
        ? "text-emerald-600 dark:text-emerald-400"
        : (node.uiKey === "query-text" || node.id === "query-text") || (node.uiKey === "query-everything" || node.id === "query-everything")
          ? "text-black dark:text-white"
          : node.name === "property" || node.name === "property-of"
            ? queryTreeRelationshipIconColor(node)
            : node.name === "class"
              ? "text-blue-600 dark:text-blue-400"
              : "text-muted-foreground";
    // <value> children of a property, property-of, or class are shown inline on
    // their parent's row (= value) instead of as separate rows.
    const relationshipValues = boundValueNodes(node);
    const inlinesValues = (node.name === "property" || node.name === "property-of" || node.name === "class") && relationshipValues.length<=1;
    const inlineValues = inlinesValues ? boundValueNodes(node) : [];
    const topInlineValue = inlineValues[inlineValues.length - 1];
    const inlineClassNodes = node.children.filter((child) => child.name === "class");
    const rootClassesOnThisNode = node.id === rootClassCarrierId ? rootClassNodes : [];
    const rootStatusesOnThisNode = node.id === rootClassCarrierId ? rootStatusNodes : [];
    const inlineStatusNodes = node.children.filter((child) => child.name === "status");
    const topInlineClass = [...inlineClassNodes, ...rootClassesOnThisNode][inlineClassNodes.length + rootClassesOnThisNode.length - 1];
    const topInlineStatus = [...inlineStatusNodes, ...rootStatusesOnThisNode].at(-1);
    // The root row (Everything / search text / root URI value) is a stack too. Its
    // text or value is on top and comes off first, like a <value> on a property;
    // then the root classes pop one at a time. With none of them there is nothing
    // to remove, so the minus is not shown at all.
    const isRootCarrierRow = isRoot && node.id === rootClassCarrierId;
    const rootTextOrValue = isRootCarrierRow && (
      (node.name === "text" && Boolean(node.text?.trim() || search.trim())) ||
      (node.name === "value" && Boolean(node.text?.trim())));
    const showMinus = !isRootCarrierRow || rootTextOrValue || rootClassesOnThisNode.length > 0 || rootStatusesOnThisNode.length > 0;
    const lockedNode = protectedNode && !isRootCarrierRow;
    const visibleChildren = node.children.filter((child) =>
      child.name !== "axis" && child.name !== "view" && (child.uiKey !== "query-view" && child.id !== "query-view") && child.name !== "class" && child.name !== "status" && !(child.name === "value" && child.attributes.op === "regex" && child.attributes.enabled !== "true") && !(inlinesValues && child.name === "value" && (Boolean(child.text) || hasValueRange(child) || child.attributes.from || child.attributes.fromView)));
    const hasVisibleChildren = visibleChildren.length > 0;
    const isCollapsed = collapsedQueryNodeIds.has(node.id);
    const toggleCollapsed = () => setCollapsedQueryNodeIds((current) => {
      const next = new Set(current);
      if (next.has(node.id)) next.delete(node.id);
      else next.add(node.id);
      return next;
    });
    return (
      <li key={node.id} data-maestro-query-node={node.id} className="min-w-0">
        <div
          className={`flex min-w-0 items-start gap-2 rounded-md px-2 py-1.5 hover:bg-accent/60 ${providerAxisEditorEnabled&&providerHighlightedNodeId===node.id?"bg-emerald-100 dark:bg-emerald-950/60 ring-1 ring-inset ring-emerald-500":""} ${node.attributes.group === "true" ? GROUP_BY_FACET_HIGHLIGHT_CLASSES + " border" : ""} ${
            facetHoverPreview && ((facetHoverPreview.kind === "record" && node.id === rootPreviewNodeId) || (facetHoverPreview.kind === "facet" && node.id === facetHoverPreview.successorNodeId))
              ? "bg-purple-50/70 text-purple-800 ring-1 ring-inset ring-purple-500/80 dark:bg-purple-950/30 dark:text-purple-200"
              : ""
          }`}
          style={{ marginLeft: depth * 14 }}
        >
          <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
            {hasVisibleChildren ? (
              <Tooltip><TooltipTrigger render={<button
                type="button"
                onClick={toggleCollapsed}
                aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${queryNodeLabel(node)}`}
                className="rounded-sm text-muted-foreground hover:text-foreground"
              >
                {isCollapsed ? <ChevronRight className="size-4" aria-hidden="true" /> : <ChevronDown className="size-4" aria-hidden="true" />}
              </button>} /><TooltipContent>{`${isCollapsed ? "Expand" : "Collapse"} node`}</TooltipContent></Tooltip>
            ) : null}
          </span>
          <span className={`inline-flex shrink-0 items-center gap-1 ${nodeIconColor}`}>
            {isRootCarrierRow&&<PopulationSourceToggles toggles={rootPopulationToggles} attributes={queryTree.attributes} onToggle={togglePopulationSource} placement="query-tree"/>}
          {NodeIcon && (node.name === "property" || node.name === "property-of" ? (
            <Tooltip>
              <TooltipTrigger render={<span className="mt-0.5 inline-flex size-4 shrink-0 items-center justify-center" aria-label={node.name === "property-of" ? "Role" : "Property"}><NodeIcon className="size-4" aria-hidden="true" /></span>} />
              <TooltipContent>{node.name === "property-of" ? "Role" : "Property"}</TooltipContent>
            </Tooltip>
          ) : (
            (isRoot && node.name === "text") || (node.uiKey === "query-text" || node.id === "query-text") || (node.uiKey === "query-everything" || node.id === "query-everything" || node.name === "query")
              ? <span className="relative mt-0.5 flex size-4 shrink-0"><Signal className="absolute inset-0 size-4 text-muted-foreground/35" aria-hidden="true" /><NodeIcon className="absolute inset-0 size-4" aria-hidden="true" /></span>
              : <NodeIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          ))}
          <OrUidIcon uid={node.attributes.uid} bare inheritColor/>{inlineValues[0]?.attributes.uid && inlineValues[0].attributes.uid !== node.attributes.uid && <OrUidIcon uid={inlineValues[0].attributes.uid} bare inheritColor/>}
          {(node.children.some(child => child.name === "axis") || (isRootCarrierRow && queryTree.children.some(child => child.name === "axis"))) && <ChartRadar className="mt-0.5 size-4 shrink-0" aria-label="Configured Axis"/>}
          {(node.name === "property" || node.name === "property-of") && ["true","yes","1"].includes((node.attributes.isOptional ?? "").trim().toLowerCase()) && <SquareDashedMousePointer className="mt-0.5 size-4 shrink-0" aria-label="Optional relationship"/>}
          {(node.name === "property" || node.name === "property-of") && ["true","yes","1"].includes((node.attributes.exclude ?? "").trim().toLowerCase()) && <CircleSlash className="mt-0.5 size-4 shrink-0" aria-label="Excluded relationship"/>}
          </span>
          <span className="min-w-0 flex-1 break-words text-sm">
            {node.name === "property" || node.name === "property-of" ? (
              <Tooltip><TooltipTrigger render={<button
                type="button"
                className={`min-w-0 break-words rounded-sm px-1 text-left underline-offset-2 hover:underline cursor-pointer ${inTransportedPreview ? transportedToneClass[transportedPreviewTone(node.id) ?? "up"] : ""}`}
                onMouseEnter={() => hoveredTransportedAnchor(node.id)}
                onMouseLeave={() => setHoveredTransportedTargetId(current => current === node.id ? null : current)}
                data-maestro-anchor-preview={inTransportedPreview ? "true" : undefined}
                onClick={(event) => {
                  if (!toggleTransportedAnchorAt(node.id, event.shiftKey)) navigateToPropertyPath(node.id);
                }}
                title="Shift+click to toggle transported facet"
              >
                {queryNodeLabel(node)}{node.name === "property-of" ? " of" : ""}{classLabelsForQueryNode(node).length > 0 ? ` (${classLabelsForQueryNode(node).join(", ")})` : ""}
              </button>} /><TooltipContent>{`Navigate to ${node.name === "property-of" ? "reverse-role" : "property"} scope: ${node.attributes.iri ?? queryNodeLabel(node)} · Shift+click to toggle transported facet`}</TooltipContent></Tooltip>
            ) : (
              <Tooltip><TooltipTrigger render={isRoot && (node.name === "text" || node.name === "value" || node.name === "everything" || node.name === "query")
                ? <button type="button" onMouseEnter={() => hoveredTransportedAnchor(queryTree.attributes.id ?? "")}
                    onMouseLeave={() => setHoveredTransportedTargetId(current => current === queryTree.attributes.id ? null : current)}
                    onClick={(event) => {if (!toggleTransportedAnchorAt(queryTree.attributes.id ?? "",event.shiftKey)) handleRootBreadcrumbClick();}}
                    aria-label={`Go to root node: ${queryNodeLabel(node)}`}
                    className="min-w-0 cursor-pointer break-words text-left underline-offset-2 hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {node.name === "value" && <span className="mr-1 inline-flex align-middle">{renderValueOperator(node)}</span>}
                    {queryNodeLabel(node)}{classLabelsForQueryNode(node).length > 0 ? ` (${classLabelsForQueryNode(node).join(", ")})` : ""}
                  </button>
                : <span className="min-w-0 break-words">
                    {node.name === "value" && <span className="mr-1 inline-flex align-middle">{renderValueOperator(node)}</span>}
                    {transportedAnchorLabel ?? ((node.uiKey === "query-view" || node.id === "query-view") ? "Results view" : facetHoverPreview?.kind === "record" && node.id === rootPreviewNodeId ? facetHoverPreview.label : queryNodeLabel(node))}{classLabelsForQueryNode(node).length > 0 ? ` (${classLabelsForQueryNode(node).join(", ")})` : ""}
                  </span>} /><TooltipContent>{node.name === "a" ? `Transported ${transportedDirection === "reverse" ? "role" : "property"}: ${transportedAnchorLabel ?? node.attributes.href ?? node.id}` : isRoot ? "Go to this node"  : node.attributes.derive ? queryNodeLabel(node) : node.attributes.iri ?? node.name}</TooltipContent></Tooltip>
            )}
            {inlineValues.map((value, index) => (
              <span key={value.id} className="ml-1 inline-flex max-w-full items-baseline gap-1 align-baseline">
                {index > 0 && <span>,</span>}
                
                {index === 0 || value.attributes.op !== inlineValues[0]?.attributes.op ? renderValueOperator(value) : null}
                <Tooltip><TooltipTrigger render={<span
                  className="min-w-0 break-words"
                >
                  {boundValueLabel(value)}
                </span>} /><TooltipContent>{`${value.text ?? ""}${value.attributes.datatype ? ` (${value.attributes.datatype})` : ""}`}</TooltipContent></Tooltip>

              </span>
            ))}
          </span>
          {/* Canonical binding column: not part of the action tray or UID display. */}
          <button type="button" title={`Copy ${node.name === "query" || node.name === "property" || node.name === "property-of" ? `?${node.id}` : node.id}`}
            aria-label={`Copy Query Tree node ${node.id}`}
            className="mt-0.5 w-14 shrink-0 cursor-copy rounded px-1 text-right font-mono text-[10px] text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={()=>void navigator.clipboard?.writeText(node.name === "query" || node.name === "property" || node.name === "property-of" ? `?${node.id}` : node.id)}>
            {node.name === "query" || node.name === "property" || node.name === "property-of" ? `?${node.id}` : node.id}
          </button>
          <ButtonGroup className="ml-auto shrink-0 self-start" aria-label={`Query node controls for ${queryNodeLabel(node)}`}>
            {(node.name === "property" || node.name === "property-of") && (() => {
              const visible = !["no", "false", "0"].includes((node.attributes.isVisible ?? "true").trim().toLowerCase());
              return <Tooltip><TooltipTrigger render={<Button variant="outline" size="icon-sm" type="button"
                aria-label={`${visible ? "Hide" : "Show"} ${queryNodeLabel(node)} in views`}
                title={`${visible ? "Hide" : "Show"} ${queryNodeLabel(node)} in views`}
                onClick={() => setNodeAttribute(node.id, "isVisible", visible ? "false" : null)}
                className="group/visibility text-muted-foreground hover:text-foreground">
                {visible ? <><Eye className="size-4 group-hover/visibility:hidden"/><EyeClosed className="hidden size-4 group-hover/visibility:inline"/></> : <><EyeClosed className="size-4 group-hover/visibility:hidden"/><Eye className="hidden size-4 group-hover/visibility:inline"/></>}
              </Button>}/><TooltipContent>{`${visible ? "Hide" : "Show"} this relationship in Analyze and Filters; its query constraint remains active`}</TooltipContent></Tooltip>;
            })()}
            {(node.name === "property" || node.name === "property-of") && !node.children.some(child=>child.name==="value") && (
              <Tooltip><TooltipTrigger render={<Button variant="outline" size="icon-sm" type="button" onClick={()=>openValueReferenceEditor(node.id)}
                className="text-muted-foreground hover:text-foreground"
                aria-label={`Link a value to ${queryNodeLabel(node)}`}><Link className="size-4"/></Button>}/>
                <TooltipContent>Link a value from another query node</TooltipContent></Tooltip>)}
          {showMinus && (
          <Tooltip><TooltipTrigger render={<Button
            variant="outline" size="icon-sm" type="button"
            aria-label={
              lockedNode
                ? `${queryNodeLabel(node)} is required`
                : isRootCarrierRow
                  ? rootTextOrValue
                    ? node.name === "value" ? "Remove the root value" : "Clear the search text"
                    : topInlineStatus ? `Remove state ${(topInlineStatus.text ?? "").split("#").pop()} from the root`
                    : `Remove class ${toLabel(topInlineClass?.attributes.iri ?? "class")} from the root`
                  : topInlineValue
                    ? `Remove value ${boundValueLabel(topInlineValue)} from ${queryNodeLabel(node)}`
                    : topInlineStatus
                      ? `Remove state ${(topInlineStatus.text ?? "").split("#").pop()} from ${queryNodeLabel(node)}`
                    : topInlineClass
                      ? `Remove class ${toLabel(topInlineClass.attributes.iri ?? "class")} from ${queryNodeLabel(node)}`
                      : `Remove ${queryNodeLabel(node)} and its children`
            }
            disabled={lockedNode}
            onClick={() => {
              if (isRootCarrierRow) {
                if (rootTextOrValue) updateSearchText("");
                else if (topInlineStatus) guardedDeleteQueryNode(topInlineStatus.id);
                else if (topInlineClass) guardedDeleteQueryNode(topInlineClass.id);
                return;
              }
              guardedDeleteQueryNode(topInlineValue ? topInlineValue.id : topInlineStatus ? topInlineStatus.id : topInlineClass ? topInlineClass.id : node.id);
            }}
            className="text-base leading-none text-muted-foreground hover:border-destructive hover:bg-destructive/10 hover:text-destructive disabled:opacity-25"
          >
            −
          </Button>} /><TooltipContent>{lockedNode
                ? "Required query node"
                : isRootCarrierRow
                  ? rootTextOrValue
                    ? `${node.name === "value" ? "Remove the root value" : "Clear the search text"}${rootClassesOnThisNode.length > 0 ? "; click again to remove the last class" : ""}`
                    : topInlineStatus ? "Remove the last root state constraint" : "Remove the last root class constraint"
                  : topInlineValue
                    ? "Remove the bound value; click again to remove the node"
                    : topInlineStatus ? "Remove the last state constraint; click again to remove the node"
                    : topInlineClass
                      ? "Remove the last class constraint; click again to remove the node"
                      : "Remove this node and all descendants"}</TooltipContent></Tooltip>
          )}
            {providerAxisEditorEnabled&&isRootCarrierRow&&<Tooltip><TooltipTrigger render={<Button variant="outline" size="icon-sm" type="button" onClick={()=>setProviderAxisNodeId(queryTree.attributes.id)} aria-label="Edit root Axis"><Pencil className="size-4"/></Button>}/><TooltipContent>Edit Axis</TooltipContent></Tooltip>}
            {(node.name==="property"||node.name==="property-of")&&<Tooltip><TooltipTrigger render={<Button variant="outline" size="icon-sm" type="button" onClick={()=>openValueReferenceEditor(node.id,undefined,true)} aria-label={`Edit ${queryNodeLabel(node)}`}><Pencil className="size-4"/></Button>}/><TooltipContent>Edit property</TooltipContent></Tooltip>}
            {node.name==="value"&&!isRootCarrierRow&&<Tooltip><TooltipTrigger render={<Button variant="outline" size="icon-sm" type="button" onClick={()=>{const owner=findValueOwner(queryTree.children,node.id);if(owner)openValueReferenceEditor(owner.id,node);}} aria-label={`Edit value ${boundValueLabel(node)}`}><Pencil className="size-4"/></Button>}/><TooltipContent>Edit value</TooltipContent></Tooltip>}
          </ButtonGroup>
        </div>
        {hasVisibleChildren && !isCollapsed && (
          <ul
            className="border-l border-border/70"
            style={{ marginLeft: depth * 14 + 18 }}
          >
            {visibleChildren.map((child) => <Fragment key={child.id}>{renderQueryNode(child, depth + 1)}</Fragment>)}
          </ul>
        )}
      </li>
    );
  };

  // Shared widget renderer. The left-pane version stacks widgets vertically;
  // the full Personal View keeps the original responsive grid.
  

  /**
   * Attach non-enumerable UI-only result metadata to the live query node that
   * owns the active <view>. This never changes XML, query identity, or revision.
   */
  function defineUiResultSummary(
    target: { uiResultSummary?: FctUiResultSummary },
    summary: FctUiResultSummary | undefined,
  ) {
    Object.defineProperty(target, "uiResultSummary", {
      configurable: true,
      enumerable: false,
      writable: true,
      value: summary,
    });
  }

  function clearUiResultSummaries(nodes: FctQueryNode[]) {
    for (const node of nodes) {
      defineUiResultSummary(node, undefined);
      clearUiResultSummaries(node.children);
    }
  }

  clearUiResultSummaries(queryTree.children);
  defineUiResultSummary(queryTree, undefined);
  const firstResultForSummary = results[0];
  const resultSummary: FctUiResultSummary | undefined =
    firstResultForSummary || effectiveResultsTotalCount !== null
      ? {
          label: firstResultForSummary
            ? (firstResultForSummary.label?.trim() || firstResultForSummary.title?.trim() || toLabel(firstResultForSummary.uri))
            : effectiveResultsTotalCount !== null && effectiveResultsTotalCount > 0 ? "Example unavailable" : "—",
          count: effectiveResultsTotalCount,
        }
      : undefined;
  if (resultSummary) {
    if (queryTree.children.some((node) => node.name === "view")) {
      defineUiResultSummary(queryTree, resultSummary);
    } else {
      const attachToViewCarrier = (nodes: FctQueryNode[]): boolean => {
        for (const node of nodes) {
          if (node.children.some((child) => child.name === "view")) {
            defineUiResultSummary(node, resultSummary);
            return true;
          }
          if (attachToViewCarrier(node.children)) return true;
        }
        return false;
      };
      attachToViewCarrier(queryTree.children);
    }
  }

  // Root crumb text. In URI mode (signal-none) the readonly crumb shows the URI's label while the
  // search field keeps the URI itself. Possessive "’s" marks a node that has a successor crumb; the
  // root takes it only for the URI (signal-none) and Name (signal-low) signals.
  const rootSearchText = search.trim();
  const rootSummaryForLabel = breadcrumbPreviewSummaries["query-root"];
  if (textSearchMode === "uri" && rootSearchText && rootSummaryForLabel && !rootSummaryForLabel.zeroClasses
    && rootSummaryForLabel.uri === rootSearchText && rootSummaryForLabel.label && rootSummaryForLabel.label !== "—") {
    rootUriLabelCacheRef.current.set(rootSearchText, rootSummaryForLabel.label);
  }
  const rootUriLabel = textSearchMode === "uri" && rootSearchText
    ? (rootUriLabelCacheRef.current.get(rootSearchText) ?? toLabel(rootSearchText))
    : "";
  const rootPossessiveEligible = (textSearchMode === "uri" || textSearchMode === "name" || textSearchMode === "exact") && tutorialBreadcrumbPath.length > 0;
  const rootLabelPossessive = rootPossessiveEligible && rootSearchText ? "’s" : "";
  const rootBadgeLabelOk = Boolean(rootSummaryForLabel && !rootSummaryForLabel.zeroClasses && rootSummaryForLabel.label && rootSummaryForLabel.label !== "—");
  const rootBadgePossessive = rootPossessiveEligible && rootBadgeLabelOk ? "’s" : "";

  async function spongeCurrentUri(): Promise<void> {
    const uri = rootSearchText;
    const endpoint = fctEndpoints.find((entry) => entry.id === selectedEndpointId)?.url;
    if (!endpoint || !/^https?:\/\//i.test(uri)) {
      toast.add({ title: "Sponge URI", description: "Choose URIBurner and enter an HTTP(S) resource URI.", type: "error" });
      return;
    }
    setIsSpongingUri(true);
    try {
      const timeoutMs = readMaestroWidgetTimeouts().other * 1000;
      // Explicit opt-in dereferencing is a Virtuoso SPARQL operation, not a
      // separate browser-to-Maestro API. Keep it at the selected URIBurner
      // endpoint and use the registered SPARQL transport.
      const selectedUrl = new URL(endpoint);
      if (!["linkeddata.uriburner.com", "uriburner.com"].includes(selectedUrl.hostname.toLowerCase()))
        throw new Error("Sponge URI requires a registered URIBurner graph server.");
      const target = new URL(uri);
      if (!["http:", "https:"].includes(target.protocol) || target.username || target.password || /[<>"{}|^`\\\s]/.test(uri))
        throw new Error("A valid HTTP(S) resource URI without credentials is required.");
      const sparql = `DEFINE get:soft "soft"\nSELECT (?s AS ?c1) FROM <${uri}> WHERE { ?s ?p ?o } LIMIT 1`;
      const response = await attributedSparqlFetch("/proxy/api/sparql", {
        method: "POST", cache: "no-store",
        headers: {"x-maestro-debug-source":"urn:maestro:component:Root:Autocomplete","x-maestro-debug-component":"Root:Autocomplete", "Content-Type": "application/json", "x-maestro-query-timeout-ms": String(timeoutMs) },
        body: JSON.stringify({ addr: `$ALL$@${endpoint}`, resultsQuery: { sparql } }),
      });
      const payload = await response.json() as { error?: string; results?: {bindings?: unknown[]} };
      if (!response.ok) {
        const authRequired = response.status === 401 || response.status === 403;
        throw new Error(authRequired
          ? "URIBurner requires authorization for this operation. No credentials were sent."
          : payload.error || `URIBurner returned HTTP ${response.status}.`);
      }
      toast.add({ title: "URIBurner sponge requested", description: "Refreshing Maestro's URI query.", type: "success" });
      await refreshMaestroPage();
    } catch (error) {
      toast.add({ title: "URIBurner sponge failed", description: error instanceof Error ? error.message : String(error), type: "error" });
    } finally { setIsSpongingUri(false); }
  }

  // Content of the root's one persistent InputGroup, NEVER a second nested group.
  const searchInputGroup = (
                  <>
                    {textSearchMode === "uri" ? (
                      <>
                      <InputGroupAddon align="inline-start" className="h-full shrink-0 py-0">
                        <RootAutocompleteQueryTrigger gateStatus={rootUriGateStatus} onOpen={() => {
                          const addr = queryTree.attributes.addr ?? "";
                          setRootAutocompleteInspection({
                            query: createRootUriAutocompleteQuery(search.trim(), addr,
                              readUriAutocompleteSettings(), selectedNamePropertyUris),
                            input: search, addr,
                          });
                          setRootAutocompleteInspectorOpen(true);
                          rootBreadcrumb.send({ type: "SET_EDITOR", open: true });
                        }} />
                      </InputGroupAddon>
                      </>
                    ) : (
                      <InputGroupAddon align="inline-start" className="h-full px-0">
                      <DropdownMenu
                        open={namePropertyMenuOpen}
                        onOpenChange={(open) => {
                          setNamePropertyMenuOpen(open);
                          // Property selector lifecycle does not close the root editor.
                        }}
                      >
                        <DropdownMenuTrigger asChild><button type="button" onMouseEnter={() => setNamePropertyMenuOpen(true)} aria-label={`Choose name/label property; currently ${selectedNamePropertyLabel}`} title={`Choose name/label property — currently ${selectedNamePropertyLabel}`} className="flex h-full shrink-0 items-center justify-center px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"><SearchCode className="size-4" aria-hidden="true" /></button></DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="max-h-80 min-w-56 overflow-y-auto">
                          <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">Resource names</div>
                          {([ { key: "class", label: "Category name", description: "Search classes (rdfs:Class / owl:Class)" },
                            { key: "property", label: "Property name", description: "Search RDF and OWL properties" } ] as const).map((kind) => (
                            <DropdownMenuCheckboxItem key={kind.key}
                              checked={selectedSearchResourceTypes.includes(kind.key)}
                              onSelect={(event) => event.preventDefault()}
                              onCheckedChange={(checked) => {
                                const next = checked
                                  ? [...new Set([...selectedSearchResourceTypes, kind.key])]
                                  : selectedSearchResourceTypes.filter((value) => value !== kind.key);
                                setTextSearchMode(textSearchMode === "exact" ? "exact" : "name", selectedNamePropertyUris, next);
                              }}>
                              <span className="flex flex-col"><span>{kind.label}</span><span className="text-xs text-muted-foreground">{kind.description}</span></span>
                            </DropdownMenuCheckboxItem>
                          ))}
                          <div className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">Matching label predicates</div>
                          {labelPredicates.filter(property => property.isLabel).map((property) => {
                            const checked = selectedNamePropertyUris.includes(property.uri);
                            return (
                              <DropdownMenuCheckboxItem
                                key={property.uri}
                                checked={checked}
                                onSelect={(event) => event.preventDefault()}
                                onCheckedChange={(nextChecked) => {
                                  const nextProperties = nextChecked
                                    ? [...selectedNamePropertyUris, property.uri]
                                    : selectedNamePropertyUris.filter((uri) => uri !== property.uri);
                                  // Keep at least one predicate selected so Name mode never silently
                                  // becomes an unrestricted all-properties search.
                                  if (nextProperties.length) setTextSearchMode(textSearchMode === "exact" ? "exact" : "name", nextProperties);
                                }}
                              >
                                <span className="flex min-w-0 flex-1 flex-col"><span>{property.label}</span><span className="text-xs text-muted-foreground">{property.description}</span></span>
                              </DropdownMenuCheckboxItem>
                            );
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      </InputGroupAddon>
                    )}
                    {textSearchMode === "uri" ? <RootUriAutocomplete value={search} addr={queryTree.attributes.addr ?? ""}
                      propertyUris={selectedNamePropertyUris} suspended={rootAutocompleteInspectorOpen}
                      hasSuperscript={classBreadcrumbLabels(null).length > 0} gateState={rootUriGateStatus} onDraft={updateSearchText} onCommit={commitRootUri}
                      onRequestClose={() => setRootSearchExpanded(false)}/> : <InputGroupInput
                      autoFocus value={search} onChange={(event) => updateSearchText(event.target.value)}
                      placeholder="Enter keywords" aria-label="Search results" className={`h-full min-w-0 flex-1 ${classBreadcrumbLabels(null).length > 0 ? "pt-2" : ""}`} />}
                  </>
  );

  // Analyze Table projects the immediate successors of the live focus, not
  // the focus's siblings. The first column is always the current focus's
  // result set; each direct relationship child becomes another column.
  const tableSlot = activePropertyPath[activePropertyPath.length - 1];
  // Keep Analyze's path identical to Browse, including retained muted ghost suffixes.
  const analyzeBreadcrumbTrail = tutorialBreadcrumbPath;
  const tableFocusNode = tableSlot ? findQueryNode(queryTree.children, tableSlot.id) : queryTree;
  // First-class columns: direct relationships plus scope-qualified <a>
  // references. Each alias keeps its exact node ID and full forward/reverse
  // path. The remote terminal predicate is not mistaken for a local sibling.
  const analyzeTableHeaderNodes = [
    ...(tableFocusNode?.children ?? [])
      .filter((node) => (node.name === "property" || node.name === "property-of") && Boolean(node.attributes.iri))
      .map((node) => ({ id: node.id, uri: node.attributes.iri || "", name: node.name,
        label: node.attributes.derive && node.attributes.label?.trim()
          ? node.attributes.label.trim()
          : node.attributes.label || toLabel(node.attributes.iri || "", node.name === "property-of" ? "Role" : "Property"),
        hops: undefined as undefined | Array<{ iri: string; direction: "forward" | "reverse"; ref?: string }> })),
    ...activeTransportedFacets(queryTree).map(alias => ({
      id: alias.id, uri: alias.target.attributes.iri || "", name: "a",
      label: transportedPathLabel(alias.path),
      hops: alias.path.map(hop => ({ iri: hop.iri, direction: hop.direction, ref: hop.ref })),
    })),
  ];
  const analyzeTableHeadersKey = [tableSlot?.id ?? "query-root", ...analyzeTableHeaderNodes.map((node) => `${node.id}:${node.name}:${node.uri}:${node.label}:${JSON.stringify(node.hops)}`)].join("\u0000");
  // Compare Table retains its facet picker and independent value projection.
  // The regular Table only asks for the relationships represented by its headers.
  // Compare can select only relationships explicitly present at this focus
  // in the live <query>, not all discoverable Properties/Roles facets.
  const availableCompareFacets = Array.from(new Map(analyzeTableHeaderNodes.map(node => {
    const key = node.name === "a" ? `alias:${node.id}` : `${node.name === "property-of" ? "reverse" : "forward"}|${node.uri}`;
    return [key, { key, label: node.label }];
  })).values());
  const analyzeFacets = availableCompareFacets;
  const analysisFacetKey = analyzeFacets.map((item) => item.key).join("\u0000");
  const analysisResources = visibleResultsPage.filter((item) => item.termType !== "bnode").map((item) => ({
    value: item.uri, type: item.termType === "literal" ? "literal" as const : "uri" as const,
    ...(item.datatype && item.datatype !== "string" && item.termType !== "uri" ? { datatype: item.datatype } : {}),
    ...(item.lang ? { lang: item.lang } : {}),
  }));
  const analysisResourceKey = JSON.stringify(analysisResources);
  const analysisRequestKey = JSON.stringify([queryGraphServer, queryXml, analysisFacetKey, analysisResourceKey, queryRefreshRevision]);
  // The projection is a keyed, read-only operation owned by the same XState
  // factory as provider discovery. A render/readiness observation cannot rearm
  // a completed same-key job. Only an explicit retry or new scope can do so.
  const [analysisProjectionController] = useState(() => createMaestroViewDiscoveryController<{requestKey:string;byUri:Map<string,ScopeValue[]>}>("maestro-analysis-projection"));
  const analysisProjectionSnapshot = useSyncExternalStore(analysisProjectionController.subscribe, analysisProjectionController.getSnapshot, analysisProjectionController.getSnapshot);
  const analysisProjectionRetry = useMaestroComponentRetry("analyze-values");
  const projectionOperationKey = JSON.stringify([viewActorSnapshot.context.generation,analysisRequestKey, analysisProjectionRetry]);
  const analysisValuesState = analysisProjectionSnapshot.context.key === projectionOperationKey && analysisProjectionSnapshot.matches("ready") ? analysisProjectionSnapshot.context.items[0] ?? null : null;
  const analysisValuesError = analysisProjectionSnapshot.context.key === projectionOperationKey ? analysisProjectionSnapshot.context.error : "";
  const analysisProjectionPhase = analysisProjectionSnapshot.context.key === projectionOperationKey ? String(analysisProjectionSnapshot.value) : "waiting";
  const readyAnalysisValues = analysisValuesState?.requestKey === analysisRequestKey ? analysisValuesState.byUri : null;
  useEffect(() => { analysisProjectionController.start(); return () => analysisProjectionController.stop(); }, [analysisProjectionController]);
  const effectiveCompareFacet = availableCompareFacets.some((facet) => facet.key === compareFacet)
    ? compareFacet : availableCompareFacets[0]?.key ?? "";
  const analysisPageKey = JSON.stringify(visibleResultsPage.map((item) => [item.uri, item.title, item.scopeValues]));
  // Column edits do not change the identity of the page's result rows. Keep the
  // XSLT-created table mounted and reconcile its children by their query node IDs.
  const analysisBaseKey = JSON.stringify([queryGraphServer, selectedAnalysisUri, tableSlot?.id ?? "query-root",
    resultsUiPage, resultsPageSize, visibleResultsPage.map((item) => [item.uri, item.title, item.termType]),
    selectedAnalysisUri.includes("compare-table") ? effectiveCompareFacet : "", queryRefreshRevision, analysisProjectionRetry]);
  const analysisSelectionPageKey = JSON.stringify([queryXml, resultsUiPage, resultsPageSize, visibleResultsPage.map((item) => [item.uri, item.termType, item.datatype, item.lang])]);
  const analysisSelectedKeys = analysisSelection.pageKey === analysisSelectionPageKey ? analysisSelection.keys : [];
  const analysisRowKeys = visibleResultsPage.map((item, index) => `${index}:${item.uri}:${item.termType ?? "uri"}`);
  const analysisAllSelected = analysisRowKeys.length > 0 && analysisRowKeys.every((key) => analysisSelectedKeys.includes(key));
  // Discover View policies for class bindings at the active FCT focus.
  // No built-in class names or endpoint-registry membership are assumed.
  const viewScopeNodes = [queryTree, ...activePropertyPath.map((crumb) => findQueryNode(queryTree.children, crumb.id)).filter((node): node is FctQueryNode => Boolean(node))];
  // Actual FCT Categories are evidence of the population's rdf:type values.
  // Query syntax alone cannot identify Graph Servers (schema:EntryPoint) when
  // the population was reached through a property/text query without <class>.
  const explicitViewClasses=viewScopeNodes.slice(-1).flatMap(node => node.children
      .filter(child => child.name === "class" && !["yes","true","1"].includes((child.attributes.exclude??"").trim().toLowerCase()))
      .map(child => child.attributes.iri ?? "")
      .filter(Boolean));
  const viewScopeClasses = Array.from(new Set([
    ...explicitViewClasses,
    ...(classFacetsResultKey === categoryFacetScopeKey
      ? classFacets.filter(item => Number(item.count) > 0).map(item => item.uri) : []),
  ]));
  const viewClassKey = JSON.stringify(viewScopeClasses.sort());
  const [policyApprovalRevision, setPolicyApprovalRevision] = useState(0);
  // Analyze providers operate on the current focus resources. An ancestor
  // Bookmark class does not make a tag/text property view a Bookmark analysis.
  const analyzeFocusClasses = (() => {
    const find = (nodes: FctQueryNode[]): FctQueryNode[] | null => {
      if (nodes.some(node => (node.uiKey === "query-view" || node.id === "query-view"))) return nodes;
      for (const node of nodes) { const found = find(node.children); if (found) return found; }
      return null;
    };
    return [...new Set((find(queryTree.children) ?? []).filter(node => node.name === "class" && !["yes","true","1"].includes((node.attributes.exclude??"").trim().toLowerCase()))
      .map(node => node.attributes.iri ?? "").filter(Boolean))];
  })();
  const analyzeClassKey = JSON.stringify([...new Set(analyzeFocusClasses)].sort());
  type DiscoveredView = import("@/lib/personal-sparql-reads").DiscoveredViewProvider;


  
  
  
  // The authoritative current History item and its exact FCT query form the
  // XState context. Context-dependent providers require verified validation.
  const [queryContextController] = useState(createMaestroQueryContextController);
  const queryContextSnapshot = useSyncExternalStore(queryContextController.subscribe, queryContextController.getSnapshot, queryContextController.getSnapshot);
  // History identity is an atomic persisted (query XML, visit IRI) pair.
  // The UI's historyBookmarkId may still reference the preceding visit while
  // a new query is being persisted; it is never a validation substitute.
  const currentHistoryQueryId = historyVisitQueryRef.current === queryXml
    ? historyVisitIdRef.current : "";
  // Query-context conformance is Analyze/Inspector diagnostics, not Perspective discovery.
  // Perspective providers have their own contextual candidate-discovery path.
  const queryContextActive = workspaceTab === "analyze" || (workspaceTab === "view" && centralTab === "view-query");
  const queryContextKey = queryContextActive && personalStoreReady && personalPoliciesReady && currentHistoryQueryId
    ? JSON.stringify([currentHistoryQueryId,queryXml,accessSessionKey,policyApprovalRevision,queryRefreshRevision]) : "";
  const queryContext = selectQueryContext(queryContextSnapshot,queryContextKey);
  useEffect(()=>{queryContextController.start();return()=>queryContextController.stop();},[queryContextController]);
  useEffect(()=>{
    if (operations.controller.getSnapshot().query.globallyCancelled) {queryContextController.clear();return;}
    if (!queryContextKey || !currentHistoryQueryId){queryContextController.clear();return;}
    queryContextController.validate(queryContextKey,currentHistoryQueryId,queryXml,policyApprovalRevision);
  },[queryContextController,queryContextKey,currentHistoryQueryId,queryXml,operations.snapshot.query.globallyCancelled]);
  const queryContextReady = queryContext.ready;
  const queryMatchedProvidersKey = [...queryContext.matchedProviders].sort().join("\u0000");
  // Inspector-only evidence, never used for actual discovery. Browse does not
  // invoke contextual SHACL validation. Retain only the last validated evidence
  // for this exact History visit, query, account and approval revision.
  const ribbonInspectorScope = JSON.stringify([currentHistoryQueryId, queryXml, accessSessionKey, policyApprovalRevision]);
  const ribbonInspectorEvidenceRef = useRef<{ scope: string; providers: string[] } | null>(null);
  useEffect(() => {
    if (!personalStoreReady || !personalPoliciesReady) ribbonInspectorEvidenceRef.current = null;
    else if (queryContext.ready) ribbonInspectorEvidenceRef.current = { scope: ribbonInspectorScope, providers: queryContext.matchedProviders };
    else if (queryContext.phase === "blocked" || queryContext.phase === "failed" || queryContext.phase === "timedOut") ribbonInspectorEvidenceRef.current = null;
  }, [personalStoreReady, personalPoliciesReady, queryContext.ready, queryContext.phase, queryMatchedProvidersKey, ribbonInspectorScope]);
  const ribbonInspectorProviders = queryContext.ready ? queryContext.matchedProviders :
    personalStoreReady && personalPoliciesReady && ribbonInspectorEvidenceRef.current?.scope === ribbonInspectorScope
      ? ribbonInspectorEvidenceRef.current.providers : null;

  // The invoked View actor owns the bounded discovery and abort signal.
  // Its result is scoped to the class identity and authenticated personal store.
  const perspectiveActive = workspaceTab === "view" && viewPanel !== "providers" && !viewProvider;
  // Wait for authoritative class evidence and contextual validation instead of
  // executing an empty-class discovery and then cancelling/repeating it.
  const categoryEvidenceReady = classFacetsResultKey === categoryFacetScopeKey;
  const perspectiveScope = JSON.stringify([queryXml, queryRefreshRevision, accessSessionKey, policyApprovalRevision, currentHistoryQueryId, ribbonDiscoveryLimits.perspectives]);
  const viewDiscoveryScope = JSON.stringify([perspectiveScope, viewClassKey, categoryFacetScopeKey]);
  // The ribbon and foreground admission project the same confirmed XState
  // collection. Bootstrap registry hints are not contextual eligibility.
  const discoveredViews: DiscoveredView[] = [...selectEligiblePerspectives(viewActorSnapshot,perspectiveScope)];
  const ribbonViews = discoveredViews;
  // A Browse authoring offer is not a Perspective execution grant. Preserve
  // the existing passive, approved unconditional bootstrap hint for the
  // fullscreen Record Explorer without inserting it into the View ribbon.
  const bootstrapPerspectiveSnapshot=useSyncExternalStore(subscribeBootstrapButtons,currentBootstrapPerspectiveSnapshot,emptyBootstrapPerspectiveSnapshot);
  // Root node controls are passive approved metadata, never a provider execution lease.
  const populationOffers = personalStoreReady && personalPoliciesReady
    ? selectBootstrapPerspectives(bootstrapPerspectiveSnapshot,authSession) : [];
  const rootPopulationToggles = populationSourceToggles(populationOffers);
  const populationOffersRef=useRef<readonly PopulationSourceOffer[]>([]);
  populationOffersRef.current=populationOffers;
  const [populationSourceController]=useState(()=>createPopulationSourceController({
    offers:()=>populationOffersRef.current,
    attributes:()=>workbenchQueryTreeApi.getTree().attributes,
    commit:(attribute,value)=>{workbenchQueryTreeApi.setQueryAttribute(undefined,attribute,value);},
  }));
  useEffect(()=>{populationSourceController.start();return()=>populationSourceController.stop();},[populationSourceController]);
  const togglePopulationSource=(provider:string,source:string)=>populationSourceController.send({type:"TOGGLE_SOURCE",provider,source});
  const recordPerspectiveOffers = perspectiveActive ? discoveredViews : personalStoreReady && personalPoliciesReady
    ? selectBootstrapPerspectives(bootstrapPerspectiveSnapshot,authSession).filter(view=>personalPerspectiveMatchesQuery(view.uri,queryTree)) : [];

  const viewDiscoveryMatches = perspectiveActive && viewDiscoverySnapshot.context.key === viewDiscoveryScope;
  const perspectiveHistoryError = !currentHistoryQueryId && historyVisitFailure?.queryXml === queryXml && historyVisitFailure.sessionKey === accessSessionKey ? `History visit: ${historyVisitFailure.message}` : "";
  const perspectivePrerequisiteError = personalPoliciesSeedError || perspectiveHistoryError ||
    (operations.execution.queryPhase === "failed" ? searchError || "Results query failed." : "") ||
    (categoryEvidenceReady && classFacetError ? `Categories: ${classFacetError}` : "");
  const perspectivePrerequisiteWaiting = !personalStoreReady ? "Waiting for Personal Graph" : !personalPoliciesReady ? "Waiting for personal policies" :
    !categoryEvidenceReady ? "Waiting for Categories" : !currentHistoryQueryId ? (rootSearchExpanded ? "Close root search to commit History visit" : "Waiting for current History visit") : "";
  const discoverySettled = viewDiscoveryMatches && ["ready", "failed", "cancelled", "timedOut", "partial"].includes(String(viewDiscoverySnapshot.value));
  useEffect(() => {
    if (urlStateInitialized && perspectiveActive && discoverySettled && personalPerspectiveFromUri(selectedViewUri) && !personalPerspectiveMatchesQuery(selectedViewUri, queryTree)) setSelectedViewUri("");
  }, [urlStateInitialized, perspectiveActive, discoverySettled, selectedViewUri, queryXml, setSelectedViewUri]);
  useEffect(() => {
    if (operations.controller.getSnapshot().query.globallyCancelled) { viewDiscoveryController.cancel(); return; }
    if (!perspectiveActive || !authSession) { viewDiscoveryController.inactive(); return; }
    if (perspectivePrerequisiteError) { viewDiscoveryController.block(viewDiscoveryScope,perspectivePrerequisiteError); return; }
    if (perspectivePrerequisiteWaiting) { viewDiscoveryController.wait(viewDiscoveryScope,perspectivePrerequisiteWaiting); return; }
    const classes = JSON.parse(viewClassKey) as string[];
    viewDiscoveryController.discover(viewDiscoveryScope, async (signal, operationClockId) => { const contextual=await discoverCurrentHistoryQueryProviders(currentHistoryQueryId,queryXml,signal,operationClockId,policyApprovalRevision); signal.throwIfAborted(); return discoverViews(classes,signal,contextual.queryProviders,queryXml,ribbonDiscoveryLimits.perspectives,stage=>viewDiscoveryController.stage(viewDiscoveryScope,stage,signal),operationClockId); });
    // The actor owns invocation cancellation on a new key or explicit exit.
  }, [viewDiscoveryController, viewDiscoveryScope, viewClassKey, perspectiveActive, authSession, perspectivePrerequisiteWaiting, perspectivePrerequisiteError, queryXml, policyApprovalRevision,ribbonDiscoveryLimits.perspectives,operations.snapshot.query.globallyCancelled]);
  const viewDiscoveryLoading = !operations.snapshot.query.globallyCancelled && perspectiveActive && personalStoreReady && !perspectivePrerequisiteError &&
    (!viewDiscoveryMatches || viewDiscoverySnapshot.value === "loading" || viewDiscoverySnapshot.value === "waiting");
  const viewDiscoveryWaiting = viewDiscoveryLoading && viewDiscoveryMatches && viewDiscoverySnapshot.value === "waiting" ? viewDiscoverySnapshot.context.waiting : "";
  const viewDiscoveryStage = viewDiscoveryLoading && viewDiscoveryMatches && viewDiscoverySnapshot.value === "loading" ? viewDiscoverySnapshot.context.stage : "";
  const viewDiscoveryError = !perspectiveActive ? "" : perspectivePrerequisiteError ||
    (viewDiscoveryMatches && ["failed", "timedOut", "partial"].includes(String(viewDiscoverySnapshot.value)) ? viewDiscoverySnapshot.context.error : "");
  const perspectivePageReady = !isSearching && operations.execution.queryPhase === "ready" &&
    committedResultsOperation === operationQueryKey && resultsLoadedQueryIdentityRef.current === activeQueryIdentityRef.current;
  const providerCatalogKey = viewProvider && workspaceTab === "view" && viewPanel === "providers"
    ? JSON.stringify([viewActorSnapshot.context.generation,viewProvider, queryXml, queryRefreshRevision, operationQueryKey, visibleResultsPage.map(item => [item.uri,item.termType,item.title]), policyApprovalRevision, verifiedQueryBookmarked, accessSessionKey])
    : "";
  const providerCatalog = selectProviderCatalog(providerCatalogSnapshot, providerCatalogKey);
  const viewProviderHtml = providerCatalog.html;
  const viewProviderLoading = !operations.snapshot.query.globallyCancelled && providerCatalog.loading;
  const viewProviderError = providerCatalog.error;
  const viewProviderCount = providerCatalog.count;
  // Provider browsing is read-only. Membership remains the current FCT Results
  // population; the machine owns the exact async job, timeout and cancellation.
  const providerPageUrisKey = visibleResultsPage.filter(item => !item.termType || item.termType === "uri").map(item => item.uri).join("\u0000");
  useEffect(() => {
    if (operations.controller.getSnapshot().query.globallyCancelled) return;
    const key = providerCatalogKey && viewProvider ? providerCatalogKey : "";
    const providerKind = viewProvider;
    const uris = [...new Set(providerPageUrisKey.split("\u0000").filter(Boolean))];
    const ready = Boolean(key && foregroundCapabilities.catalog && !isSearching &&
      operations.execution.queryPhase === "ready");
    const error = !foregroundCapabilities.catalog && operations.execution.queryPhase === "failed"
      ? searchError || "Results query failed." : "";
    // React reports committed prerequisites and the executor. The actor owns
    // the decision to start, deduplicate, retain or reject this execution.
    providerCatalogController.observe(key, ready, intent => queryViewController.execute(foregroundOwner, async signal => {
      const decorated = await providerItemsFromFct(String(queryXml), uris, providerKind!, verifiedQueryBookmarked, signal);
      signal.throwIfAborted();
      const html = await renderDiscoveredViewXslt(PROVIDER_CATALOG_XSLT[providerKind!], decorated, {signal});
      signal.throwIfAborted();
      return { html, count: decorated.length };
    }, intent, viewActorSnapshot.context.generation), {
      error, cancelled: operations.execution.queryPhase === "cancelled",
    });
  }, [providerCatalogController, providerCatalogKey, providerPageUrisKey, isSearching, viewProvider, queryXml,
    verifiedQueryBookmarked, operations.execution.queryPhase, searchError, perspectivePageReady, foregroundCapabilities.catalog, viewActorSnapshot.context.generation]);
  const selectedView = foregroundCapabilities.provider ?? discoveredViews.find(view=>view.uri===selectedViewUri);
  const providerAxisEditorEnabled = foregroundCapabilities.axis;
  const viewPageKey = JSON.stringify(visibleResultsPage.map((item) => [item.uri, item.title]));
  // The View XSLT projection depends on endpoint *values*, not transient
  // object identities. A health observer or provider discovery may hand React
  // fresh maps containing identical data; those must never restart rendering.
  // Kanban grouping is a *temporary presentation choice*. Never mutate the
  // authoritative FCT group carrier, History, bookmarks or personal graph.
  const [kanbanGroupChoice, setKanbanGroupChoice] = useState("auto");
  const [kanbanMoves, setKanbanMoves] = useState<Record<string, { from: string; to: string }>>({});
  const [kanbanColumnOrder, setKanbanColumnOrder] = useState<Record<string, string[]>>({});
  useEffect(() => { setKanbanGroupChoice("auto"); setKanbanMoves({}); setKanbanColumnOrder({}); }, [queryXml]);
  useEffect(() => { setKanbanMoves({}); setKanbanColumnOrder({}); }, [kanbanGroupChoice]);
  const kanbanGroupingOptions = [
    { key: "none", label: "Ungrouped" },
    ...(verifiedQueryBookmarked ? [{ key: "status", label: "Status" }] : []),
    ...groupByOptions.filter(option => option.key !== "").map(option => ({
      key: option.key,
      label: option.direction === "forward" && option.uri === RDF_TYPE_URI ? "Categories"
        : option.label,
    })),
  ];
  const kanbanGroupKey = kanbanGroupChoice === "auto"
    ? verifiedQueryBookmarked ? "status" : "none"
    : kanbanGroupingOptions.some(option => option.key === kanbanGroupChoice) ? kanbanGroupChoice : "none";
  const kanbanMoveCard = (uri: string, from: string, to: string, beforeUri = "") => {
    if (!visibleResultsPage.some(item => item.uri === uri)) return;
    if (from !== to) setKanbanMoves(current => ({ ...current, [uri]: { from, to } }));
    setKanbanColumnOrder(current => {
      const origin = current[from] ?? visibleResultsPage.map(item => item.uri);
      const destination = current[to] ?? visibleResultsPage.map(item => item.uri);
      const ordered = destination.filter(item => item !== uri);
      const index = beforeUri && beforeUri !== uri ? ordered.indexOf(beforeUri) : -1;
      ordered.splice(index < 0 ? ordered.length : index, 0, uri);
      return { ...current, [from]: origin.filter(item => item !== uri), [to]: ordered };
    });
  };
  const kanbanMovesKey = JSON.stringify([kanbanMoves, kanbanColumnOrder]);
  const graphServerPerspective = selectedView?.uri === "gttp://ggg.maestro.ecosys/shacl/provider/entrypoint";
  const dcatGraphServerPopulation = viewScopeClasses.some(cls => cls === "http://www.w3.org/ns/dcat#DataService" || cls === "http://www.w3.org/ns/dcat#Distribution" || cls === "http://www.w3.org/ns/sparql-service-description#Service") || Boolean(selectedView?.endpointDiscoveryQueries?.length);
  const retryGraphCardSummary = useMaestroComponentRetry("GraphServerSummary");
  const viewRenderInputKey = JSON.stringify([
    viewActorSnapshot.context.generation,
    graphServerPerspective ? [dcatGraphServerPopulation, selectedView?.acceptedClasses, selectedEndpointId, retryGraphCardSummary] : null,
    selectedView?.uri, selectedView?.template, selectedView?.stylesheet, selectedView?.furniture, selectedView?.execution, accessSessionKey, foregroundOwner.ribbon, viewProvider,
    viewPageKey, queryGraphServer, resultsUiPage, effectivePageSize, operationQueryKey,
    // The projection is keyed by population and selected implementation, not
    // health/rank/software callbacks. Live graph health is a local decoration.
    selectedView?.uri === "gttp://ggg.maestro.ecosys/shacl/provider/entrypoint" ? fctEndpoints.map(e => [e.id,e.url,e.label,e.group]) : null,
    selectedView?.uri === "gttp://ggg.maestro.ui/provider/kanban" ? [kanbanGroupKey,kanbanMovesKey,verifiedQueryBookmarked] : null, queryXml, queryRefreshRevision, policyApprovalRevision,
    visibleResultsPage.map(item => [item.uri,item.termType]),
  ]);
  const genericPerspectiveActive = foregroundCapabilities.perspective && Boolean(selectedView && !selectedView.furniture &&
    !personalPerspectiveFromUri(selectedView.uri) && !usesPerspectiveProviderHost(selectedView));
  const viewRenderResult = selectProviderCatalog(viewRenderSnapshot, genericPerspectiveActive ? viewRenderInputKey : "");
  const viewHtml = viewRenderResult.html;
  const viewRenderError = viewRenderResult.error || (genericPerspectiveActive && operations.execution.queryPhase === "failed" ? searchError || "Results query failed." : "");
  const viewRenderPhase = viewRenderResult.phase;
  const viewSoftwareIds = Array.from(new Set(viewRenderResult.graphRows.filter(row=>row.applicability==="applicable").map(row=>row.endpointId).filter(Boolean)));
  const viewSoftwareKey = JSON.stringify(viewSoftwareIds);
  const viewSoftwareDataKey = JSON.stringify(viewSoftwareIds.flatMap(id=>{
    const software=fctEndpoints.find(item=>item.id===id)?.metadata?.software;
    return software?[{id,product:software.product||"Unknown",version:software.version||""}]:[];
  }));
  useEffect(() => {
    const entries = JSON.parse(viewSoftwareDataKey) as Array<{id:string;product:string;version:string}>;
    setViewServerSoftware(current => {
      let next: typeof current | null = null;
      for (const entry of entries) {
        const existing = current[entry.id];
        if (existing?.product === entry.product && existing.version === entry.version) continue;
        next ??= { ...current };
        next[entry.id] = {product:entry.product,version:entry.version};
      }
      return next ?? current;
    });
  }, [viewSoftwareDataKey, setViewServerSoftware]);

  useEffect(() => {
    if (!foregroundCapabilities.perspective) return;
    const controller = new AbortController();
    void queryViewController.execute(foregroundOwner, async signal => {
    await Promise.all((JSON.parse(viewSoftwareKey) as string[]).map(async id => {
      if (Object.prototype.hasOwnProperty.call(viewServerDescriptions, id)) return;
        try {
          const endpoint = fctEndpoints.find((item) => item.id === id);
          if (!endpoint) return;
          const description = await graphServerDescription(endpoint.url, signal);
          const data = { description };
          if (!signal.aborted) setViewServerDescriptions((current) => ({ ...current, [id]: data.description ?? "" }));
        } catch { /* Optional descriptions must not block View rendering. */ }
    }));
    }, controller.signal, viewActorSnapshot.context.generation).catch(error=>{if (!(error instanceof DOMException && error.name === "AbortError")) browserLog.warn("view.enrichment.failed",error);});
    return () => controller.abort();
  }, [foregroundCapabilities.perspective, selectedView?.uri, viewSoftwareKey, viewActorSnapshot.context.generation]);
  const viewResultDomains = Array.from(new Set(viewRenderResult.graphRows.filter(row=>row.applicability==="applicable").map(row=>{
    try { return new URL(row.endpoint).hostname.replace(/^www\./i, "").toLowerCase(); } catch { return ""; }
  }).filter(Boolean)));
  const viewDomainKey = JSON.stringify(viewResultDomains);
  useEffect(() => {
    if (!foregroundCapabilities.perspective) return;
    const domains = JSON.parse(viewDomainKey) as string[];
    const controller = new AbortController();
    // The server-side proxy caches rankings. Unknown domains are shown as unranked.
    void queryViewController.execute(foregroundOwner, async signal => {
    await Promise.all(domains.slice(0, 30).map(async (domain) => {
      try {
        const data = await callOpenApiService<{ranks?: Record<string, number>}>("rank", "rankDomain", {d: domain, n: "1"}, signal);
        const rank = Object.values(data.ranks ?? {}).filter(value => Number.isSafeInteger(value) && value > 0).at(-1) ?? null;
        if (!signal.aborted) setViewDomainRanks((prev) => {
          const label = rank ? `#${rank.toLocaleString()}` : "Unranked";
          return prev[domain] === label ? prev : { ...prev, [domain]: label };
        });
      } catch { /* Optional ranking must never block the View. */ }
    }));
    }, controller.signal, viewActorSnapshot.context.generation).catch(error=>{if (!(error instanceof DOMException && error.name === "AbortError")) browserLog.warn("view.enrichment.failed",error);});
    return () => controller.abort();
  }, [foregroundCapabilities.perspective, selectedView?.uri, viewDomainKey, viewActorSnapshot.context.generation]);

  useEffect(() => {
    if (operations.controller.getSnapshot().query.globallyCancelled) return;
    const view = selectedView;
    if (!view) {
      viewRenderController.observe("", false, async () => {
        throw new Error("No selected Perspective.");
      });
      return;
    }
    const key = genericPerspectiveActive ? viewRenderInputKey : "";
    const ready = Boolean(key && !isSearching && operations.execution.queryPhase === "ready" &&
      committedResultsOperation === operationQueryKey &&
      resultsLoadedQueryIdentityRef.current === activeQueryIdentityRef.current);
    // The execution actor, not this React effect, decides whether this
    // observation represents a new provider job or a duplicate subscription.
    viewRenderController.observe(key, ready, (intent, operationClockId) => queryViewController.execute(foregroundOwner, async signal => {
    const renderSignal=signal;
    try {
      const page = (JSON.parse(viewPageKey) as [string,string][]).map(([uri,title])=>({uri,title}));
      if(graphServerPerspective)setMaestroIncompleteResults("GraphServerSummary",{incomplete:false,requestId:"",message:""});
      let graphCardError="";const graphCardWarnings:string[]=[];const reportGraphCardIncomplete=(message:string)=>{if(signal.aborted)return;graphCardWarnings.push(message);setMaestroIncompleteResults("GraphServerSummary",{incomplete:true,requestId:"",message:graphCardWarnings.join("\n")});};
      const populationGraphRows = graphServerPerspective ? await projectGraphServerPage(queryXml, visibleResultsPage.map(row=>({uri:row.uri,title:row.title??row.uri,termType:row.termType})), fctEndpoints, dcatGraphServerPopulation, renderSignal, (uris,signal)=>readGraphCardSummaries(queryTree.attributes.addr??"",uris,signal,diagnostic=>{if(diagnostic.incomplete)reportGraphCardIncomplete(diagnostic.message);if(diagnostic.error)graphCardError=diagnostic.message;},operationClockId),error=>{graphCardError=error instanceof Error?error.message:String(error);},reportGraphCardIncomplete,view.acceptedClasses??[]) : [];
      const graphRows = graphServerPerspective ? selectPageGraphServer(populationGraphRows.map(row=>({...row,metadataError:graphCardError})), fctEndpoints.find(item=>item.id===selectedEndpointId)) : [];
      const rows = graphServerPerspective ? graphRows.map((row,index)=>{
        const endpoint = fctEndpoints.find(item=>item.id === row.endpointId);
        let domain = "", favicon = "";
        try { const url = new URL(row.endpoint); domain=url.hostname.replace(/^www\./i, "").toLowerCase(); favicon=`https://www.google.com/s2/favicons?domain=${encodeURIComponent(url.hostname)}&sz=64`; } catch {}
        const health = endpoint ? endpointStatuses[endpoint.id] : undefined;
        const software = endpoint ? viewServerSoftware[endpoint.id] : undefined;
        const healthText = checkingEndpointIds[row.endpointId] ? "Checking…" : health?.status !== null && health?.status !== undefined ? `HTTP ${health.status}` : health ? health.state : row.endpoint ? "Not yet pinged" : "No endpoint URL";
        const healthColor = !health || health.state === "probe-error" ? "unknown" : health.status === 200 ? "green" : health.status !== null && health.status >= 500 ? "red" : "amber";
        return { ...row, label:row.title, selected:Boolean(row.applicability==="applicable" && endpoint && endpoint.id === selectedEndpointId && graphRows.findIndex(candidate=>candidate.applicability==="applicable" && candidate.endpointId===selectedEndpointId)===index),favicon:row.applicability==="applicable"?favicon:"",
          rank:domain ? viewDomainRanks[domain] ?? "Checking…" : "Unranked", health:row.applicability==="applicable"?healthText:row.applicability==="unknown"?"Applicability unverified":"Not a Graph Server",healthState:row.applicability==="applicable"?healthColor:"unknown",
          pinging:Boolean(endpoint && checkingEndpointIds[endpoint.id]),product:software?.product??"Unknown",version:software?.version??"",
          description:row.description || (endpoint ? viewServerDescriptions[endpoint.id] ?? "" : ""),
          sourceResources:dcatGraphServerPopulation ? row.uri : "", protocols:row.summary?.languages.length?"":row.standards.join(", "), languages:row.summary?.languages.join(" · "), capabilities:row.summary?.capabilities.join(" · "), inputFormats:row.summary?.inputFormats.join(" · "), resultFormats:row.summary?.resultFormats.join(" · "), inheritedEndpoint:row.inheritedEndpoint?"true":"" };
      }) : page.map(row=>({uri:row.uri,label:row.title??row.uri,group:""}));
      const pageRows = rows; // Already the authoritative, paged Results set.
      const isKanban = view.uri === "gttp://ggg.maestro.ui/provider/kanban";
      const kanbanPageRows = visibleResultsPage.map(row => ({ uri: row.uri, label: row.title ?? row.uri, group: "" }));
      const statusByUri = new Map<string, string[]>();
      const memberships = new Map<string, string[]>();
      if (isKanban && kanbanPageRows.length) {
        const uris = [...new Set(kanbanPageRows.map(row => row.uri))]
          .filter(uri => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(uri)).slice(0, 150);
        // Always retain the existing Status labels as card metadata. A failed
        // personal read does not prevent rendering or clicking ordinary cards.
        if (uris.length && verifiedQueryBookmarked) {
          try {
            const ctx = await personalContext();
            const query = `SELECT ?resource ?status WHERE { VALUES ?resource { ${uris.map(uri => `<${uri}>`).join(" ")} } GRAPH <${resolveGraph(GRAPH.STATUS, ctx.base)}> { ?resource <gttp://ggg.maestro.ecosys/ns/ui#status> ?status } }`;
            const assertions = await selectPersonal(query, ctx,renderSignal,"workspace-controller:useWorkspaceController","view",{tab:"view",ribbon:`perspectives:${view.uri}`},undefined,undefined,operationClockId);
            for (const assertion of assertions) {
              const uri = assertion.resource?.value ?? "", status = assertion.status?.value ?? "";
              if (!uris.includes(uri) || !status) continue;
              const values = statusByUri.get(uri) ?? [];
              const label = status.split(/[/#]/).pop() ?? status;
              if (!values.includes(label)) values.push(label);
              statusByUri.set(uri, values);
            }
          } catch (error) {
            if (!renderSignal.aborted) browserLog.warn("kanban.status-projection-unavailable", { error });
          }
        }
        if (kanbanGroupKey === "status") {
          for (const uri of uris) memberships.set(uri, statusByUri.get(uri) ?? []);
        } else if (kanbanGroupKey !== "none") {
          const option = groupByOptions.find(candidate => candidate.key === kanbanGroupKey);
          if (option && uris.length) {
            try {
              // This is an ordinary bounded FCT list-values projection over the
              // existing page, not a persistent group="true" query edit.
              const responses = await Promise.all(Array.from({ length: Math.ceil(uris.length / LIST_VALUES_MAX_RESOURCES) }, async (_, batch) => {
                const resources = uris.slice(batch * LIST_VALUES_MAX_RESOURCES, (batch + 1) * LIST_VALUES_MAX_RESOURCES)
                  .map(value => ({ value, type: "uri" as const }));
                const alias = option.anchorId ? activeTransportedFacets(queryTree).find(item => item.id === option.anchorId) : undefined;
                if (option.anchorId && !alias) throw new Error("Kanban transported facet is no longer in the active scope.");
                const projectionXml = mergeValuesQueryClone(queryXml,
                  [{ property: option.uri, direction: alias?.path[0]?.direction ?? option.direction,
                    ...(alias ? { hops: alias.path.map(hop => ({ iri: hop.iri, direction: hop.direction, ref: hop.ref })) } : {}) }], resources);
                const response = await cachedFetchFct("/proxy/api/fct", {
                  method: "POST", cache: "no-store", headers: {...activeViewQueryHeaders, ...(operationClockId ? {"X-Maestro-Operation-Clock":operationClockId} : {}), "Content-Type": "text/xml; charset=utf-8" },
                  body: projectionXml, signal: renderSignal,
                });
                if (!response.ok) throw new Error(`Kanban facet projection HTTP ${response.status}`);
                return parseListValuesXml(await response.text());
              }));
              for (const response of responses) for (const [uri, projections] of response) {
                const values = projections.filter(projection => projection.property === option.uri &&
                  projection.direction === (option.anchorId ? activeTransportedFacets(queryTree).find(item => item.id === option.anchorId)?.path[0]?.direction : option.direction))
                  .flatMap(projection => projection.values)
                  .filter(term => term.value && term.value !== "-")
                  .map(term => term.type === "uri" ? toLabel(term.value) : term.value);
                memberships.set(uri, [...new Set(values)]);
              }
            } catch (error) {
              if (!renderSignal.aborted) browserLog.warn("kanban.facet-projection-unavailable", { error });
            }
          }
        }
      }
      renderSignal.throwIfAborted();
      const displayRows = isKanban
        ? kanbanPageRows.flatMap(row => {
            const columns = memberships.get(row.uri)?.length ? memberships.get(row.uri)! : [""];
            const move = kanbanMoves[row.uri];
            const relocated = move && columns.includes(move.from)
              ? [...columns.filter(column => column !== move.from), move.to] : columns;
            return [...new Set(relocated)].map(group => ({ ...row, group,
              status: (statusByUri.get(row.uri) ?? []).join(", ") }));
          })
        : pageRows;
      if (isKanban) displayRows.sort((a, b) => {
        if (a.group !== b.group) return a.group.localeCompare(b.group);
        const order = kanbanColumnOrder[a.group] ?? [];
        const ai = order.indexOf(a.uri), bi = order.indexOf(b.uri);
        if (ai >= 0 && bi >= 0) return ai - bi;
        if (ai >= 0) return -1;
        if (bi >= 0) return 1;
        return 0;
      });
      const html = await renderDiscoveredViewXslt(view.stylesheet, displayRows, {
        page: resultsUiPage, pageSize: effectivePageSize,signal:renderSignal,
      });
      const parsed = new DOMParser().parseFromString(html, "text/html");
      if (view.uri === "gttp://ggg.maestro.ui/provider/kanban" && displayRows.length > 0 && !parsed.querySelector("article")) {
        throw new Error("Kanban transformation returned no cards for the populated FCT page.");
      }
      renderSignal.throwIfAborted();
      return { html, count: displayRows.length, graphRows };
    } catch (error) {
      if (signal.aborted) throw error;
      if(renderSignal.aborted)throw new Error("Perspective rendering timed out.");
      throw new Error(`Perspective ${view.uri} · template ${view.template}: ${error instanceof Error ? error.message : "View translation failed."}`, {cause:error});
    }
    }, intent, viewActorSnapshot.context.generation), {
      cancelled: operations.execution.queryPhase === "cancelled",
    });
  }, [viewRenderController, genericPerspectiveActive, selectedView?.uri, selectedView?.stylesheet, viewRenderInputKey, isSearching, operations.execution.queryPhase, perspectiveActive, committedResultsOperation,operationQueryKey,operations.snapshot.query.globallyCancelled,viewActorSnapshot.context.generation]);
  const isCompareAnalysis = selectedAnalysisUri.includes("compare-table");
  const histogramColumns = isCompareAnalysis && analysisTable ? analysisTable.columns.slice(1).map((column, index) => ({
    label: /^[a-z][a-z0-9+.-]*:/i.test(column.label) ? toLabel(column.label, "OBJECT") : column.label,
    count: analysisTable.rows.reduce((sum, row) => sum + (row.cells[index]?.checked ? 1 : 0), 0),
  })) : [];

  function toggleAnalysisRow(key: string, checked: boolean) {
    setAnalysisSelection((current) => {
      const keys = current.pageKey === analysisSelectionPageKey ? current.keys : [];
      return { pageKey: analysisSelectionPageKey, keys: checked ? Array.from(new Set([...keys, key])) : keys.filter((existing) => existing !== key) };
    });
  }

  // Independent evidence lanes share one discovery machine factory. Class-based
  // providers can complete even when the contextual History/SHACL lane waits.
  const [analyzeDiscoveryController] = useState(createMaestroAnalyzeDiscoveryController);
  const analysisDiscoverySnapshot = useSyncExternalStore(analyzeDiscoveryController.subscribe, analyzeDiscoveryController.getSnapshot, analyzeDiscoveryController.getSnapshot);
  const analyzeDiscoverySnapshot = analysisDiscoverySnapshot.population;
  const analyzeContextDiscoverySnapshot = analysisDiscoverySnapshot.contextual;
  const analysisScopeKey = JSON.stringify([queryXml, queryRefreshRevision, queryGraphServer, accessSessionKey, policyApprovalRevision, ribbonDiscoveryLimits.analysis]);
  const analyzeDiscoveryKey = JSON.stringify([analysisScopeKey, analyzeClassKey]);
  const analyzeContextDiscoveryKey = JSON.stringify([analysisScopeKey, queryContextKey, queryMatchedProvidersKey]);
  useEffect(() => { analyzeDiscoveryController.start(); return () => analyzeDiscoveryController.stop(); }, [analyzeDiscoveryController]);
  // Send the observed evidence once; the supervisor routes commands to its
  // invoked child actors. React does not own either discovery lifecycle.
  useEffect(() => {
    const classes = JSON.parse(analyzeClassKey) as string[];
    const providers = queryMatchedProvidersKey.split("\u0000").filter(Boolean);
    analyzeDiscoveryController.observe({active:workspaceTab === "analyze",cancelled:operations.snapshot.query.globallyCancelled,
      population:{key:analyzeDiscoveryKey,waiting:!personalStoreReady ? "Waiting for Personal Graph" : "",
        execute:signal=>classes.length?discoverAnalyses(classes,signal,[],ribbonDiscoveryLimits.analysis):Promise.resolve([])},
      contextual:{key:analyzeContextDiscoveryKey,waiting:!personalStoreReady?"Waiting for Personal Graph":!currentHistoryQueryId?"Waiting for current History visit":queryContext.loading || queryContext.phase === "idle"?"Validating query context":"",
        execute:signal=>providers.length?discoverAnalyses([],signal,providers,ribbonDiscoveryLimits.analysis):Promise.resolve([])},
    });
  }, [analyzeDiscoveryController,analyzeDiscoveryKey,analyzeContextDiscoveryKey,analyzeClassKey,queryMatchedProvidersKey,workspaceTab,personalStoreReady,currentHistoryQueryId,queryContext.loading,queryContext.phase,ribbonDiscoveryLimits.analysis,operations.snapshot.query.globallyCancelled]);
  const discoveryActive = workspaceTab === "analyze" && !operations.snapshot.query.globallyCancelled && personalStoreReady;
  const discoveryCurrent = discoveryActive && analyzeDiscoverySnapshot.context.key === analyzeDiscoveryKey;
  const contextDiscoveryCurrent = discoveryActive && analyzeContextDiscoverySnapshot.context.key === analyzeContextDiscoveryKey && queryContext.ready;
  const discoveryItems = discoveryCurrent ? analyzeDiscoverySnapshot.context.items : undefined;
  const contextDiscoveryItems = contextDiscoveryCurrent ? analyzeContextDiscoverySnapshot.context.items : undefined;
  const analysisDefinitions = useMemo(() => [...BUILTIN_ANALYSES, ...mergeAnalysisDiscoveryItems(discoveryItems ?? [], contextDiscoveryItems ?? [])], [discoveryItems, contextDiscoveryItems]);
  // These are the same definitions rendered by ViewRibbon and AnalyzeRibbon.
  // Built-ins have explicit button captions. Labels never grant eligibility.
  function viewRibbonLabel(uri: string): string | undefined {
    const personal = personalPerspectiveFromUri(uri);
    if (personal) return personal === "bookmarks" ? "Bookmarks" : "History";
    return discoveredViews.find(item => item.uri === uri)?.label;
  }
  function analysisRibbonLabel(uri: string): string | undefined {
    if (uri === OVERVIEW_PERSPECTIVE_URI) return "Overview";
    if (uri === NODE_ANALYTICS_ANALYSIS_URI) return "Node Analytics";
    return analysisDefinitions.find(item => item.uri === uri)?.label;
  }
  const liveViewLabel = savedRibbonLabel(viewRibbonLabel(selectedViewUri), selectedViewUri);
  const liveAnalysisLabel = savedRibbonLabel(analysisRibbonLabel(selectedAnalysisUri), selectedAnalysisUri);
  // An initially undiscovered destination may obtain its real button caption
  // later. Refresh presentation metadata only, with exact selection guards.
  // The same-owner NAVIGATE path does not restart or authorize any request.
  useLayoutEffect(() => {
    const selection = queryViewController.getSelection();
    if (selection.tab !== workspaceTab) return;
    if (workspaceTab === "view" && viewPanel !== "providers" && selection.viewPanel === viewPanel &&
        selection.selectedViewUri === selectedViewUri && liveViewLabel && liveViewLabel !== selection.selectedViewLabel) {
      navigateQueryView({ selectedViewLabel: liveViewLabel });
    } else if (workspaceTab === "analyze" && selection.selectedAnalysisUri === selectedAnalysisUri &&
        liveAnalysisLabel && liveAnalysisLabel !== selection.selectedAnalysisLabel) {
      navigateQueryView({ selectedAnalysisLabel: liveAnalysisLabel });
    }
  }, [queryViewController, workspaceTab, viewPanel, selectedViewUri, liveViewLabel, selectedViewLabel, selectedAnalysisUri, liveAnalysisLabel, selectedAnalysisLabel]);

  // Forward observed inputs, not an externally calculated authorization bit.
  // Owner and generation identify the render that observed the evidence. The
  // machine alone selects the execution state and creates/revokes its worker.
  const foregroundEvidence: ForegroundEvidence = {
    hydrated: urlStateInitialized, restoreError: Boolean(urlRestoreError), queryAvailable: canExecuteMaestroQuery,
    sessionKey: accessSessionKey, policiesReady: personalPoliciesReady,
    queryIdentity: activeQueryIdentityRef.current, loadedIdentity: resultsLoadedQueryIdentityRef.current,
    queryOperation: operationQueryKey, committedOperation: committedResultsOperation,
    searching: isSearching, queryPhase: operations.execution.queryPhase,
    perspectiveScope, discoveryKey: viewDiscoverySnapshot.context.key, expectedDiscoveryKey: viewDiscoveryScope,
    discoveryPhase: String(viewDiscoverySnapshot.value),
    discoveryItems: viewDiscoverySnapshot.context.items.filter(view => personalPerspectiveMatchesQuery(view.uri, queryTree)),
    discoveryError: viewDiscoveryError,
    categoryEvidenceReady, explicitClassCount: explicitViewClasses.length, contextLoading: queryContext.loading,
    historyId: currentHistoryQueryId, contextPhase: queryContext.phase,
    analysisUris: analysisDefinitions.map(item=>item.uri),
    // Query refresh is an explicit provider invalidation. Kinds and policy
    // revisions are not generic provider inputs: furniture has its own
    // computation identity, while policy remains an admission prerequisite.
    providerRevision: JSON.stringify([queryRefreshRevision]),
    computationRevision: JSON.stringify([queryRefreshRevision,queryTree.attributes.addr,kindsRevision]),
  };
  // The coordinator deduplicates value-identical observations. Run after every
  // committed render because the page and discovery facts have distinct owners.
  useLayoutEffect(() => {
    if (viewDiscoveryController.getSnapshot() !== viewDiscoverySnapshot || accessController.getSnapshot() !== accessSnapshot) return;
    queryViewController.observeEvidence(foregroundOwner.key, viewActorSnapshot.context.generation, foregroundEvidence);
  });

  // At each countdown tick use the current, committed XState readiness. A custom Analysis
  // can only discover its eligibility on-stage: enter Analyze once startup
  // prerequisites pass, and leave the foreground actor's provider gate intact.
  useEffect(() => {
    const pending = restoredViewWaitController.getSnapshot();
    const target = pending.context.target;
    if (!target) return;
    if (queryViewController.getSelection().tab !== "browse" || urlRestoreError) {
      restoredViewWaitController.send({ type: "RESET" });
      return;
    }
    // The existing Connect dialog owns the authentication interaction. Keep
    // the intent and do not reopen a competing modal until it closes.
    // A countdown tick enters "checking" before this effect runs. If URL
    // hydration or the Connect dialog temporarily prevents a readiness sample,
    // explicitly re-arm the wait state; otherwise the actor remains stranded
    // in "checking" at (typically) 9 seconds forever.
    if (loginDialogOpen || !urlStateInitialized) {
      if (pending.matches("checking") && pending.context.mode === "wait") {
        restoredViewWaitController.send({
          type: "CHECKED",
          target,
          decision: { status: "browse", mode: "wait", reason: pending.context.reason },
        });
      }
      return;
    }
    const access = accessController.getSnapshot();
    const current = queryViewController.getSnapshot();
    const analysisUri = typeof target.selectedAnalysisUri === "string" ? target.selectedAnalysisUri : "";
    const execution = selectMaestroExecution(operations.controller.getSnapshot(), {
      graphKey: operationGraphKey, queryKey: operationQueryKey, hydrated: urlStateInitialized,
      sourceReady: endpointReadyForQuery,
    });
    const decision = decideRestoredViewStartup({
      tab: target.workspaceTab ?? "browse", authRestored: authRestoreComplete,
      accessRestoring: access.value === "restoring",
      personalSessionPresent: access.value === "signedIn" && Boolean(access.context.sessionKey),
      personalReady: selectMaestroCapabilities(access).canUsePersonalStore,
      personalPolicyStage: access.context.policyStage,
      personalInitializing: personalInitialization.getSnapshot().matches("running"),
      queryReady: execution.canExecuteQuery && execution.queryPhase === "ready" && current.matches("foreground"),
      queryFailed: execution.queryPhase === "failed" || execution.queryPhase === "restoreFailed" || execution.graphPhase === "unavailable",
      cancelled: current.matches("cancelled") || operations.controller.getSnapshot().query.globallyCancelled,
      selectedAnalysisUri: analysisUri, analysisBuiltIn: isPublicAnalysis(analysisUri),
      analysisEligible: false,
    });
    if (!pending.matches("checking")) {
      // Terminal changes interrupt the countdown immediately. Ordinary readiness
      // is sampled on every XState-owned tick, not by a second React timer.
      if ((decision.status === "browse" && decision.mode !== pending.context.mode) ||
          (decision.status === "admit" && pending.context.mode !== "wait"))
        restoredViewWaitController.send({ type: "OBSERVED", target, decision });
      return;
    }
    restoredViewWaitController.send({ type: "CHECKED", target, decision });
    if (decision.status === "admit" && restoredViewWaitController.getSnapshot().matches("idle")) restoreSavedRibbon(target);
  }, [restoredViewWait, restoredViewWaitController, workspaceTab, urlRestoreError,
    urlStateInitialized, authRestoreComplete, accessController, queryViewController, operations.controller,
    operationGraphKey, operationQueryKey, endpointReadyForQuery, accessSnapshot,
    personalInitializationSnapshot, operations.snapshot, viewActorSnapshot, loginDialogOpen]);


  const classPhase = discoveryCurrent ? String(analyzeDiscoverySnapshot.value) : "waiting";
  const contextPhase = contextDiscoveryCurrent ? String(analyzeContextDiscoverySnapshot.value) : queryContext.loading || !currentHistoryQueryId ? "waiting" : queryContext.phase === "timedOut" ? "timedOut" : queryContext.phase === "failed" || queryContext.phase === "blocked" ? "failed" : "ready";
  const currentHistoryFailure = !currentHistoryQueryId && historyVisitFailure?.queryXml === queryXml && historyVisitFailure.sessionKey === accessSessionKey ? `History visit: ${historyVisitFailure.message}` : "";
  const analysisDiscoveryError = [currentHistoryFailure, discoveryCurrent ? analyzeDiscoverySnapshot.context.error : "", contextDiscoveryCurrent ? analyzeContextDiscoverySnapshot.context.error : "", queryContext.error, ...queryContext.providerErrors, queryContext.phase === "blocked" ? queryContext.report?.message ?? "Query context does not conform." : ""].filter(Boolean).join("\n");
  const analysisDiscoveryPhase = workspaceTab !== "analyze" ? "inactive" : operations.snapshot.query.globallyCancelled ? "cancelled" : !personalStoreReady ? "waiting" : [classPhase,contextPhase].includes("loading") ? "loading" : analysisDiscoveryError ? (discoveryItems?.length || contextDiscoveryItems?.length ? "partial" : [classPhase,contextPhase].includes("timedOut") ? "timedOut" : "failed") : [classPhase, contextPhase].includes("waiting") ? "waiting" : "ready";
  const analysisDiscoveryWaiting = !personalStoreReady ? (personalPoliciesSeedError || "Waiting for Personal Graph") : !currentHistoryQueryId ? (currentHistoryFailure || "Waiting for current History visit; population-class discovery is independent.") : queryContext.loading ? "Validating query context" : analysisDiscoveryPhase === "ready" && analysisDefinitions.length === BUILTIN_ANALYSES.length ? "No matching approved Analysis providers" : "";
  const retryAnalysisDiscovery = () => {
    if (operations.snapshot.query.globallyCancelled || !personalStoreReady) return;
    if ((queryContext.phase === "failed" || queryContext.phase === "timedOut") || queryContext.providerErrors.length) queryContextController.retry();
    if (!currentHistoryQueryId) void ensureHistoryVisitForBookmark().catch(error => browserLog.warn("history.discovery-retry.failed", error));
    analyzeDiscoveryController.retry();
  };
  // React observes the committed live page; the actor owns execution and
  // publication. Neither transient readiness changes nor other provider
  // discoveries invalidate a completed same-key projection.
  useEffect(() => {
    if (!foregroundCapabilities.analysis) { analysisProjectionController.inactive(); return; }
    if (operations.snapshot.query.globallyCancelled) { analysisProjectionController.cancel(); return; }
    if (!selectedAnalysisUri || selectedAnalysisUri === OVERVIEW_PERSPECTIVE_URI || selectedAnalysisUri === NODE_ANALYTICS_ANALYSIS_URI || selectedAnalysisUri === PREDICATE_CLUSTERS_ANALYSIS_URI || selectedAnalysisUri === FUNCTION_ANALYSIS_URI || !analysisDefinitions.some(definition=>definition.uri===selectedAnalysisUri)) {
      // Preserve a complete page if the user simply switches presentations;
      // abort unfinished work that the active presentation does not consume.
      if (analysisProjectionController.getSnapshot().matches("loading")) analysisProjectionController.inactive();
      return;
    }
    if (!endpointReadyForQuery || !perspectivePageReady) {
      if (analysisProjectionController.getSnapshot().context.key !== projectionOperationKey)
        analysisProjectionController.wait(projectionOperationKey,"Waiting for committed Results page");
      return;
    }
    analysisProjectionController.discover(projectionOperationKey, (intent, operationClockId) => queryViewController.execute(foregroundOwner, async signal => {
      if (!analysisFacetKey || analysisResourceKey === "[]") return [{requestKey: analysisRequestKey, byUri:new Map<string,ScopeValue[]>()}];
        const columns: ListValueProjection[] = analysisFacetKey.split("\u0000").filter(Boolean).map(key => {
          if (key.startsWith("alias:")) {
            const alias = activeTransportedFacets(queryTree).find(item => item.id === key.slice(6));
            if (!alias) throw new Error(`The transported Analyze facet ${key} is no longer in the focus.`);
            return { property: alias.target.attributes.iri || "", direction: alias.path[0].direction,
              hops: alias.path.map(step => ({ iri: step.iri, direction: step.direction, ref: step.ref })) };
          }
          const separator = key.indexOf("|");
          return { direction: key.slice(0, separator) === "reverse" ? "reverse" as const : "forward" as const,
            property: key.slice(separator + 1) };
        });
        // Virtuoso's list-values extension accepts at most 100 RDF terms per
        // request. Analyze pages may contain more; preserve the page selection
        // while projecting its terms through bounded, deduplicated requests.
        const uniqueResources = Array.from(new Map(analysisResources.map((term) => [
          JSON.stringify([term.value, term.type, term.datatype ?? "", term.lang ?? ""]), term,
        ])).values());
        const byUri = new Map<string, ScopeValue[]>();
        const maxResourcesPerRequest = LIST_VALUES_MAX_RESOURCES;
        for (let start = 0; start < uniqueResources.length; start += maxResourcesPerRequest) {
          signal.throwIfAborted();
          const resources = uniqueResources.slice(start, start + maxResourcesPerRequest);
          const projectionQueryXml = mergeValuesQueryClone(queryXml, columns, resources);
          // Original <a> IDs are viewer-plane identifiers; merge-values gives
          // the derived projection fresh legal FCT IDs. Reconcile those column
          // IDs by their ordered projection occurrence before rendering.
          const projectionDoc = new DOMParser().parseFromString(projectionQueryXml, "application/xml");
          const projectionRoot = projectionDoc.documentElement;
          const projectionNodes = Array.from(projectionRoot.children).filter(node =>
            node.localName === "a" || ((node.localName === "property" || node.localName === "property-of") && node.getAttribute("column") !== "false"));
          const projectedNodeIds = new Map(projectionNodes.map((node,index) => {
            const key = analysisFacetKey.split("\u0000")[index] ?? "";
            const sourceNodeId = key.startsWith("alias:")
              ? key.slice(6)
              : (() => {
                  const separator = key.indexOf("|");
                  const direction = key.slice(0, separator) === "reverse" ? "property-of" : "property";
                  const iri = key.slice(separator + 1);
                  return analyzeTableHeaderNodes.find(header =>
                    header.name === direction && header.uri === iri)?.id ?? "";
                })();
            return [node.getAttribute("id") || "", sourceNodeId];
          }));
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST", cache: "no-store", signal,
            headers: {"Content-Type": "text/xml; charset=utf-8", ...(operationClockId ? {"X-Maestro-Operation-Clock":operationClockId} : {}), "x-maestro-view-tab": "analyze", "x-maestro-view-ribbon": `${selectedAnalysisUri}${analyzeHistogram ? ":histogram" : ""}`, ...proxyDebugHeaders("analyze-values", `AnalyzeListValues:${proxyDebugFingerprint(analysisRequestKey)}:${start / maxResourcesPerRequest + 1}`), ...componentRetryHeaders(analysisProjectionRetry)},
            body: projectionQueryXml,
          });
          const xml = await response.text();
          if (!response.ok) throw new Error(`Analyze merge-values batch ${start / maxResourcesPerRequest + 1} returned HTTP ${response.status}: ${xml}`);
          if (response.headers.get("x-maestro-incomplete") === "true") throw new Error("Analyze projection is incomplete; retry before validating the page.");
          for (const [uri, values] of parseListValuesXml(xml)) {
            const projected = values.map(value => ({ ...value,
              id: projectedNodeIds.get(value.id || "") || value.id }));
            byUri.set(uri, [...(byUri.get(uri) ?? []), ...projected]);
          }
        }
      signal.throwIfAborted();
      return [{requestKey: analysisRequestKey, byUri}];
    }, intent, viewActorSnapshot.context.generation));
  }, [analysisProjectionController, workspaceTab, selectedAnalysisUri, analysisDefinitions, endpointReadyForQuery, projectionOperationKey, analysisRequestKey, analysisFacetKey, analysisResourceKey, queryXml, perspectivePageReady, operations.snapshot.query.globallyCancelled, viewActorSnapshot.value, viewActorSnapshot.context.owner.key, viewActorSnapshot.context.generation]);

  useEffect(() => {
    if (workspaceTab !== "analyze") return;
    if (!selectedAnalysisUri) setSelectedAnalysisUri(BUILTIN_ANALYSES[0].uri);

  }, [workspaceTab, selectedAnalysisUri, setSelectedAnalysisUri]);

  useEffect(() => {
    if (!foregroundCapabilities.analysis) return;
    if (selectedAnalysisUri === NODE_ANALYTICS_ANALYSIS_URI || selectedAnalysisUri === OVERVIEW_PERSPECTIVE_URI || selectedAnalysisUri === PREDICATE_CLUSTERS_ANALYSIS_URI || selectedAnalysisUri === FUNCTION_ANALYSIS_URI || selectedAnalysisUri === SANKEY_ANALYSIS_URI || selectedAnalysisUri === D3_SANKEY_ANALYSIS_URI || selectedAnalysisUri === "gttp://ggg.maestro.ecosys/analyze/bookmark-activity" ||
        selectedAnalysisUri === "gttp://ggg.maestro.ecosys/analyze/bookmark-tags") {
      setAnalysisTable(null);
      setAnalysisLoading(false);
      analysisRenderedBaseRef.current = "";
      return;
    }
    const definition = analysisDefinitions.find((item) => item.uri === selectedAnalysisUri);
    if (!definition) { setAnalysisTable(null); analysisRenderedBaseRef.current = ""; return; }
    if (operations.snapshot.query.globallyCancelled) { setAnalysisLoading(false); return; }
    if (!perspectivePageReady || (analysisFacetKey && !readyAnalysisValues)) {
      if (analysisRenderedBaseRef.current !== analysisBaseKey) setAnalysisTable(null);
      setAnalysisLoading(false);
      return;
    }
    // Structural edits to the live focus's immediate children only add/remove
    // a column. Reuse all existing result rows, cells, DOM and handlers.
    if (!selectedAnalysisUri.includes("compare-table") && analysisRenderedBaseRef.current === analysisBaseKey) {
      setAnalysisTable((previous) => {
        if (!previous) return previous;
        const existing = new Map(previous.columns.filter((column) => column.kind === "breadcrumb").map((column) => [column.nodeId, column]));
        const resultColumn = previous.columns.find((column) => column.kind === "result") ?? {
          kind: "result", nodeId: "", label: "Results", breadcrumbStyle: {}, headerStyle: {},
        };
        // New headers inherit XSLT presentation-only styles from an existing
        // breadcrumb column. The interaction comes from the shared renderer.
        const stylesheetColumn = previous.columns.find((column) => column.kind === "breadcrumb");
        const columns = [resultColumn, ...analyzeTableHeaderNodes.map((node) => {
          const previousColumn = existing.get(node.id);
          return previousColumn ? { ...previousColumn, label: node.label } : {
            kind: "breadcrumb", nodeId: node.id, label: node.label,
            breadcrumbStyle: stylesheetColumn?.breadcrumbStyle ?? {},
            headerStyle: stylesheetColumn?.headerStyle ?? {},
          };
        })];
        if (columns.length === previous.columns.length && columns.every((column, index) => column === previous.columns[index])) return previous;
        const oldCellByNode = new Map(previous.columns.slice(1).map((column, index) => [column.nodeId, index]));
        return { ...previous, columns, rows: previous.rows.map((row) => ({
          ...row,
          cells: columns.slice(1).map((column) => {
            const index = oldCellByNode.get(column.nodeId);
            return index === undefined
              ? { checked: false, badgeStyle: row.cells[0]?.badgeStyle ?? {}, cellStyle: row.cells[0]?.cellStyle ?? {}, values: [] }
              : row.cells[index];
          }),
        })) };
      });
      return;
    }
    const controller = new AbortController();
    const operationClock = createMaestroOperationClock();
    setAnalysisOperationClock(operationClock);
    operationClock.start();
    // Keep the previous table visible while a genuinely new page/focus loads.
    setAnalysisLoading(true);
    setAnalysisError("");
    void queryViewController.execute(foregroundOwner, async signal => {
      try {
        const ns = "gttp://ggg.maestro.ecosys/ns/xslt/context#";
        const doc = document.implementation.createDocument(ns, "mctx:context", null);
        const root = doc.documentElement;
        const add = (parent: Element, name: string) => {
          const element = doc.createElementNS(ns, `mctx:${name}`);
          parent.appendChild(element);
          return element;
        };
        const liveQuery = add(root,"query");
        const query = new DOMParser().parseFromString(snapshotFctQueryXml(queryXml, "data"), "application/xml");
        if (query.getElementsByTagName("parsererror").length) throw new Error("The FCT query is not well-formed XML.");
        liveQuery.appendChild(doc.importNode(query.documentElement, true));
        const breadcrumbRoot = add(root,"breadcrumbs");
        // The Table XSLT receives only immediate child relationship references.
        // The first (focus/result) header is rendered separately by Maestro.
        // Each child ID resolves to the existing live breadcrumb renderer.
        analyzeTableHeaderNodes.forEach((crumb) => {
          const node = add(breadcrumbRoot,"breadcrumb");
          node.setAttribute("id",crumb.id);
          node.setAttribute("iri",crumb.uri);
          node.setAttribute("direction",crumb.name === "property-of" ? "reverse" : "forward");
          node.setAttribute("label",crumb.label);
          if (crumb.name === "a") node.setAttribute("anchor-id",crumb.id);
        });
        // No generic facet columns in Table: only direct children of the
        // live focus. Keep the element for backwards compatibility with XSLT.
        add(root,"extra-facets");
        const selection = add(root,"selection");
        const [direction,facet] = effectiveCompareFacet.startsWith("alias:") ? ["", ""] : effectiveCompareFacet.split("|",2);
        selection.setAttribute("direction",direction || "forward");
        selection.setAttribute("facet",facet || "");
        selection.setAttribute("node-id",effectiveCompareFacet.startsWith("alias:") ? effectiveCompareFacet.slice(6) : "");
        const resultRoot = add(root,"results");
        visibleResultsPage.forEach((result) => {
          const resultElement = add(resultRoot,"result");
          resultElement.setAttribute("uri",result.uri);
          resultElement.setAttribute("label",result.title || result.uri);
          // The independent Analyze projection supplies values even if Results
          // badges are disabled. Keep already-known badge values as a fallback.
          const byFacet = new Map<string, ScopeValue>();
          for (const scope of result.scopeValues ?? []) byFacet.set(scope.id && analyzeTableHeaderNodes.some(header=>header.id===scope.id && header.name === "a") ? `alias:${scope.id}` : `${scope.direction}|${scope.property}`, scope);
          for (const scope of readyAnalysisValues?.get(result.uri) ?? []) byFacet.set(scope.id && analyzeTableHeaderNodes.some(header=>header.id===scope.id && header.name === "a") ? `alias:${scope.id}` : `${scope.direction}|${scope.property}`, scope);
          Array.from(byFacet.values()).forEach((scope) => scope.values.forEach((value) => {
            if (!value.value || value.value === "-") return;
            const element = add(resultElement,"value");
            element.setAttribute("property",scope.property);
            element.setAttribute("direction",scope.direction);
            if (scope.id) element.setAttribute("node-id",scope.id);
            element.setAttribute("termType",value.type || "literal");
            element.textContent = value.value;
          }));
        });
        const xml = await transformWithMaestroSaxon(
          definition.stylesheet,
          new XMLSerializer().serializeToString(doc),
          { outputLimit: 100000, signal: signal },
        );
        const transformed = new DOMParser().parseFromString(xml,"application/xml");
        const analysis = transformed.documentElement;
        if (analysis.localName !== "analysis" || transformed.getElementsByTagName("parsererror").length) throw new Error("Analysis XSLT must return an analysis element.");
        const columns = Array.from(analysis.getElementsByTagName("columns")[0]?.children ?? []).map((node) => ({
          kind:node.getAttribute("kind") ?? "",nodeId:node.getAttribute("node-id") ?? "",label:node.getAttribute("label") ?? "",breadcrumbStyle:analysisPresentationStyle(node.getAttribute("breadcrumb-style")),headerStyle:analysisPresentationStyle(node.getAttribute("header-style")),
        }));
        const rows = Array.from(analysis.getElementsByTagName("rows")[0]?.children ?? []).map((node) => ({
          uri:node.getAttribute("uri") ?? "",label:node.getAttribute("label") ?? "",
          cells:Array.from(node.children).map((cell) => ({checked:cell.getAttribute("checked") === "yes", badgeStyle:analysisPresentationStyle(cell.getAttribute("badge-style") ?? analysis.getAttribute("badge-style")), cellStyle:analysisPresentationStyle(cell.getAttribute("cell-style")), values:Array.from(cell.children).map((value) => value.textContent || "")})),
        }));
        if (!signal.aborted) { analysisRenderedBaseRef.current = analysisBaseKey; setAnalysisTable({
          trailStyle: analysisPresentationStyle(analysis.getAttribute("trail-style")),
          tableStyle: analysisPresentationStyle(analysis.getAttribute("table-style")),
          headerStyle: analysisPresentationStyle(analysis.getAttribute("header-style")),
          cellStyle: analysisPresentationStyle(analysis.getAttribute("cell-style")),
          rowStyle: analysisPresentationStyle(analysis.getAttribute("row-style")),
          columns, rows,
        }); }
      } catch (error) {
        if (!signal.aborted) setAnalysisError(error instanceof Error ? error.message : "Analysis transformation failed.");
      } finally { if (!signal.aborted) setAnalysisLoading(false); operationClock.complete(); }
    }, controller.signal, viewActorSnapshot.context.generation).catch(error=>{
      if (!(error instanceof DOMException && error.name === "AbortError")) browserLog.warn("analysis.render.failed",error);
    }).finally(() => { operationClock.stop(); operationClock.dispose(); setAnalysisOperationClock(current => current === operationClock ? null : current); });
    return () => { controller.abort(); operationClock.stop(); operationClock.dispose(); setAnalysisOperationClock(current => current === operationClock ? null : current); };
  }, [workspaceTab, analysisDefinitions, selectedAnalysisUri, queryXml, analyzeTableHeadersKey, analysisPageKey, effectiveCompareFacet, analysisRequestKey, analysisValuesState, analysisBaseKey, perspectivePageReady, operations.snapshot.query.globallyCancelled, foregroundCapabilities.analysis, viewActorSnapshot.context.generation]);

  // One interactive value badge renderer for Browse cards and Analyze cells.
  // Navigation and tooltip semantics must remain identical in both layouts.
  

  // A single root breadcrumb control is shared by Browse and Analyze.
  // Keep all search, class, preview, and navigation interactions in one JSX tree.
  

  // Single breadcrumb implementation for both Browse and Analyze table headers.
  // All query mutations, sibling menus, preview metadata and active state stay here.
  

  // Read-only diagnostics of XState-owned lifecycles and FCT workspace facts.
  // They never compete with the existing query, cancellation or access gates.
  const appLifecycle = useAppLifecycleObserver({
    authRestored: authRestoreComplete,
    // Authentication and graph readiness are separate XState facts: while the
    // account is signed in but seeding, personal features remain unavailable.
    signedIn: accessSnapshot.value === "signedIn" && Boolean(accessSnapshot.context.sessionKey),
    personalStoreReady,
    graphRegistryReady,
    selectedServerExists: Boolean(selectedEndpointId),
    selectedServerReady: graphHealthReady,
    selectedServerFailed: Boolean(selectedEndpointStatus && selectedEndpointStatus.state !== "ok" && selectedEndpointStatus.state !== "probe-error"),
    queryHydrated: urlStateInitialized,
    queryStarted: initialBrowseTriggered,
    queryReady: endpointReadyForQuery,
    queryLoading: isSearching || isCountingResults,
    queryError: Boolean(searchError),
    bookmarkVerified: accessCapabilities.bookmarkVerified,
    queryBookmarked: verifiedQueryBookmarked,
    presentationTab: workspaceTab,
    viewProvidersOpen: workspaceTab === "view" && viewPanel === "providers",
    providerCatalogLoading: viewProviderLoading,
    providerCatalogError: Boolean(viewProviderError),
    providerPhase: providerLifecyclePhase,
    configurePhase: configureLifecyclePhase,
    returnAvailable: returnButtonVisible,
    recordSelected: Boolean(selectedUri),
    recordPhase: (() => {
      const phases = recordLifecycle.getSnapshot().context.phases;
      return `description:${phases.description} policy:${phases.policy} format:${phases.format} validation:${phases.validation}`;
    })(),
    recordLoading: isDescribing || isLoadingRecordPolicy,
    recordReady: Boolean(selectedUri && describedRecordUri === selectedUri),
    recordError: Boolean(recordDescriptionError || recordPolicyError),
    requestBusy: isSearching || isCountingResults || isLoadingProperties || isLoadingRoles ||
      isLoadingClasses || isLoadingCategoryTree || isLoadingGraphs || (resultsPresentationReady && isLoadingAlphabet) ||
      (groupsPresentationReady && groupValuesLoading) || (recordExecutionReady && (loadingRecordGraphs || loadingRecordAuthors ||
      isLoadingRecordPolicy || isDescribing || isValidatingRecord)) || viewDiscoveryLoading ||
      viewProviderLoading,
  });

  return {
    appLifecycle,
    providerCatalogController,
    reportProviderLifecycle,
    reportConfigureLifecycle,
    operationsController: operations.controller,
    operationsSnapshot: operations.snapshot,
    operationExecution: operations.execution,
    accessController,
    accessCapabilities,
    confirmQueryBookmark,
    revokeQueryBookmark,
    buildCurrentShareUrl,
    returnShareUrl,
    returnButtonVisible,
    queryExecutionCancelled: operations.snapshot.query.globallyCancelled,
    queryActivityPending: (urlStateInitialized && endpointReadyForQuery && !focusWidgetsSuppressed && personalWidgets.some(widget => widget.loading &&
      (widget.anchor ? activeTransportedFacets(queryTree).some(alias => sameTransportedFacetIdentity(alias, widget.anchor)) : treeHasPropertyFilter(queryTree, widget.uri)))) || isSearching || isCountingResults || isLoadingProperties || isLoadingRoles || isLoadingClasses || isLoadingCategoryTree || isLoadingGraphs || (resultsPresentationReady && isLoadingAlphabet) || (groupsPresentationReady && groupValuesLoading) || (recordExecutionReady && (loadingRecordGraphs || loadingRecordAuthors || isLoadingRecordPolicy || isDescribing || isValidatingRecord)) || viewDiscoveryLoading || viewProviderLoading,
    FACET_PAGE_SIZE,
    RECORD_DESCRIPTION_PAGE_SIZE,
    activeBlankNodeTab: blankNodeResponse?.key === currentRecordDescriptionKey ? activeBlankNodeTab : -1,
    activeBreadcrumbIndex,
    activeLeafId,
    activePropertyFilters,
    activeQueryIdentityRef,
    activeRoleFilters,
    activeViewPropertyFilters,
    alphabetCounts,
    alphabetError,
    alphabetIndex,
    alphabetLabelUris,
    alphabetPreflight,
    alphabetQueryXml,
    analysisColumnWidths,
    analysisDefinitions,
    analysisDiscoveryPhase, analysisDiscoveryError, analysisDiscoveryWaiting, retryAnalysisDiscovery,
    analysisError,
    analysisLoading,
    analysisOperationClock: analysisOperationClock ?? undefined,
    analysisRowKeys,
    analysisSelectedKeys,
    analysisSelectionPageKey,
    analysisTable,
    analysisValuesError, analysisProjectionPhase,
    analyzeBreadcrumbTrail,
    analyzeHistogram,
    analyzeTableHeaderNodes,
    applyGraphText,
    applyRecordAsRootValue,
    assistantPendingPrompt,
    assistantPromptDraft,
    assistantPromptIdRef,
    authRestoreIssue,
    authSession,
    personalPoliciesCached,
    personalStoreReady,
    recordStatus,
    autoConfigureFacetCount,
    autoConfiguredFacetKeys,
    availableCompareFacets,
    beginFacetHoverPreview,
    beginRecordHoverPreview,
    bindGraph,
    blankNodeRecords: blankNodeResponse?.key === currentRecordDescriptionKey ? blankNodeResponse.records : [],
    blankNodeGraphQueryXml, blankNodeAnchor,
    recordDescriptionRetrySource: "record",
    bookmarkDescription,
    bookmarkDialogOpen,
    bookmarkImportFileRef,
    bookmarkQueryDebug,
    bookmarkQueryDebugOpen,
    bookmarkSaving,
    bookmarkTagVocabulary,
    bookmarkTags,
    bookmarkTitle,
    bookmarkTitleInputRef,
    browserLogLevel,
    browserLogging,
    categoriesIncomplete,
    categoriesTreeMode,
    setCategoriesTreeMode,
    categoriesWidgetRef,
    categoryPageCount,
    categoryTreeAllCollapsed,
    categoryTreeRoots,
    categoryTreePages,
    selectedCategoryTreeRoots,
    categoryTreeParentKeys,
    centralPaneRef,
    centralTab,
    changeResultsPage,
    changeWidgetTimeout,
    checkSelectedGraphServer,
    checkingEndpointIds,
    chooseFctEndpoint,
    classFacetError,
    classFacetWarning,
    classFacets,
    classesPage,
    clearCacheDialogOpen,
    clearGraph,
    clearTutorialPreview,
    controlsSheetOpen,
    currentFormattedRecordHtml,
    currentRecordDescriptionKey,
    defaultLeftTab,
    deleteBookmarks,
    deleteCurrentQueryHistory,
    deleteHistoryDialogOpen,
    deleteNode: guardedDeleteQueryNode,
    guardedDeleteQueryNode,
    deleteQueryHistory,
    describedProperties,
    describedPropertyCount,
    describedPropertyRows,
    describedRecord,
    describedRecordUri,
    describedRoleCount,
    describedRoleRows,
    discoveredViews,
    ribbonViews,
    recordPerspectiveOffers,
    rootPopulationToggles,
    togglePopulationSource,
    displayedRecord,
    displayedRecordPage,
    displayedRecordPageCount,
    downloadRecordDescribe,
    effectiveCompareFacet,
    effectivePageSize,
    effectiveResultsTotalCount,
    endpointChecksCompleted,
    endpointChecksTotal,
    endpointCheckClock: endpointCheckClock ?? undefined,
    endpointHealthToast,
    endpointMenuError,
    graphRegistryReady,
    graphServerDirectoryHydrated,
    graphHealthReady,
    endpointReadyForQuery,
    endpointStatuses,
    exitEverywhere,
    expandedCategoryNodes,
    expandedUris,
    exportBookmarks,
    refreshImportedHistory: () => {
      setBookmarkCheckRevision(revision => revision + 1);
      if (authSession && queryTree.attributes.addr?.startsWith(`${graphForPrefix(authSession.graphPrefix)}#history@`)) {
        setQueryRefreshRevision(revision => revision + 1);
      }
    },
    facetCandidateCounts,
    facetHoverPreview,
    fctEndpoints,
    fetchedAvatarUrl,
    findEndpointsEnabled,
    focusListOrder,
    focusWidgetsSuppressed,
    formatHistoryAction,
    formattedRecordButtonsHtml,
    formattedRecordContainerRef,
    graphAlreadySelected,
    graphAutoFill,
    graphFieldEditing,
    graphFacets,
    graphHasMore,
    graphInfo,
    graphInfoOpen,
    graphListSparql,
    graphListError,
    graphPageCount,
    graphProbe,
    graphProbeIdentity,
    graphSort,
    graphSortPickerExpanded,
    graphText,
    graphsPage,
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
    groupedPersonalFacetUri,
    groupedRoleUri,
    handleFacetShiftClick,
    handleFetchProfile,
    handleRetryPersonalInitialization,
    cancelPersonalInitialization: personalInitialization.cancel,
    handleLoginSubmit,
    handlePropertyCheckboxChange,
    configureSelectedProperties,
    configureSelectedRoles,
    commitConfigureFacetChanges,
    handleRoleCheckboxChange,
    handleTestConnection,
    histogramColumns,
    historyActionItems,
    historyActionMenu,
    historyBookmarkId,
    historyHasNewer,
    historyHasOlder,
    historyHoverTimerRef,
    historyNavigationPending,
    historyVisitIdRef,
    historyVisitQueryRef,
    historyWriteQueueRef,
    ensureHistoryVisitForBookmark,
    hoveredFacetKey,
    importBookmarks,
    initialBrowseTriggered,
    invokeRecordService,
    isCheckingEndpoints,
    isCompareAnalysis,
    isDeletingCurrentHistory,
    isDeletingHistory,
    isDescribing,
    isFormattingRecord,
    isExportingBookmarks,
    isFacetExcluded,
    isFetchingAvatar,
    isGroupByCategory,
    isImportingBookmarks,
    isLoadingAlphabet,
    isLoadingCategoryTree,
    isLoadingClasses,
    isLoadingGraphs,
    isLoadingHistoryQuery,
    historyLoadingTarget,
    isLoadingProperties,
    isLoadingRecordPolicy,
    isLoadingRoles,
    isQueryBookmarked: verifiedQueryBookmarked,
    isRdfLoaderOpen,
    isRdfLoading,
    isRefreshingFailedEndpoint,
    isRootView,
    isSearching,
    isValidatingRecord,
    leftPanelLimit,
    leftWidgetLimits,
    setLeftWidgetLimit,
    liveQueryHasText,
    loadHistoryQuery,
    selectPerspective,
    openPerspectiveFromRecord,
    loadingRecordAuthors,
    loadingRecordGraphs,
    localStorageUsageBytes,
    loginDialogOpen,
    loginError,
    loginGraphPrefix,
    loginGraphStore,
    loginOauthProfileUrl,
    loginOauthToken,
    loginOauthUserName,
    loginPassword,
    loginShowPassword,
    loginTab,
    loginTesting,
    loginUsername,
    loginWebIdUri,
    manualRecordFormatSelectionRef,
    matchingBookmarkId,
    navigateIntoRelationship,
    navigateFacetHeaderToProperty,
    navigateQueryHistory,
    navigateResultBadge,
    navigateToPropertyPath,
    navigatePropertyUsage,
    openGraphInfo,
    openRecordPropertyUri,
    addRecordPropertyFacet,
    orderResults,
    pagedUnselectedClasses,
    panelLimitsOpen,
    pendingCenterBatchLimit,
    pendingGroupsBatchLimit,
    pendingHistoryVisitRef,
    pendingLeftPanelLimit,
    pendingRecordDescriptionLimit,
    personalRoleFacetNodes,
    personalSparqlEndpoint,
    personalWidgets,
    preferredAlphabetLanguage,
    languageOverride,
    addLanguageToShareUrl,
    removeLanguageFromShareUrl,
    prefixSource,
    prefixStatus,
    prettyQueryXml,
    propertiesPage,
    propertyFacetError,
    propertyFacetWarning,
    propertyFacets,
    queryRefreshRevision,
    querySourceFormat,
    queryTree,
    replaceQueryTree,
    queryTreeHeightDbRef,
    queryTreeHeightPercent,
    queryTreeOpen,
    queryWithoutPagingXml,
    configurePropertyKind, setConfigurePropertyKind, configureRoleKind, setConfigureRoleKind,
    queryXml,
    applyLiveQueryXml,
    populationExecutionXml,
    classFacetQueryXml,
    rdfSourceUrl,
    rdfTargetGraph,
    readyAnalysisValues,
    recordAuthorError,
    recordAuthors,
    recordControlsOpen,
    recordDebug,
    recordDescribeIncomplete,
    recordDescriptionError,
    recordDescriptionPageSize,
    recordDescriptionQueryLimit,
    recordDescriptionSnapshot,
    recordFormatEnabled,
    recordFormatError,
    recordFormatMenuOpen,
    recordFormatPreferenceKey,
    recordFormatPinned, setRecordFormatPinned, recordFormatMemoryEnabled, captureRecordFormatMode,
    recordFormatPreferenceLoaded,
    recordFormatPreviews,
    recordGraphError,
    recordGraphOptions,
    recordGraphs,
    recordPolicies,
    recordPolicy,
    recordPolicyCheckedUri,
    recordPolicyError,
    recordRootDebugQuery,
    recordServiceArguments,
    recordServiceDom,
    recordServiceResults,
    recordServiceTab,
    recordServices,
    recordValidation,
    refreshFailedEndpointAndRetry,
    refreshMaestroPage,
    cancelMaestroPage,
    refreshQuery,
    renderQueryNode,
    renderValueReferenceDialog,
    facetRequestSnapshot,
    facetRequests,
    categoryTreeClock,
    resultsOperationClock,
    alphabetOperationClock,
    groupValuesOperationClock,
    highlightProviderQueryNode,bindProviderQueryResource,
    pickingReferenceTarget,
    valueReferenceError,
    captureReferenceTargetClick,
    cancelReferenceTargetPick: referencePicker.cancelPicking,
    resetQuery: resetHomeQuery,
    startCategoryNameSearch,
    restoreHistoryActionItem,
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
    roleFacetError,
    roleFacetWarning,
    roleFacets,
    roleWidgetCardRefs,
    roleWidgetStatuses,
    rolesPage,
    runAutoConfigure,
    scrollToGroupForFacetValue,
    search,
    searchError,
    searchNode,
    selectedNamePropertyUris,
    selectedAnalysisUri,
    selectedClassDisplayFacets,
    selectedClasses,
    selectedEndpointId,
    selectedEndpointStatus,
    selectedGroupByOption,
    selectedGroupRecord,
    selectedProperties,
    selectedRecordAuthor,
    selectedRecordCategory,
    recordFacetsOnly,
    includeLinkedData, linkedDataImportGraph, linkedDataImportError,
    selectedRecordGraph,
    selectedRecordTemplateUri,
    selectedRecordTermType,
    selectedResult,
    selectedRoles,
    selectedUri, recordIdentityPending, recordSelectionCleared, selectBrowseResult,
    selectedView,
    selectedViewUri,
    setActiveBlankNodeTab,
    chooseBlankNodeSibling,
    setAnalysisSelection,
    setAnalyzeHistogram,
    setAssistantPendingPrompt,
    setAssistantPromptDraft,
    setAuthRestoreIssue,
    setAuthSession,
    setAutoConfiguredFacetKeys,
    setBookmarkCheckRevision,
    setBookmarkDescription,
    setBookmarkDialogOpen,
    setBookmarkQueryDebugOpen,
    setBookmarkSaving,
    setBookmarkTagVocabulary,
    setBookmarkTags,
    setBookmarkTitle,
    setBrowserLogLevel,
    setBrowserLogging,
    setCentralTab,
    setClassesPage,
    setClearCacheDialogOpen,
    setCompareFacet,
    setControlsSheetOpen,
    setDefaultLeftTab,
    setDeleteHistoryDialogOpen,
    setDescribedRecord,
    setEndpointHealthToast,
    setEndpointReloadRevision,
    setExpandedCategoryNodes,
    setExpandedUris,
    setExplicitBlankNodeAnchor,
    setFacetAutofillCandidates,
    setFacetUsageRevision,
    setFindEndpointsEnabled,
    setFocusListOrder,
    setFormattedRecordButtonsHtml,
    setFormattedRecordHtml,
    setGraphAutoFill,
    setGraphFieldEditing,
    setGraphInfoOpen,
    setGraphSort,
    setGraphSortPickerExpanded,
    setGraphText,
    setGraphsPage,
    setGroupBatchOffset: setGroupBatchOffsetFromUi,
    setGroupBatchSize: setGroupBatchSizeFromUi,
    setGroupByPropertyUri,
    setGroupHasMoreBatches,
    setGroupUiPage,
    setGroupValues,
    setHistoryBookmarkId,
    setHoveredFacetKey,
    setIsRdfLoaderOpen,
    setIsRdfLoading,
    setLocalStorageUsageBytes,
    setLoginDialogOpen,
    setLoginGraphPrefix,
    setLoginGraphStore,
    setLoginOauthProfileUrl,
    setLoginOauthToken,
    setLoginOauthUserName,
    setLoginPassword,
    setLoginShowPassword,
    setLoginTab,
    setLoginUsername,
    setLoginWebIdUri,
    setNodeAttribute,
    setOrderResults,
    setPanelLimitsOpen,
    setPendingCenterBatchLimit,
    setPendingGroupsBatchLimit,
    setPendingLeftPanelLimit,
    setPendingRecordDescriptionLimit,
    setPersonalPoliciesReady,
    setPersonalPoliciesSeedError,
    setPersonalWidgets,
    setPreferredAlphabetLanguage,
    setPrefixSource,
    setPropertiesPage,
    setPropertyValue,
    removeProperty,
    getPropertyPath,
    setRootSearchExpanded,
    setQueryAttribute,
    setQuerySourceFormat,
    setQueryTreeHeightPercent,
    setQueryTreeOpen,
    setRdfSourceUrl,
    setRdfTargetGraph,
    setRecordControlsOpen,
    setRecordDescriptionPage,
    setRecordDescriptionPageSize,
    setRecordDescriptionSnapshot,
    setRecordFormatEnabled,
    setRecordFormatError,
    setRecordFormatMenuOpen,
    setRecordPolicy,
    setRecordServiceTab,
    setRecordValidation,
    setResults,
    setResultsPage,
    setResultsPageSize,
    setResultsUiPage,
    analysisSortCarrierId,
    analysisSort,
    analysisSorts,
    setAnalysisSort,
    setRoleValue,
    setRoleWidgetStatuses,
    setRolesPage,
    setSearch,
    setSearchPipelineRun,
    setSelectedAnalysisUri,
    setSelectedFacet,
    setSelectedRecordAuthor,
    setSelectedRecordCategory,
    setRecordFacetsOnly,
    setIncludeLinkedData, setLinkedDataImportGraph, setLinkedDataImportError,
    setSelectedRecordGraph,
    setSelectedRecordTemplateUri,
    setSelectedUri,
    setSelectedViewUri,
    setShareLinkCopied,
    setShowResultBadges,
    setTimeoutEditorOpen,
    setTutorialMode,
    setViewProvider,
    selectViewProvider,
    navigateWorkspaceTab,
    openPinnedShareUrl,
    returnToPreviousContext,
    setViewPanel,
    setWidgetTimeouts,
    setWorkspaceTab,
    shareLinkCopied,
    shiftKeyDown,
    // The Overview compares ALL predicates offered by the root name dropdown,
    // never just the predicates checked for search.
    overviewNameProperties: labelPredicates.filter(property => property.isLabel),
    showClassResults,
    showConfigureProperties,
    showConfigureRoles,
    showPropertiesSpinner,
    showResultBadges,
    showRolesSpinner,
    sourceSparql,
    sparqlExecutionAddr,
    ribbonInspectorAnalysisClasses: JSON.parse(analyzeClassKey) as string[],
    ribbonInspectorProviders,
    startHistoryActionHover,
    stopHistoryActionHover,
    timeoutEditorOpen,
    toggleAnalysisRow,
    toggleClass,
    tutorialBreadcrumbPath,
    transportedPreviewIds,
    transportedPreviewTone,
    transportedFocusAtRoot,
    hoveredTransportedAnchor,
    setHoveredTransportedTargetId,
    toggleTransportedAnchorAt,
    tutorialMode,
    uriNode,
    urlStateInitialized,
    urlRestoreError,
    queryWorkspaceId,
    foregroundCoordinator: queryViewController,
    foregroundOwner,
    foregroundGeneration: viewActorSnapshot.context.generation,
    sharedExecutionReady,
    restoredViewFallback,
    restoredViewDestination: restoredViewDestinationPath(restoredViewWait.context.target, uri => {
      // No lookup: built-in or already-present ribbon metadata only.
      return viewRibbonLabel(uri) || analysisRibbonLabel(uri);
    }),
    restoredViewWaitMode: restoredViewWait.context.mode,
    restoredViewAuthenticated: accessSnapshot.value === "signedIn" && Boolean(accessSnapshot.context.sessionKey),
    connectForRestoredView,
    restoredViewWaiting,
    restoredViewWaitRemaining: restoredViewWait.context.remaining,
    waitForRestoredView,
    dismissRestoredViewFallback,
    validateSelectedRecord,
    viewDiscoveryError,
    viewDiscoveryLoading,
    viewDiscoveryClock: viewDiscoveryController.getClock() ?? undefined,
    viewDiscoveryWaiting,
    viewDiscoveryStage,
    viewProvider,
    enterViewFeatures,
    toggleLiveStatusFilter,
    togglePolicyStatusFilter,
    viewProviderCount,
    viewProviderError,
    viewProviderHtml,
    policyApprovalRevision,
    setPolicyApprovalRevision,
    queryContextReady,
    queryContextLoading: queryContext.loading,
    queryContextClock: queryContextController.getClock() ?? undefined,
    queryContextReport: queryContext.report,
    queryContextError: queryContext.error,
    queryMatchedProviders: queryContext.matchedProviders,
    viewProviderLoading,
    kanbanGroupingOptions, kanbanGroupKey, setKanbanGroupChoice, kanbanMoveCard,
    viewHtml,
    viewRenderPhase,perspectivePageReady,
    viewRenderClock: viewRenderController.getClock() ?? undefined,
    providerComputationContextKey: foregroundCapabilities.computationKey,
    providerFurnitureKey: foregroundCapabilities.furnitureKey,
    foregroundCapabilities,
    authorizedView: foregroundCapabilities.provider,
    ribbonDiscoveryLimits,setRibbonDiscoveryLimit,
    viewPanel,
    viewRenderError,
    visibleClassDisplayFacets,
    unselectedClassDisplayFacets,
    visibleGroupValues,
    visibleResultsPage,
    graphServerViewRows: perspectivePageReady ? viewRenderResult.graphRows : [],
    viewServerSoftware, viewServerDescriptions, viewDomainRanks,
    widgetTimeouts,
    queryConcurrency,
    changeQueryConcurrency,
    workspaceTab,
    findPropertyPathNode,
    personalWidgetCardRefs,
    setFacetCandidateCounts,
    ActiveSignalIcon,
    activeBreadcrumbButtonRef,
    boundValueLabel,
    boundValueNodes,
    breadcrumbBadgeMode,
    breadcrumbPreviewPendingIds,
    breadcrumbPreviewSummaries,
    classBreadcrumbLabels,
    compactIri,
    getBreadcrumbSiblings,
    handleBreadcrumbClick,
    handleRootBreadcrumbClick,
    pasteRecentRootClipboard,
    hoveredBreadcrumbBadgeId,
    namePropertyMenuOpen,
    openBreadcrumbDropdownId,
    popBreadcrumbOrBinding,
    renderBreadcrumbMenuHeader,
    renderBreadcrumbNodeMenuItem,
    rootBadgePossessive,
    rootLabelPossessive,
    rootBreadcrumb,
    rootKeyboardUnfurlRef,
    rootSearchExpanded,
    rootAutocompleteInspectorOpen,
    rootAutocompleteInspection,
    setRootAutocompleteInspectorOpen,
    rootSearchText,
    rootUriLabel,
    rootUriValues,
    searchInputGroup,
    setTextSearchMode,
    signalPickerExpanded,
    setSignalPickerExpanded,
    setHoveredBreadcrumbBadgeId,
    setOpenBreadcrumbDropdownId,
    signalOptions,
    textSearchMode,
    toggleBreadcrumbBadgeMode,
    tutorialBreadcrumbTargetId,
  };
}

export type WorkspaceController = ReturnType<typeof useWorkspaceController>;
