import type { MaestroQueryScope, MaestroQueryViewCoordinator } from "./query-view-ownership";
/** A consumer can submit an intent but cannot confer execution authority.
 * The existing foreground actor alone admits, starts, aborts and settles it. */
export type ForegroundTask = <T>(run: (signal: AbortSignal) => Promise<T>, intent?: AbortSignal | null) => Promise<T>;
export function bindForegroundTask(coordinator: MaestroQueryViewCoordinator, scope: MaestroQueryScope, generation: number): ForegroundTask {
  return (run, intent) => coordinator.execute(scope, run, intent, generation);
}
