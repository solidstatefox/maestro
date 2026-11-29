import { assign, createActor, setup } from "xstate";
import type { RestoredViewWaitMode, RestoredViewEntryDecision } from "./restored-view-entry";
import type { ShareableUiState } from "../../canvas/utils/query-controller";

export const RESTORED_VIEW_WAIT_SECONDS = 10;
export const RESTORED_VIEW_WAIT_TICK_MS = 1000;
type Context = { target: ShareableUiState | null; reason: string; remaining: number; mode: RestoredViewWaitMode };
type Event = { type: "BEGIN"; target: ShareableUiState; reason: string; mode: RestoredViewWaitMode }
  | { type: "WAIT" } | { type: "DISMISS" } | { type: "RESET" }
  | { type: "CHECKED"; target: ShareableUiState; decision: RestoredViewEntryDecision }
  | { type: "OBSERVED"; target: ShareableUiState; decision: RestoredViewEntryDecision };
const empty = (): Context => ({ target: null, reason: "", remaining: 0, mode: "wait" });

/** The saved destination is an in-memory intent, not a second live query.
 * Only the countdown owns a timer; readiness is supplied by the existing
 * workspace actors on every tick. No request, reload or navigation lives here. */
export const restoredViewWaitMachine = setup({
  types: { context: {} as Context, events: {} as Event },
}).createMachine({
  id: "restored-view-wait", initial: "idle", context: empty,
  on: {
    BEGIN: [
      { guard: ({ event }) => event.mode === "wait", target: ".counting", reenter: true,
        actions: assign(({ event }) => ({ target: { ...event.target }, reason: event.reason, mode: event.mode, remaining: RESTORED_VIEW_WAIT_SECONDS })) },
      { target: ".offer", actions: assign(({ event }) => ({ target: { ...event.target }, reason: event.reason, mode: event.mode, remaining: 0 })) },
    ],
    // An inactive prerequisite must never keep the user trapped in a timer.
    // A real Connect/restore can rearm waiting, without replacing saved intent.
    OBSERVED: [
      { guard: ({ context, event }) => context.target === event.target && event.decision.status === "browse" && event.decision.mode !== "wait" && context.mode !== event.decision.mode,
        target: ".offer", actions: assign(({ event }) => event.decision.status === "browse" ? { mode: event.decision.mode, reason: event.decision.reason, remaining: 0 } : {}) },
      { guard: ({ context, event }) => context.target === event.target && context.mode !== "wait" && event.decision.status === "browse" && event.decision.mode === "wait",
        target: ".counting", actions: assign(({ event }) => ({ mode: "wait" as const, reason: event.decision.reason, remaining: RESTORED_VIEW_WAIT_SECONDS })) },
      { guard: ({ context, event }) => context.target === event.target && context.mode !== "wait" && event.decision.status === "admit", target: ".checking" },
    ],
    RESET: { target: ".idle", actions: assign(empty) },
  },
  states: {
    idle: {},
    counting: {
      after: { [RESTORED_VIEW_WAIT_TICK_MS]: {
        target: "checking", actions: assign(({ context }) => ({ remaining: Math.max(0, context.remaining - 1) })),
      } },
    },
    checking: { on: { CHECKED: [
      { guard: ({ context, event }) => context.target === event.target && event.decision.status === "admit",
        target: "idle", actions: assign(empty) },
      { guard: ({ context, event }) => context.target === event.target && context.mode === "wait" && context.remaining > 0 && event.decision.status === "browse" && event.decision.mode === "wait",
        target: "counting", actions: assign(({ event }) => ({ reason: event.decision.reason })) },
      { guard: ({ context, event }) => context.target === event.target,
        target: "offer", actions: assign(({ event }) => event.decision.status === "browse" ? { reason: event.decision.reason, mode: event.decision.mode, remaining: 0 } : {}) },
    ] } },
    offer: { on: {
      WAIT: { guard: ({ context }) => context.mode === "wait", target: "counting", actions: assign({ remaining: RESTORED_VIEW_WAIT_SECONDS }) },
      DISMISS: { target: "idle", actions: assign(empty) },
    } },
  },
});

/** Workspace-local, restartable like the other controllers. Strict Mode's
 * stop/start cancels the old timer and restores an outstanding intent once. */
export function createRestoredViewWaitController() {
  const fresh = () => createActor(restoredViewWaitMachine);
  let actor: ReturnType<typeof fresh> | null = null;
  let snapshot = fresh().getSnapshot();
  let subscription: { unsubscribe(): void } | null = null;
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    start() {
      if (actor) return;
      const pending = snapshot.context;
      actor = fresh();
      subscription = actor.subscribe(next => { snapshot = next; publish(); });
      actor.start();
      if (pending.target) actor.send({ type: "BEGIN", target: pending.target, reason: pending.reason, mode: pending.mode });
    },
    stop() { subscription?.unsubscribe(); subscription = null; actor?.stop(); actor = null; },
    getSnapshot: () => snapshot,
    send: (event: Event) => actor?.send(event),
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
