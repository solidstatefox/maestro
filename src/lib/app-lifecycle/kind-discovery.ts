import { assign, createActor, fromPromise, setup } from "xstate";
import { createMaestroOperationClock } from "@/lib/maestro-query-execution-clock";

export type KindDiscoveryResult = { kinds: string[]; incomplete: boolean };
type Context = { key: string; result: KindDiscoveryResult | null; error: string; execute: ((signal: AbortSignal) => Promise<KindDiscoveryResult>) | null };
type Event = { type: "EXECUTE"; key: string; execute: (signal: AbortSignal) => Promise<KindDiscoveryResult> } | { type: "CLEAR" };
const initial = (): Context => ({ key: "", result: null, error: "", execute: null });
/** A distinct invoked actor owns each exact query scope and its cancellation. */
export const maestroKindDiscoveryMachine = setup({
  types: { context: {} as Context, events: {} as Event },
  actors: { discover: fromPromise(async ({ input, signal }: { input: { execute: NonNullable<Context["execute"]> }; signal: AbortSignal }) => input.execute(signal)) },
}).createMachine({
  id: "maestro-kind-discovery", initial: "idle", context: initial,
  on: {
    CLEAR: { target: ".idle", actions: assign(initial) },
    EXECUTE: { guard: ({context,event}) => context.key !== event.key, target: ".loading", reenter:true, actions: assign(({ event }) => ({ ...initial(), key: event.key, execute: event.execute })) },
  },
  states: {
    idle: {},
    loading: { invoke: { src: "discover", input: ({ context }) => ({ execute: context.execute! }),
      onDone: [
        { guard: ({event}) => event.output.incomplete, target: "partial", actions: assign(({event}) => ({result:event.output,error:"",execute:null})) },
        { target: "ready", actions: assign(({ event }) => ({ result: event.output, error: "", execute: null })) },
      ],
      onError: { target: "failed", actions: assign(({ event }) => ({ result: null, error: event.error instanceof Error ? event.error.message : String(event.error), execute: null })) },
    } },
    ready: {}, partial: {}, failed: {},
  },
});
function freshActor() { return createActor(maestroKindDiscoveryMachine); }
export function createMaestroKindDiscoveryController() {
  let actor: ReturnType<typeof freshActor> | null = null;
  let snapshot = freshActor().getSnapshot();
  let subscription: { unsubscribe(): void } | null = null;
  const listeners = new Set<() => void>();
  const clock = createMaestroOperationClock();
  const publish = () => { for(const listener of listeners) listener(); };
  return {
    start() { if(actor) return; actor=freshActor(); subscription=actor.subscribe(s=>{ snapshot=s; publish(); }); actor.start(); },
    stop() { clock.stop(); subscription?.unsubscribe(); subscription=null; actor?.stop(); actor=null; snapshot=freshActor().getSnapshot(); publish(); },
    execute(key: string, run: NonNullable<Context["execute"]>) { clock.reset(); actor?.send({type:"EXECUTE",key,execute:run}); },
    clear() { clock.stop(); actor?.send({type:"CLEAR"}); },
    getClock: () => clock,
    getClockId: () => clock.id,
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
export function selectKinds(s: ReturnType<ReturnType<typeof createMaestroKindDiscoveryController>["getSnapshot"]>, key: string) {
  const same = s.context.key === key;
  const ready = same && (s.matches("ready") || s.matches("partial"));
  return { loading: same && s.matches("loading"), ready, partial: same && s.matches("partial"),
    error: same && s.matches("failed") ? s.context.error : "", availability: ready ? s.context.result?.kinds ?? [] : null };
}
