import { emptyPerspectiveEligibility, reconcilePerspectiveEligibility, positiveDiscovery, pendingDiscovery, perspectiveDiscoveryScope, perspectiveImplementationKey, type PerspectiveEligibility } from "./perspective-eligibility";
import type { ProviderWorkspaceMemo } from "../provider-workspace-furniture";
import { assign, createActor, fromCallback, sendTo, setup } from "xstate";
import { BUILTIN_ANALYSIS_URIS } from "../builtin-analyses";
import { NODE_ANALYTICS_ANALYSIS_URI } from "../overview-analytics-ids";
import { OVERVIEW_PERSPECTIVE_URI } from "../overview-metrics";
import type { DiscoveredViewProvider } from "../personal-sparql-reads";
import type { ProviderKind } from "@/lib/provider-catalog-xslt";

/** The foreground is a state-machine selection, not a display hint for a
 * transport watchdog. Each transition stops the invoked request-owner actor. */
export type MaestroQueryTab = "browse" | "view" | "analyze";
export type MaestroQueryViewSelection = {
  tab: MaestroQueryTab;
  viewPanel: "trail" | "perspectives" | "providers";
  viewProvider: ProviderKind | null;
  selectedViewUri: string;
  selectedViewLabel?: string;
  selectedAnalysisUri: string;
  selectedAnalysisLabel?: string;
  histogram: boolean;
};
export type MaestroQueryViewOwner = Readonly<{ key: string; tab: MaestroQueryTab; ribbon: string }>;
export type MaestroLifecycleScope = "shared" | "record" | "personal" | "results" | "groups";
export type MaestroQueryScope = Readonly<{ tab: MaestroQueryTab | MaestroLifecycleScope; ribbon: string }>;
export const SHARED_QUERY_SCOPE = { tab: "shared", ribbon: "query" } as const;
export const RECORD_QUERY_SCOPE = { tab: "record", ribbon: "session" } as const;
export const PERSONAL_QUERY_SCOPE = { tab: "personal", ribbon: "session" } as const;
export const lifecycleScope = (scope: MaestroQueryScope): MaestroLifecycleScope | null =>
  scope.tab === "shared" && scope.ribbon === "query" ? "shared" :
  (scope.tab === "record" || scope.tab === "personal") && scope.ribbon === "session" ? scope.tab :
  (scope.tab === "results" || scope.tab === "groups") && scope.ribbon === "presentation" ? scope.tab : null;

export const SKOS_TREE_PERSPECTIVE_URI = "urn:maestro:view:skos-tree";
export const DEFAULT_QUERY_VIEW_SELECTION: MaestroQueryViewSelection = {
  tab: "browse", viewPanel: "perspectives", viewProvider: null,
  selectedViewUri: "", selectedViewLabel: "", selectedAnalysisUri: "", selectedAnalysisLabel: "", histogram: false,
};
export function maestroQueryViewOwner(selection: MaestroQueryViewSelection): MaestroQueryViewOwner {
  const { tab } = selection;
  if (tab === "browse") return { key: "browse", tab, ribbon: "browse" };
  if (tab === "view") {
    const ribbon = selection.viewPanel === "providers" ? `providers:${selection.viewProvider ?? "catalog"}`
      : `perspectives:${selection.selectedViewUri || "default"}`;
    return { key: `view:${ribbon}`, tab, ribbon };
  }
  const ribbon = `${selection.selectedAnalysisUri || "default"}${selection.histogram ? ":histogram" : ""}`;
  return { key: `analyze:${ribbon}`, tab, ribbon };
}
export function maestroQueryScopeKey(scope: MaestroQueryScope): string {
  return scope.tab === "browse" && scope.ribbon === "browse" ? "browse" : `${scope.tab}:${scope.ribbon}`;
}
export function maestroViewClaimAllowed(active: MaestroQueryViewOwner, scope: MaestroQueryScope): boolean {
  return active.key === maestroQueryScopeKey(scope);
}
export function maestroOffstageError(): DOMException {
  return new DOMException("The view that owned this query is inactive", "AbortError");
}

type ExecuteRequest = {
  type: "EXECUTE";
  ownerKey: string;
  generation: number;
  dedupeKey?: string;
  personalSessionKey?: string;
  signal?: AbortSignal | null;
  run: (signal: AbortSignal) => Promise<unknown>;
  resolve: (result: unknown) => void;
  reject: (reason: unknown) => void;
};
/** Observed facts from existing lifecycle actors and the committed Results page.
 * No caller can supply a combined readiness flag or an authorized capability. */
export type PerspectiveEvidence = Readonly<DiscoveredViewProvider>;
export type ForegroundEvidence = Readonly<{
  hydrated: boolean; restoreError: boolean; queryAvailable: boolean;
  sessionKey: string; policiesReady: boolean;
  queryIdentity: string; loadedIdentity: string; queryOperation: string; committedOperation: string;
  searching: boolean; queryPhase: string;
  perspectiveScope: string; discoveryKey: string; expectedDiscoveryKey: string; discoveryPhase: string;
  discoveryItems: readonly PerspectiveEvidence[]; discoveryError: string;
  categoryEvidenceReady: boolean; explicitClassCount: number; contextLoading: boolean;
  historyId: string; contextPhase: string;
  analysisUris: readonly string[];
  providerRevision: string; computationRevision: string;
}>;
type Event = ExecuteRequest | { type: "NAVIGATE"; selection: MaestroQueryViewSelection }
  | { type: "CANCEL" } | { type: "RESUME" } | { type: "EVIDENCE_OBSERVED"; ownerKey: string; generation: number; evidence: ForegroundEvidence }
  | { type: "ACCESS_OBSERVED"; access: AccessEvidence } | { type: "DISCOVERY_OBSERVED"; key: string; phase: string; items: readonly PerspectiveEvidence[] } | { type: "QUERY_CHANGED" };
type AccessEvidence = Readonly<{ state: string; sessionKey: string; policyStage: string }>;
function admitsPersonalSession(access: AccessEvidence, key: string): boolean {
  return !!key && access.state === "signedIn" && access.policyStage === "ready" && access.sessionKey === key;
}
const emptyAccess: AccessEvidence = {state:"restoring",sessionKey:"",policyStage:"unavailable"};
type Context = { selection: MaestroQueryViewSelection; owner: MaestroQueryViewOwner; generation: number; evidence: ForegroundEvidence | null; access: AccessEvidence; grant: Admission; perspectives: PerspectiveEligibility };
export function isPublicAnalysis(uri: string): boolean {
  return !uri || BUILTIN_ANALYSIS_URIS.has(uri) || uri === OVERVIEW_PERSPECTIVE_URI || uri === NODE_ANALYTICS_ANALYSIS_URI;
}
type Admission = { phase: "waiting" | "browse" | "catalog" | "discovery" | "perspective" | "furniture" | "axis" | "analysis"; key: string; furnitureKey: string; computationKey: string; provider?: PerspectiveEvidence };
const phase = (name: Admission["phase"], key = ""): Admission => ({ phase: name, key, furnitureKey: "", computationKey: "" });
/** Pure transition guard input; only the machine calls this policy. Discovery
 * can proceed under its separately named prerequisite actor, not as a provider. */
function perspectiveContextValid(e: ForegroundEvidence | null, access: AccessEvidence): boolean {
  // Perspective discovery validates the current History RDF and provider input shapes in its own actor. Do not gate its eligibility on the separate Query-context conformance inspector, which is intentionally inactive in View > Perspectives.
  return Boolean(e && e.hydrated && !e.restoreError && e.queryAvailable && admitsPersonalSession(access,e.sessionKey) && e.policiesReady && e.historyId);
}
function reconcileObserved(context: Context, e: ForegroundEvidence): PerspectiveEligibility {
  if (context.selection.tab !== "view" || context.selection.viewPanel === "providers") return context.perspectives.scope === e.perspectiveScope && perspectiveContextValid(e,context.access) ? context.perspectives : emptyPerspectiveEligibility();
  return reconcilePerspectiveEligibility(context.perspectives,{scope:e.perspectiveScope,authorizedContext:perspectiveContextValid(e,context.access),current:e.categoryEvidenceReady && e.discoveryKey===e.expectedDiscoveryKey && perspectiveDiscoveryScope(e.discoveryKey)===e.perspectiveScope,phase:e.discoveryPhase,items:e.discoveryItems});
}
function resolveAdmission(selection: MaestroQueryViewSelection, e: ForegroundEvidence | null, access: AccessEvidence, perspectives: PerspectiveEligibility): Admission {
  if (!e || !e.hydrated || e.restoreError || !e.queryAvailable) return phase("waiting");
  if (selection.tab === "browse") return phase("browse");
  const personal = access.state === "signedIn" && Boolean(access.sessionKey) && access.policyStage === "ready" && e.sessionKey === access.sessionKey;
  if (selection.tab === "analyze") {
    if (isPublicAnalysis(selection.selectedAnalysisUri)) return phase("analysis");
    return personal && e.analysisUris.includes(selection.selectedAnalysisUri) ? phase("analysis", e.sessionKey) : phase("waiting");
  }
  if (!personal) return phase("waiting");
  const pageReady = !e.searching && e.queryPhase === "ready" && e.committedOperation === e.queryOperation && e.loadedIdentity === e.queryIdentity;
  if (selection.viewPanel === "providers") return selection.viewProvider && pageReady ? phase("catalog", e.sessionKey) : phase("discovery", e.sessionKey);
  if (!perspectiveContextValid(e,access)) return phase("discovery", e.sessionKey);
  // The built-in SKOS Tree consumes the active FCT query directly. Unlike a
  // discovered Results-page perspective, its hierarchy and numeric projections
  // are independent of Results pagination/completion, but remain under the same
  // authenticated foreground owner and cancellation lifecycle.
  if (selection.selectedViewUri === SKOS_TREE_PERSPECTIVE_URI) {
    const key = JSON.stringify([e.perspectiveScope, e.queryIdentity, e.queryOperation, SKOS_TREE_PERSPECTIVE_URI]);
    return { phase: "perspective", key, furnitureKey: "", computationKey: "" };
  }
  if (perspectives.scope !== e.perspectiveScope) return phase("discovery", e.sessionKey);
  const provider = perspectives.items.find(item => item.uri === selection.selectedViewUri);
  if (!provider || !pageReady)
    return phase("discovery", e.sessionKey);
  const implementation = perspectiveImplementationKey(provider);
  const key = JSON.stringify([e.perspectiveScope, e.queryIdentity, e.queryOperation, implementation, e.providerRevision]);
  // Only furniture providers consume the shared computation memo. Generic
  // Perspectives must not acquire a computation lease from unrelated Kinds
  // or furniture metadata revisions.
  const computationKey = provider.furniture
    ? JSON.stringify([e.sessionKey, implementation, e.computationRevision])
    : "";
  return { phase: provider.furniture ? provider.editorTab === "axis" ? "axis" : "furniture" : "perspective", key,
    furnitureKey: provider.furniture ? key : "", computationKey, provider };
}
function sameEvidence(previous: ForegroundEvidence | null, next: ForegroundEvidence): boolean {
  if (!previous) return false;
  return (Object.keys(next) as (keyof ForegroundEvidence)[]).every(key => {
    if (key === "discoveryItems") return previous.discoveryItems.length === next.discoveryItems.length && previous.discoveryItems.every((item,index)=>(item===next.discoveryItems[index] || JSON.stringify(item)===JSON.stringify(next.discoveryItems[index])));
    if (key === "analysisUris") return previous.analysisUris.length === next.analysisUris.length && previous.analysisUris.every((uri,index)=>uri===next.analysisUris[index]);
    return previous[key] === next[key];
  });
}
function authorityChanged(context: Context, evidence: ForegroundEvidence): boolean {
  const previous = context.grant;
  const next = resolveAdmission(context.selection, evidence, context.access, reconcileObserved(context,evidence));
  return previous.phase !== next.phase || previous.key !== next.key || previous.computationKey !== next.computationKey;
}

/** The worker is an invoked XState actor: it *starts* every transport, owns
 * every AbortController, and stops all of them on its own state exit. React
 * may send a query intent, but it cannot dispatch a network request. */
type OperationEvent = ExecuteRequest | { type: "REVOKE_PERSONAL" };
const viewOperations = fromCallback<OperationEvent>(({ receive }) => {
  type Subscriber = { finish: (ok: boolean, value: unknown) => void };
  type Flight = { controller: AbortController; key?: string; personal: boolean; subscribers: Set<Subscriber> };
  const running = new Set<Flight>();
  const flights = new Map<string, Flight>();
  const remove = (flight: Flight) => {
    running.delete(flight);
    if (flight.key && flights.get(flight.key) === flight) flights.delete(flight.key);
  };
  const settle = (flight: Flight, ok: boolean, value: unknown) => {
    remove(flight);
    for (const subscriber of [...flight.subscribers]) subscriber.finish(ok,value);
  };
  const stop = (flight: Flight) => {
    const controller = flight.controller;
    controller.abort();
    settle(flight,false,maestroOffstageError());
  };
  receive((event) => {
    if (event.type === "REVOKE_PERSONAL") {
      for (const flight of [...running]) if (flight.personal) stop(flight);
      return;
    }
    if (event.signal?.aborted) { event.reject(maestroOffstageError()); return; }
    const key = event.dedupeKey ? JSON.stringify([event.ownerKey,event.generation,event.personalSessionKey,event.dedupeKey]) : undefined;
    const existing = key ? flights.get(key) : undefined;
    const flight = existing ?? {controller:new AbortController(),key,personal:!!event.personalSessionKey,subscribers:new Set<Subscriber>()};
    if (!existing) { running.add(flight); if (key) flights.set(key,flight); }
    const subscriber: Subscriber = {finish(ok,value) {
      if (!flight.subscribers.delete(subscriber)) return;
      event.signal?.removeEventListener("abort", onAbort);
      if (ok) event.resolve(value); else event.reject(value);
    }};
    const onAbort = () => {
      subscriber.finish(false,maestroOffstageError());
      if (!flight.subscribers.size) stop(flight);
    };
    flight.subscribers.add(subscriber);
    event.signal?.addEventListener("abort",onAbort,{once:true});
    if (event.signal?.aborted) onAbort();
    if (existing || flight.controller.signal.aborted) return;
    // Only the live invoked actor starts work. Concurrent equivalent intents
    // share one invocation, but each subscriber has independent cancellation.
    const signal = flight.controller.signal;
    void Promise.resolve().then(() => {
      signal.throwIfAborted();
      return event.run(signal);
    }).then(result => settle(flight,!signal.aborted,signal.aborted?maestroOffstageError():result), error => settle(flight,false,error));
  });
  return () => { for (const flight of [...running]) stop(flight); };
});

export const maestroQueryViewMachine = setup({
  types: { context: {} as Context, events: {} as Event, input: {} as {generation: number} },
  actors: { operations: viewOperations },
}).createMachine({
  id: "maestro-workspace-view-execution", initial: "waiting",
  context: ({input}) => ({ selection: { ...DEFAULT_QUERY_VIEW_SELECTION }, owner: maestroQueryViewOwner(DEFAULT_QUERY_VIEW_SELECTION), generation: input.generation, evidence: null, access: emptyAccess, grant: phase("waiting"), perspectives:emptyPerspectiveEligibility() }),
  on: {
    NAVIGATE: [
      { guard: ({ context, event }) => context.owner.key === maestroQueryViewOwner(event.selection).key,
        actions: assign(({ event }) => ({ selection: { ...event.selection } })) },
      { target: ".waiting", reenter: true, actions: assign(({ context, event }) => ({
        selection: { ...event.selection }, owner: maestroQueryViewOwner(event.selection), generation: context.generation + 1, evidence: null, grant:phase("waiting"),
        perspectives: event.selection.tab === "view" && event.selection.viewPanel !== "providers" && context.selection.tab === "view" && context.selection.viewPanel !== "providers" ? context.perspectives : emptyPerspectiveEligibility(),
      })) },
    ],
    ACCESS_OBSERVED: [
      { guard: ({context,event})=>JSON.stringify(context.access)===JSON.stringify(event.access) },
      // Personal approval evidence cannot survive a changed account or policy lifecycle.
      { guard: ({context})=>context.selection.tab==="view" || context.selection.tab==="analyze" && !isPublicAnalysis(context.selection.selectedAnalysisUri),
        target:".waiting", reenter:true, actions:assign(({context,event})=>({access:event.access,evidence:null,grant:phase("waiting"),perspectives:emptyPerspectiveEligibility(),generation:context.generation+1})) },
      { guard: ({context})=>(context.grant.phase === "browse" || context.grant.phase === "analysis"), actions:[assign(({event})=>({access:event.access})),sendTo("view-operations",()=>({type:"REVOKE_PERSONAL"} as const))] },
      { actions:assign(({event})=>({access:event.access})) },
    ],
    DISCOVERY_OBSERVED: {
      // Revoke immediately on negative/changed executable evidence or another
      // authority scope, before React commits the next observed snapshot.
      // Same-scope loading alone does not withdraw a confirmed grant.
      guard: ({context,event}) => {
        const p=context.grant.provider;
        if (!p) return false;
        const sameScope=perspectiveDiscoveryScope(event.key)===context.perspectives.scope;
        if (!sameScope) return true;
        if (pendingDiscovery(event.phase)) return false;
        const next=event.items.find(item=>item.uri===p.uri);
        return !positiveDiscovery(event.phase) || !next || perspectiveImplementationKey(next)!==perspectiveImplementationKey(p);
      },
      target:".waiting", reenter:true,
      actions:assign(({context,event})=>({evidence:null,grant:phase("waiting"),generation:context.generation+1,
        perspectives: perspectiveDiscoveryScope(event.key)===context.perspectives.scope && positiveDiscovery(event.phase)
          ? {scope:context.perspectives.scope,items:context.perspectives.items.filter(p=>event.items.some(next=>next.uri===p.uri && perspectiveImplementationKey(next)===perspectiveImplementationKey(p)))}
          : emptyPerspectiveEligibility()})),
    },
    EVIDENCE_OBSERVED: [
      { guard: ({ context, event }) => event.ownerKey !== context.owner.key || event.generation !== context.generation },
      { guard: ({ context, event }) => sameEvidence(context.evidence,event.evidence) },
      { guard: ({context,event}) => authorityChanged(context,event.evidence), target: ".resolving", reenter: true,
        actions: assign(({context,event})=>({evidence:event.evidence,perspectives:reconcileObserved(context,event.evidence),generation:context.generation+1})) },
      { actions: assign(({context,event})=>{const perspectives=reconcileObserved(context,event.evidence);return {evidence:event.evidence,perspectives,grant:resolveAdmission(context.selection,event.evidence,context.access,perspectives)};}) },
    ],
    QUERY_CHANGED: { target: ".waiting", reenter: true, actions: assign(({context})=>({generation:context.generation+1,evidence:null,grant:phase("waiting"),perspectives:emptyPerspectiveEligibility()})) },
    CANCEL: { target: ".cancelled", actions: assign(({context})=>({generation:context.generation+1,evidence:null,grant:phase("waiting"),perspectives:emptyPerspectiveEligibility()})) },
  },
  states: {
    waiting: { on: { EXECUTE: { actions: ({ event }) => event.reject(maestroOffstageError()) } } },
    resolving: { entry: assign(({context})=>({grant:resolveAdmission(context.selection,context.evidence,context.access,context.perspectives)})), always: [
      { guard: ({context})=>context.grant.phase==="browse", target: "foreground.browse" },
      { guard: ({context})=>context.grant.phase==="catalog", target: "foreground.catalog" },
      { guard: ({context})=>context.grant.phase==="discovery", target: "discovery" },
      { guard: ({context})=>context.grant.phase==="perspective", target: "foreground.perspective" },
      { guard: ({context})=>context.grant.phase==="furniture", target: "foreground.furniture" },
      { guard: ({context})=>context.grant.phase==="axis", target: "foreground.axis" },
      { guard: ({context})=>context.grant.phase==="analysis", target: "foreground.analysis" },
      { target: "waiting" },
    ] },
    discovery: { on: { EXECUTE: { actions: ({ event }) => event.reject(maestroOffstageError()) } } },
    foreground: {
      invoke: { id: "view-operations", src: "operations" },
      initial: "browse",
      states: { browse: {}, catalog: {}, perspective: {}, furniture: {}, axis: {}, analysis: {} },
      on: {
        EXECUTE: [
          { guard: ({ context, event }) => event.ownerKey === context.owner.key && event.generation === context.generation &&
            (!event.personalSessionKey || admitsPersonalSession(context.access,event.personalSessionKey)),
            actions: sendTo("view-operations", ({ event }) => event) },
          { actions: ({ event }) => event.reject(maestroOffstageError()) },
        ],
      },
    },
    cancelled: { on: {
      DISCOVERY_OBSERVED: { actions:assign({evidence:null}) },
      ACCESS_OBSERVED: { actions:assign(({event})=>({access:event.access,evidence:null,grant:phase("waiting")})) },
      NAVIGATE: [
        { guard: ({context,event})=>context.owner.key===maestroQueryViewOwner(event.selection).key, actions:assign(({event})=>({selection:{...event.selection}})) },
        { actions:assign(({context,event})=>({selection:{...event.selection},owner:maestroQueryViewOwner(event.selection),generation:context.generation+1,evidence:null})) },
      ],
      EVIDENCE_OBSERVED: { guard:({context,event})=>event.ownerKey===context.owner.key && event.generation===context.generation,
        actions:assign(({event})=>({evidence:event.evidence})) },
      QUERY_CHANGED: {actions:assign(({context})=>({generation:context.generation+1,evidence:null}))},
      CANCEL: {},
      EXECUTE: { actions: ({ event }) => event.reject(maestroOffstageError()) },
      RESUME: { target: "waiting", actions: assign(({context})=>({generation:context.generation+1,evidence:null,grant:phase("waiting")})) },
    } },
  },
});
export type ForegroundSnapshot = ReturnType<ReturnType<typeof createForegroundActor>["getSnapshot"]>;
function createForegroundActor(generation = 0) { return createActor(maestroQueryViewMachine, {input:{generation}}); }
/** Local authoring can repair a query even when its Results have failed. This is
 * not an execution grant: registry/network work still needs the mounted provider. */
export function axisAuthoringAllowed(snapshot: ForegroundSnapshot): boolean {
  if (snapshot.matches("cancelled")) return false;
  const {selection,evidence:e,access} = snapshot.context;
  return Boolean(selection.tab === "view" && selection.viewPanel !== "providers" && e && e.hydrated && !e.restoreError && e.queryAvailable &&
    perspectiveContextValid(e,access) && snapshot.context.perspectives.scope===e.perspectiveScope &&
    snapshot.context.perspectives.items.some(provider => provider.uri === selection.selectedViewUri && provider.furniture && provider.editorTab === "axis"));
}
export function selectEligiblePerspectives(snapshot: ForegroundSnapshot, scope: string): readonly PerspectiveEvidence[] {
  const {perspectives,selection,access}=snapshot.context;
  return !snapshot.matches("cancelled") && selection.tab==="view" && selection.viewPanel!=="providers" && access.state==="signedIn" && access.policyStage==="ready" && perspectives.scope===scope ? perspectives.items : [];
}
export function selectForegroundCapabilities(snapshot: ForegroundSnapshot) {
  const axis = snapshot.matches({foreground:"axis"});
  const furniture = axis || snapshot.matches({foreground:"furniture"});
  const perspective = furniture || snapshot.matches({foreground:"perspective"});
  const admission = perspective ? snapshot.context.grant : null;
  return { axis, axisAuthoring: axis || axisAuthoringAllowed(snapshot), furniture, perspective, facets: snapshot.matches({foreground:"browse"}) || furniture, analysis:snapshot.matches({foreground:"analysis"}),
    catalog:snapshot.matches({foreground:"catalog"}), foreground:snapshot.matches("foreground"),
    furnitureKey:admission?.furnitureKey ?? "", computationKey:admission?.computationKey ?? "", provider:admission?.provider };
}

type PresentationToken = symbol;
type LifecycleEvent = ExecuteRequest | { type: "OBSERVE"; key: string; ready: boolean }
  | { type: "PRESENTATION"; token: PresentationToken | null }
  | { type: "CANCEL" } | { type: "RESUME" };
type LifecycleContext = { key: string; ready: boolean; generation: number; cancelled: boolean;
  presentationRequired: boolean; presentation: PresentationToken | null };
const scopeAdmitted = (context: LifecycleContext) => Boolean(context.key && context.ready && !context.cancelled &&
  (!context.presentationRequired || context.presentation));
/** A scope's invoked worker owns all transport signals. Presentation-owned
 * scopes additionally require a live lease; independent infrastructure does not. */
export const maestroScopedOperationsMachine = setup({
  types: { context: {} as LifecycleContext, events: {} as LifecycleEvent, input: {} as { presentationRequired: boolean } },
  actors: { operations: viewOperations },
}).createMachine({
  id: "maestro-scoped-operations", initial: "waiting",
  context: ({input}) => ({ key: "", ready: false, generation: 0, cancelled: false,
    presentationRequired: input.presentationRequired, presentation: null }),
  on: {
    OBSERVE: [
      { guard: ({context,event}) => context.key === event.key && context.ready === event.ready },
      { guard: ({context}) => context.cancelled, actions: assign(({context,event}) => ({key:event.key, ready:event.ready, generation:context.generation+1})) },
      { guard: ({context,event}) => scopeAdmitted({...context,key:event.key,ready:event.ready}), target: ".active", reenter:true, actions: assign(({context,event}) => ({key:event.key,ready:true,generation:context.generation+1})) },
      { target: ".waiting", actions: assign(({context,event}) => ({key:event.key,ready:event.ready,generation:context.generation+1})) },
    ],
    PRESENTATION: [
      { guard: ({context,event}) => !context.presentationRequired || context.presentation === event.token },
      { guard: ({context}) => context.cancelled, actions: assign(({context,event})=>({presentation:event.token,generation:context.generation+1})) },
      { guard: ({context,event})=>scopeAdmitted({...context,presentation:event.token}), target: ".active", reenter:true, actions: assign(({context,event})=>({presentation:event.token,generation:context.generation+1})) },
      { target: ".waiting", actions: assign(({context,event})=>({presentation:event.token,generation:context.generation+1})) },
    ],
    CANCEL: { target: ".cancelled", actions: assign({cancelled:true}) },
    RESUME: [
      { guard: ({context}) => !context.cancelled },
      { guard: ({context}) => scopeAdmitted({...context,cancelled:false}), target: ".active", actions: assign(({context}) => ({cancelled:false,generation:context.generation+1})) },
      { target: ".waiting", actions: assign(({context}) => ({cancelled:false,generation:context.generation+1})) },
    ],
  },
  states: {
    waiting: {on:{EXECUTE:{actions:({event})=>event.reject(maestroOffstageError())}}},
    active: {invoke:{id:"scoped-operations",src:"operations"},on:{EXECUTE:[
      {guard:({context,event})=>event.generation===context.generation && event.ownerKey===context.key && scopeAdmitted(context),
        actions:sendTo("scoped-operations",({event})=>event)},
      {actions:({event})=>event.reject(maestroOffstageError())},
    ]}},
    cancelled: {on:{EXECUTE:{actions:({event})=>event.reject(maestroOffstageError())}}},
  },
});
function scopedOperations(presentationRequired = false) { return createActor(maestroScopedOperationsMachine, {input:{presentationRequired}}); }

/** Each workspace constructs and starts its own supervisor. There is no
 * module-global actor or separate registry of stale offstage requests. */
export function createMaestroQueryViewCoordinator() {
  let actor = createForegroundActor();
  const providerModels = new Map<string,ProviderWorkspaceMemo>();
  const clearProviderModels = () => {for(const model of providerModels.values())model.dispose?.();providerModels.clear();};
  let modelScope="";
  const createScopes = () => ({ shared: scopedOperations(), record: scopedOperations(true), personal: scopedOperations(), results: scopedOperations(true), groups: scopedOperations(true) });
  let scopes = createScopes();
  const savedScopes: Record<MaestroLifecycleScope, {key:string;ready:boolean}> = {
    shared:{key:"",ready:false},record:{key:"",ready:false},personal:{key:"",ready:false},results:{key:"",ready:false},groups:{key:"",ready:false},
  };
  let scopeSubscriptions: {unsubscribe():void}[] = [];
  let started = false;
  let stopped = false;
  let savedSelection: MaestroQueryViewSelection = { ...DEFAULT_QUERY_VIEW_SELECTION };
  let savedCancelled = false;
  let savedGeneration = 0;
  const listeners = new Set<() => void>();
  let subscription: { unsubscribe(): void } | null = null;
  const notify = () => { for (const listener of listeners) listener(); };
  const ensureStarted = () => {
    if (stopped) throw maestroOffstageError();
    if (started) return;
    subscription = actor.subscribe(notify);
    actor.start();
    scopeSubscriptions = Object.values(scopes).map(child => child.subscribe(notify));
    for (const [name,child] of Object.entries(scopes)) {
      child.start();
      child.send({type:"OBSERVE",...savedScopes[name as MaestroLifecycleScope]});
      if (savedCancelled) child.send({type:"CANCEL"});
    }
    started = true;
  };
  return {
    start() {
      if (stopped) {
        actor = createForegroundActor(savedGeneration + 1);
        scopes = createScopes();
        stopped = false; started = false;
        ensureStarted();
        actor.send({ type: "NAVIGATE", selection: savedSelection });
        if (savedCancelled) actor.send({ type: "CANCEL" });
        // Re-observe prerequisites after restart; old evidence cannot grant a new lease.
      } else ensureStarted();
    },
    select(selection: MaestroQueryViewSelection): boolean {
      ensureStarted();
      const previous = actor.getSnapshot().context.selection;
      const old = actor.getSnapshot().context.owner.key;
      if (Object.keys({ ...previous, ...selection }).every(key => previous[key as keyof MaestroQueryViewSelection] === selection[key as keyof MaestroQueryViewSelection])) return false;
      // Revoke presentation leases before the next foreground can dispatch.
      if (maestroQueryViewOwner(selection).key !== old) {
        for (const child of Object.values(scopes)) child.send({type:"PRESENTATION",token:null});
      }
      actor.send({ type: "NAVIGATE", selection });
      return actor.getSnapshot().context.owner.key !== old;
    },
    observeAccess(access: AccessEvidence) {
      if (stopped) return;
      ensureStarted();
      const previous=actor.getSnapshot().context.access;
      if(access.state!=="signedIn"||access.sessionKey!==previous.sessionKey){clearProviderModels();modelScope="";}
      if (JSON.stringify(previous) !== JSON.stringify(access)) actor.send({type:"ACCESS_OBSERVED",access});
    },
    observeDiscovery(key: string, phase: string, items: readonly PerspectiveEvidence[] = []) {
      if (stopped || !started) return;
      if (actor.getSnapshot().context.grant.provider) actor.send({type:"DISCOVERY_OBSERVED",key,phase,items});
    },
    observeEvidence(ownerKey: string, generation: number, evidence: ForegroundEvidence) {
      if (stopped) return;
      ensureStarted();
      const current = actor.getSnapshot().context;
      if (current.owner.key !== ownerKey || current.generation !== generation || sameEvidence(current.evidence,evidence)) return;
      // Memo lifetime follows the next authorized furniture computation,
      // not every observed workspace revision.
      const nextPerspectives = reconcileObserved(current,evidence);
      const nextGrant = resolveAdmission(current.selection,evidence,current.access,nextPerspectives);
      const scope=nextGrant.computationKey || JSON.stringify([evidence.sessionKey,"no-furniture-computation"]);
      if(scope!==modelScope){clearProviderModels();modelScope=scope;}
      actor.send({type:"EVIDENCE_OBSERVED",ownerKey,generation,evidence});
    },
    providerComputationMemo(key:string):ProviderWorkspaceMemo|undefined {
      const snapshot=actor.getSnapshot();
      if(stopped||!key||snapshot.context.grant.computationKey!==key||!selectForegroundCapabilities(snapshot).furniture)return undefined;
      const model=providerModels.get(key)??{};
      providerModels.delete(key);providerModels.set(key,model);
      while(providerModels.size>4){const oldest=providerModels.keys().next().value;if(oldest===undefined)break;providerModels.get(oldest)?.dispose?.();providerModels.delete(oldest);}
      return model;
    },
    isAxisAuthoringAuthorized(generation: number) {
      const snapshot = actor.getSnapshot();
      return !stopped && snapshot.context.generation === generation && selectForegroundCapabilities(snapshot).axisAuthoring;
    },
    isAxisAuthorized(generation: number) {
      const snapshot = actor.getSnapshot();
      return !stopped && snapshot.context.generation === generation && snapshot.matches({foreground:"axis"});
    },
    isFurnitureAuthorized(generation: number) {
      const snapshot = actor.getSnapshot();
      return !stopped && snapshot.context.generation === generation && selectForegroundCapabilities(snapshot).furniture;
    },
    isForegroundScope(scope: MaestroQueryScope, generation: number) {
      const snapshot = actor.getSnapshot();
      return !stopped && snapshot.context.generation === generation && snapshot.matches("foreground") && maestroViewClaimAllowed(snapshot.context.owner,scope);
    },
    isPersonalForegroundScope(scope: MaestroQueryScope, generation: number, sessionKey: string) {
      const snapshot = actor.getSnapshot();
      return !stopped && snapshot.context.generation === generation && snapshot.matches("foreground") && maestroViewClaimAllowed(snapshot.context.owner,scope) &&
        admitsPersonalSession(snapshot.context.access,sessionKey);
    },
    observeScope(name: MaestroLifecycleScope, key: string, ready: boolean) {
      ensureStarted();
      const previous = savedScopes[name];
      if (previous.key === key && previous.ready === ready) return;
      savedScopes[name] = {key,ready};
      scopes[name].send({type:"OBSERVE",key,ready});
      if (name === "shared" && previous.key !== key) actor.send({type:"QUERY_CHANGED"});
    },
    /** React reports a committed presentation; only the XState scope can admit
     * its queries. Cleanup from a replaced mount cannot revoke a newer lease. */
    mountPresentation(name: MaestroLifecycleScope, ownerKey: string): () => void {
      if (stopped) return () => {};
      ensureStarted();
      const child = scopes[name];
      if (actor.getSnapshot().context.owner.key !== ownerKey || !child.getSnapshot().context.presentationRequired) return () => {};
      const token = Symbol(name);
      child.send({type:"PRESENTATION",token});
      return () => { if (!stopped && scopes[name] === child && child.getSnapshot().context.presentation === token) child.send({type:"PRESENTATION",token:null}); };
    },
    isScopeReady(name: MaestroLifecycleScope) {return !stopped && scopes[name].getSnapshot().matches("active");},
    ownsPendingKey(key: string) {
      if (key === "shared:query") return scopes.shared.getSnapshot().matches("active");
      if (key === "record:session") return scopes.record.getSnapshot().matches("active");
      if (key === "personal:session") return scopes.personal.getSnapshot().matches("active");
      if (key === "results:presentation") return scopes.results.getSnapshot().matches("active");
      if (key === "groups:presentation") return scopes.groups.getSnapshot().matches("active");
      return actor.getSnapshot().matches("foreground") && key === actor.getSnapshot().context.owner.key;
    },
    isReady: () => actor.getSnapshot().matches("foreground"),
    cancel() { ensureStarted(); if (actor.getSnapshot().matches("cancelled")) return; savedCancelled = true; actor.send({ type: "CANCEL" }); for (const child of Object.values(scopes)) child.send({type:"CANCEL"}); },
    resume() { ensureStarted(); if (!actor.getSnapshot().matches("cancelled")) return; savedCancelled = false; actor.send({ type: "RESUME" }); for (const child of Object.values(scopes)) child.send({type:"RESUME"}); },
    getActive: () => actor.getSnapshot().context.owner,
    getSelection: () => actor.getSnapshot().context.selection,
    getGeneration: () => actor.getSnapshot().context.generation,
    getSnapshot: () => actor.getSnapshot(),
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    execute<T>(scope: MaestroQueryScope, run: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal | null, expectedGeneration?: number, options?: {dedupeKey?: string; personalSessionKey?: string}): Promise<T> {
      if (stopped || signal?.aborted) return Promise.reject(maestroOffstageError());
      ensureStarted();
      const ownedScope = lifecycleScope(scope);
      if (ownedScope) {
        const child = scopes[ownedScope], snapshot = child.getSnapshot();
        if (!snapshot.matches("active") || actor.getSnapshot().matches("cancelled")) return Promise.reject(maestroOffstageError());
        return new Promise<T>((resolve,reject)=>child.send({type:"EXECUTE",ownerKey:snapshot.context.key,generation:snapshot.context.generation,signal,
          run:run as (signal:AbortSignal)=>Promise<unknown>,resolve:resolve as (value:unknown)=>void,reject}));
      }
      const { owner, generation } = actor.getSnapshot().context;
      if (!actor.getSnapshot().matches("foreground") || !maestroViewClaimAllowed(owner, scope) || (expectedGeneration !== undefined && expectedGeneration !== generation)) return Promise.reject(maestroOffstageError());
      return new Promise<T>((resolve, reject) => actor.send({
        type: "EXECUTE", ownerKey: owner.key, generation, signal, ...options,
        run: run as (signal: AbortSignal) => Promise<unknown>, resolve: resolve as (result: unknown) => void, reject,
      }));
    },
    stop() {
      if (stopped) return;
      savedSelection = actor.getSnapshot().context.selection;
      savedCancelled = actor.getSnapshot().matches("cancelled");
      savedGeneration = actor.getSnapshot().context.generation;
      clearProviderModels();modelScope="";
      stopped = true; started = false;
      subscription?.unsubscribe(); subscription = null;
      for (const sub of scopeSubscriptions) sub.unsubscribe(); scopeSubscriptions = [];
      for (const child of Object.values(scopes)) child.stop();
      actor.stop(); notify();
    },
  };
}
export type MaestroQueryViewCoordinator = ReturnType<typeof createMaestroQueryViewCoordinator>;
