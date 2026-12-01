"use client";
import { getActorQueryAuthority, inheritActorQueryAuthority } from "./app-lifecycle/actor-query-authority";
import { subscribeMaestroQueryEvents } from "./client-query-events";

export type InitializationQueryStage = "initialization-lock" | "digest-lock" | "preparing" | "sent" | "queued" | "dispatched";
export type InitializationQueryDetail = { id: number; component: string; stage: InitializationQueryStage;
  startedAt: number; stageAt: number; lockWaitMs: number; dispatchedAt?: number; queueIndex?: number };
const listeners = new Set<() => void>();
const pending = new Map<number, InitializationQueryDetail>();
const empty: readonly InitializationQueryDetail[] = [];
let snapshot: readonly InitializationQueryDetail[] = empty;
let sequence = 0;
let retryTelemetryAfter = 0;
function publish() {
  snapshot = pending.size ? [...pending.values()] : empty;
  // Observers must never interfere with the initialization actor or transport.
  for (const listener of listeners) { try { listener(); } catch { /* passive */ } }
}
export const initializationQuerySnapshot = () => snapshot;
export const emptyInitializationQuerySnapshot = () => empty;
export function subscribeInitializationQueries(listener: () => void): () => void {
  listeners.add(listener); return () => { listeners.delete(listener); };
}
export function beginInitializationObservation(signal: AbortSignal | null | undefined, component: string, stage: InitializationQueryStage) {
  if (getActorQueryAuthority(signal) !== "personal-initialization" || !signal) return undefined;
  const id = ++sequence, now = Date.now();
  pending.set(id, { id, component, stage, startedAt: now, stageAt: now, lockWaitMs: 0 });
  function close() {
    signal!.removeEventListener("abort", close);
    if (pending.delete(id)) publish();
  }
  function update(next: InitializationQueryStage, queueIndex?: number) {
    const old = pending.get(id);
    if (!old || signal!.aborted) return;
    const now = Date.now();
    const changed = next !== old.stage;
    if (!changed && queueIndex === old.queueIndex) return;
    pending.set(id, { ...old, stage: next, stageAt: changed ? now : old.stageAt, queueIndex,
      lockWaitMs: old.lockWaitMs + (changed && (old.stage === "initialization-lock" || old.stage === "digest-lock") ? now - old.stageAt : 0),
      dispatchedAt: next === "dispatched" ? old.dispatchedAt ?? now : undefined });
    publish();
  }
  signal.addEventListener("abort", close, { once: true });
  if (signal.aborted) close(); else publish();
  return { close, update };
}
type Observation = NonNullable<ReturnType<typeof beginInitializationObservation>>;
type Transport = (input: RequestInfo | URL, init: RequestInit) => Promise<Response>;
/** Use the existing shared SSE transport. No queue entry, second SPARQL
 * request, new execution clock, or authorization is created by observation. */
export async function fetchObservedInitialization(input: RequestInfo | URL, init: RequestInit, transport: Transport, observation: Observation): Promise<Response> {
  const headers = new Headers(init.headers);
  const signal = init.signal;
  observation.update("preparing");
  let channel: Awaited<ReturnType<typeof subscribeMaestroQueryEvents>> | null = null;
  try {
    // Telemetry is optional; existing subscription has a bounded 1.5s handshake.
    if (Date.now() >= retryTelemetryAfter) {
      try {
        const id = crypto.randomUUID();
        channel = await subscribeMaestroQueryEvents(id, null, signal,
          index => observation.update(index === 0 ? "dispatched" : "queued", index),
          null, () => observation.update("dispatched", 0));
        headers.set("x-maestro-telemetry-id", id);
        headers.set("x-maestro-telemetry-stream-id", channel.streamId);
      } catch {
        // A broken telemetry connection must not repeatedly delay VIP work.
        if (!signal?.aborted) retryTelemetryAfter = Date.now() + 10_000;
      }
    }
    signal?.throwIfAborted();
    observation.update("sent");
    return await transport(input, { ...init, headers });
  } finally { channel?.close(); }
}
/** Connect's two direct Digest requests do not use personalAuthenticatedFetch. */
export async function observeDirectInitializationFetch(ownerSignal: AbortSignal, input: RequestInfo | URL, init: RequestInit, transport: Transport): Promise<Response> {
  const component = new Headers(init.headers).get("x-maestro-debug-component") || "Query";
  const requestSignal = init.signal ?? ownerSignal;
  inheritActorQueryAuthority(ownerSignal, requestSignal);
  const observation = beginInitializationObservation(requestSignal, component, "preparing");
  if (!observation) return transport(input, init);
  try { return await fetchObservedInitialization(input, init, transport, observation); }
  finally { observation.close(); }
}
