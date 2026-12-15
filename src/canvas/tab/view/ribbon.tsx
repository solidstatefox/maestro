"use client";
import { ResponsiveRibbonCarousel } from "@/components/ui/responsive-ribbon-carousel";
import { ErrorDetails } from "@/components/ui/error-details";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import type { MaestroOperationClock } from "@/lib/maestro-query-execution-clock";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { createMaestroPerspectiveSelectionController } from "@/lib/app-lifecycle/perspective-selection";
import { pendingApprovalController, selectPendingApprovalBadge } from "@/lib/app-lifecycle/pending-approvals";
import { MaestroHoverExpand } from "@/components/ui/maestro-hover-expand";
import { Filter, ShieldCheck, FileCode2, ArrowLeftRight, Landmark, Blocks, Route, Regex, Telescope, FolderTree } from "lucide-react";
import { ProviderIcon } from "@/components/ui/provider-icon";
import type { ProviderKind } from "@/lib/provider-catalog-xslt";
import { createMaestroViewDiscoveryController } from "@/lib/app-lifecycle/view-discovery";
import { discoverMatchedClientPerspectives, type ClientPerspective } from "@/lib/client-personal-perspectives";
import { discoverCurrentHistoryQueryProviders } from "@/lib/client-query-shacl";
import { personalPerspectiveFromUri } from "@/lib/personal-perspective-ids";
import { foregroundSparqlTransport } from "@/lib/app-lifecycle/foreground-sparql";
import { readHierarchyAvailability } from "@/lib/tree-perspective";
type ViewDefinition = { uri: string; label: string; icon?: string; stylesheet?: string };
export interface ViewRibbonProps {
  viewPanel: "trail" | "perspectives" | "providers";
  setViewPanel: Dispatch<SetStateAction<"trail" | "perspectives" | "providers">>;
  breadcrumbs: ReactNode;
  discoveredViews: ViewDefinition[];
  viewProvider: ProviderKind | null;
  setViewProvider: Dispatch<SetStateAction<ProviderKind | null>>;
  onSelectProvider: (providerKind: ProviderKind | null) => void;
  onFeaturesEntered: () => void;
  selectedViewUri: string;
  onSelectView: (uri: string, explicit?: boolean) => void;
  viewDiscoveryLoading: boolean;
  viewDiscoveryClock?: MaestroOperationClock;
  viewDiscoveryError: string;
  viewDiscoveryWaiting?: string;
  viewDiscoveryStage?: string;
  queryClassUris: string[];
  queryMatchedProviders?: string[];
  queryXml: string;
  triggerUri: string;
  historyUri?: string;
  policyApprovalRevision?: number;
}
export function ViewRibbon({ viewPanel, setViewPanel, breadcrumbs, discoveredViews, viewProvider, setViewProvider, onSelectProvider, onFeaturesEntered, selectedViewUri, onSelectView, viewDiscoveryLoading, viewDiscoveryClock, viewDiscoveryError, viewDiscoveryWaiting, viewDiscoveryStage, queryClassUris, queryMatchedProviders = [], queryXml, triggerUri, historyUri, policyApprovalRevision = 0 }: ViewRibbonProps) {
  const approvalSnapshot = useSyncExternalStore(pendingApprovalController.subscribe,
    pendingApprovalController.getSnapshot,pendingApprovalController.getSnapshot);
  const pendingByProvider = selectPendingApprovalBadge(approvalSnapshot).providersByKind;
  const hierarchyTransport=useMemo(()=>foregroundSparqlTransport({tab:"view",ribbon:"perspectives:hierarchy-discovery"}),[]);
  const [hierarchyState,setHierarchyState]=useState<{key:string;available:boolean}>({key:"",available:false});
  useEffect(()=>{
    if(viewPanel!=="perspectives"||viewDiscoveryLoading||!queryXml.trim()){
      setHierarchyState({key:queryXml,available:false});
      return;
    }
    const controller=new AbortController();
    void readHierarchyAvailability(queryXml,controller.signal,hierarchyTransport).then(available=>{
      if(!controller.signal.aborted)setHierarchyState({key:queryXml,available});
    }).catch(()=>{
      if(!controller.signal.aborted)setHierarchyState({key:queryXml,available:false});
    });
    return()=>controller.abort();
  },[viewPanel,viewDiscoveryLoading,queryXml,hierarchyTransport]);
  const hierarchyAvailable=hierarchyState.key===queryXml&&hierarchyState.available;
  // Discovery results belong to their exact FCT/History scope. A provider
  // approved for the previous query must not be offered for a different query
  // while its own SHACL validation is pending.
  const [personalDiscovery] = useState(() => createMaestroViewDiscoveryController<ClientPerspective>("maestro-personal-perspective-discovery", "personal-perspective-discovery"));
  const personalSnapshot = useSyncExternalStore(personalDiscovery.subscribe, personalDiscovery.getSnapshot, personalDiscovery.getSnapshot);
  useEffect(() => { personalDiscovery.start(); return () => personalDiscovery.stop(); }, [personalDiscovery]);
  const classKey = useMemo(() => [...new Set(queryClassUris)].sort().join("\n"), [queryClassUris]);
  // The query-context machine has already validated contextual SHACL targets
  // for this exact History visit. Use that existing result, including when
  // the query has no root class. No timers or extra population probes.
  const contextualKey = useMemo(() => [...new Set(queryMatchedProviders)].sort().join("\n"), [queryMatchedProviders]);
  const discoveryKey = [queryXml,triggerUri,historyUri??"",classKey,contextualKey,policyApprovalRevision].join("\u0000");
  useEffect(() => {
    // Load personal View menu entries only while the Perspectives panel is
    // active, and only for the exact current FCT/History discovery key.
    if (viewPanel !== "perspectives") { personalDiscovery.inactive(); return; }
    if (!historyUri || !queryXml.trim()) { personalDiscovery.inactive(); return; }
    personalDiscovery.discover(discoveryKey, async signal => { const contextual=await discoverCurrentHistoryQueryProviders(historyUri,queryXml,signal,undefined,policyApprovalRevision); signal.throwIfAborted(); const providers=[...new Set([...contextual.queryProviders,...(contextualKey?contextualKey.split("\n"):[])])]; return discoverMatchedClientPerspectives(classKey?classKey.split("\n"):[],queryXml,triggerUri,historyUri,signal,providers,selectedViewUri); });
  }, [personalDiscovery,classKey,contextualKey,queryXml,triggerUri,historyUri,discoveryKey,viewPanel,policyApprovalRevision,selectedViewUri]
  const personalDiscoveryError = personalSnapshot.context.key === discoveryKey && personalSnapshot.matches("failed") ? personalSnapshot.context.error : "";
  // Render the shared ribbon projection; the foreground actor validates execution.
  const visibleViews = [...new Map(discoveredViews.map(view => [view.uri, view])).values()];
  const personalToRender = visibleViews.flatMap(view => {
    const kind = personalPerspectiveFromUri(view.uri);
    return kind ? [{ ...view, kind, label: kind === "bookmarks" ? "Bookmarks" : "History" }] : [];
  });
  const firstAvailableUri = visibleViews.find(view => !personalPerspectiveFromUri(view.uri))?.uri ?? personalToRender[0]?.uri ?? "";
  const [selectionController] = useState(createMaestroPerspectiveSelectionController);
  const selectionSnapshot = useSyncExternalStore(selectionController.subscribe,
    selectionController.getSnapshot, selectionController.getSnapshot);
  const onSelectRef = useRef(onSelectView);
  onSelectRef.current = onSelectView;
  useEffect(() => { selectionController.start(); return () => selectionController.stop(); }, [selectionController]);
  // A different authoritative FCT query re-arms initial selection; late
  // provider validation for the previous query must never own this transition.
  useEffect(() => { selectionController.send({ type: "QUERY_CHANGED" }); }, [selectionController, queryXml]);
  useEffect(() => {
    selectionController.send({ type: "RIBBON_OBSERVED", panel: viewPanel,
      loading: viewDiscoveryLoading,
      firstUri: firstAvailableUri, selectedUri: selectedViewUri });
  }, [selectionController, viewPanel, viewDiscoveryLoading, firstAvailableUri, selectedViewUri]);
  useEffect(() => {
    if (!selectionSnapshot.matches("proposed") || selectedViewUri || viewPanel === "providers" ||
      viewDiscoveryLoading) return;
    const uri = selectionSnapshot.context.proposedUri;
    if (!uri || uri !== firstAvailableUri) return;
    selectionController.send({ type: "AUTO_APPLIED", uri });
    onSelectRef.current(uri, false);
  }, [selectionController, selectionSnapshot, selectedViewUri, viewPanel, viewDiscoveryLoading, firstAvailableUri]);
  // On an explicit accordion change, activate the first actual button.
  // Do not run this on mount: a URL-restored provider selection has priority.
  const onRibbonPanelChange = (panel: "trail" | "perspectives" | "providers") => {
    if (panel === viewPanel) return;
    setViewPanel(panel);
    if (panel === "providers") {
      onFeaturesEntered();
      onSelectProvider("policies");
    }
  };
  // Discovery is observational. Selecting a ribbon item belongs only to an
  // explicit user action or the URL restoration transaction. In particular,
  // a delayed generic result cannot override a personal Bookmarks perspective.
  // A URL-restored selection is authoritative. Provider discovery may be
  // briefly empty while the class tree and login finish loading; do not
  // overwrite the saved perspective or ribbon selection during that window.
  // A saved provider selection must survive incomplete discovery on startup.
  return <MaestroHoverExpand active={viewPanel} onChange={(panel) => {
    if (panel === "trail" || panel === "perspectives" || panel === "providers") onRibbonPanelChange(panel);
  }} panels={[
          { id: "trail", label: "Trail", content: <nav aria-label="Navigation breadcrumbs" className="flex w-max min-w-full flex-nowrap items-start gap-2">
            {breadcrumbs}
          </nav> },
          { id: "perspectives", label: "Perspectives", content: <ResponsiveRibbonCarousel label="View perspectives">
            {hierarchyAvailable&&<button type="button" aria-pressed={!viewProvider && selectedViewUri === "urn:maestro:view:skos-tree"} onClick={() => onSelectView("urn:maestro:view:skos-tree")} className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${!viewProvider && selectedViewUri === "urn:maestro:view:skos-tree" ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}><FolderTree className="size-7" aria-hidden="true"/>Tree</button>}
            {visibleViews.filter(view => !personalPerspectiveFromUri(view.uri)).map((view) => {
              const active = !viewProvider && selectedViewUri === view.uri;
              // Provider metadata owns the identity; a widget icon is only a fallback.
              const xsltIcon = view.stylesheet?.match(/data-view-icon\s*=\s*["']([^"']+)["']/i)?.[1];
              const title = view.label;
              return <button type="button" key={view.uri} aria-pressed={active}
                onClick={() => onSelectView(view.uri)}
                className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${active ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                <ProviderIcon name={view.icon} secondaryName={xsltIcon} fallbackName="network" className="size-7" aria-hidden="true" />{title}
              </button>;
            })}
            {personalToRender.map(provider => {
              const uri = provider.uri;
              const active = !viewProvider && selectedViewUri === uri;
              const xsltIcon = provider.stylesheet?.match(/data-view-icon\s*=\s*["']([^"']+)["']/i)?.[1];
              return <button type="button" key={uri} aria-pressed={active}
                onClick={() => onSelectView(uri)}
                className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${active ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                <ProviderIcon name={provider.icon} secondaryName={xsltIcon} fallbackName={provider.kind === "bookmarks" ? "bookmark" : "history"} className="size-7" aria-hidden="true" />{provider.label}
              </button>;
            })}
            {viewDiscoveryError && <ErrorDetails prefix="Perspective discovery" error={viewDiscoveryError} />}
            {personalDiscoveryError && <ErrorDetails prefix="Personal perspective discovery" error={personalDiscoveryError} />}
            {viewDiscoveryLoading && <span className="px-3 text-xs text-muted-foreground">{viewDiscoveryWaiting || <ElapsedStatus label={viewDiscoveryStage || "Locating perspectives"} category="policies" operationClock={viewDiscoveryClock} />}</span>}
          </ResponsiveRibbonCarousel> },
          { id: "providers", label: "Providers", content: <ResponsiveRibbonCarousel label="View providers">
            {([
              { id: "policies", label: "Policies", Icon: ShieldCheck },
              { id: "formats", label: "Formats", Icon: FileCode2 },
              { id: "facet-widgets", label: "Facets", Icon: Filter },
              { id: "transcoders", label: "Transcoders", Icon: ArrowLeftRight },
              { id: "curators", label: "Curators", Icon: Landmark },
              { id: "kinds", label: "Kinds", Icon: Regex },
              { id: "perspectives", label: "Perspectives", Icon: Telescope },
              { id: "fsm-providers", label: "FSM Providers", Icon: Route },
            ] as const).map(({ id, label, Icon }) => {
              const active = viewProvider === id;
              return <button type="button" key={id}
                className={`group/provider-button flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${active ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}
                aria-pressed={active} onClick={() => onSelectProvider(id)}>
                <Icon className="size-7" aria-hidden="true" />
                <span className="inline-flex items-center gap-1">{label}{pendingByProvider[id]>0 &&
                  <span className={`inline-flex min-w-5 justify-center rounded-full bg-blue-600 dark:bg-blue-400 px-1.5 text-[10px] font-semibold leading-5 tabular-nums ${active ? "text-sky-100 dark:text-sky-950" : "text-background group-hover/provider-button:text-accent"}`}
                    aria-label={`${pendingByProvider[id]} pending approvals`}>{pendingByProvider[id]}</span>}</span>
              </button>;
            })}
            <button type="button" disabled title="Services catalog is planned"
              className="flex min-w-24 cursor-not-allowed flex-col items-center gap-1 rounded-md px-3 py-2 text-xs text-muted-foreground opacity-40">
              <Blocks className="size-7" aria-hidden="true" />Services
            </button>
          </ResponsiveRibbonCarousel> },
        ]}/>;
}
