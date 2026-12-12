/** Proxy-dispatch-driven execution clock. Browser and proxy queue waiting are excluded.
 * Start and completion are pushed independently by /proxy/api/service (subscribeQueryEvents). */

export interface MaestroOperationClock {
  readonly id: string;
  getPhase(): string;
  setPhase(phase: string): void;
  start(): void;
  complete(serverElapsedMs?: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
  reset(): void;
  dispose(): void;
  getElapsedMs(): number;
  isRunning(): boolean;
  subscribe(listener: () => void): () => void;
}
let operationClockSequence = 0;
const operationClocks = new Map<string, MaestroOperationClock>();
/** A clock belongs to one operation/controller, never to a reusable UI scope. */
export function createMaestroOperationClock(): MaestroOperationClock {
  const id = `operation-${++operationClockSequence}-${Date.now().toString(36)}`;
  const listeners = new Set<() => void>();
  let elapsedMs = 0, startedAt = 0, activeRequests = 0, paused = false, disposed = false, phase = "Queued";
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  const publish = () => { for (const listener of listeners) listener(); };
  const startTicks = () => { if (tickTimer === null) tickTimer = setInterval(publish, 1000); };
  const stopTicks = () => { if (tickTimer !== null) clearInterval(tickTimer); tickTimer = null; };
  const clock: MaestroOperationClock = {
    id,
    getPhase() { return phase; },
    setPhase(value) { if (disposed || !value.trim()) return; phase = value.trim(); publish(); },
    start() { if (disposed || paused) return; if (activeRequests++ === 0) { startedAt = performance.now(); phase = "Executing"; startTicks(); } publish(); },
    complete(serverElapsedMs) {
      if (disposed || activeRequests <= 0) return;
      activeRequests--;
      if (activeRequests === 0) { elapsedMs += Math.max(0, serverElapsedMs ?? performance.now() - startedAt); startedAt = 0; phase = "Completed"; stopTicks(); }
      publish();
    },
    pause() { if (disposed) return; if (activeRequests > 0) elapsedMs += Math.max(0, performance.now() - startedAt); activeRequests = 0; paused = true; startedAt = 0; phase = "Paused"; stopTicks(); publish(); },
    resume() { if (disposed || !paused) return; paused = false; activeRequests = 1; startedAt = performance.now(); phase = "Executing"; startTicks(); publish(); },
    stop() { if (disposed) return; if (activeRequests > 0) elapsedMs += Math.max(0, performance.now() - startedAt); activeRequests = 0; paused = false; startedAt = 0; phase = "Stopped"; stopTicks(); publish(); },
    reset() { if (disposed) return; elapsedMs = 0; activeRequests = 0; paused = false; startedAt = 0; phase = "Queued"; stopTicks(); publish(); },
    dispose() { if (disposed) return; disposed = true; activeRequests = 0; paused = false; startedAt = 0; phase = "Disposed"; stopTicks(); listeners.clear(); operationClocks.delete(id); },
    getElapsedMs() { return elapsedMs + (activeRequests > 0 ? Math.max(0, performance.now() - startedAt) : 0); },
    isRunning() { return activeRequests > 0; },
    subscribe(listener) { if (disposed) return () => undefined; listeners.add(listener); return () => listeners.delete(listener); },
  };
  operationClocks.set(id, clock);
  return clock;
}
export function getMaestroOperationClock(id: string | null | undefined): MaestroOperationClock | null {
  return id ? operationClocks.get(id) ?? null : null;
}

export type MaestroQueryClockScope = "alphabet" | "properties" | "roles" | "categories" | "categoryTree" | "graphs" | "results" | "counts" | "groups" | "record" | "recordGraphs" | "recordAuthors" | "policies" | "personal" | "statuses" | "analysis" | "views" | `component:${string}`;
type ClockState = { active: number; elapsedMs: number; activeSince: number; lastCompletedAt: number; lastStartedAt: number };
const clocks = new Map<MaestroQueryClockScope, ClockState>();
let clockGeneration = 0;
const scopeGenerations = new Map<MaestroQueryClockScope, number>();
/** A component Retry/new scope must not inherit elapsed time from an older
 * request for that same component. Other active clocks remain untouched. */
export function resetMaestroQueryExecutionScope(scope: MaestroQueryClockScope): void {
  clocks.delete(scope);
  scopeGenerations.set(scope, (scopeGenerations.get(scope) ?? clockGeneration) + 1);
}

export function maestroQueryClockScope(headers?: Headers): MaestroQueryClockScope | null {
  if (!headers) return null;
  const label = `${headers.get("x-maestro-debug-source") ?? ""} ${headers.get("x-maestro-debug-component") ?? ""}`.toLowerCase();
  // Match query identity from proxy request headers, not component mount time.
  if (label.includes("querycontextvalidation")) return "component:query-context";
  if (label.includes("configure:kinds")) {
    if (label.includes("configurekind:property")) return "component:kinds:property";
    if (label.includes("configurekind:role")) return "component:kinds:role";
    return "component:kinds";
  }
  if (label.includes("results-search") || label.includes("resultstotalcount") || label.includes("results-total-count") || label.includes("results-enrichment")) return "results";
  if (label.includes("group-values-fct") || label.includes("group-members-fct")) return "groups";
  if (label.includes("record-graph-discovery")) return "recordGraphs";
  if (label.includes("record-author-discovery")) return "recordAuthors";
  if (label.includes("record-policy") || label.includes("record-template") || label.includes("record-shacl") || label.includes("record-xslt")) return "policies";
  if (label.includes("record-") || label.includes("recorddescription")) return "record";
  // Distinct counts have an independent Sheet budget: never charge their
  // elapsed time to Personal facet *value* requests or their denominator.
  if (label.includes("distinct-count-fct") || label.includes("numeric-domain") || label.includes("numericfacet")) return "counts";
  if (label.includes("personal-widget-values") || label.includes("personal-role-widget-values") ||
      label.includes("personalwidgetquerylistener") || label.includes("personalrolewidget")) return "personal";
  if (label.includes("status-facet") || label.includes("statuses-facet")) return "statuses";
  if (label.includes("analyze-values")) return "analysis";
  if (label.includes("view-discover") || label.includes("view-provider") || label.includes("view-policy")) return "views";
  if (label.includes("alphabet")) return "alphabet";
  if (label.includes("classes-hierarchy")) return "categoryTree";
  if (label.includes("facetloader:properties")) return "properties";
  if (label.includes("facetloader:roles")) return "roles";
  if (/facetloader:classes/.test(label)) return "categories";
  if (/facetloader:graphs/.test(label) || label.includes("graph-list")) return "graphs";
  return null;
}

export function beginMaestroQueryExecution(scope: MaestroQueryClockScope): (serverElapsedMs?: number) => void {
  const now = performance.now();
  const state = clocks.get(scope) ?? { active: 0, elapsedMs: 0, activeSince: 0, lastCompletedAt: 0, lastStartedAt: 0 };
  // Keep accumulated time across idle gaps and panel remounts.
  // Dispatch is reported by the proxy after it acquires the upstream slot.
  if (state.active === 0) state.activeSince = now;
  state.lastStartedAt = now;
  state.active++;
  clocks.set(scope, state);
  let ended = false;
  return (serverElapsedMs?: number) => {
    if (ended) return;
    ended = true;
    const end = performance.now();
    state.active = Math.max(0, state.active - 1);
    if (state.active === 0) {
      // The proxy supplies the authoritative monotonic execution duration.
      // Concurrent subqueries still use union time, not overlapping totals.
      state.elapsedMs += Math.max(0, serverElapsedMs ?? end - state.activeSince);
      state.lastCompletedAt = end;
    }
  };
}

export function getMaestroQueryExecutionMs(scope: MaestroQueryClockScope): number {
  const state = clocks.get(scope);
  if (!state) return 0;
  return state.elapsedMs + (state.active > 0 ? Math.max(0, performance.now() - state.activeSince) : 0);
}

/** One polling snapshot for the loading UI. lastStartedAt distinguishes queued work
 * from a request which dispatched (and may already have completed). */
export function getMaestroQueryExecutionSnapshot(scope: MaestroQueryClockScope): { elapsedMs: number; active: number; lastStartedAt: number; generation: number } {
  const state = clocks.get(scope);
  return {
    elapsedMs: getMaestroQueryExecutionMs(scope),
    active: state?.active ?? 0,
    lastStartedAt: state?.lastStartedAt ?? 0,
    generation: scopeGenerations.get(scope) ?? clockGeneration,
  };
}

/** Reset all execution totals before a new live-query pipeline. Old in-flight
 * completion callbacks retain their old state objects, not these new clocks. */
export function resetMaestroQueryExecutionClocks(): void {
  clocks.clear();
  clockGeneration++;
  scopeGenerations.clear();
}
