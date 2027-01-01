"use client";
import { getPredicateDatatypeEvidenceSync, initializeMaestroStorage, subscribePredicateDatatypeRegistry, getPredicateDatatypeRegistryRevision } from "@/lib/maestro-storage";
import { facetButtonFactory, completeFacetButton } from "@/components/ui/facet-button-factory";
import { FacetDecorationControl, FacetItemDecoration, hasFacetDecorationAction, useFacetDecorationRegistry } from "@/lib/facet-decoration-contract";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { ErrorDetails } from "@/components/ui/error-details";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { OrUidLabel } from "@/components/ui/or-uid-label";
import { NamedRegexCreateButton, NamedRegexList } from "@/canvas/left/named-regex-facet";
import { PersonalFacetButtonTray } from "@/canvas/left/derived-facet-button";
import { PersonalFacetProvider } from "@/canvas/left/personal-facet-provider";
import { FacetProviderIndicator, FacetProviderProgress } from "@/canvas/diagnostics/facet-provider-progress";
import type { FacetProviderActivity } from "@/lib/app-lifecycle/facet-provider-progress";
import type { FacetProviderMatch } from "@/lib/app-lifecycle/providers";

import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { fctTermKey, facetValueKey, groupValueBinding, distinctFacetValues, facetMembershipCount, type FctResult } from "@/canvas/utils/fct-response";
import { GROUP_BY_FACET_HIGHLIGHT_CLASSES } from "@/canvas/utils/query-controller";
import { personalFacetInspectorQueries } from "@/canvas/left/filter";

import maestroLanguages from "@/data/maestro-languages.json";

import { getUriLabelRevision, knownUriLabel, loadSharedUriLabels, subscribeUriLabels, toLabel } from "@/lib/uri-labels";
import { compactFctIri, fctQueryIriContext } from "@/lib/fct-iri";
import { isImageUrl, MAESTRO_IMAGE_DATATYPE_IRI } from "@/lib/image-datatype";
import { shortenCount } from "@/lib/utils";
import { dynamicUiComponentUrn } from "@/lib/maestro-ui-component-ids";

import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { ProviderIcon } from "@/components/ui/provider-icon";
import { ButtonGroup } from "@/components/ui/button-group";
import { FACET_ITEM_GAP_CLASS } from "@/canvas/left/facet-layout";
import { FacetWidgetPagination, FacetWidgetResults, FacetWidgetSelected } from "@/canvas/left/facet-widget-layout";
import { WidgetArticle, WidgetHeader } from "@/canvas/left/widget-factory";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover } from "@base-ui/react/popover";

import { Bot, CircleSlash, Trash2, UsersRound, Code2, Palette, Regex, Braces, Pickaxe, ExternalLink } from "lucide-react";

import hljs from "highlight.js/lib/core";
import xmlLanguage from "highlight.js/lib/languages/xml";
import sqlLanguage from "highlight.js/lib/languages/sql";
import { createPersonalFacetValuesQuery, serializeFctQuery } from "@/lib/fct-query-api";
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
    value === "http://www.w3.org/1999/02/22-rdf-syntax-ns#langstring" ||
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

function PersonalFacetCardsGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{children}</div>;
}
export function PersonalWidgetCards({workspace, layout, facetDiscovery}: { workspace: PersonalWidgetCardsWorkspace; layout: "column" | "grid"; facetDiscovery?: {
  providers: Map<string, FacetProviderMatch[]>;
  activity?: FacetProviderActivity;
  providersResolved?: boolean;
  discoveryQueries?: readonly import("@/lib/app-lifecycle/providers").FacetDiscoveryQuery[];
  participating?: ReadonlySet<string>;
  potential?: ReadonlySet<string>;
  requests?: ReadonlyMap<string, import("@/lib/app-lifecycle/facet-requests").PersonalFacetRequest>;
  progressEnabled?: boolean;
  queryXml: string;
} }): ReactNode {
  useSyncExternalStore(subscribePredicateDatatypeRegistry, getPredicateDatatypeRegistryRevision, getPredicateDatatypeRegistryRevision);
  useSyncExternalStore(subscribeUriLabels, getUriLabelRevision, getUriLabelRevision);
  useEffect(() => { void initializeMaestroStorage(); }, []);
  const personalValueLabelUrisKey = [...new Set(workspace.personalWidgets.flatMap(widget =>
    widget.values.filter(value => value.termType === "uri").map(value => value.uri),
  ))].sort().join("\\n");
  useEffect(() => {
    const addr = workspace.queryTree.attributes.addr ?? "";
    if (!addr.trim() || !personalValueLabelUrisKey) return;
    const controller = new AbortController();
    void loadSharedUriLabels({ addr, uris: personalValueLabelUrisKey.split("\\n").filter(Boolean), preferredLanguage: workspace.preferredAlphabetLanguage, signal: controller.signal }).catch(() => {});
    return () => controller.abort();
  }, [workspace.queryTree.attributes.addr, workspace.preferredAlphabetLanguage, personalValueLabelUrisKey]);
  useFacetDecorationRegistry();
  const [providerFeatures, setProviderFeatures] = useState<Record<string, boolean>>({});
  const [providerMenuOpen,setProviderMenuOpen]=useState<string | null>(null);
  const [selectedProviders,setSelectedProviders]=useState<Record<string,string>>({});
  // Personal means configured by the person, not stored in their personal RDF
  // graph. Public FCT facets work when signed out; only mui:Providers and
  // personal-store actions are gated by the XState access capability.
  const { FACET_PAGE_SIZE, activeLeafId, activePropertyFilters, autoConfiguredFacetKeys, beginFacetHoverPreview, clearTutorialPreview, guardedDeleteQueryNode, endpointReadyForQuery, facetHoverPreview, groupByOptions, navigateIntoRelationship, navigateToPropertyPath, personalWidgetCardRefs, personalWidgets, queryTree, scrollToGroupForFacetValue, setCentralTab, setGroupByPropertyUri, setPropertyValue, workspaceTab } = workspace;
    const CardsWrapper = layout === "column" ? Fragment : PersonalFacetCardsGrid;
    return (
      <CardsWrapper>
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
          const cachedFacetLabel = knownUriLabel(widget.uri);
          const facetHeaderLabel = alias
            ? widget.label
            : cachedFacetLabel
              ? toLabel(widget.uri, "Property", true)
              : boundNode?.attributes.label || toLabel(widget.uri, "Property", true);
          const valueRelationship = {
            direction: boundNode?.name === "property-of" ? "reverse" as const : "forward" as const,
            nodeId: boundNode?.id,
            href: alias?.href,
          };
          const changeFacetValue = (binding: {text:string; datatype?:string; lang?:string}, checked: boolean) =>
            setPropertyValue(activeLeafId, widget.uri, binding, checked, boundNode?.id);
          const componentId = alias ? dynamicUiComponentUrn("property", alias.id)
            : boundNode ? dynamicUiComponentUrn("property", boundNode.id) : undefined;
          // The datatype registry is keyed by expanded RDF predicate IRIs,
          // while FCT widget URIs may still be compact CURIEs (including transported aliases).
          const widgetPropertyIri = fctQueryIriContext(serializeFctQuery(queryTree)).expand(widget.uri);
          const predicateDatatypeEvidence = getPredicateDatatypeEvidenceSync(widgetPropertyIri);
          const predicateDatatypes = [...predicateDatatypeEvidence.original, ...predicateDatatypeEvidence.discovered];
          const isStringFacet = boundNode?.attributes.derive === "inline" ||
            boundNode?.attributes.derive === "regex" ||
            (boundNode?.children ?? []).some(node => node.name === "value" && node.attributes.op === "regex") ||
            predicateDatatypes.some(isStringLiteralDatatype);
          const datatypeEvidenceValues = (() => {
            const checkedNodes = (boundNode?.children ?? []).filter(child =>
              child.name === "value" && child.attributes.op !== "regex" && Boolean(child.text));
            const checkedKeys = new Set(checkedNodes.map(node => fctTermKey(
              node.text ?? "",
              node.attributes.datatype ?? (node.attributes["xml:lang"] ? undefined : "string"),
              node.attributes["xml:lang"],
            )));
            const unselected = distinctFacetValues(widget.values).filter(value =>
              !checkedKeys.has(facetValueKey(value)) && (facetMembershipCount(value) ?? 0) > 0);
            const pageCount = Math.max(1, Math.ceil(unselected.length / FACET_PAGE_SIZE));
            const currentPage = Math.min(widget.page, pageCount - 1);
            return unselected.slice(currentPage * FACET_PAGE_SIZE, (currentPage + 1) * FACET_PAGE_SIZE);
          })();
          const inspectorXml = widget.valuesQueryXml ?? serializeFctQuery(createPersonalFacetValuesQuery(queryTree, widget.uri, valueRelationship.direction,
            { limit: workspace.leftWidgetLimits.personalFacets, offset: 0 }, undefined, valueRelationship.href));
          const groupOptionKey = alias ? `alias:${alias.id}` : `forward:${widget.uri}`;
          const isGroupByFacet = workspaceTab === "browse" && workspace.groupByPropertyUri === groupOptionKey;
          const canGroupByFacet = workspaceTab === "browse" && groupByOptions.some((option) => option.key === groupOptionKey);
          // Provider registries use RDF IRIs; keep widget.uri unchanged for FCT writes.
          // Keep the exact SPARQL emitted by provider discovery visible even
          // when this facet is no longer marked participating by the progress
          // lifecycle. The query is the primary diagnostic for an empty provider list.
          const discoveryQueries = (facetDiscovery?.discoveryQueries ?? [])
            .filter(item => item.property === widgetPropertyIri && item.type === "facet-provider-discovery");
          const facetProviders = (facetDiscovery?.providers?.get(widgetPropertyIri) ?? []);
          const providerChoices = facetProviders.map(item => ({
            key: item.uri + "|" + (item.widget ?? ""),
            uri: item.uri,
            label: item.label || "Facet provider",
            icon: item.icon,
            widget: item.widget ?? "",
            stylesheet: item.stylesheet,
            shapeUri: item.shapeUri,
            annotations: item.annotations,
          }));
          const selectedProviderChoice = providerChoices.find(item=>item.key===selectedProviders[widgetKey + "|provider"]) ?? providerChoices[0];
          const providerDiscoveryQueries = discoveryQueries.filter(item => item.type === "facet-provider-discovery");
          const providerFeatureKey = selectedProviderChoice ? widgetKey + "|" + selectedProviderChoice.key : "";
          const providerEnabled = Boolean(selectedProviderChoice) && providerFeatures[providerFeatureKey] !== false;
          const provider = providerEnabled ? selectedProviderChoice?.uri ?? "" : "";
          const toggleSelectedProvider = () => setProviderFeatures(current=>({...current,[providerFeatureKey]:!providerEnabled}));
          const providerTrigger = selectedProviderChoice ? completeFacetButton(facetButtonFactory(
            <ProviderIcon name={selectedProviderChoice.icon} fallbackName="sliders-horizontal" className="size-4 shrink-0" aria-hidden="true"/>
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
          return (
          <FacetProviderProgress key={widgetKey} activity={facetDiscovery?.activity && {
            ...facetDiscovery.activity,
            potential: facetDiscovery.potential?.has(widgetPropertyIri),
            requirePreflight: true,
            discovering: facetDiscovery.activity.discovering && !(facetDiscovery.providersResolved && facetDiscovery.providers?.has(widgetPropertyIri)),
          }}
            enabled={Boolean(facetDiscovery?.progressEnabled && facetDiscovery.participating?.has(widgetPropertyIri) && !widget.error)}
            provider={provider}
            waitingForData={false}
            dataPhase={widget.loading ? "preloading" : widget.error ? "failed" : "ready"}>
          <WidgetArticle
            data-maestro-facet-widget="true"
            id={componentId}
            key={widgetKey}
            ref={(element) => { if (element) personalWidgetCardRefs.current.set(widgetKey, element); else personalWidgetCardRefs.current.delete(widgetKey); }}
            className={`flex min-w-0 flex-col ${isGroupByFacet ? `rounded-md border ${GROUP_BY_FACET_HIGHLIGHT_CLASSES.split(" ").filter((c) => c.startsWith("border-") || c.startsWith("dark:border-")).join(" ")}` : facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward" ? "rounded-md" : ""}`}
            style={facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward"
              ? { boxShadow: "inset 0 0 0 1px rgb(168 85 247 / 0.85)", borderRadius: "0.375rem", ...(isGroupByFacet ? { borderColor: "rgb(168 85 247 / 0.9)" } : {}) }
              : undefined}
          >
            <WidgetHeader className={`${isGroupByFacet ? `rounded-t-md ${GROUP_BY_FACET_HIGHLIGHT_CLASSES}` : ""} ${facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward" ? "border-purple-500/80" : ""}`}>
              <div className="flex min-w-0 items-center gap-1">
                  <IncompleteWidgetIndicator source={`personal:${widgetKey}`} />
                  <Tooltip><TooltipTrigger render={<button
                    type="button"
                    about={widget.uri}
                    className={`inline-flex items-center gap-1 break-words text-left text-sm font-semibold underline-offset-2 hover:underline cursor-pointer ${facetHoverPreview?.kind === "facet" && facetHoverPreview.uri === widget.uri && facetHoverPreview.direction === "forward" ? "text-purple-700 dark:text-purple-300" : "text-inherit"}`}
                    onMouseEnter={() => beginFacetHoverPreview(widget.uri, "forward", facetHeaderLabel, "personal")}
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
                    {alias ? facetHeaderLabel : <OrUidLabel uid={boundNode?.attributes.uid}>{boundNode?.attributes.label || facetHeaderLabel}</OrUidLabel>}
                  </button>} /><TooltipContent>{`Navigate to ${widget.excluded ? `Excluded: ${facetHeaderLabel}` : facetHeaderLabel} scope`}</TooltipContent></Tooltip>
                  <FacetProviderIndicator />
                  {autoConfiguredFacetKeys.has(`property::${widget.uri}`) && (
                    <Bot className="size-3.5 text-muted-foreground" aria-label="Auto-configured" />
                  )}
                  <PersonalFacetButtonTray source={boundNode} fctEndpoints={workspace.fctEndpoints} sampleValues={widget.values} facetPopulations={personalWidgets.map(item=>({uri:item.uri,values:item.values}))} pageTerms={workspace.visibleResultsPage.filter(item=>item.termType!=="bnode").slice(0,100).map(item=>({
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
                      filename={`facet-${facetHeaderLabel.replace(/[^a-z0-9_-]+/gi, "-")}.xml`}
                      codeOwner={`Personal facet: ${facetHeaderLabel}`}
                      codeDescription="FCT and SPARQL used to retrieve values and provider metadata for this predicate."
                      language="xml"
                      primaryTabLabel="XML"
                      executionScope={{tab:"shared",ribbon:"query"}}
                      providerComponentUrn={selectedProviderChoice ? `urn:maestro:component:personal-facet-provider:${encodeURIComponent(widgetKey)}:${encodeURIComponent(selectedProviderChoice.uri)}` : undefined}
                      extraQueries={[...personalFacetInspectorQueries(inspectorXml, widget.valuesQuerySparql),
                      {id:"datatype-evidence",label:"Datatype evidence",query:"",filename:"personal-facet-datatype-evidence",language:"json" as const,executable:false,
                        content:<div className="min-h-0 flex-1 overflow-auto rounded-md border">
                          <div className="border-b px-3 py-2 text-xs text-muted-foreground">RDF term metadata for facet page {widget.page + 1}. Source datatypes are shown unchanged.</div>
                          <table className="w-full border-collapse text-left text-xs">
                            <thead className="sticky top-0 bg-muted">
                              <tr><th className="px-3 py-2 font-semibold">#</th><th className="px-3 py-2 font-semibold">Value</th><th className="px-3 py-2 font-semibold">Term type</th><th className="px-3 py-2 font-semibold">Source datatype</th><th className="px-3 py-2 font-semibold">Detected datatype evidence</th><th className="px-3 py-2 font-semibold">Language</th></tr>
                            </thead>
                            <tbody>
                              {datatypeEvidenceValues.map((item,index)=><tr key={fctTermKey(item.uri, item.datatype, item.lang)} className="border-t align-top">
                                <td className="px-3 py-2 tabular-nums">{widget.page * workspace.FACET_PAGE_SIZE + index + 1}</td>
                                <td className="max-w-xl break-all px-3 py-2">{item.title ?? item.label ?? item.uri}</td>
                                <td className="px-3 py-2">{item.termType ?? "—"}</td>
                                <td className="break-all px-3 py-2 font-mono">{item.datatype ?? "—"}</td>
                                <td className="break-all px-3 py-2 font-mono">{item.termType === "uri" && isImageUrl(item.uri) ? MAESTRO_IMAGE_DATATYPE_IRI : "—"}</td>
                                <td className="px-3 py-2">{item.lang ?? "—"}</td>
                              </tr>)}
                            </tbody>
                          </table>
                          {datatypeEvidenceValues.length === 0 && <p className="px-3 py-4 text-sm text-muted-foreground">No result datatype evidence is available on this page.</p>}
                        </div>},
                      ...(providerDiscoveryQueries.length && facetDiscovery?.queryXml ? [{id:"provider-scope-xml",label:"Provider scope XML",query:facetDiscovery.queryXml,filename:"provider-scope.xml",language:"xml" as const,executable:false}] : []),
                      ...providerDiscoveryQueries.map((item,index)=>({id:`provider-discovery-${index}`,label:item.label,query:item.query,filename:`provider-discovery-${index}.sparql`,language:"sparql" as const,addr:item.addr,personalRead:true,executable:Boolean(item.addr)}))]}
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
                        }), "className":(`disabled:pointer-events-none disabled:opacity-30 ${isGroupByFacet ? "border-sky-300 bg-sky-200 text-sky-800 hover:bg-sky-200 hover:text-sky-800 dark:border-sky-700 dark:bg-sky-900/70 dark:text-sky-100 dark:hover:bg-sky-900/70 dark:hover:text-sky-100" : ""}`), "aria-label":(isGroupByFacet ? `Stop grouping by ${facetHeaderLabel}` : `Group results by ${facetHeaderLabel}`)})} /><TooltipContent>{isGroupByFacet ? `Stop grouping by ${facetHeaderLabel}` : canGroupByFacet ? `Group results by ${facetHeaderLabel}` : "Select this property in the active query before grouping by it"}</TooltipContent></Tooltip> },
                    { id: "regex", label: "Create named regex filter", icon: <Regex className="size-4"/>, when: isStringFacet,
                      render: <NamedRegexCreateButton relationship={boundNode} propertyUri={widget.uri} sampleValues={widget.values} /> },
                    { id: "derived", label: "Extract approved derived facets", icon: <Braces className="size-4"/>, when: Boolean(boundNode),
                      render: null },
                    { id: "decoration", label: "Provider decoration", icon: <Palette className="size-4"/>,
                      when: hasFacetDecorationAction(alias?.target.name === "property-of" ? "reverse" : "forward", widget.uri, alias?.id),
                      render: <FacetDecorationControl direction={alias?.target.name === "property-of" ? "reverse" : "forward"} iri={widget.uri} anchorId={alias?.id}/> },
                    { id: "remove", label: `Remove ${facetHeaderLabel} facet`, icon: <Trash2 className="size-4"/>, render: <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(<Trash2 className="size-4" aria-hidden="true" />), {"type":"button", "onClick":(() => {
                        // IDs are normalized at share-URL/query-store ingress. Use
                        // the exact node that generated this widget, not a URI
                        // search or a legacy property-filter-* UI-key prefix.
                        // Never mutate widget state: the authoritative query
                        // notification reconciles all Personal facet instances.
                        const nodeId = alias?.id ?? boundNode?.id;
                        if (nodeId) guardedDeleteQueryNode(nodeId);
                      }), "aria-label":(`Remove ${widget.excluded ? `Excluded: ${facetHeaderLabel}` : facetHeaderLabel} widget`)})} /><TooltipContent>{`Remove ${facetHeaderLabel} facet`}</TooltipContent></Tooltip> },
                  ]}/>
                </div>
                {widget.error ? <span className="inline-flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1 text-xs text-destructive" aria-live="polite">
                  Update failed
                  <ErrorDetails prefix={`Personal facet ${facetHeaderLabel}`} error={widget.error}
                    onRetry={() => retryMaestroComponent(`personal:${widgetKey}`)} />
                </span> : <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground" aria-live="polite">
                  {widget.loading ? <ElapsedStatus label="Updating…" category="personal" operationClock={facetDiscovery?.requests?.get(widgetKey)?.clock} /> : shortenCount(widget.values.length)}
                </span>}
            </WidgetHeader>
              {selectedProviderChoice && providerEnabled && (
                <PersonalFacetProvider property={widget.uri} values={widget.values} tree={queryTree}
                  page={widget.page} pageSize={FACET_PAGE_SIZE}
                  onPageChange={page => workspace.setPersonalWidgets(current => current.map(item =>
                    (item.key ?? item.uri) === widgetKey ? { ...item, page } : item))}
                  stylesheet={selectedProviderChoice.stylesheet} providerUri={selectedProviderChoice.uri} shapeUri={selectedProviderChoice.shapeUri}
                  componentUrn={`urn:maestro:component:personal-facet-provider:${encodeURIComponent(widgetKey)}:${encodeURIComponent(selectedProviderChoice.uri)}`}
                  selected={boundNode} busy={widget.loading} error={widget.error}
                  populationEvidence={widget.populationEvidence}
                  providerAnnotations={selectedProviderChoice.annotations}
                  foregroundCoordinator={workspace.foregroundCoordinator}
                  foregroundOwner={workspace.foregroundOwner}
                  foregroundGeneration={workspace.foregroundGeneration}
                  foregroundReady={endpointReadyForQuery} />
              )}
              <div data-maestro-facet-values="true" className={selectedProviderChoice && providerEnabled ? "hidden" : "contents"}>
              {!widget.loading &&
                !widget.error &&
                widget.values.length === 0 && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    No values found for this property.
                  </p>
                )}
              {!widget.error &&
                widget.values.length > 0 &&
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
                  // Selected values, pagination controls, and unselected results share
                  // Categories' layout primitives; only the RDF value rows are facet-specific.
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
                  
                  return (
                    <>
                      {queryFilter && <NamedRegexList relationship={queryFilter} />}
                      {selectedValues.length > 0 && (
                        <FacetWidgetSelected>
                          <div className="mb-1 px-1 text-xs font-medium text-muted-foreground">Selected</div>
                          <div className={FACET_ITEM_GAP_CLASS}>
                            {selectedValues.map(value => {
                              const valueIndex = orderedValues.indexOf(value);
                              const valueInputId = `personal-facet-value-${personalWidgets.indexOf(widget)}-${valueIndex}`;
                              const valueShortform = value.shortform ?? compactFctIri(value.uri);
                              const existingValueTitle = value.title && value.title !== value.uri && value.title !== valueShortform;
                              const valueLabel = value.termType === "uri"
                                ? (existingValueTitle ? value.title! : knownUriLabel(value.uri) ?? value.title ?? toLabel(value.uri, "OBJECT", true))
                                : value.title || value.uri;
                              const binding = groupValueBinding(value);
                              return <div key={facetValueKey(value)} className="flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-sm">
                                <input id={valueInputId} type="checkbox" checked disabled={widget.loading}
                                  onChange={() => changeFacetValue({ text: binding.text, datatype: binding.datatype, ...(binding.lang ? { lang: binding.lang } : {}) }, false)}
                                  aria-label={`Unselect ${valueLabel}`} className="size-4 shrink-0 accent-current"/>
                                <span about={value.termType === "uri" ? value.uri : undefined} className="min-w-0 flex-1 break-words">{valueLabel}</span>
                                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{facetMembershipCount(value) === undefined ? "—" : shortenCount(facetMembershipCount(value)!)}</span>
                              </div>;
                            })}
                          </div>
                        </FacetWidgetSelected>
                      )}
                      <FacetWidgetPagination page={page} pageCount={pageCount} label={`${page + 1}/${pageCount}`}
                        onPrevious={() => workspace.setPersonalWidgets(current => current.map(item =>
                          (item.key ?? item.uri) === widgetKey ? { ...item, page: Math.max(0, page - 1) } : item))}
                        onNext={(event) => {
                          const scrollContainer = event.currentTarget.closest(".overflow-y-auto") as HTMLElement | null;
                          const scrollTop = scrollContainer?.scrollTop ?? 0;
                          workspace.setPersonalWidgets(current => current.map(item =>
                            (item.key ?? item.uri) === widgetKey ? { ...item, page: Math.min(pageCount - 1, page + 1) } : item));
                          requestAnimationFrame(() => requestAnimationFrame(() => {
                            if (scrollContainer) scrollContainer.scrollTop = scrollTop;
                          }));
                        }} />
                      <FacetWidgetResults>
                        <div className={`${FACET_ITEM_GAP_CLASS} min-w-0 flex-1`}>
                        {pageValues.map((value, valueIndex) => {
                          const groupedCount = facetMembershipCount(value);
                          const isZeroCount = groupedCount === 0;
                          const valueInputId = `personal-facet-value-${personalWidgets.indexOf(widget)}-${valueIndex}`;
                          const valueShortform = value.shortform ?? compactFctIri(value.uri);
                              const existingValueTitle = value.title && value.title !== value.uri && value.title !== valueShortform;
                              const valueLabel = value.termType === "uri"
                                ? (existingValueTitle ? value.title! : knownUriLabel(value.uri) ?? value.title ?? toLabel(value.uri, "OBJECT", true))
                                : value.title || value.uri;
                          const imageSource = imageFacetSource(value);
                          const imageValue = Boolean(imageSource);
                          return (
                          <div
                            key={facetValueKey(value)}
                            aria-disabled={widget.loading || undefined}
                            className={`flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-sm hover:bg-accent/50 ${isGroupByFacet ? "" : "cursor-pointer"} ${widget.loading ? "opacity-45" : ""}`}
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
                              aria-label={`Bind ${facetHeaderLabel} to ${value.termType === "uri" ? toLabel(value.uri, "OBJECT", true) : value.title || value.uri}`}
                              className="size-4 shrink-0 accent-current aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"
                              aria-invalid={isZeroCount ? true : undefined}
                            />
                            <FacetItemDecoration direction={alias?.target.name === "property-of" ? "reverse" : "forward"} iri={widget.uri} value={facetValueKey(value)} anchorId={alias?.id}/>
                            {isGroupByFacet ? (
                              <Tooltip><TooltipTrigger render={<button
                                type="button"
                                onClick={() => scrollToGroupForFacetValue(value)}
                                about={value.termType === "uri" ? value.uri : undefined}
                                className={`min-w-0 flex-1 cursor-pointer break-words text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${isZeroCount ? "text-destructive" : ""}`}
                              >{imageValue && <img src={imageSource!} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} className="mb-1 block h-16 max-w-28 rounded border border-border object-contain" />}{valueLabel}</button>} /><TooltipContent>{`Scroll to group ${valueLabel}`}</TooltipContent></Tooltip>
                            ) : (
                              <label about={value.termType === "uri" ? value.uri : undefined} htmlFor={valueInputId} className={`min-w-0 flex-1 break-words cursor-pointer ${isZeroCount ? "text-destructive" : ""}`}>
                                {imageValue && <img src={imageSource!} alt="" loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true; }} className="mb-1 block h-16 max-w-28 rounded border border-border object-contain" />}
                                {valueLabel}
                              </label>
                            )}
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums" aria-label="Matching resources">
                              {groupedCount === undefined ? "—" : shortenCount(groupedCount)}
                            </span>
                          </div>
                          );
                        })}
                        </div>
                      </FacetWidgetResults>
                    </>
                  );
                })()}
              </div>
          </WidgetArticle>
          </FacetProviderProgress>
          );
        })}
      </CardsWrapper>
    );
  }
