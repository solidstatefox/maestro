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
