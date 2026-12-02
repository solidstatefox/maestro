import { browserLog } from "./maestro-client-logging";

export type ProviderFacetValues = Readonly<Record<string, readonly string[]>>;
const empty: ProviderFacetValues = Object.freeze({});
/** A lease-scoped local presentation channel, never a transport authority. */
export class ProviderFacetPresentation {
  private snapshot: ProviderFacetValues = empty;
  private identity = "";
  private listeners = new Set<(values:ProviderFacetValues)=>void>();
  constructor(private readonly signal:AbortSignal) {
    signal.throwIfAborted();
    signal.addEventListener("abort",()=>this.listeners.clear(),{once:true});
  }
  read() { this.signal.throwIfAborted(); return this.snapshot; }
  publish(values:ProviderFacetValues = empty) {
    this.signal.throwIfAborted();
    const entries=Object.entries(values).sort(([a],[b])=>a.localeCompare(b)).map(([key,terms])=>[key,Object.freeze([...new Set(terms)].sort())] as const);
    const identity=JSON.stringify(entries);
    if(identity===this.identity)return;
    this.identity=identity;this.snapshot=Object.freeze(Object.fromEntries(entries));
    for(const listener of [...this.listeners]) {
      if(this.signal.aborted)break;
      try { listener(this.snapshot); } catch(error) { browserLog.error("provider.facet-presentation.listener-failed", { error }); }
    }
  }
  subscribe(listener:(values:ProviderFacetValues)=>void) {
    this.signal.throwIfAborted();this.listeners.add(listener);
    try {listener(this.snapshot);}catch(error){this.listeners.delete(listener);throw error;}
    return ()=>this.listeners.delete(listener);
  }
}
