"use client";

import { ErrorDetails } from "@/components/ui/error-details";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { ButtonGroup } from "@/components/ui/button-group";
import { Button } from "@/components/ui/button";
import { WidgetButtonFactory } from "@/components/ui/widget-button-factory";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MAESTRO_KIND_IDS, getMaestroKindsRevision, subscribeMaestroKinds } from "@/lib/maestro-kinds";
import { buildFctKindAvailabilitySparql } from "@/lib/fct-count-sparql";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { readMaestroWidgetTimeouts } from "@/lib/maestro-query-timeouts";

import { serializeFctQuery } from "@/lib/fct-query-api";
import { browserLog } from "@/lib/maestro-client-logging";
import { createMaestroKindDiscoveryController, selectKinds } from "@/lib/app-lifecycle/kind-discovery";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Code, MousePointerClick, Tally1, Tally2, Tally3, Tally4, Tally5, Globe, Type, Hash, CalendarDays, Mail, Phone, Ghost, ListFilter } from "lucide-react";
import { ReturnToFiltersButton } from "@/canvas/left/return-to-filters";
import { Skeleton } from "@/components/ui/skeleton";
import { shortenCount } from "@/lib/utils";
import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { configureInspectorTabs } from "@/canvas/left/configure-pane";
import { FCT_VIEW_TYPES } from "@/lib/fct-view-types";
import { useMemo, useEffect, useState, useSyncExternalStore } from "react";
import type { LeftPaneWorkspace } from "@/canvas/controllers/workspace-interfaces";
import type { LeftSkeletonPane } from "@/lib/app-lifecycle/skeleton-boundaries";

const kindIcons = {
  all: ListFilter, "web-url": Globe, text: Type, numeric: Hash, date: CalendarDays,
  email: Mail, phone: Phone, anynomous: Ghost,
} as const;
const kindLabel = (kind: string) => kind === "all" ? "All kinds" : kind === "anynomous" ? "Anonymous" : kind;

/** Mirror Configure's discovery scope and availability filtering. The currently
 * selected Kind remains selectable even when it has no matches in this scope. */
function useConfigureAvailableKinds(workspace: LeftPaneWorkspace, direction: "property" | "role", selected: string) {
  const [controller] = useState(createMaestroKindDiscoveryController);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const kindsRevision = useSyncExternalStore(subscribeMaestroKinds, getMaestroKindsRevision, getMaestroKindsRevision);
  const queryXml = serializeFctQuery(workspace.queryTree);
  const key = workspace.sharedExecutionReady && !workspace.queryExecutionCancelled
    ? `${queryXml}::patterns-${kindsRevision}::refresh-${workspace.queryRefreshRevision}::${direction}`
    : "";
  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);
  useEffect(() => {
    if (!key) { controller.clear(); return; }
    const snapshotTree = JSON.parse(JSON.stringify(workspace.queryTree));
    const address = workspace.queryTree.attributes.addr;
    controller.execute(key, async signal => {
      const timeoutMs = readMaestroWidgetTimeouts().kinds * 1000;
      async function run(query: string): Promise<{results?:{bindings?:Array<{maestroKind?:{value?:string}}>}; boolean?:boolean; incomplete?:boolean}> {
        const response = await maestroQueryFetch("/proxy/api/sparql", {
          method: "POST", signal, cache: "no-store",
          headers: {
            "x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query", "Content-Type": "application/json",
            "X-Maestro-Query-Label": `Configure:Kinds:${direction}`,
            ...proxyDebugHeaders("Configure:Kinds", `ConfigureKind:${direction}`),
            "X-Maestro-Operation-Clock": controller.getClockId(),
            ...(timeoutMs ? {"X-Maestro-Query-Timeout-Ms": String(timeoutMs)} : {}),
          },
          body: JSON.stringify({addr: address, query}),
        });
        const responseText = await response.text();
        let data: {results?:{bindings?:Array<{maestroKind?:{value?:string}}>};boolean?:boolean;error?:string;details?:string;incomplete?:boolean;query?:string;endpoint?:string;upstreamRequest?:unknown;upstreamResponse?:{url?:string;status?:number;statusText?:string;headers?:Record<string,string>;body?:string;bodyBase64?:string}};
        try { data = JSON.parse(responseText) as typeof data; }
        catch (error) {
          throw new Error([
            `Kind discovery proxy returned non-JSON HTTP ${response.status} ${response.statusText}.`,
            `Content-Type: ${response.headers.get("content-type") ?? "unknown"}`,
            `Proxy response body:\n${responseText}`,
            `JSON parser: ${error instanceof Error ? error.message : String(error)}`,
            `Endpoint: ${address}`,
            `SPARQL:\n${query}`,
          ].join("\n\n"));
        }
        if (!response.ok) {
          const diagnostic = [
            data.error || `Kind discovery HTTP ${response.status}`,
            `HTTP: ${response.status} ${response.statusText}`,
            `Endpoint: ${data.endpoint || address}`,
            data.query ? `SPARQL:\n${data.query}` : `SPARQL:\n${query}`,
            data.upstreamRequest ? `Outbound request diagnostics:\n${JSON.stringify(data.upstreamRequest, null, 2)}` : "",
            data.upstreamResponse ? `Upstream response document:\nURL: ${data.upstreamResponse.url ?? ""}\nHTTP: ${data.upstreamResponse.status ?? ""} ${data.upstreamResponse.statusText ?? ""}\nHeaders:\n${JSON.stringify(data.upstreamResponse.headers ?? {}, null, 2)}\nBody:\n${data.upstreamResponse.body ?? data.details ?? ""}\nBody (base64):\n${data.upstreamResponse.bodyBase64 ?? ""}` : data.details ? `Upstream response body:\n${data.details}` : "",
          ].filter(Boolean).join("\n\n");
          throw Object.assign(new Error(diagnostic), {status: response.status});
        }
        return {...data, incomplete: data.incomplete === true || response.headers.get("X-Maestro-Incomplete") === "true"};
      }
      const query = buildFctKindAvailabilitySparql(snapshotTree, direction);
      if (!query) throw new Error(`Cannot compile ${direction} Kind scope.`);
      try {
        const batch = await run(query);
        if (!Array.isArray(batch.results?.bindings)) throw new Error("Invalid Kinds SELECT result.");
        const found = new Set(batch.results.bindings.map(row => row.maestroKind?.value));
        return {kinds: MAESTRO_KIND_IDS.filter(kind => found.has(kind)), incomplete: batch.incomplete === true};
      } catch (error) {
        if (signal.aborted || (error as {status?: number}).status !== 400) throw error;
        browserLog.warn("configure.kinds.batch-fallback", error);
      }
      const checks = await Promise.allSettled(MAESTRO_KIND_IDS.map(async kind => {
        const ask = buildFctKindAvailabilitySparql(snapshotTree, direction, kind);
        if (!ask) throw new Error(`Cannot compile ${kind} preflight.`);
        const result = await run(ask);
        if (typeof result.boolean !== "boolean") throw new Error("Invalid Kinds ASK result.");
        return {kind, found: result.boolean, incomplete: result.incomplete === true};
      }));
      signal.throwIfAborted();
      const success = checks.flatMap(check => check.status === "fulfilled" ? [check.value] : []);
      if (!success.length) throw new Error("Kind availability queries failed.");
      return {kinds: success.filter(check => check.found).map(check => check.kind),
        incomplete: success.length !== checks.length || success.some(check => check.incomplete)};
    });
    return () => controller.clear();
  }, [controller, key, direction]);
  const state = selectKinds(snapshot, key);
  return MAESTRO_KIND_IDS.filter(kind => state.availability?.includes(kind) || kind === selected);
}

function KindMenuButton({ value, availableKinds, onChange }: {
  value: string;
  availableKinds: readonly string[];
  onChange: (value: string) => void;
}) {
  const SelectedIcon = kindIcons[value as keyof typeof kindIcons] ?? Type;
  const options = ["all", ...availableKinds];
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="outline" size="icon" className="size-7 h-7 w-7 shrink-0 p-0"
        aria-label={`Object kind: ${kindLabel(value)}`} title={`Object kind: ${kindLabel(value)}`}>
        <SelectedIcon className="size-4" aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="min-w-40">
      <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
        {options.map(kind => {
          const Icon = kindIcons[kind as keyof typeof kindIcons] ?? Type;
          return <DropdownMenuRadioItem key={kind} value={kind}>
            <Icon className="size-4" aria-hidden="true" />{kindLabel(kind)}
          </DropdownMenuRadioItem>;
        })}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

const tallyFrames=[Tally1,Tally2,Tally3,Tally4,Tally5];
function ConfigureTally({label}:{label:string}){
  const [frame,setFrame]=useState(0);
  useEffect(()=>{const timer=setInterval(()=>setFrame(i=>(i+1)%tallyFrames.length),1000);return ()=>clearInterval(timer);},[]);
  const Icon=tallyFrames[frame];
  return <Icon className="size-4" aria-label={label} role="status"/>;
}

/** Reuse the Configure inspector, including its XML, SPARQL and count/Kind tabs.
 * Construct the inspector only while its fallback slot is visible. */
function EmptyConfigureQueryButton({ workspace, direction }: {
  workspace: LeftPaneWorkspace;
  direction: "property" | "role";
}) {
  const group = direction === "property" ? "Properties" : "Roles";
  const { queryTree, queryWithoutPagingXml } = workspace;
  const xml = queryWithoutPagingXml(direction === "property" ? FCT_VIEW_TYPES.PROPERTIES : FCT_VIEW_TYPES.PROPERTIES_IN);
  const tabs = useMemo(() => configureInspectorTabs(queryTree, xml, direction), [queryTree, xml, direction]);
  const error = direction === "property" ? workspace.propertyFacetError : workspace.roleFacetError;
  const selectedKind = direction === "property" ? workspace.configurePropertyKind : workspace.configureRoleKind;
  const setSelectedKind = direction === "property" ? workspace.setConfigurePropertyKind : workspace.setConfigureRoleKind;
  const availableKinds = useConfigureAvailableKinds(workspace, direction, selectedKind);
  return <QueryInspectorButton
      query={xml}
      filename={direction === "property" ? "properties-fct-query.xml" : "roles-fct-query.xml"}
      codeOwner={group}
      codeDescription={direction === "property" ? "FCT and SPARQL used to enumerate outgoing predicates and values for the current resource." : "FCT and SPARQL used to enumerate incoming predicates and linked resources."}
      label={`View ${group} widget query`}
      buttonText={`${group} Query`}
      buttonVariant="outline"
      buttonSize="sm"
      buttonClassName="cursor-pointer gap-1"
      buttonIcon={<Code className="size-3.5" aria-hidden="true" />}
      primaryTabLabel="XML"
      addr={queryTree.attributes.addr}
      extraQueries={tabs}
      groupedActions={false}
      leadingActions={[
        ...(error ? [<ErrorDetails key="error" prefix={group} error={error} iconOnly buttonVariant="outline" buttonSize="icon-sm" className="h-7 w-7 shrink-0 justify-center" onRetry={() => retryMaestroComponent(direction === "property" ? "properties" : "roles")} />] : []),
        <KindMenuButton key="kind" value={selectedKind} availableKinds={availableKinds} onChange={setSelectedKind} />,
      ]}
    />;
}

/** The single, real left-pane toolbar, reused during restoration. The skeleton
 * projects the saved pane, but never fabricates working Configure buttons or
 * dispatches a query before the authoritative FCT restore has completed. */
export function LeftPaneNavigation({ workspace, restoring = false, pane }: {
  workspace: LeftPaneWorkspace;
  restoring?: boolean;
  pane?: LeftSkeletonPane;
}) {
  const {
    defaultLeftTab, commitConfigureFacetChanges, personalWidgets, endpointReadyForQuery,
    activeRoleFilters, classFacets, graphFacets, isLoadingClasses,
    isLoadingProperties, propertyFacets, isLoadingRoles, roleFacets,
    showConfigureProperties,
    showConfigureRoles, showPropertiesSpinner, showRolesSpinner,
    setFocusListOrder, setResultsPage, resultsBatchSize, setDefaultLeftTab,
    autoConfigureFacetCount, runAutoConfigure,
  } = workspace;
  const activePane = pane ?? defaultLeftTab;
  return (
              <div className="flex shrink-0 items-center gap-1 border-b px-3 py-2 text-sm whitespace-nowrap">
                {activePane === "facets" ? (
                  <>
                    <ButtonGroup aria-label="Return to filters">
                      <ReturnToFiltersButton onClick={commitConfigureFacetChanges} disabled={restoring} />

                      <Tooltip><TooltipTrigger render={<Button
                        type="button"
                        onClick={commitConfigureFacetChanges}
                        disabled={restoring}
                        variant="outline" size="sm" className="cursor-pointer"
                        aria-label={restoring ? "Loading Filters count" : `Show Filters, ${personalWidgets.length + activeRoleFilters.length + (classFacets.length > 0 && !isLoadingClasses ? 1 : 0) + (graphFacets.length > 0 ? 1 : 0)} facets`}
                      >
                        {restoring ? <Skeleton className="h-3 w-5" /> : personalWidgets.length + activeRoleFilters.length + (classFacets.length > 0 && !isLoadingClasses ? 1 : 0) + (graphFacets.length > 0 ? 1 : 0)}
                      </Button>} /><TooltipContent>{"Show Filters"}</TooltipContent></Tooltip>
                    </ButtonGroup>
                  </>
                ) : activePane === "personal" ? (
                  <>
                    {!restoring && ((isLoadingProperties && propertyFacets.length === 0) ||
                    (isLoadingRoles && roleFacets.length === 0)) ? (
                      <span role="status" aria-live="polite" className="px-2 text-xs text-muted-foreground">
                        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                          {isLoadingProperties && propertyFacets.length === 0 ? <ElapsedStatus label="Fetching properties" category="properties" operationClock={workspace.facetRequests.getClock("properties") ?? undefined} /> : null}
                          {isLoadingRoles && roleFacets.length === 0 ? <ElapsedStatus label="Fetching roles" category="roles" operationClock={workspace.facetRequests.getClock("roles") ?? undefined} /> : null}
                        </span>
                      </span>
                    ) : null}
                    {!restoring && showConfigureProperties && (
                      <WidgetButtonFactory ariaLabel="Configure Properties"
                        mainButton={<Button variant="outline" size="sm" type="button" onClick={() => { setFocusListOrder("Properties"); setResultsPage(resultsBatchSize, 0); setDefaultLeftTab("facets"); }} className="cursor-pointer gap-1" title="Configure Properties" aria-label="Configure Properties"><MousePointerClick className="size-3.5" aria-hidden="true" /> Properties</Button>}
                        counter={<Tooltip><TooltipTrigger render={<Button variant="outline" size="sm" type="button" onClick={() => { setFocusListOrder("Properties"); setResultsPage(resultsBatchSize, 0); setDefaultLeftTab("facets"); }} className="cursor-pointer gap-1" aria-label={`Show Focus properties, ${propertyFacets.length} properties`}>{showPropertiesSpinner ? <ConfigureTally label="Loading properties"/> : shortenCount(propertyFacets.length)}</Button>} /><TooltipContent>{"Show Focus properties first"}</TooltipContent></Tooltip>}
                      />
                    )}
                    {!restoring && endpointReadyForQuery && !showConfigureProperties && !showPropertiesSpinner && !isLoadingProperties && propertyFacets.length === 0 && (
                      <EmptyConfigureQueryButton workspace={workspace} direction="property" />
                    )}
                    {!restoring && showConfigureRoles && (
                      <WidgetButtonFactory ariaLabel="Configure Roles"
                        mainButton={<Button variant="outline" size="sm" type="button" onClick={() => { setFocusListOrder("Roles"); setResultsPage(resultsBatchSize, 0); setDefaultLeftTab("facets"); }} className="cursor-pointer gap-1" title="Configure Roles" aria-label="Configure Roles"><MousePointerClick className="size-3.5" aria-hidden="true" /> Roles</Button>}
                        counter={<Tooltip><TooltipTrigger render={<Button variant="outline" size="sm" type="button" onClick={() => { setFocusListOrder("Roles"); setResultsPage(resultsBatchSize, 0); setDefaultLeftTab("facets"); }} className="cursor-pointer gap-1" aria-label={`Show Focus roles, ${roleFacets.length} roles`}>{showRolesSpinner ? <ConfigureTally label="Loading roles"/> : shortenCount(roleFacets.length)}</Button>} /><TooltipContent>{"Show Focus roles first"}</TooltipContent></Tooltip>}
                      />
                    )}
                    {!restoring && endpointReadyForQuery && !showConfigureRoles && !showRolesSpinner && !isLoadingRoles && roleFacets.length === 0 && (
                      <EmptyConfigureQueryButton workspace={workspace} direction="role" />
                    )}
                    {!restoring && autoConfigureFacetCount > 0 && (
                      <ButtonGroup aria-label="Auto-configure facets">
                        <Tooltip><TooltipTrigger render={<Button variant="outline" size="sm"
                          type="button"
                          onClick={runAutoConfigure}
                          className="cursor-pointer gap-1"
                        >Auto-configure</Button>} /><TooltipContent>{"Add high-frequency Properties and Roles that apply to the current query scope"}</TooltipContent></Tooltip>

                        <Tooltip><TooltipTrigger render={<Button variant="outline" size="sm"
                          type="button"
                          onClick={runAutoConfigure}
                          className="cursor-pointer gap-1"
                          aria-label={`Auto-configure ${autoConfigureFacetCount} facets`}
                        >{shortenCount(autoConfigureFacetCount)}</Button>} /><TooltipContent>{`${autoConfigureFacetCount} facets will be added`}</TooltipContent></Tooltip>
                      </ButtonGroup>
                    )}
                  </>
                ) : <span className="px-2 text-xs font-medium">Community</span>}
              </div>
  );
}
