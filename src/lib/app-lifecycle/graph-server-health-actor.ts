"use client";

import { assign, createActor, setup } from "xstate";
import type { EndpointStatus } from "@/canvas/top/appbar";

/** One XState-owned health ledger for all configured endpoints. This actor is
 * observational: it never sends queries, changes query identity or cancels
 * work. The proxy scheduler and the existing health probe retain those jobs. */
type Ledger = { statuses: Record<string, EndpointStatus>; lastTransportFailure: Record<string, number>; lastHttpAt: Record<string, number>; checking: boolean; checkingIds: Record<string,boolean> };
const statusFor=(id:string,endpointUrl:string,status:number|null,diagnostic?:string):EndpointStatus=>({id,testedUrl:endpointUrl,status,state:status===null?"degraded":status>=500?"server-error":status>=400?"degraded":status>=200&&status<300?"ok":"http-error",diagnostic});
const preserveCooldown=(next:EndpointStatus,previous:EndpointStatus|undefined,now=Date.now()):EndpointStatus=>{
  if(!previous?.cooldownUntil||previous.cooldownUntil<=now)return next;
  return {...next,cooldownUntil:previous.cooldownUntil,cooldownStartedAt:previous.cooldownStartedAt??now,cooldownOriginStatus:previous.cooldownOriginStatus,
    cooldownRemainingSeconds:Math.max(1,Math.ceil((previous.cooldownUntil-now)/1000))};
};
const reportedStatus=(event:Extract<HealthEvent,{type:"QUERY_REPORTED"}>,previous:EndpointStatus|undefined):EndpointStatus=>{
  const at=event.at??Date.now();
  let next=preserveCooldown(statusFor(event.id,event.endpointUrl,event.status,event.diagnostic),previous,at);
  if(event.cooldownUntil&&event.cooldownUntil>at){
    const until=Math.max(event.cooldownUntil,previous?.cooldownUntil&&previous.cooldownUntil>at?previous.cooldownUntil:0);
    next={...next,cooldownUntil:until,cooldownStartedAt:previous?.cooldownUntil&&previous.cooldownUntil>at?previous.cooldownStartedAt??at:at,
      cooldownOriginStatus:event.cooldownOriginStatus??previous?.cooldownOriginStatus,
      cooldownRemainingSeconds:Math.max(1,Math.ceil((until-at)/1000))};
  }
  return next;
};
const tickCooldowns=(statuses:Record<string,EndpointStatus>,now=Date.now()):Record<string,EndpointStatus>=>{
  let changed=false;const next={...statuses};
  for(const [id,status] of Object.entries(statuses)){
    if(!status.cooldownUntil)continue;
    if(status.cooldownUntil<=now){
      const cleared={...status};delete cleared.cooldownUntil;delete cleared.cooldownStartedAt;delete cleared.cooldownOriginStatus;delete cleared.cooldownRemainingSeconds;
      next[id]=cleared;changed=true;
    }else{
      const remaining=Math.max(1,Math.ceil((status.cooldownUntil-now)/1000));
      if(status.cooldownRemainingSeconds!==remaining){next[id]={...status,cooldownRemainingSeconds:remaining};changed=true;}
    }
  }
  return changed?next:statuses;
};
const sameOutcome=(a:EndpointStatus|undefined,b:EndpointStatus)=>a!==undefined&&a.status===b.status&&a.state===b.state&&a.testedUrl===b.testedUrl&&a.cooldownUntil===b.cooldownUntil&&a.cooldownStartedAt===b.cooldownStartedAt&&a.cooldownRemainingSeconds===b.cooldownRemainingSeconds;
type HealthEvent =
  | { type: "RESTORE"; statuses: Record<string, EndpointStatus>; lastTransportFailure: Record<string, number>; lastHttpAt: Record<string,number> }
  | { type: "QUERY_REPORTED"; id:string; endpointUrl:string; operation:string; sequence:number; scope:number; status:number|null; timeout?:boolean; diagnostic?:string; at?:number; cooldownUntil?:number; cooldownOriginStatus?:number }
  | { type:"CHECKING"; value:boolean }
  | { type:"CHECKING_IDS"; value:Record<string,boolean> }
  | { type: "STATUS_REPLACED"; statuses: Record<string, EndpointStatus> }
  | { type: "TRANSPORT_FAILED"; id: string; endpointUrl: string; diagnostic: string; at: number }
  | { type: "PROBE_REPORTED"; status: EndpointStatus; startedAt: number };

const empty: Ledger = { statuses: {}, lastTransportFailure: {}, lastHttpAt:{}, checking:false, checkingIds:{} };
const machine = setup({ types: { context: {} as Ledger, events: {} as HealthEvent } }).createMachine({
  id: "maestro-graph-server-health", initial: "observing", context: empty,
  states: { observing: { after: { 1000: { target: "observing", reenter: true, actions: assign(({context}) => {
    const statuses=tickCooldowns(context.statuses);
    return statuses===context.statuses?{}:{statuses};
  }) } } } },
  on: {
    RESTORE: { actions: assign(({ event }) => ({ statuses:event.statuses,lastTransportFailure:event.lastTransportFailure,lastHttpAt:event.lastHttpAt,checking:false,checkingIds:{} })) },
    CHECKING:{actions:assign(({event})=>({checking:event.value}))},
    CHECKING_IDS:{actions:assign(({event})=>({checkingIds:event.value}))},
    STATUS_REPLACED:{actions:assign(({context,event})=>{
      const statuses=Object.fromEntries(Object.entries(event.statuses).map(([id,status])=>[id,preserveCooldown(status,context.statuses[id])]));
      return Object.keys(statuses).every(id=>sameOutcome(context.statuses[id],statuses[id]))&&Object.keys(context.statuses).length===Object.keys(statuses).length?{}:{statuses};
    })},
    QUERY_REPORTED: { actions: assign(({context,event})=>{
      // Completion order, not the query's dispatch order or foreground scope,
      // determines server health. Every real upstream HTTP code is evidence.
      const at=event.at??Date.now();
      const status=reportedStatus(event,context.statuses[event.id]);
      return {lastHttpAt:{...context.lastHttpAt,[event.id]:at},statuses:sameOutcome(context.statuses[event.id],status)?context.statuses:{...context.statuses,[event.id]:status}};
    }) },
    TRANSPORT_FAILED: {actions:assign(({context,event})=>{
      if(Math.max(context.lastTransportFailure[event.id]??0,context.lastHttpAt[event.id]??0)>event.at)return {};
      const status=statusFor(event.id,event.endpointUrl,null,event.diagnostic);
      return {lastTransportFailure:{...context.lastTransportFailure,[event.id]:event.at},statuses:sameOutcome(context.statuses[event.id],status)?context.statuses:{...context.statuses,[event.id]:status}};
    })},
    PROBE_REPORTED: {actions:assign(({context,event})=>{
      const status=event.status;
      // A separately started older probe may not overwrite a later query.
      if(Math.max(context.lastTransportFailure[status.id]??0,context.lastHttpAt[status.id]??0)>=event.startedAt)return {};
      if(status.state==="probe-error" && !status.attempts?.length)return {};
      const next=preserveCooldown(status,context.statuses[status.id]);
      return {lastHttpAt:{...context.lastHttpAt,[status.id]:Date.now()},statuses:sameOutcome(context.statuses[status.id],next)?context.statuses:{...context.statuses,[status.id]:next}};
    })},
  },
});

/** Mirrors Maestro's existing Strict Mode-safe actor controller contract. */
const makeHealthActor = () => createActor(machine);
type HealthActor = ReturnType<typeof makeHealthActor>;

export function createGraphServerHealthController() {
  let actor: HealthActor | null = null;
  let statuses: Record<string, EndpointStatus> = {};
  let failures: Record<string, number> = {};
  let lastHttpAt:Ledger["lastHttpAt"]={};
  let checking=false;let checkingIds:Record<string,boolean>={};
  const listeners = new Set<() => void>();
  const cooldownExpiryListeners = new Set<(id: string, status: EndpointStatus) => void>();
  let subscription: { unsubscribe(): void } | null = null;
  const publish = () => {
    if (!actor) return;
    const next = actor.getSnapshot().context;
    failures = next.lastTransportFailure;
    lastHttpAt=next.lastHttpAt;
    const now = Date.now();
    for (const [id, previous] of Object.entries(statuses)) {
      const current = next.statuses[id];
      if (previous.cooldownUntil && previous.cooldownUntil <= now &&
        (!current?.cooldownUntil || current.cooldownUntil <= now)) {
        for (const listener of cooldownExpiryListeners) {
          try { listener(id, previous); } catch { /* A refresh observer must not break health publication. */ }
        }
      }
    }
    if (next.statuses === statuses && checking===next.checking && checkingIds===next.checkingIds) return;
    statuses = next.statuses;checking=next.checking;checkingIds=next.checkingIds;
    for (const listener of listeners) listener();
  };
  return {
    start() {
      if (actor) return;
      actor = makeHealthActor();
      // Restore evidence before subscribing: XState publishes its empty initial
      // snapshot on start, which must not erase the previous Strict Mode mount.
      actor.start();
      actor.send({ type: "RESTORE", statuses, lastTransportFailure: failures, lastHttpAt });
      subscription = actor.subscribe(publish);
      publish();
    },
    stop() { subscription?.unsubscribe(); subscription = null; actor?.stop(); actor = null; },
    getSnapshot: () => statuses,
    getChecking:()=>checking,
    getCheckingIds:()=>checkingIds,
    setChecking(value:boolean){this.send({type:"CHECKING",value});},
    setCheckingIds(value:Record<string,boolean>|((current:Record<string,boolean>)=>Record<string,boolean>)){this.send({type:"CHECKING_IDS",value:typeof value==="function"?value(checkingIds):value});},
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    subscribeCooldownExpiry(listener: (id: string, status: EndpointStatus) => void) {
      cooldownExpiryListeners.add(listener);
      return () => { cooldownExpiryListeners.delete(listener); };
    },
    send(event: HealthEvent) {
      if (actor) actor.send(event);
      else if (event.type === "STATUS_REPLACED") statuses = event.statuses;
      // Keep failed observations until actor is started, without a parallel
      // React state transition table.
      else if (event.type === "TRANSPORT_FAILED") {
        failures = { ...failures, [event.id]: event.at };
        statuses = { ...statuses, [event.id]: preserveCooldown({ id: event.id, status: null, state: "degraded",
          testedUrl: event.endpointUrl, diagnostic: event.diagnostic },statuses[event.id],event.at) };
      } else if (event.type === "QUERY_REPORTED") {
        const at=event.at??Date.now();
        const status=reportedStatus(event,statuses[event.id]);
        lastHttpAt={...lastHttpAt,[event.id]:at};
        statuses={...statuses,[event.id]:status};
      }
    },
    replace(next: Record<string, EndpointStatus> | ((current: Record<string, EndpointStatus>) => Record<string, EndpointStatus>)) {
      const updated = typeof next === "function" ? next(statuses) : next;
      if (updated !== statuses) this.send({ type: "STATUS_REPLACED", statuses: updated });
    },
    reportProbe(status: EndpointStatus, startedAt: number) { this.send({ type: "PROBE_REPORTED", status, startedAt }); },
  };
}
