"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Network, RefreshCw } from "lucide-react";
import { PredicateQueryTray } from "./predicate-query-inspector";
import { traceFromFct, analyticalFctError, type QueryTrace } from "@/lib/predicate-query-diagnostics";
import { PropertySynsetButton } from "./property-synset";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { isVirtuosoAnytime } from "@/lib/virtuoso-anytime";
import { ErrorDetails } from "@/components/ui/error-details";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { InputGroup, InputGroupAddon, InputGroupText } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEFAULT_PREDICATE_RANK_ALGORITHM, type PredicateRankAlgorithm } from "@/lib/fct-view-types";
import { cachedFetchFct } from "@/lib/client-query-cache";
import { providerStorage, subscribeProviderStorageChanges } from "@/lib/maestro-storage";
import { snapshotFctQueryXml } from "@/lib/fct-query-api";
import { parseFctResponse } from "@/canvas/utils/fct-response";
import { createMaestroViewDiscoveryController } from "@/lib/app-lifecycle/view-discovery";
import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import { componentRetryHeaders, retryMaestroComponent, useMaestroComponentRetry } from "@/lib/maestro-component-retry";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { joinPredicateClusterViews, PREDICATE_CLUSTER_VIEW_NAMES,
  PREDICATE_CLUSTERS_ANALYSIS_URI, type AnalyticPage, type PredicateClusterView } from "@/lib/predicate-clusters-provider";
import type { AnalysisProvider } from "@/lib/personal-sparql-reads";
import type { WorkspaceController } from "@/canvas/utils/workspace-controller";

const CONTEXT_NS = "gttp://ggg.maestro.ecosys/ns/xslt/context#";
const FCT_NS = "http://openlinksw.com/services/facets/1.0";
const RETRY_ID = "predicate-clusters";

// These settings belong to this RDF provider, not to the generic Maestro Sheet.
const DEFAULT_SETTINGS = { timeoutMs: 120000, maxCandidates: 500, maxIncidenceRows: 50000, cutoff: 0.55 } as const;
type PredicateClusterSettings = { timeoutMs: number; maxCandidates: number; maxIncidenceRows: number; cutoff: number };
const settingFields = ["timeoutMs", "maxCandidates", "maxIncidenceRows", "cutoff"] as const;
const validSetting = (key: keyof PredicateClusterSettings, value: number): boolean =>
  Number.isFinite(value) && (key === "timeoutMs" ? Number.isSafeInteger(value) && value >= 1000 && value <= 600000 :
    key === "maxCandidates" ? Number.isSafeInteger(value) && value >= 1 && value <= 1000 :
    key === "maxIncidenceRows" ? Number.isSafeInteger(value) && value >= 1 && value <= 500000 :
    value >= 0 && value <= 1);
async function readSettings(storage: ReturnType<typeof providerStorage>, signal: AbortSignal): Promise<PredicateClusterSettings> {
  signal.throwIfAborted();
  const raw = await Promise.all(settingFields.map(key => storage.get(key)));
  signal.throwIfAborted();
  const settings = { ...DEFAULT_SETTINGS } as PredicateClusterSettings;
  for (let i=0;i<settingFields.length;i++) {
    signal.throwIfAborted();
    const key = settingFields[i];
    const text = raw[i];
    if (text === null) {
      await storage.set(key, String(settings[key]));
    } else {
      const value = Number(text);
      if (!text.trim() || !validSetting(key, value))
        throw new Error(`Invalid provider cubby property ${key}: ${text}. Edit it in Sheet → Provider properties.`);
      settings[key] = value;
    }
  }
  signal.throwIfAborted();
  return settings;
}

function detachedProviderSource(liveQuery: string): string {
  const query = new DOMParser().parseFromString(snapshotFctQueryXml(liveQuery, "data"), "application/xml");
  if (query.querySelector("parsererror") || query.documentElement.localName !== "query")
    throw new Error("Invalid FCT query for Predicate Clusters.");
  const doc = document.implementation.createDocument(CONTEXT_NS, "m:context", null);
  const wrapper = doc.createElementNS(CONTEXT_NS, "m:query");
  wrapper.appendChild(doc.importNode(query.documentElement, true));
  doc.documentElement.appendChild(wrapper);
  return new XMLSerializer().serializeToString(doc);
}

/** The RDF provider's XSLT owns the projections, like the D3 Sankey program.
 * The input is detached; no mutation of live Query/History is possible. */
async function deriveQueries(liveQuery: string, stylesheet: string, settings: PredicateClusterSettings, algorithm: PredicateRankAlgorithm, signal: AbortSignal): Promise<Map<PredicateClusterView, string>> {
  const plan = await transformWithMaestroSaxon(stylesheet, detachedProviderSource(liveQuery), {signal, outputLimit: 600000});
  const doc = new DOMParser().parseFromString(plan, "application/xml");
  const root = doc.documentElement;
  if (doc.querySelector("parsererror") || root.localName !== "analysis" || root.getAttribute("kind") !== "predicate-clusters")
    throw new Error("Unexpected Predicate Clusters provider program.");
  const wrappers = Array.from(root.getElementsByTagName("query")).filter(node => node.hasAttribute("view-type"));
  if (wrappers.length !== PREDICATE_CLUSTER_VIEW_NAMES.length) throw new Error("Predicate Clusters must declare three FCT views.");
  const output = new Map<PredicateClusterView, string>();
  for (const wrapper of wrappers) {
    const kind = wrapper.getAttribute("view-type");
    if (!PREDICATE_CLUSTER_VIEW_NAMES.some(name => name === kind) || output.has(kind as PredicateClusterView))
      throw new Error("Unexpected or repeated Predicate Clusters view.");
    const query = Array.from(wrapper.children).find(node => node.localName === "query" && node.namespaceURI === FCT_NS);
    const views = query ? Array.from(query.getElementsByTagNameNS(FCT_NS, "view")) : [];
    if (!query || views.length !== 1 || views[0].getAttribute("type") !== kind ||
        views[0].getAttribute("limit") !== "200" || views[0].getAttribute("offset") !== "0")
      throw new Error("The analytical projection is missing its complete FCT view.");
    // Cutoff is an ordinary FCT view parameter, shared across all three
    // projections; the source query and its History record stay untouched.
    views[0].setAttribute("cutoff", settings.cutoff.toFixed(2));
    // Only properties-rank selects an algorithm. The two cluster projections
    // keep identical XML across ranking changes and share the incidence cache.
    if (kind === "properties-rank") views[0].setAttribute("algorithm", algorithm);
    else views[0].removeAttribute("algorithm");
    views[0].setAttribute("limit", String(settings.maxCandidates));
    views[0].setAttribute("max-candidates", String(settings.maxCandidates));
    views[0].setAttribute("max-incidence-rows", String(settings.maxIncidenceRows));
    views[0].setAttribute("timeout", String(settings.timeoutMs));
    output.set(kind as PredicateClusterView, new XMLSerializer().serializeToString(query));
  }
  return output;
}

async function loadPredicateClusterViews(liveQuery: string, stylesheet: string, settings: PredicateClusterSettings, algorithm: PredicateRankAlgorithm, kinds: readonly PredicateClusterView[], retry: number, signal: AbortSignal, record: (kind:PredicateClusterView,entries:QueryTrace)=>void): Promise<AnalyticPage[]> {
  const queries = await deriveQueries(liveQuery, stylesheet, settings, algorithm, signal);
  const views = await Promise.all(kinds.map(async kind => {
    const body = queries.get(kind);
    if (!body) throw new Error(`Missing ${kind} analytical projection.`);
    const fallback:QueryTrace = [{label:`${kind} FCT (submitted)`,query:body,language:"xml"}];
    record(kind,fallback);
    const response = await cachedFetchFct("/proxy/api/fct", {
      method: "POST", cache: "no-store", signal,
      headers: {"Content-Type": "text/xml; charset=utf-8", ...proxyDebugHeaders("predicate-clusters", `Analysis:${kind}`),
        "x-maestro-view-tab": "analyze", "x-maestro-view-ribbon": PREDICATE_CLUSTERS_ANALYSIS_URI,
        ...componentRetryHeaders(retry)},
      body,
    });
    const xml = await response.text();
    signal.throwIfAborted();
    // Keep the ENTIRE FCT error document in ErrorDetails/Copy:
    // it contains Virtuoso's original headers, body and executed SPARQL.
    record(kind,traceFromFct(xml,fallback).map(entry=>({...entry,label:`${kind}: ${entry.label}`})));
    if (!response.ok) throw analyticalFctError(response.status,xml,kind);
    const parsed = parseFctResponse(xml);
    if (parsed.viewType !== kind || parsed.error)
      throw new Error(`${kind} returned incomplete or unexpected FCT data: ${parsed.error || parsed.warning || "unknown response"}\n${xml}`);
    if(isVirtuosoAnytime(response,xml))parsed.incomplete=true;
    return parsed as AnalyticPage;
  }));
  signal.throwIfAborted();
  return views;
}

export function AnalyzePredicateClusters({workspace, definition}:{workspace:WorkspaceController;definition:AnalysisProvider}) {
  const retry = useMaestroComponentRetry(RETRY_ID);
  const {foregroundCoordinator,foregroundGeneration}=workspace;
  const scope = {tab:"analyze",ribbon:PREDICATE_CLUSTERS_ANALYSIS_URI} as const;
  const foregroundActive = foregroundCoordinator.isForegroundScope(scope,foregroundGeneration);
  // Match the exact account scope used by Sunburst's existing cubby.
  const accountScope = JSON.stringify([workspace.authSession?.graphStore,
    workspace.authSession?.graphPrefix, workspace.authSession?.username ?? workspace.authSession?.userName]);
  const storage = useMemo(() => providerStorage(definition.uri, accountScope), [definition.uri, accountScope]);
  const [settingsState,setSettingsState] = useState<{owner: string; value: PredicateClusterSettings} | null>(null);
  const owner = JSON.stringify([definition.uri,accountScope,foregroundGeneration]);
  const settings = settingsState?.owner === owner ? settingsState.value : null;
  const [settingsError,setSettingsError] = useState("");
  const [cutoffDraft,setCutoffDraft] = useState(0.55);
  const [algorithm, setAlgorithm] = useState<PredicateRankAlgorithm>(DEFAULT_PREDICATE_RANK_ALGORITHM);
  useEffect(() => {
    let live = true;
    const intent = new AbortController();
    if (!foregroundActive) return;
    setSettingsState(null);
    let hydrated = false;
    const read = () => void foregroundCoordinator.execute(scope, signal=>readSettings(storage,signal),intent.signal,foregroundGeneration).then(value => {
      if (!live) return;
      setSettingsState(previous => previous?.owner === owner && settingFields.every(field=>previous.value[field]===value[field])
        ? previous : {owner, value});
      setCutoffDraft(value.cutoff); setSettingsError("");
    }).catch(cause=>{if(live && !(cause instanceof DOMException && cause.name==="AbortError"))setSettingsError(cause instanceof Error ? cause.message : String(cause));})
      .finally(()=>{hydrated=true;});
    read();
    const unsubscribe = subscribeProviderStorageChanges(change => {
      if (hydrated && change.providerIri===definition.uri && change.accountScope===accountScope) read();
    });
    return () => {live=false;intent.abort();unsubscribe();};
  }, [storage,definition.uri,accountScope,owner,foregroundCoordinator,foregroundGeneration,foregroundActive]);
  const cutoff = settings?.cutoff ?? DEFAULT_SETTINGS.cutoff;
  const applyCutoff = (value: number) => {
    if (!validSetting("cutoff", value)) return;
    void foregroundCoordinator.execute(scope, async signal => {signal.throwIfAborted();await storage.set("cutoff", String(value));},undefined,foregroundGeneration).catch(cause => {
      if (!(cause instanceof DOMException && cause.name==="AbortError")) setSettingsError(cause instanceof Error ? cause.message : String(cause));
    });
  };
  // Independent, cancellable existing XState discovery actors: a new ranking
  // cannot invalidate or rerun the unchanged cluster membership invocation.
  const [controller] = useState(() => createMaestroViewDiscoveryController<AnalyticPage>("maestro-predicate-clusters-analysis"));
  const [rankController] = useState(() => createMaestroViewDiscoveryController<AnalyticPage>("maestro-predicate-clusters-ranking"));
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const rankSnapshot = useSyncExternalStore(rankController.subscribe, rankController.getSnapshot, rankController.getSnapshot);
  const key = useMemo(() => JSON.stringify([foregroundGeneration, workspace.queryXml, workspace.queryRefreshRevision,
    workspace.policyApprovalRevision, workspace.authSession?.userName, workspace.authSession?.graphStore, definition.uri, definition.stylesheet, owner, settings?.timeoutMs, settings?.maxCandidates, settings?.maxIncidenceRows, cutoff, retry]),
    [foregroundGeneration, workspace.queryXml, workspace.queryRefreshRevision, workspace.policyApprovalRevision, workspace.authSession?.userName, workspace.authSession?.graphStore, definition.uri, definition.stylesheet, owner, settings?.timeoutMs, settings?.maxCandidates, settings?.maxIncidenceRows, cutoff, retry]);
  const rankKey = JSON.stringify([key, algorithm]);
  const [selectedCluster, setSelectedCluster] = useState("");
  const [highlightedProperty, setHighlightedProperty] = useState("");
  const synsetKey = JSON.stringify([rankKey, highlightedProperty]);
  const [traces,setTraces] = useState<Record<string,{key:string;entries:QueryTrace}>>({});
  const record = (slot:string,traceKey:string,entries:QueryTrace) => setTraces(previous=>({...previous,[slot]:{key:traceKey,entries}}));
  const analyzerTrace = ["properties-rank","properties-cluster","clusters","synset-capability","synset-search"].flatMap(slot=>{
    const trace = traces[slot];
    return trace?.key === (slot.startsWith("synset-") ? synsetKey : slot === "properties-rank" ? rankKey : key) ? trace.entries : [];
  });
  const ready = foregroundActive && settings !== null;
  useEffect(() => { controller.start(); rankController.start(); return () => { controller.stop(); rankController.stop(); }; }, [controller, rankController]);
  useEffect(() => {
    if (workspace.queryExecutionCancelled) {controller.cancel();return;}
    if (!ready || !settings) {controller.wait(key, settingsError || (settings ? "Waiting for the graph server" : "Loading provider settings"));return;}
    controller.discover(key, intent => foregroundCoordinator.execute(scope, signal => loadPredicateClusterViews(workspace.queryXml,definition.stylesheet,settings,"structural",["properties-cluster", "clusters"],retry,signal,(kind,entries)=>{if(!signal.aborted)record(kind,key,entries);}),intent,foregroundGeneration));
  }, [controller, key, ready, workspace.queryExecutionCancelled,workspace.queryXml, definition.stylesheet, settings, settingsError, retry]);
  useEffect(() => {
    if (workspace.queryExecutionCancelled) {rankController.cancel();return;}
    if (!ready || !settings) {rankController.wait(rankKey, settingsError || (settings ? "Waiting for the graph server" : "Loading provider settings"));return;}
    rankController.discover(rankKey, intent => foregroundCoordinator.execute(scope, signal => loadPredicateClusterViews(workspace.queryXml,definition.stylesheet,settings,algorithm,["properties-rank"],retry,signal,(kind,entries)=>{if(!signal.aborted)record(kind,rankKey,entries);}),intent,foregroundGeneration));
  }, [rankController, rankKey, algorithm, ready, workspace.queryExecutionCancelled,workspace.queryXml, definition.stylesheet, settings, settingsError, retry]);
  const current = snapshot.context.key === key && rankSnapshot.context.key === rankKey;
  const phases = [snapshot.value, rankSnapshot.value].map(String);
  const phase = !current ? "waiting" : phases.includes("cancelled") ? "cancelled" : phases.includes("loading") ? "loading" : phases.includes("waiting") ? "waiting" : phases.every(value => value === "ready") ? "ready" : "failed";
  const partialViews=ready&&current&&phase==="ready"&&[...rankSnapshot.context.items,...snapshot.context.items].some(page=>page.incomplete||page.complete!=="yes");
  const [joined,setJoined] = useState<{key:string; result?:ReturnType<typeof joinPredicateClusterViews>; error:string}>({key:"",error:""});
  useEffect(()=>{
    if(!ready || !current || phase!=="ready"||partialViews) return;
    const intent=new AbortController();
    void foregroundCoordinator.execute(scope,async signal=>{
      signal.throwIfAborted();
      const result=joinPredicateClusterViews(rankSnapshot.context.items[0],snapshot.context.items[0],snapshot.context.items[1],algorithm);
      signal.throwIfAborted();
      setJoined({key:rankKey,result,error:""});
    },intent.signal,foregroundGeneration).catch(cause=>{
      if(!intent.signal.aborted && foregroundCoordinator.getGeneration()===foregroundGeneration && !(cause instanceof DOMException && cause.name==="AbortError")) setJoined({key:rankKey,error:cause instanceof Error?cause.message:String(cause)});
    });
    return ()=>intent.abort();
  },[ready,current,phase,partialViews,rankKey,rankSnapshot.context.items,snapshot.context.items,algorithm,foregroundCoordinator,foregroundGeneration]);
  const result = !partialViews && ready && current && phase === "ready" && joined.key===rankKey ? joined.result : undefined;
  const error = (snapshot.context.key === key ? snapshot.context.error : "") ||
    (rankSnapshot.context.key === rankKey ? rankSnapshot.context.error : "") || (!partialViews&&joined.key===rankKey?joined.error:"");
  const active = result?.clusters.find(cluster => cluster.id === selectedCluster) ?? result?.clusters[0];
  const onRetry = () => retryMaestroComponent(RETRY_ID);
  return <section className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Predicate Clusters analysis">
    <header className="group/header flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
      <div className="flex items-center gap-2"><Network className="size-5 text-muted-foreground" aria-hidden="true"/><div>
        <div className="flex items-center gap-2"><IncompleteWidgetIndicator source={RETRY_ID} localStatus={{incomplete:partialViews,message:"Virtuoso returned incomplete analytical views. Available rows are shown without assuming missing memberships."}} onRetry={onRetry}/><h2 className="font-semibold">Predicate Clusters</h2><PredicateQueryTray entries={analyzerTrace}/></div>
        <p className="text-xs text-muted-foreground">Properties ranked globally and grouped by shared-subject similarity</p>
        {settings && <p className="text-xs text-muted-foreground" title="Edit provider cubby values in Sheet → Provider properties">Timeout {settings.timeoutMs / 1000}s · Candidate ceiling {settings.maxCandidates} · Incidence / value-group budget {settings.maxIncidenceRows.toLocaleString()} · Sheet → Provider properties</p>}
      </div></div>
      <button type="button" title="Recompute predicate analysis" aria-label="Retry predicate analysis" onClick={onRetry}
        className="rounded-md border p-2 text-muted-foreground hover:bg-accent hover:text-foreground"><RefreshCw className="size-4"/></button>
    </header>
    <div className="flex shrink-0 flex-wrap items-center gap-3 border-b px-4 py-2 text-xs">
      <InputGroup className="w-auto flex-nowrap">
        <InputGroupAddon><InputGroupText>Ranking algorithm</InputGroupText></InputGroupAddon>
        <Select value={algorithm} onValueChange={value => { if (value === "fur" || value === "structural") setAlgorithm(value); }}>
          <SelectTrigger aria-label="Ranking algorithm" className="w-auto min-w-36 border-0 shadow-none focus-visible:ring-0"><SelectValue/></SelectTrigger>
          <SelectContent><SelectItem value="fur">Facet Utility (FUR)</SelectItem><SelectItem value="structural">Structural</SelectItem></SelectContent>
        </Select>
      </InputGroup>
      <label htmlFor="maestro-predicate-cluster-cutoff" className="whitespace-nowrap text-muted-foreground">Similarity cutoff</label>
      <input id="maestro-predicate-cluster-cutoff" type="range" min="0" max="1" step="0.05" value={cutoffDraft}
        onChange={event => setCutoffDraft(Number(event.target.value))}
        onPointerUp={() => applyCutoff(cutoffDraft)} onKeyUp={() => applyCutoff(cutoffDraft)} onBlur={() => applyCutoff(cutoffDraft)}
        className="w-36 accent-primary"/>
      <span className="tabular-nums">{cutoffDraft.toFixed(2)}</span>
      <PropertySynsetButton tree={workspace.queryTree} predicate={result?.ranks.some(property=>property.uri===highlightedProperty)?highlightedProperty:""}
        foregroundCoordinator={foregroundCoordinator} foregroundGeneration={foregroundGeneration} ready={ready} cancelled={workspace.queryExecutionCancelled} revision={workspace.queryRefreshRevision} accountScope={accountScope} onTrace={(slot,entries)=>record(slot,synsetKey,entries)}/>
      {cutoffDraft !== cutoff && <button type="button" className="underline" onClick={() => applyCutoff(cutoffDraft)}>Apply</button>}
    </div>
    {settingsError && <div role="alert" className="p-4 text-sm text-destructive">{settingsError}</div>}
    {error && <div className="p-4"><ErrorDetails prefix="Predicate Clusters" error={error}/><button className="mt-2 text-sm underline" onClick={onRetry}>Retry analysis</button></div>}
    {(phase === "loading" || phase === "waiting" || !current || (phase === "ready" && !result && !partialViews)) && !error && <p role="status" className="p-4 text-sm text-muted-foreground">{ready ? "Computing property ranking and clusters…" : "Waiting for the graph server…"}</p>}
    {phase === "cancelled" && <p role="status" className="p-4 text-sm text-muted-foreground">Analysis cancelled.</p>}
    {partialViews&&<div className="min-h-0 flex-1 overflow-auto p-4 space-y-4">{[...rankSnapshot.context.items,...snapshot.context.items].map(page=><section key={page.viewType}><h3 className="text-sm font-semibold">{page.viewType}</h3><table className="w-full text-xs"><thead><tr>{page.rows[0]?.map((cell,i)=><th key={i} className="text-left p-1">{cell.attributes.var}</th>)}</tr></thead><tbody>{page.rows.map((row,i)=><tr key={i} className="border-b">{row.map((cell,j)=><td key={j} className="p-1 break-all">{cell.label||cell.value}</td>)}</tr>)}</tbody></table></section>)}</div>}
    {result && result.ranks.length === 0 && <p role="status" className="p-4 text-sm text-muted-foreground">No predicates in this FCT population.</p>}
    {result && result.ranks.length > 0 && <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-0 overflow-hidden lg:grid-cols-[minmax(240px,0.9fr)_minmax(0,1.4fr)] lg:grid-rows-1">
      <div className="flex min-h-0 flex-col border-b lg:border-b-0 lg:border-r">
        <div className="shrink-0 border-b px-4 py-3 text-sm font-semibold">Ranked properties <span className="ml-1 text-xs font-normal text-muted-foreground">({result.ranks.length})</span></div>
        <ol className="min-h-0 flex-1 space-y-0.5 overflow-auto px-2 py-2" aria-label="Globally ranked predicates">
          {result.ranks.map(property => <li key={property.uri}>
            <button type="button" title={property.uri} onClick={() => {setSelectedCluster(property.cluster);setHighlightedProperty(property.uri);}}
              aria-pressed={highlightedProperty === property.uri}
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring ${highlightedProperty === property.uri ? "bg-accent font-semibold" : ""}`}>
              <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{property.rank}</span>
              <span className="min-w-0 flex-1 truncate">{property.label}</span>
              <span className="text-xs text-muted-foreground">{property.cluster}</span>
            </button>
          </li>)}
        </ol>
      </div>
      <div className="flex min-h-0 flex-col overflow-hidden">
        <div className="shrink-0 border-b px-4 py-3 text-sm font-semibold">Clusters <span className="ml-1 text-xs font-normal text-muted-foreground">({result.clusters.length})</span></div>
        <Tabs className="flex min-h-0 flex-1 flex-col overflow-hidden" value={active?.id || ""} onValueChange={setSelectedCluster}>
          <div className="shrink-0 overflow-x-auto border-b px-2 py-2">
            <TabsList aria-label="Predicate cluster tabs" className="w-max min-w-full justify-start">
              {result.clusters.map(cluster => <TabsTrigger key={cluster.id} value={cluster.id}
                title={`${cluster.id}: ${cluster.count} predicates; example ${cluster.sampleLabel}`}>
                {cluster.id} <span className="ml-1 tabular-nums text-muted-foreground">({cluster.count})</span>
                <span className="ml-2 max-w-36 truncate rounded border px-1 text-xs font-normal" title={cluster.sampleUri}>e.g. {cluster.sampleLabel}</span>
              </TabsTrigger>)}
            </TabsList>
          </div>
          {result.clusters.map(cluster => <TabsContent key={cluster.id} value={cluster.id} className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">{cluster.id}</span>
              <span className="text-xs text-muted-foreground">{cluster.count} {cluster.count === 1 ? "property" : "properties"}</span>
              <Badge variant="outline" title={cluster.sampleUri}>e.g. {cluster.sampleLabel}</Badge>
            </div>
            <ul className="space-y-1" aria-label={`${cluster.id} ranked properties`}>
              {cluster.members.map(member => <li key={member.uri}>
                <button type="button" title={member.uri} onClick={() => setHighlightedProperty(member.uri)}
                  aria-pressed={highlightedProperty === member.uri}
                  className={`flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent ${highlightedProperty === member.uri ? "border-ring bg-accent" : "border-transparent"}`}>
                  <span className="w-8 shrink-0 text-right tabular-nums text-muted-foreground">#{member.rank}</span>
                  <span className="min-w-0 flex-1 truncate">{member.label}</span>
                </button>
              </li>)}
            </ul>
          </TabsContent>)}
        </Tabs>
      </div>
    </div>}
  </section>;
}
