import { assign, createActor, fromPromise, setup } from "xstate";
import { createMaestroOperationClock, type MaestroOperationClock } from "../maestro-query-execution-clock";

/** Shared provider-job lifecycle for the FCT Providers catalog and selected Perspective projections.
 * Each use owns a separate actor instance. React reports committed inputs and readiness;
 * the actor owns deduplication, invocation, cancellation and completed-result retention. */
export type ProviderCatalogPhase = "inactive" | "waitingForResults" | "resolving" | "rendering" | "ready" | "empty" | "failed" | "cancelled";
import type { GraphServerRow } from "../client-endpoint-discovery";
export type ProviderCatalogResult = { html: string; count: number; graphRows?: GraphServerRow[] };
export type ProviderCatalogExecutor = (signal: AbortSignal, operationClockId?: string) => Promise<ProviderCatalogResult>;
type CatalogContext = { graphRows: GraphServerRow[]; key: string; html: string; count: number; error: string; inFlight: boolean; completed: boolean; executor: ProviderCatalogExecutor | null; clock: MaestroOperationClock | null };
export type ProviderCatalogEvent =
  | { type: "CATALOG_INACTIVE" }
  | { type: "CATALOG_EXECUTE"; key: string; execute: ProviderCatalogExecutor }
  | { type: "CATALOG_WAITING" | "CATALOG_STARTED" | "CATALOG_RENDERING" | "CATALOG_CANCELLED"; key: string }
  | { type: "CATALOG_RESOLVED"; key: string; html: string; count: number }
  | { type: "CATALOG_FAILED"; key: string; error: string }
  | { type: "CATALOG_OBSERVE"; key: string; ready: boolean; execute: ProviderCatalogExecutor; error?: string; cancelled?: boolean };
const empty: CatalogContext = { graphRows: [], key: "", html: "", count: 0, error: "", inFlight: false, completed: false, executor: null, clock: null };
export const maestroProviderCatalogMachine = setup({
  types: { context: {} as CatalogContext, events: {} as ProviderCatalogEvent },
  actors: { resolveCatalog: fromPromise(async ({ input, signal }: {
    input: { key: string; execute: ProviderCatalogExecutor; operationClockId: string }; signal: AbortSignal;
  }) => ({ key: input.key, ...await input.execute(signal,input.operationClockId) })) },
}).createMachine({
  id: "maestro-provider-execution", initial: "inactive", context: empty,
  on: {
    CATALOG_INACTIVE: { target: ".inactive", actions: assign(({context})=>{context.clock?.dispose();return {...empty};}) },
    // React reports committed inputs and readiness; this actor decides whether
    // a provider execution is new, already running, complete, blocked or cancelled.
    CATALOG_OBSERVE: [
      { guard: ({ event }) => !event.key, target: ".inactive", actions: assign(({context})=>{context.clock?.dispose();return {...empty};}) },
      { guard: ({ event }) => Boolean(event.cancelled), target: ".cancelled", actions: assign(({ context,event }) => {context.clock?.dispose();return { ...empty, key: event.key, completed: true };}) },
      { guard: ({ event }) => Boolean(event.error), target: ".failed", actions: assign(({ context,event }) => {context.clock?.dispose();return { ...empty, key: event.key, error: event.error!, completed: true };}) },
      { guard: ({ context, event }) => event.ready && (context.key !== event.key || (!context.inFlight && !context.completed)),
        target: ".executing", reenter: true, actions: assign(({ context,event }) => {context.clock?.dispose();return { ...empty, key: event.key, inFlight: true, executor: event.execute, clock:createMaestroOperationClock() };}) },
      { guard: ({ context, event }) => !event.ready && context.key !== event.key,
        target: ".waitingForResults", actions: assign(({ context,event }) => {context.clock?.dispose();return { ...empty, key: event.key };}) },
    ],
    CATALOG_WAITING: { guard: ({ context, event }) => context.key !== event.key, target: ".waitingForResults", actions: assign(({context,event})=>{context.clock?.dispose();return {...empty,key:event.key};}) },
    CATALOG_STARTED: { guard: ({ context, event }) => context.key !== event.key, target: ".resolving", actions: assign(({context,event})=>{context.clock?.dispose();return {...empty,key:event.key,inFlight:true};}) },
    // Actor exit automatically aborts the exact scoped job on provider/query change.
    CATALOG_EXECUTE: { guard: ({ context, event }) => context.key !== event.key, target: ".executing", reenter: true, actions: assign(({ event }) => ({
      ...empty, key: event.key, inFlight: true, executor: event.execute, clock:createMaestroOperationClock(),
    })) },
    CATALOG_RENDERING: { guard: ({ context, event }) => context.key === event.key && context.inFlight,
      target: ".rendering" },
    CATALOG_RESOLVED: [
      { guard: ({ context, event }) => context.key === event.key && context.inFlight && event.count > 0,
        target: ".ready", actions: assign(({ event }) => ({ html: event.html, count: event.count, error: "", inFlight: false, completed: true })) },
      { guard: ({ context, event }) => context.key === event.key && context.inFlight,
        target: ".empty", actions: assign(({ event }) => ({ html: event.html, count: 0, error: "", inFlight: false, completed: true })) },
    ],
    CATALOG_FAILED: { guard: ({ context, event }) => context.key === event.key && context.inFlight,
      target: ".failed", actions: assign(({ event }) => ({ html: "", count: 0, error: event.error, inFlight: false, completed: true })) },
    CATALOG_CANCELLED: { guard: ({ context, event }) => context.key === event.key && context.inFlight,
      target: ".cancelled", actions: assign(({context})=>{context.clock?.dispose();return { html: "", count: 0, error: "", inFlight: false, completed: true, clock:null };}) },
  },
  states: {
    inactive: {}, waitingForResults: { on: { CATALOG_STARTED: { target: "resolving", actions: assign(({ event }) => ({ ...empty, key: event.key, inFlight: true })) }, CATALOG_CANCELLED: { guard: ({context,event}) => context.key === event.key, target: "cancelled" }, CATALOG_EXECUTE: { target: "executing", actions: assign(({ event }) => ({ ...empty, key: event.key, inFlight: true, executor: event.execute, clock:createMaestroOperationClock() })) } } }, resolving: {}, rendering: {}, ready: {}, empty: {}, failed: {}, cancelled: {},
    executing: {
      invoke: {
        src: "resolveCatalog",
        input: ({ context }) => ({ key: context.key, execute: context.executor!, operationClockId: context.clock?.id ?? "" }),
        onDone: [
          { guard: ({ context, event }) => context.key === event.output.key && event.output.count > 0,
            target: "ready", actions: assign(({ event }) => ({ html: event.output.html, graphRows: event.output.graphRows ?? [], count: event.output.count, error: "", inFlight: false, completed: true, executor: null })) },
          { target: "empty", actions: assign(({ event }) => ({ html: event.output.html, graphRows: event.output.graphRows ?? [], count: 0, error: "", inFlight: false, completed: true, executor: null })) },
        ],
        onError: { target: "failed", actions: assign(({ event }) => ({
          html: "", count: 0, inFlight: false, completed: true, executor: null,
          error: event.error instanceof Error ? event.error.message : "Provider lookup failed.",
        })) },
      },
    },
  },
});
function newActor() { return createActor(maestroProviderCatalogMachine); }
export function createMaestroProviderCatalogController() {
  let actor: ReturnType<typeof newActor> | null = null;
  let snapshot = newActor().getSnapshot();
  const listeners = new Set<() => void>();
  let subscription: { unsubscribe(): void } | null = null;
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    start() {
      if (actor) return;
      actor = newActor();
      subscription = actor.subscribe(next => { snapshot = next; if(String(next.value)!=="executing") next.context.clock?.dispose(); publish(); });
      actor.start();
    },
    stop() {
      subscription?.unsubscribe(); subscription = null;
      snapshot.context.clock?.dispose(); actor?.stop(); actor = null;
      snapshot = newActor().getSnapshot(); publish();
    },
    send(event: ProviderCatalogEvent) { actor?.send(event); },
    execute(key: string, run: ProviderCatalogExecutor) { actor?.send({ type: "CATALOG_EXECUTE", key, execute: run }); },
    observe(key: string, ready: boolean, run: ProviderCatalogExecutor, options?: { error?: string; cancelled?: boolean }) {
      actor?.send({ type: "CATALOG_OBSERVE", key, ready, execute: run, error: options?.error, cancelled: options?.cancelled });
    },
    getClock: () => snapshot.context.clock,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
export type MaestroProviderCatalogController = ReturnType<typeof createMaestroProviderCatalogController>;
export function selectProviderCatalog(snapshot: ReturnType<MaestroProviderCatalogController["getSnapshot"]>, key: string) {
  const matching = Boolean(key) && snapshot.context.key === key;
  const phase: ProviderCatalogPhase = matching
    ? snapshot.value === "executing" ? "resolving" : snapshot.value as ProviderCatalogPhase
    : key ? "waitingForResults" : "inactive";
  return {
    phase,
    loading: phase === "waitingForResults" || phase === "resolving" || phase === "rendering",
    html: matching && (phase === "ready" || phase === "empty") ? snapshot.context.html : "",
    graphRows: matching && phase === "ready" ? snapshot.context.graphRows : [],
    count: matching && (phase === "ready" || phase === "empty") ? snapshot.context.count : 0,
    error: matching && phase === "failed" ? snapshot.context.error : "",
  };
}
