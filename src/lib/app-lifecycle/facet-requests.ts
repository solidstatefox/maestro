import { assign, createActor, setup } from "xstate";
import { observeQueryQueueAdmission } from "../query-queue-observation";
import { createMaestroOperationClock, type MaestroOperationClock } from "../maestro-query-execution-clock";

/** Independent FCT facet request lanes. The existing FCT proxy still executes
 * requests; XState owns their abort handles and scope-key settlement. A new
 * scope cancels only its own lane, never Properties vs Roles vs Categories vs
 * Graphs. Loaded partial/Anytime rows remain owned by the existing widgets. */
export type FacetLane = "properties" | "roles" | "categories" | "graphs";
export type FacetLanePhase = "idle" | "loading" | "ready" | "failed";
type Scope = { key: string; controller: AbortController | null; error: string; clock: MaestroOperationClock | null };
export type PersonalFacetRequestPhase = "preloading" | "queued" | "running" | "ready" | "failed" | "cancelled";
export type PersonalFacetRequest = { scope: string; token: number; phase: PersonalFacetRequestPhase; controller: AbortController; clock: MaestroOperationClock };
type Context = Record<FacetLane, Scope> & { personal: ReadonlyMap<string, PersonalFacetRequest> };
type Event =
  | { type: "FACET_STARTED"; lane: FacetLane; key: string; controller: AbortController; clock: MaestroOperationClock }
  | { type: "FACET_SETTLED"; lane: FacetLane; key: string; error?: string }
  | { type: "FACET_CANCELLED"; lane: FacetLane; key: string }
  | { type: "FACETS_RESET" }
  | { type: "PERSONAL_STARTED"; identity: string; request: PersonalFacetRequest }
  | { type: "PERSONAL_PHASE"; identity: string; token: number; phase: PersonalFacetRequestPhase }
  | { type: "PERSONAL_REMOVED"; identity: string; token: number }
  | { type: "PERSONAL_RESET" };
const blank = (): Scope => ({ key: "", controller: null, error: "", clock: null });
const initial = (): Context => ({ properties: blank(), roles: blank(), categories: blank(), graphs: blank(), personal: new Map() });
const abortScope = (scope: Scope) => { scope.controller?.abort(); scope.clock?.dispose(); };

/** Keep all action and guard implementations inside setup() so XState 5
 * infers the declared union of events instead of widening them to EventObject.
 * Each parallel lane remains independently cancellable. */
const startLane = (context: Context, event: Event, name: FacetLane): Partial<Context> => {
  if (event.type !== "FACET_STARTED") return {};
  abortScope(context[name]);
  return { [name]: { key: event.key, controller: event.controller, error: "", clock: event.clock } };
};
const settleLane = (context: Context, event: Event, name: FacetLane): Partial<Context> => {
  if (event.type !== "FACET_SETTLED") return {};
  return { [name]: { ...context[name], controller: null, error: event.error ?? "" } };
};
const cancelLane = (context: Context, name: FacetLane): Partial<Context> => {
  abortScope(context[name]);
  return { [name]: blank() };
};
const matches = (lane: FacetLane, context: Context, event: Event) =>
  "lane" in event && event.lane === lane && event.key === context[lane].key;

const facetMachineSetup = setup({
  types: { context: {} as Context, events: {} as Event },
  guards: {
    startProperties: ({ event }) => event.type === "FACET_STARTED" && event.lane === "properties",
    startRoles: ({ event }) => event.type === "FACET_STARTED" && event.lane === "roles",
    startCategories: ({ event }) => event.type === "FACET_STARTED" && event.lane === "categories",
    startGraphs: ({ event }) => event.type === "FACET_STARTED" && event.lane === "graphs",
    settlePropertiesError: ({ context, event }) => event.type === "FACET_SETTLED" && matches("properties", context, event) && context["properties"].controller !== null && Boolean(event.error),
    settleRolesError: ({ context, event }) => event.type === "FACET_SETTLED" && matches("roles", context, event) && context["roles"].controller !== null && Boolean(event.error),
    settleCategoriesError: ({ context, event }) => event.type === "FACET_SETTLED" && matches("categories", context, event) && context["categories"].controller !== null && Boolean(event.error),
    settleGraphsError: ({ context, event }) => event.type === "FACET_SETTLED" && matches("graphs", context, event) && context["graphs"].controller !== null && Boolean(event.error),
    settleProperties: ({ context, event }) => event.type === "FACET_SETTLED" && matches("properties", context, event) && context["properties"].controller !== null,
    settleRoles: ({ context, event }) => event.type === "FACET_SETTLED" && matches("roles", context, event) && context["roles"].controller !== null,
    settleCategories: ({ context, event }) => event.type === "FACET_SETTLED" && matches("categories", context, event) && context["categories"].controller !== null,
    settleGraphs: ({ context, event }) => event.type === "FACET_SETTLED" && matches("graphs", context, event) && context["graphs"].controller !== null,
    cancelProperties: ({ context, event }) => event.type === "FACET_CANCELLED" && matches("properties", context, event),
    cancelRoles: ({ context, event }) => event.type === "FACET_CANCELLED" && matches("roles", context, event),
    cancelCategories: ({ context, event }) => event.type === "FACET_CANCELLED" && matches("categories", context, event),
    cancelGraphs: ({ context, event }) => event.type === "FACET_CANCELLED" && matches("graphs", context, event),
  },
  actions: {
    startProperties: assign(({ context, event }) => startLane(context, event, "properties")),
    startRoles: assign(({ context, event }) => startLane(context, event, "roles")),
    startCategories: assign(({ context, event }) => startLane(context, event, "categories")),
    startGraphs: assign(({ context, event }) => startLane(context, event, "graphs")),
    settleProperties: assign(({ context, event }) => settleLane(context, event, "properties")),
    settleRoles: assign(({ context, event }) => settleLane(context, event, "roles")),
    settleCategories: assign(({ context, event }) => settleLane(context, event, "categories")),
    settleGraphs: assign(({ context, event }) => settleLane(context, event, "graphs")),
    cancelProperties: assign(({ context }) => cancelLane(context, "properties")),
    cancelRoles: assign(({ context }) => cancelLane(context, "roles")),
    cancelCategories: assign(({ context }) => cancelLane(context, "categories")),
    cancelGraphs: assign(({ context }) => cancelLane(context, "graphs")),
  },
});
const laneNames = {
  properties: { start: "startProperties", settle: "settleProperties", settleError: "settlePropertiesError", cancel: "cancelProperties" },
  roles: { start: "startRoles", settle: "settleRoles", settleError: "settleRolesError", cancel: "cancelRoles" },
  categories: { start: "startCategories", settle: "settleCategories", settleError: "settleCategoriesError", cancel: "cancelCategories" },
  graphs: { start: "startGraphs", settle: "settleGraphs", settleError: "settleGraphsError", cancel: "cancelGraphs" },
} as const;
const laneConfig = (name: FacetLane) => ({
  initial: "idle" as const,
  on: {
    FACET_STARTED: { guard: laneNames[name].start, target: ".loading", actions: laneNames[name].start },
    FACET_SETTLED: [
      { guard: laneNames[name].settleError, target: ".failed", actions: laneNames[name].settle },
      { guard: laneNames[name].settle, target: ".ready", actions: laneNames[name].settle },
    ],
    FACET_CANCELLED: { guard: laneNames[name].cancel, target: ".idle", actions: laneNames[name].cancel },
    FACETS_RESET: { target: ".idle", actions: laneNames[name].cancel },
  },
  states: { idle: {}, loading: {}, ready: {}, failed: {} },
});
export const maestroFacetRequestMachine = facetMachineSetup.createMachine({
  id: "maestro-parallel-facet-requests", type: "parallel", context: initial,
  on: {
    PERSONAL_STARTED: { actions: assign(({context,event})=>{
      const personal=new Map(context.personal); const previous=personal.get(event.identity); previous?.controller.abort(); previous?.clock.dispose();
      personal.set(event.identity,event.request); return {personal};
    }) },
    PERSONAL_PHASE: { actions: assign(({context,event})=>{
      const previous=context.personal.get(event.identity);
      if(!previous || previous.token!==event.token || ["ready","failed","cancelled"].includes(previous.phase) || (previous.phase==="running" && event.phase==="queued")) return {};
      const personal=new Map(context.personal); personal.set(event.identity,{...previous,phase:event.phase}); return {personal};
    }) },
    PERSONAL_REMOVED: { actions: assign(({context,event})=>{
      const previous=context.personal.get(event.identity); if(!previous || previous.token!==event.token) return {};
      previous.controller.abort(); previous.clock.dispose(); const personal=new Map(context.personal); personal.delete(event.identity); return {personal};
    }) },
    PERSONAL_RESET: { actions: assign(({context})=>{
      for(const request of context.personal.values()){request.controller.abort();request.clock.dispose();} return {personal:new Map<string,PersonalFacetRequest>()};
    }) },
  },
  states: {
    properties: laneConfig("properties"),
    roles: laneConfig("roles"),
    categories: laneConfig("categories"),
    graphs: laneConfig("graphs"),
  },
});
export function createMaestroFacetRequestController() {
  let actor: ReturnType<typeof createActor<typeof maestroFacetRequestMachine>> | null = null;
  const newActor = () => createActor(maestroFacetRequestMachine);
  let snapshot = newActor().getSnapshot();
  let subscription: {unsubscribe():void} | null = null;
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  let token = 0;
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    startActor() { if (!actor) { actor = newActor(); subscription = actor.subscribe(next => { snapshot = next; publish(); }); actor.start(); } },
    stopActor() { actor?.send({ type: "PERSONAL_RESET" }); actor?.send({ type: "FACETS_RESET" }); subscription?.unsubscribe(); subscription = null; actor?.stop(); actor = null; snapshot = newActor().getSnapshot(); publish(); },
    start(lane: FacetLane, key: string): AbortController {
      const controller = new AbortController();
      const clock = createMaestroOperationClock();
      if (actor) actor.send({ type: "FACET_STARTED", lane, key, controller, clock });
      else { controller.abort(); clock.dispose(); }
      return controller;
    },
    getClock(lane: FacetLane): MaestroOperationClock | null { return snapshot.context[lane].clock; },
    settle(lane: FacetLane, key: string, error?: string) { actor?.send({ type: "FACET_SETTLED", lane, key, error }); },
    cancel(lane: FacetLane, key: string) { actor?.send({ type: "FACET_CANCELLED", lane, key }); },
    startPersonal(identity: string, scope: string) {
      const controller=new AbortController(), run=++token, clock=createMaestroOperationClock();
      const phase=(phase:PersonalFacetRequestPhase)=>actor?.send({type:"PERSONAL_PHASE",identity,token:run,phase});
      if (!actor) { controller.abort(); clock.dispose(); }
      else actor.send({type:"PERSONAL_STARTED",identity,request:{scope,token:run,phase:"preloading",controller,clock}});
      const stopObserve=observeQueryQueueAdmission(controller.signal,()=>phase("queued"),()=>phase("running"));
      return {controller, clock, settle(result:"ready"|"failed"|"cancelled"){stopObserve();phase(result);},
        cancel(){stopObserve();controller.abort();clock.dispose();actor?.send({type:"PERSONAL_REMOVED",identity,token:run});}};
    },
    reset() { actor?.send({ type: "PERSONAL_RESET" }); actor?.send({ type: "FACETS_RESET" }); },
    snapshot: () => actor?.getSnapshot(),
  };
}
