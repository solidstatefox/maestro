import { maestroQueryFetch } from '../client-query-cache';
import type { MaestroQueryScope } from './query-view-ownership';
/** Exact queue claim for a request already running inside a foreground lease. */
export type SparqlTransport = (input: RequestInfo | URL, init: RequestInit) => Promise<Response>;
export function foregroundSparqlTransport(scope: MaestroQueryScope): SparqlTransport {
  return (input, init) => {
    init.signal?.throwIfAborted();
    const headers = new Headers(init.headers);
    return maestroQueryFetch(input, {...init, headers: Object.fromEntries([...headers.entries(), ['x-maestro-view-tab',scope.tab], ['x-maestro-view-ribbon',scope.ribbon]])});
  };
}
