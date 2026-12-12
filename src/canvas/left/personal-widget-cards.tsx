"use client";
import { getPredicateDatatypeEvidenceSync, initializeMaestroStorage, subscribePredicateDatatypeRegistry, getPredicateDatatypeRegistryRevision } from "@/lib/maestro-storage";
import { facetButtonFactory, completeFacetButton } from "@/components/ui/facet-button-factory";
import { FacetDecorationControl, FacetItemDecoration, hasFacetDecorationAction, useFacetDecorationRegistry } from "@/lib/facet-decoration-contract";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { ErrorDetails } from "@/components/ui/error-details";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { OrUidLabel } from "@/components/ui/or-uid-label";
import { NumericFacetContent, compileNumericFacetDomain } from "@/canvas/left/personal-numeric-facet";
import { NamedRegexCreateButton, NamedRegexList } from "@/canvas/left/named-regex-facet";
import { FacetProviderIndicator, FacetProviderProgress } from "@/canvas/diagnostics/facet-provider-progress";
import type { FacetProviderActivity } from "@/lib/app-lifecycle/facet-provider-progress";
import { PersonalFacetButtonTray } from "@/canvas/left/derived-facet-button";
import { PersonalTagCloud } from "@/canvas/left/personal-tag-cloud";
import { formatNumericFacetLabels } from "@/lib/numeric-facet-format";
import { isCoercibleNumericLexical } from "@/lib/virtuoso-numeric-coercion";
import { TemporalFacetContent, type TemporalFacetProvider, type NumericFacetProvider, type TagCloudFacetProvider } from "@/canvas/left/personal-date-facet";

import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { fctTermKey, facetValueKey, groupValueBinding, distinctFacetValues, facetMembershipCount, type FctResult } from "@/canvas/utils/fct-response";
import { personalFacetInspectorQueries } from "@/canvas/left/filter";
import { GROUP_BY_FACET_HIGHLIGHT_CLASSES } from "@/canvas/utils/query-controller";

import maestroLanguages from "@/data/maestro-languages.json";

import { toLabel } from "@/lib/uri-labels";
import { shortenCount } from "@/lib/utils";
import { facetPropertyLabel } from "@/lib/facet-property-label";
import { dynamicUiComponentUrn } from "@/lib/maestro-ui-component-ids";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ProviderIcon } from "@/components/ui/provider-icon";
import { ButtonGroup } from "@/components/ui/button-group";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover } from "@base-ui/react/popover";

import { Bot, CircleSlash, Trash2, UsersRound, Code2, Palette, Regex, Braces, Pickaxe, ExternalLink, Tag, Plus } from "lucide-react";

import hljs from "highlight.js/lib/core";
import xmlLanguage from "highlight.js/lib/languages/xml";
import sqlLanguage from "highlight.js/lib/languages/sql";
import { ordinaryFctExecutionTree } from "@/lib/fct-execution-tree";
import { compileFctXmlToSparql } from "@/lib/fct-sparql-translator";
import { serializeFctQuery, createPersonalFacetValuesQuery } from "@/lib/fct-query-api";
import { activeTransportedFacets, sameTransportedFacetIdentity } from "@/lib/fct-facet-alias";
import type { FctQueryNode } from "@/lib/fct-query-api";

hljs.registerLanguage("xml", xmlLanguage);
// SPARQL shares enough query syntax with SQL for useful keyword/string highlighting.
hljs.registerLanguage("sparql", sqlLanguage);

const MAESTRO_ALPHABET_LANGUAGES = maestroLanguages;
function isStringLiteralDatatype(datatype: string): boolean {
  const value = datatype.toLowerCase();
  const xsd = "http://www.w3.org/2001/XMLSchema#";
  return value === "string" ||
    value === "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString" ||
    value === "http://www.openlinksw.com/schemas/facets/dtp/plainstring" ||
    (value.startsWith(xsd) && ["string","normalizedstring","token","language","name","ncname","nmtoken"].includes(value.slice(xsd.length)));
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
/** Image is a facet value kind, not a new FCT term type. Keep the RDF term
 * untouched and infer presentation only from an image MIME datatype or a
 * conventional image filename suffix. A generic URL is never sufficient. */
function imageFacetSource(value: FctResult): string | null {
  const lexical = value.uri;
  const datatype = (value.datatype ?? "").toLowerCase();
  const mimeImage = datatype.startsWith("image/");
  const path = lexical.split(/[?#]/, 1)[0];
  if (!mimeImage && !/\\.(?:apng|avif|bmp|gif|jpe?g|png|svg|tiff?|webp)$/i.test(path)) return null;
  // Only browser-fetchable web origins are rendered. Other absolute RDF IRIs
  // remain image-kind values, but are not handed to the browser as img sources.
  try {
    const url = new URL(lexical);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}



import type { PersonalWidgetCardsWorkspace } from "@/canvas/controllers/workspace-interfaces";
export function PersonalWidgetCards({workspace, layout, temporal}: { workspace: PersonalWidgetCardsWorkspace; layout: "column" | "grid"; temporal?: {
  providers: Map<string, TemporalFacetProvider[]>;
  activity?: FacetProviderActivity;
  tagsResolved?: boolean;
  discoveryQueries?: readonly import("@/lib/app-lifecycle/providers").FacetDiscoveryQuery[];
  participating?: ReadonlySet<string>;
  potential?: ReadonlySet<string>;
  requests?: ReadonlyMap<string, import("@/lib/app-lifecycle/facet-requests").PersonalFacetRequest>;
  progressEnabled?: boolean;
  scopeNodes: FctQueryNode[];
  queryXml: string;
  onRangeChange: (property: string, start: string, end: string, selection?: { resolution: "years" | "months" | "weeks" | "days"; cell: string }) => void;
  numericProviders?: NumericFacetProvider[];
  tagCloudProviders?: Map<string, TagCloudFacetProvider>;
  onNumericRangeChange?: (property: string, start: string, end: string, nodeId?: string) => void;
} }): ReactNode {
  useSyncExternalStore(subscribePredicateDatatypeRegistry, getPredicateDatatypeRegistryRevision, getPredicateDatatypeRegistryRevision);
  useEffect(() => { void initializeMaestroStorage(); }, []);
  useFacetDecorationRegistry();
  const [providerFeatures, setProviderFeatures] = useState<Record<string, boolean>>({});
  const [providerMenuOpen,setProviderMenuOpen]=useState<string | null>(null);
  const [selectedProviders,setSelectedProviders]=useState<Record<string,string>>({});
  const [tagCloudInspectorQueries,setTagCloudInspectorQueries]=useState<Record<string,string>>({});
  // Personal means configured by the person, not stored in their personal RDF
  // graph. Public FCT facets work when signed out; only mui:Providers and
  // personal-store actions are gated by the XState access capability.
  const { FACET_PAGE_SIZE, activeLeafId, activePropertyFilters, autoConfiguredFacetKeys, beginFacetHoverPreview, clearTutorialPreview, guardedDeleteQueryNode, endpointReadyForQuery, facetHoverPreview, groupByOptions, navigateIntoRelationship, navigateToPropertyPath, personalWidgetCardRefs, personalWidgets, queryTree, scrollToGroupForFacetValue, setCentralTab, setGroupByPropertyUri, setNodeAttribute, setPropertyValue, workspaceTab } = workspace;
    return (
      <div
        className={
          layout === "column"
            ? "flex flex-col gap-3"
            : "grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        }
      >
        {personalWidgets.filter(widget => !(Boolean(workspace.viewProvider) && widget.uri === "gttp://ggg.maestro.ecosys/ns/ui#status"))
          // A ribbon/query replacement is synchronous; widget reconciliation is
          // an effect. Do not compile an old transported anchor against a new
          // History/Bookmarks query during the intervening render.
          .flatMap(widget => {
            if (!widget.anchor) return [widget];
            const current = activeTransportedFacets(queryTree).find(alias =>
              sameTransportedFacetIdentity(alias, widget.anchor));
            return current ? [{...widget, anchor: current}] : [];
          }).map((widget) => {
          // A rendered facet in the FCT scope is addressable by the same ID
          // serialized on its <property> node. Unbound discovery suggestions
          // have no query node and must not fabricate one.
          const widgetKey = widget.key ?? widget.uri;
          const alias = widget.anchor;
          const boundNode = alias?.target ?? activePropertyFilters.find(node => node.id === widgetKey) ?? activePropertyFilters.find(node => node.name === "property" && node.attributes.iri === widget.uri);
          const valueRelationship = {
            direction: boundNode?.name === "property-of" ? "reverse" as const : "forward" as const,
            nodeId: boundNode?.id,
            href: alias?.href,
          };
          const changeFacetValue = (binding: {text:string; datatype?:string; lang?:string}, checked: boolean) =>
            setPropertyValue(activeLeafId, widget.uri, binding, checked, boundNode?.id);
          const componentId = alias ? dynamicUiComponentUrn("property", alias.id)
            : boundNode ? dynamicUiComponentUrn("property", boundNode.id) : undefined;
          const predicateDatatypeEvidence = getPredicateDatatypeEvidenceSync(widget.uri);
          const predicateDatatypes = [...predicateDatatypeEvidence.original, ...predicateDatatypeEvidence.discovered];
          const isStringFacet = (boundNode?.children ?? []).some(node => node.name === "value" && node.attributes.op === "regex") ||
            predicateDatatypes.some(isStringLiteralDatatype);
          const groupOptionKey = alias ? `alias:${alias.id}` : `forward:${widget.uri}`;
          const isGroupByFacet = workspaceTab === "browse" && workspace.groupByPropertyUri === groupOptionKey;
          const canGroupByFacet = workspaceTab === "browse" && groupByOptions.some((option) => option.key === groupOptionKey);
          const inspectorXml = widget.valuesQueryXml ?? serializeFctQuery(createPersonalFacetValuesQuery(queryTree, widget.uri, valueRelationship.direction,
            { limit: workspace.leftWidgetLimits.personalFacets, offset: 0 }, undefined, valueRelationship.href));
          const numericProviders = (temporal?.numericProviders ?? []).filter(provider =>
            (boundNode?.id ? provider.eligibleNodes?.includes(boundNode.id) ?? false : provider.eligibleProperties?.includes(widget.uri)) &&
            provider.projections.some(p => p.alias === "min") &&
            provider.projections.some(p => p.alias === "max"));
          // The datatype probe is over the complete list scope, not the visible page.
          // Verify the actual relocated view is on the same canonical relationship.
          const evidenceDoc = widget.nativeFiniteEvidence && widget.valuesQueryXml && widget.datatypeEvidenceScope === temporal?.queryXml && widget.datatypeEvidenceScope === serializeFctQuery(ordinaryFctExecutionTree(queryTree)) && !widget.loading && !widget.error && !alias && boundNode &&
            new DOMParser().parseFromString(widget.valuesQueryXml, "application/xml");
          const evidenceView = evidenceDoc ? Array.from(evidenceDoc.getElementsByTagName("*")).find(node=>node.localName==="view") : undefined;
          const nativeFiniteScope = !!boundNode && evidenceView?.parentElement?.getAttribute("id") === boundNode.id;
          const discoveryQueries = temporal?.participating?.has(widget.uri) ? temporal.discoveryQueries ?? [] : [];
          const tagCloudCandidate = temporal?.tagCloudProviders?.get(widget.uri);
          const temporalProviders = temporal?.providers.get(widget.uri) ?? [];
          const providerChoices = [
            ...(tagCloudCandidate ? [{key:"tag-cloud|"+tagCloudCandidate.uri,family:"tag-cloud" as const,uri:tagCloudCandidate.uri,label:"Tag cloud",icon:tagCloudCandidate.icon}] : []),
            ...temporalProviders.map(item=>({key:"temporal|"+item.uri,family:"temporal" as const,uri:item.uri,label:item.label || "Date/time range",icon:item.icon})),
            ...(temporal?.onNumericRangeChange ? numericProviders.map(item=>({key:"numeric|"+item.uri,family:"numeric" as const,uri:item.uri,label:toLabel(item.uri),icon:item.icon})) : []),
          ];
          const selectedProviderChoice = providerChoices.find(item=>item.key===selectedProviders[widgetKey + "|provider"]) ?? providerChoices[0];
          const tagCloudProvider = selectedProviderChoice?.family === "tag-cloud" ? tagCloudCandidate : undefined;
          const temporalProvider = selectedProviderChoice?.family === "temporal"
            ? temporalProviders.find(item=>item.uri===selectedProviderChoice.uri) : undefined;
          const numericProvider = selectedProviderChoice?.family === "numeric"
            ? numericProviders.find(item=>item.uri===selectedProviderChoice.uri) : undefined;
          const providerDiscoveryQueries = discoveryQueries.filter(item =>
            selectedProviderChoice?.family === "tag-cloud" ? item.id === "tag-cloud"
              : selectedProviderChoice?.family === "temporal" ? item.id === "calendar-path" || item.id === "calendar-datatype"
                : selectedProviderChoice?.family === "numeric" ? item.id === "numeric" : false);
          const numericDomain = numericProvider ? compileNumericFacetDomain(queryTree, widget.uri, numericProvider, boundNode, nativeFiniteScope) : null;
          // Datatype evidence precedes provider selection; an empty or failed
          // provider discovery must not hide the diagnostic that explains it.
          const datatypeSparql = (()=>{try{return compileFctXmlToSparql(inspectorXml).datatypeEvidenceQuery;}catch{return undefined;}})();
          const providerFeatureKey = selectedProviderChoice ? widgetKey + "|" + selectedProviderChoice.key : "";
          const providerEnabled = Boolean(selectedProviderChoice) && providerFeatures[providerFeatureKey] !== false;
          const provider = providerEnabled ? selectedProviderChoice?.uri ?? "" : "";
          const toggleSelectedProvider = () => setProviderFeatures(current=>({...current,[providerFeatureKey]:!providerEnabled}));
          const providerTrigger = selectedProviderChoice ? completeFacetButton(facetButtonFactory(
            <span className="inline-flex min-w-0 items-center gap-1">
              <ProviderIcon name={selectedProviderChoice.icon} fallbackName="sliders-horizontal" className="size-3.5 shrink-0"/>
              <span className="max-w-32 truncate text-xs">{selectedProviderChoice.label}</span>
            </span>
          ), {"type":"button", "onMouseEnter":(()=>providerChoices.length>1&&setProviderMenuOpen(widgetKey+"|provider")),
            "onFocus":(()=>providerChoices.length>1&&setProviderMenuOpen(widgetKey+"|provider")),
            "onClick":toggleSelectedProvider,
            "aria-label":("Toggle Personal facet provider: "+selectedProviderChoice.label), "aria-pressed":(providerEnabled),
            "title":("Toggle "+selectedProviderChoice.label+(providerChoices.length>1?"; hover or focus to choose provider":""))}) : null;
          const providerToggleAction = selectedProviderChoice ? {
            id:"mui:provider",
            label:(providerEnabled ? "Disable " : "Enable ") + selectedProviderChoice.label,
            icon:<ProviderIcon name={selectedProviderChoice.icon} fallbackName="sliders-horizontal" className="size-4" aria-hidden="true"/>,
            pressed:providerEnabled,
            onSelect:toggleSelectedProvider,
            render:providerChoices.length>1 ? <Popover.Root open={providerMenuOpen===widgetKey+"|provider"} onOpenChange={open=>setProviderMenuOpen(open?widgetKey+"|provider":null)}>
              <Popover.Trigger render={providerTrigger!}/>
              <Popover.Portal>
                <Popover.Positioner side="bottom" align="end" sideOffset={4}>
                  <Popover.Popup className="z-50 min-w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md outline-none">
                    <ButtonGroup orientation="vertical" aria-label="Personal facet providers" className="w-full">
                      {providerChoices.map(item=><button key={item.key} type="button"
                        aria-pressed={item.key===selectedProviderChoice.key}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none transition-colors hover:bg-accent focus-visible:bg-accent aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                        onClick={()=>{
                          setSelectedProviders(current=>({...current,[widgetKey+"|provider"]:item.key}));
                          setProviderMenuOpen(null);
                        }}>
                        <ProviderIcon name={item.icon} fallbackName="sliders-horizontal" className="size-3.5 shrink-0"/>
                        <span>{item.label}</span>
                      </button>)}
                    </ButtonGroup>
                  </Popover.Popup>
                </Popover.Positioner>
              </Popover.Portal>
            </Popover.Root> : providerTrigger,
          } : null;
          const observed=temporal?.requests?.get(widgetKey);
          const dataPhase=observed?.scope===temporal?.queryXml ? observed?.phase : undefined;
          const waitingForData=dataPhase === "failed" || dataPhase === "cancelled" ? false : widget.loading || Boolean(dataPhase && ["preloading","queued","running"].includes(dataPhase));
          return (
          <FacetProviderProgress key={widgetKey} activity={temporal?.activity && { ...temporal.activity,
            potential: temporal.potential?.has(widget.uri), requirePreflight: true,
            discovering: temporal.activity.discovering && !(temporal.tagsResolved && temporal.tagCloudProviders?.has(widget.uri)) }}
            enabled={Boolean(temporal?.progressEnabled && temporal.participating?.has(widget.uri) && !widget.error)}
            provider={provider} waitingForData={waitingForData} dataPhase={dataPhase??(widget.loading ? "preloading" : widget.error ? "failed" : "ready")}>
          <article
            id={componentId}
            key={widgetKey}
            ref={(element) => { if (element) personalWidgetCardRefs.current.set(widgetKey, element); else personalWidgetCardRefs.current.delete(widgetKey); }}
            className={`flex min-w-0 flex-col ${isGroupByFacet ? `rounded-md border ${GROUP_BY_FACET_HIGHLIGHT_CLASSES.split(" ").filter((c) => c.startsWith("border-") || c.startsWith("dark:border-")).join(" ")}` : facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward" ? "rounded-md" : ""}`}
            style={facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward"
              ? { boxShadow: "inset 0 0 0 1px rgb(168 85 247 / 0.85)", borderRadius: "0.375rem", ...(isGroupByFacet ? { borderColor: "rgb(168 85 247 / 0.9)" } : {}) }
              : undefined}
          >
            <header className={`group/header flex flex-col border-b px-3 py-2 ${isGroupByFacet ? `rounded-t-md ${GROUP_BY_FACET_HIGHLIGHT_CLASSES}` : ""} ${facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward" ? "border-purple-500/80" : ""}`}>
              <div className="flex w-full min-w-0 items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                  <IncompleteWidgetIndicator source={`personal:${widgetKey}`} />
                  <Tooltip><TooltipTrigger render={<button
                    type="button"
                    className={`inline-flex items-center gap-1 break-words text-left text-sm font-semibold underline-offset-2 hover:underline cursor-pointer ${facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward" ? "text-purple-700 dark:text-purple-300" : "text-inherit"}`}
                    onMouseEnter={() => beginFacetHoverPreview(widget.uri, "forward", facetPropertyLabel(widget.uri), "personal")}
                    onMouseLeave={clearTutorialPreview}
                    onClick={() => {
                      clearTutorialPreview();
                      // Navigate the exact relationship occurrence beside the active <view>.
                      // Looking up an IRI globally can accidentally select an ancestor
                      // when nested facets repeat the same predicate (skos:broader).
                      if (boundNode) navigateToPropertyPath(boundNode.id);
                      else navigateIntoRelationship(widget.uri, "forward");
                    }}
                  >
                    {alias && <ExternalLink className="inline size-4 shrink-0 text-muted-foreground" aria-label="Transported facet" />}
                    {isGroupByFacet && <UsersRound className="inline size-4 shrink-0" aria-label="Group by" />}
                    {widget.excluded && <CircleSlash className="inline size-3.5 shrink-0" aria-label="Excluded" />}
                    {Boolean(boundNode?.attributes.derive) && <Pickaxe className="inline size-3.5 shrink-0" aria-label="Derived facet" />}
                    {alias ? widget.label : <OrUidLabel uid={boundNode?.attributes.uid}>{boundNode?.attributes.label || facetPropertyLabel(widget.uri)}</OrUidLabel>}
                  </button>} /><TooltipContent>{`Navigate to ${widget.excluded ? `Excluded: ${facetPropertyLabel(widget.uri)}` : facetPropertyLabel(widget.uri)} scope`}</TooltipContent></Tooltip>
                  <FacetProviderIndicator />
                  {autoConfiguredFacetKeys.has(`property::${widget.uri}`) && (
                    <Bot className="size-3.5 text-muted-foreground" aria-label="Auto-configured" />
                  )}
                  <PersonalFacetButtonTray source={boundNode} fctEndpoints={workspace.fctEndpoints} pageTerms={workspace.visibleResultsPage.filter(item=>item.termType!=="bnode").slice(0,100).map(item=>({
                    type:item.termType==="literal"?"literal":"uri", value:item.uri,
                    ...(item.datatype?{datatype:item.datatype}:{}), ...(item.lang?{"xml:lang":item.lang}:{})
                  }))} approvalRevision={workspace.policyApprovalRevision}
                    coordinator={workspace.foregroundCoordinator} scope={workspace.foregroundOwner}
                    generation={workspace.foregroundGeneration} foregroundReady={workspace.foregroundCapabilities.facets}
                    sessionKey={workspace.accessController.getSnapshot().context.sessionKey}
                    sessionActive={workspace.accessCapabilities.canUsePersonalStore} actions={[
                    ...(providerToggleAction ? [providerToggleAction] : []),
                     { id: "inspector", label: "Inspect facet query", icon: <Code2 className="size-4"/>, render: <QueryInspectorButton
                      query={inspectorXml}
                      filename={`facet-${facetPropertyLabel(widget.uri).replace(/[^a-z0-9_-]+/gi, "-")}.xml`}
                      codeOwner={`Personal facet: ${facetPropertyLabel(widget.uri)}`}
                      codeDescription="FCT and SPARQL used to retrieve values and provider metadata for this predicate."
                      language="xml"
                      primaryTabLabel="XML"
                      executionScope={{tab:"shared",ribbon:"query"}}
                      extraQueries={[...personalFacetInspectorQueries(inspectorXml, widget.valuesQuerySparql), ...(selectedProviderChoice?.family === "tag-cloud" && providerEnabled && tagCloudInspectorQueries[widgetKey] ? [{id:"tag-cloud-cooccurring-sparql",label:"Tag Cloud SPARQL",query:tagCloudInspectorQueries[widgetKey],filename:"tag-cloud-cooccurring.sparql",language:"sparql" as const,addr:queryTree.attributes.addr}] : []), ...(numericDomain ? [
                        { id:"numeric-domain-xml", label:"Numeric XML", query:numericDomain.xml, filename:"numeric-domain.xml", language:"xml" as const },
                        { id:"numeric-domain-sparql", label:"Numeric SPARQL", query:numericDomain.sparql || `# ${numericDomain.error}`, filename:"numeric-domain.sparql", language:"sparql" as const, addr:queryTree.attributes.addr, executable:!!numericDomain.sparql },
                      ] : []), ...(datatypeSparql ? [{id:"numeric-datatype-sparql",label:"Datatype SPARQL",query:datatypeSparql,filename:"facet-datatype.sparql",language:"sparql" as const}] : []),
                      ...(providerDiscoveryQueries.length && temporal?.queryXml ? [{id:"provider-scope-xml",label:"Provider scope XML",query:temporal.queryXml,filename:"provider-scope.xml",language:"xml" as const,executable:false}] : []),
                      ...providerDiscoveryQueries.map(item=>({id:`provider-discovery-${item.id}`,label:item.label,query:item.query,filename:`provider-discovery-${item.id}.sparql`,language:"sparql" as const,addr:item.addr,personalRead:true,executable:Boolean(item.addr)}))]}
                    /> },
                    { id: "group", label: isGroupByFacet ? "Stop grouping" : "Group results", icon: <UsersRound className="size-4"/>,
                      when: workspaceTab === "browse" && !widget.excluded, disabled: !canGroupByFacet, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<UsersRound className="size-4" aria-hidden="true" />), {"type":"button", "disabled":(!canGroupByFacet), "aria-pressed":(isGroupByFacet), "onClick":(() => {
                          if (isGroupByFacet) {
                            setGroupByPropertyUri("");
                            setCentralTab("results");
                          } else {
                            setGroupByPropertyUri(groupOptionKey);
                            setCentralTab("groups");
                          }
                        }), "className":(`disabled:pointer-events-none disabled:opacity-30 ${isGroupByFacet ? "border-sky-300 bg-sky-200 text-sky-800 hover:bg-sky-200 hover:text-sky-800 dark:border-sky-700 dark:bg-sky-900/70 dark:text-sky-100 dark:hover:bg-sky-900/70 dark:hover:text-sky-100" : ""}`), "aria-label":(isGroupByFacet ? `Stop grouping by ${facetPropertyLabel(widget.uri)}` : `Group results by ${facetPropertyLabel(widget.uri)}`)})} /><TooltipContent>{isGroupByFacet ? `Stop grouping by ${facetPropertyLabel(widget.uri)}` : canGroupByFacet ? `Group results by ${facetPropertyLabel(widget.uri)}` : "Select this property in the active query before grouping by it"}</TooltipContent></Tooltip> },
                    { id: "regex", label: "Create named regex filter", icon: <Regex className="size-4"/>, when: isStringFacet,
                      render: <NamedRegexCreateButton relationship={boundNode} propertyUri={widget.uri} /> },
                    { id: "derived", label: "Extract approved derived facets", icon: <Braces className="size-4"/>, when: Boolean(boundNode),
                      render: null },
                    { id: "use-as-label", label: boundNode?.attributes.isLabel === "true" ? "Remove resource label" : "Use as resource label", icon: <Tag className="size-4"/>, when: Boolean(boundNode && predicateDatatypes.some(isStringLiteralDatatype)), render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<span className="relative inline-flex"><Tag className="size-4" aria-hidden="true"/><Plus className="absolute -right-1 -top-1 size-2.5" aria-hidden="true"/></span>), {"type":"button","aria-pressed":(boundNode?.attributes.isLabel === "true"),"onClick":(()=>{if(boundNode)setNodeAttribute(boundNode.id,"isLabel",boundNode.attributes.isLabel === "true" ? null : "true");}),"aria-label":(boundNode?.attributes.isLabel === "true" ? "Stop using this facet as a resource label" : "Use this facet as a resource label"),"className":(boundNode?.attributes.isLabel === "true" ? "border-primary bg-accent text-foreground" : "")})}/><TooltipContent>{boundNode?.attributes.isLabel === "true" ? "Remove this predicate from resource labels" : "Use this predicate as a resource label"}</TooltipContent></Tooltip> },
                    { id: "decoration", label: "Provider decoration", icon: <Palette className="size-4"/>,
                      when: hasFacetDecorationAction(alias?.target.name === "property-of" ? "reverse" : "forward", widget.uri, alias?.id),
                      render: <FacetDecorationControl direction={alias?.target.name === "property-of" ? "reverse" : "forward"} iri={widget.uri} anchorId={alias?.id}/> },
                    { id: "remove", label: `Remove ${facetPropertyLabel(widget.uri)} facet`, icon: <Trash2 className="size-4"/>, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<Trash2 className="size-4" aria-hidden="true" />), {"type":"button", "onClick":(() => {
                        // IDs are normalized at share-URL/query-store ingress. Use
                        // the exact node that generated this widget, not a URI
                        // search or a legacy property-filter-* UI-key prefix.
                        // Never mutate widget state: the authoritative query
                        // notification reconciles all Personal facet instances.
                        const nodeId = alias?.id ?? boundNode?.id;
                        if (nodeId) guardedDeleteQueryNode(nodeId);
                      }), "aria-label":(`Remove ${widget.excluded ? `Excluded: ${facetPropertyLabel(widget.uri)}` : facetPropertyLabel(widget.uri)} widget`)})} /><TooltipContent>{`Remove ${facetPropertyLabel(widget.uri)} facet`}</TooltipContent></Tooltip> },
                  ]}/>
                </div>
                {widget.error ? <span className="inline-flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1 text-xs text-destructive" aria-live="polite">
                  Update failed
                  <ErrorDetails prefix={`Personal facet ${facetPropertyLabel(widget.uri)}`} error={widget.error}
                    onRetry={() => retryMaestroComponent(`personal:${widgetKey}`)} />
                </span> : <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground" aria-live="polite">
                  {widget.loading ? <ElapsedStatus label="Updating…" category="personal" operationClock={temporal?.requests?.get(widgetKey)?.clock} /> : shortenCount(widget.values.length)}
                </span>}
              </div>
              <Tooltip><TooltipTrigger render={<p className="mt-1 w-full truncate text-xs text-muted-foreground">{widget.uri}</p>} /><TooltipContent>{widget.uri}</TooltipContent></Tooltip>
            </header>
            <div className="min-h-0 flex-1 overflow-auto p-2">
              {tagCloudProvider && providerEnabled && (
                <PersonalTagCloud property={widget.uri} values={widget.values} tree={queryTree}
                  selected={boundNode} busy={widget.loading} enabled={endpointReadyForQuery}
                  onChange={changeFacetValue}
                  onInspectorQuery={(query) => setTagCloudInspectorQueries(current => {
                    if (current[widgetKey] === query) return current;
                    const next = { ...current };
                    if (query) next[widgetKey] = query;
                    else delete next[widgetKey];
                    return next;
                  })} />
              )}
              {temporal && temporalProvider && providerEnabled && (
                <TemporalFacetContent
                  key={`${temporalProvider.uri}:${widget.uri}`}
                  provider={temporalProvider}
                  scopeNodes={temporal.scopeNodes}
                  queryXml={temporal.queryXml}
                  onRangeChange={temporal.onRangeChange}
                />
              )}
              <div className={numericProvider && temporal?.onNumericRangeChange && providerEnabled ? "flex w-full min-w-0 flex-nowrap items-start gap-2" : "contents"}>
                {numericProvider && temporal?.onNumericRangeChange && providerEnabled && (
                  <NumericFacetContent provider={numericProvider} tree={queryTree} property={widget.uri}
                    selected={boundNode} nativeFiniteScope={nativeFiniteScope} onRangeChange={temporal.onNumericRangeChange} />
                )}
                <div className={numericProvider && temporal?.onNumericRangeChange && providerEnabled ? "min-w-0 flex-1" : "contents"}>
              {((!tagCloudProvider || !providerEnabled) && (!temporalProvider || !providerEnabled)) && (
                <>
              {!widget.loading &&
                !widget.error &&
                widget.values.length === 0 && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    No values found for this property.
                  </p>
                )}
              {!widget.error &&
                (widget.values.length > 0 || temporal?.numericProviders?.some(provider => boundNode?.id ? provider.eligibleNodes?.includes(boundNode.id) : provider.eligibleProperties?.includes(widget.uri))) &&
                (() => {
                  // Query XML is the source of truth for checked values. Read
                  // this property's <value> children from the active view scope
                  // before ordering/paging endpoint results; selectedValues is a
                  // reconciled UI cache and can lag a render behind query changes.
                  const queryFilter = boundNode;
                  const checkedValueNodes = (queryFilter?.children ?? [])
                    .filter((child) => child.name === "value" && child.attributes.op !== "regex" && Boolean(child.text));
                  const queryValueKey = (node: FctQueryNode) => {
                    const datatype = node.attributes.datatype;
                    const lang = node.attributes["xml:lang"];
                    const effectiveDatatype = datatype ?? (lang ? undefined : "string");
                    return fctTermKey(node.text ?? "", effectiveDatatype, lang);
                  };
                  const checkedValueKeys = new Set(checkedValueNodes.map(queryValueKey));
                  const normalizedValues = distinctFacetValues(widget.values);
                  // Place query-selected values first in query order. Do not sort
                  // endpoint results: all unchecked values retain proxy order.
                  const endpointValuesByKey = new Map(
                    normalizedValues.map((value) => [facetValueKey(value), value] as const),
                  );
                  const checkedValuesFromQuery: FctResult[] = checkedValueNodes.map((node) => {
                    const key = queryValueKey(node);
                    const endpointValue = endpointValuesByKey.get(key);
                    if (endpointValue) return endpointValue;
                    const datatype = node.attributes.datatype;
                    const lang = node.attributes["xml:lang"];
                    const value = node.text ?? "";
                    return {
                      uri: value,
                      title: value,
                      termType: datatype === "uri" ? "uri" : "literal",
                      ...(datatype ? { datatype } : {}),
                      ...(lang ? { lang } : {}),
                      matches: [],
                    };
                  });
                  const orderedValues = distinctFacetValues([
                    ...checkedValuesFromQuery,
                    ...normalizedValues.filter((value) => !checkedValueKeys.has(facetValueKey(value))),
                  ]).filter((value) => {
                    // Keep explicitly selected values; hide non-selected values
                    // only when the server supplied a positive count.
                    if (checkedValueKeys.has(facetValueKey(value))) return true;
                    return (facetMembershipCount(value) ?? 0) > 0;
                  });
                  const selectedValues = orderedValues.filter(value => checkedValueKeys.has(facetValueKey(value)));
                  const unselectedValues = orderedValues.filter(value => !checkedValueKeys.has(facetValueKey(value)));
                  const pageCount = Math.max(
                    1,
                    Math.ceil(unselectedValues.length / FACET_PAGE_SIZE),
                  );
                  const page = Math.min(widget.page, pageCount - 1);
                  const pageValues = unselectedValues.slice(
                    page * FACET_PAGE_SIZE,
                    (page + 1) * FACET_PAGE_SIZE,
                  );
                  // Provider discovery already validated SHACL per property.
                  // Do not infer eligibility from the current paged checkbox list
                  // or from the View/Providers navigation state.
                  // Only an approved numeric provider may turn a literal into a
                  // numeric presentation choice. Mirror the FCT/SPARQL coercion
                  // guard: a syntactically numeric but non-finite lexical value
                  // must remain an ordinary RDF literal in the checkbox list.
                  const numericValues = numericProvider
                    ? orderedValues.filter(value => value.termType === "literal" && isCoercibleNumericLexical(value.uri))
                    : [];
                  const numericLabels = numericProvider
                    ? formatNumericFacetLabels(numericValues.map(value => value.uri),
                        typeof navigator !== "undefined" ? navigator.language : "en-US")
                    : [];
                  const numericLabelByLexical = new Map(numericValues
                    .map((value, index) => [value.uri, numericLabels[index]] as const));
                  return (
                    <>
                      {queryFilter && <NamedRegexList relationship={queryFilter} />}
                      {selectedValues.length > 0 && (
                        <div className="mx-0 mt-2 mb-2 rounded-md border border-border/70 bg-background/80 p-2">
                          <div className="mb-1 px-1 text-xs font-medium text-muted-foreground">Selected</div>
                          <div className={FACET_ITEM_GAP_CLASS}>
                            {selectedValues.map(value => {
                              const valueIndex = orderedValues.indexOf(value);
                              const valueInputId = `personal-facet-value-${personalWidgets.indexOf(widget)}-${valueIndex}`;
                              const valueLabel = numericLabelByLexical.get(value.uri) || value.title || (value.termType === "uri" ? toLabel(value.uri, "OBJECT") : value.uri);
                              const binding = groupValueBinding(value);
                              return <div key={facetValueKey(value)} className="flex w-full items-start gap-2 rounded-md px-2 py-0.5 text-sm">
                                <input id={valueInputId} type="checkbox" checked disabled={widget.loading}
                                  onChange={() => changeFacetValue({ text: binding.text, datatype: binding.datatype, ...(binding.lang ? { lang: binding.lang } : {}) }, false)}
                                  aria-label={`Unselect ${valueLabel}`} className="mt-0.5 size-4 shrink-0 accent-current"/>
                                <span className="min-w-0 flex-1 break-words">{valueLabel}</span>
                                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{facetMembershipCount(value) === undefined ? "—" : shortenCount(facetMembershipCount(value)!)}</span>
                              </div>;
                            })}
                          </div>
                        </div>
                      )}
                      {unselectedValues.length > FACET_PAGE_SIZE && (
                        <div className="mt-2 mb-2 flex items-center justify-between gap-2 px-1 text-xs">
                          <button
                            type="button"
                            className="rounded px-2 py-1 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={() =>
                              workspace.setPersonalWidgets((current) =>
                                current.map((item) =>
                                  (item.key ?? item.uri) === widgetKey
                                    ? { ...item, page: Math.max(0, page - 1) }
                                    : item,
                                ),
                              )
                            }
                            disabled={page === 0}
                          >
                            Previous
                          </button>
                          <span className="text-muted-foreground">
                            {page + 1}/{pageCount}
                          </span>
                          <button
                            type="button"
                            className="rounded px-2 py-1 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                            onClick={(event) => {
                              // Keep pagination from shifting the left pane when the
                              // newly rendered page changes the browser's scroll anchor.
                              const scrollContainer = event.currentTarget.closest(
                                ".overflow-y-auto",
                              ) as HTMLElement | null;
                              const scrollTop = scrollContainer?.scrollTop ?? 0;
                              workspace.setPersonalWidgets((current) =>
                                current.map((item) =>
                                  (item.key ?? item.uri) === widgetKey
                                    ? {
                                        ...item,
                                        page: Math.min(pageCount - 1, page + 1),
                                      }
                                    : item,
                                ),
                              );
                              requestAnimationFrame(() => {
                                requestAnimationFrame(() => {
                                  if (scrollContainer) scrollContainer.scrollTop = scrollTop;
                                });
                              });
                            }}
                            disabled={page >= pageCount - 1}
                          >
                            Next
                          </button>
                        </div>
                      )}
                      <div className="flex min-w-0 items-start gap-2">
                        <div className={`${FACET_ITEM_GAP_CLASS} min-w-0 flex-1`}>
                        {pageValues.map((value, valueIndex) => {
                          const groupedCount = facetMembershipCount(value);
                          const isZeroCount = groupedCount === 0;
                          const valueInputId = `personal-facet-value-${personalWidgets.indexOf(widget)}-${valueIndex}`;
                          const valueLabel = numericLabelByLexical.get(value.uri) || value.title || (value.termType === "uri" ? toLabel(value.uri, "OBJECT") : value.uri);
                          const numericFormatted = numericLabelByLexical.has(value.uri) && valueLabel !== value.uri;
                          const imageSource = imageFacetSource(value);
                          const imageValue = Boolean(imageSource);
                          return (
                          <div
                            key={facetValueKey(value)}
                            aria-disabled={widget.loading || undefined}
                            className={`flex w-full items-start gap-2 rounded-md px-2 py-0.5 text-sm hover:bg-accent/50 ${isGroupByFacet ? "" : "cursor-pointer"} ${widget.loading ? "opacity-45" : ""}`}
                          >
                            <input
                              id={valueInputId}
                              type="checkbox"
                              name={`property-value-${widget.uri}`}
                              value={value.uri}
                              checked={checkedValueKeys.has(facetValueKey(value))}
                              disabled={widget.loading}
                              onChange={(event) => {
                                const binding = groupValueBinding(value);
                                changeFacetValue(
                                  { text: binding.text, datatype: binding.datatype, ...(binding.lang ? { lang: binding.lang } : {}) },
                                  event.currentTarget.checked,
                                );
                              }}
                              aria-label={`Bind ${facetPropertyLabel(widget.uri)} to ${value.termType === "uri" ? toLabel(value.uri, "OBJECT") : value.title || value.uri}`}
                              className="mt-0.5 size-4 shrink-0 accent-current aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"
                              aria-invalid={isZeroCount ? true : undefined}
                            />
                            <FacetItemDecoration direction={alias?.target.name === "property-of" ? "reverse" : "forward"} iri={widget.uri} value={facetValueKey(value)} anchorId={alias?.id}/>
                            {isGroupByFacet ? (
                              <Tooltip><TooltipTrigger render={<button
                                type="button"
                                onClick={() => scrollToGroupForFacetValue(value)}
                                className={`min-w-0 flex-1 cursor-pointer break-words text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${isZeroCount ? "text-destructive" : ""}`}
                              >{imageValue && <img src={imageSource!} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} className="mb-1 block h-16 max-w-28 rounded border border-border object-contain" />}{valueLabel}</button>} /><TooltipContent>{numericFormatted ? `Exact numeric value: ${value.uri}` : `Scroll to group ${valueLabel}`}</TooltipContent></Tooltip>
                            ) : (
                              numericFormatted ? (
                                <Tooltip>
                                  <TooltipTrigger render={<label htmlFor={valueInputId} className={`min-w-0 flex-1 break-words cursor-pointer ${isZeroCount ? "text-destructive" : ""}`}>
                                    {imageValue && <img src={imageSource!} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} className="mb-1 block h-16 max-w-28 rounded border border-border object-contain" />}
                                    {valueLabel}
                                  </label>} />
                                  <TooltipContent>Exact value: {value.uri}</TooltipContent>
                                </Tooltip>
                              ) : (
                                <label htmlFor={valueInputId} className={`min-w-0 flex-1 break-words cursor-pointer ${isZeroCount ? "text-destructive" : ""}`}>
                                  {imageValue && <img src={imageSource!} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} className="mb-1 block h-16 max-w-28 rounded border border-border object-contain" />}
                                  {valueLabel}
                                </label>
                              )
                            )}
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums" aria-label="Matching resources">
                              {groupedCount === undefined ? "—" : shortenCount(groupedCount)}
                            </span>
                          </div>
                          );
                        })}
                        </div>
                      </div>
                    </>
                  );
                })()}
                </>
              )}
                </div>
              </div>
            </div>
          </article>
          </FacetProviderProgress>
          );
        })}
      </div>
    );
  }
