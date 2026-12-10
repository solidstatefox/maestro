import { isValidRdfIri } from "./rdf-iri";
/** Generic opt-in Perspective furniture. No provider identity or algorithm is
 * special-cased. An absent declaration retains the ordinary two-pane layout. */
export const FURNITURE_NS = "gttp://ggg.maestro.ecosys/ns/ui#";
/** Explicit full-content executable capability; independent of furniture. */
export type ProviderExecution = "provider-host";
export function decodeProviderExecution(iri: string): ProviderExecution | undefined {
  if (!iri) return undefined;
  if (iri === FURNITURE_NS + "ApprovedProviderHost") return "provider-host";
  throw new Error("Unsupported Perspective execution capability.");
}
/** Shared renderer decision. This describes the renderer, not authorization;
 * discovery and the foreground actor still have to grant execution. */
export function usesPerspectiveProviderHost(provider: { execution?: ProviderExecution; furniture?: ProviderFurniture; queryStylesheet?: string; resultStylesheet?: string } | undefined): boolean {
  return Boolean(provider && (provider.execution === "provider-host" || provider.furniture || (provider.queryStylesheet && provider.resultStylesheet)));
}
export type ProviderEditorTab = "axis";
export function decodeProviderEditorTab(iri: string, furniture?: ProviderFurniture): ProviderEditorTab | undefined {
  if (!iri) return undefined;
  if (iri === FURNITURE_NS + "AxisEditor" && furniture) return "axis";
  throw new Error("Unsupported Perspective Query Tree editor capability.");
}
/** One completed computation per current workspace context; never persistent. */
export type ProviderWorkspaceMemo = { key?: string; evidenceKey?:string; registry?:unknown; value?: unknown; presentation?: unknown; tensorMathBindings?:readonly Readonly<{row:number;nodeId:string;value:number}>[]; dispose?:()=>void };
export type ProviderFurniture = "results-and-provider";
export function decodeProviderFurniture(layout: string, center: string, right: string): ProviderFurniture | undefined {
  if (!layout && !center && !right) return undefined;
  if (layout === FURNITURE_NS + "ThreePaneLayout" && center === FURNITURE_NS + "ResultsPane" && right === FURNITURE_NS + "ProviderPane") return "results-and-provider";
  throw new Error("Unsupported or incomplete Perspective furniture declaration.");
}

/** A blank-node key is an opaque response-local selection identity, not an IRI. */
export const providerBlankNodeKey = (scope:string,label:string) => JSON.stringify(["bnode",label,"","",scope]);
export type ProviderResultBadge = Readonly<{label:string;value:string;distance?:number;raw?:number;rawLabel?:string;note?:string;winner?:boolean}>;
export type ProviderResultRow = Readonly<{ uri: string; title: string; score?: number; color?: string; blankNode?:Readonly<{scope:string;label:string}>; badges?:readonly ProviderResultBadge[] }>;
export type ProviderResults = Readonly<{ complete: true; rows: readonly ProviderResultRow[] }>;
export type ProviderPopulationQuery = Readonly<{xml:string;bnodeXml?:string;sparql:string;addr:string}>;
export type ProviderResultsPage = Readonly<{
  populationQuery?:ProviderPopulationQuery;
  phase: "waiting" | "ready" | "failed";
  rows: readonly ProviderResultRow[];
  page: number;
  pageSize: number;
  total: number;
  selectedUri: string;
  highlightedUri: string;
  error: string;
}>;
export function validateProviderResults(value: unknown): readonly ProviderResultRow[] {
  const payload = value as Partial<ProviderResults> | null;
  if (!payload || payload.complete !== true || !Array.isArray(payload.rows)) throw new Error("Provider Results must contain a complete ordered population.");
  const seen = new Set<string>();
  return Object.freeze(payload.rows.map((row: ProviderResultRow) => {
    if (!row || typeof row.uri !== "string" || seen.has(row.uri) || typeof row.title !== "string" || (row.blankNode === undefined ? !isValidRdfIri(row.uri) : (!row.blankNode || typeof row.blankNode.scope !== "string" || !row.blankNode.scope || typeof row.blankNode.label !== "string" || !row.blankNode.label || row.uri !== providerBlankNodeKey(row.blankNode.scope,row.blankNode.label)))) throw new Error("Invalid or duplicate provider Results resource.");
    if (row.score !== undefined && (typeof row.score !== "number" || !Number.isFinite(row.score) || row.score < 0 || row.score > 1)) throw new Error("Provider Results score must be between 0 and 1.");
    if (row.color !== undefined && (typeof row.color !== "string" || !/^#[0-9a-f]{6}$/i.test(row.color))) throw new Error("Provider Results color must be a six-digit hex color.");
    let badges:readonly ProviderResultBadge[]|undefined;
    if(row.badges!==undefined){
      if(!Array.isArray(row.badges))throw new Error("Invalid provider Results enrichment badges.");
      badges=Object.freeze(row.badges.map((b:ProviderResultBadge)=>{
        if(!b||typeof b.label!=="string"||typeof b.value!=="string"|| (b.distance!==undefined&&(!Number.isFinite(b.distance)||b.distance<0||b.distance>1)) || (b.raw!==undefined&&!Number.isFinite(b.raw)) || (b.rawLabel!==undefined&&typeof b.rawLabel!=="string") || (b.note!==undefined&&typeof b.note!=="string") || (b.winner!==undefined&&typeof b.winner!=="boolean"))throw new Error("Invalid provider Results enrichment badge.");
        return Object.freeze({label:b.label,value:b.value,...(b.distance===undefined?{}:{distance:b.distance}),...(b.raw===undefined?{}:{raw:b.raw}),...(b.rawLabel===undefined?{}:{rawLabel:b.rawLabel}),...(b.note===undefined?{}:{note:b.note}),...(b.winner===undefined?{}:{winner:b.winner})});
      }));
    }
    seen.add(row.uri);
    return Object.freeze({uri:row.uri,title:row.title,...(row.score === undefined ? {} : {score:row.score}),...(row.color === undefined ? {} : {color:row.color}),...(row.blankNode?{blankNode:Object.freeze({scope:row.blankNode.scope,label:row.blankNode.label})}:{}),...(badges===undefined?{}:{badges})});
  }));
}

/** A presentation data channel, owned by one existing approved host mount.
 * Not a query controller or lifecycle actor. Pages are projections of a complete
 * provider-owned population; no writes into Browse Results or its selection. */
export class ProviderFurnitureChannel {
  private owner?: AbortSignal;
  private rows: readonly ProviderResultRow[] = [];
  private enrichedPage?:readonly ProviderResultRow[];
  private listeners = new Set<() => void>();
  private pageListeners = new Set<(page: ProviderResultsPage) => void>();
  private snapshot: ProviderResultsPage;
  constructor(pageSize: number, private readonly onListenerError?: (error: unknown) => void) {
    if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new Error("Invalid Results page size.");
    this.snapshot = Object.freeze({phase:"waiting",rows:Object.freeze([]),page:0,pageSize,total:0,selectedUri:"",highlightedUri:"",error:""});
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(changes: Partial<ProviderResultsPage>) {
    const next = {...this.snapshot,...changes};
    const pageChanged=next.page!==this.snapshot.page||next.pageSize!==this.snapshot.pageSize||changes.phase!==undefined;
    if(pageChanged)this.enrichedPage=undefined;
    next.rows = this.enrichedPage??(pageChanged?Object.freeze(this.rows.slice(next.page * next.pageSize,(next.page+1)*next.pageSize)):this.snapshot.rows);
    next.total = this.rows.length;
    this.snapshot = Object.freeze(next);
    for (const listener of this.listeners) listener();
    for (const listener of [...this.pageListeners]) {
      try { listener(this.snapshot); } catch (error) { this.onListenerError?.(error); }
    }
  }
  attach(signal: AbortSignal) {
    signal.throwIfAborted();
    this.owner = signal;
    this.pageListeners.clear();
    this.rows = [];
    this.update({phase:"waiting",page:0,error:"",selectedUri:"",highlightedUri:"",populationQuery:undefined});
  }
  detach(signal: AbortSignal) {
    if (this.owner !== signal) return;
    this.owner = undefined;
    this.pageListeners.clear();
    this.rows = [];
    this.update({phase:"waiting",page:0,error:"",selectedUri:"",highlightedUri:"",populationQuery:undefined});
  }
  publishPopulationQuery(signal:AbortSignal,query:ProviderPopulationQuery){
    this.assertOwner(signal);this.update({populationQuery:Object.freeze({...query})});
  }
  assertOwner(signal: AbortSignal) {
    if (this.owner !== signal || signal.aborted) throw new DOMException("Inactive provider furniture mount", "AbortError");
  }
  publish(signal: AbortSignal, payload: unknown) {
    this.assertOwner(signal);
    try { this.rows = validateProviderResults(payload); } catch (error) {
      this.fail(signal, error instanceof Error ? error.message : "Invalid provider Results.");
      throw error;
    }
    this.update({phase:"ready",page:0,error:"",selectedUri:"",highlightedUri:""});
  }
  /** Current-page enrichment never replaces or reranks the complete population. */
  enrichPage(signal:AbortSignal,payload:ProviderResults) {
    this.assertOwner(signal);
    const rows=validateProviderResults(payload),current=this.snapshot.rows;
    if(this.snapshot.phase!=="ready"||rows.length!==current.length||rows.some((r,i)=>r.uri!==current[i].uri||r.title!==current[i].title||r.score!==current[i].score||r.color!==current[i].color))throw new Error("Stale or changed provider page enrichment.");
    this.enrichedPage=rows;this.update({});
  }
  fail(signal: AbortSignal, message: string) {
    this.assertOwner(signal);
    this.rows = [];
    this.update({phase:"failed",page:0,error:String(message),selectedUri:"",highlightedUri:""});
  }
  read(signal: AbortSignal) { this.assertOwner(signal); return this.snapshot; }
  watch(signal: AbortSignal, listener: (page: ProviderResultsPage) => void) {
    this.assertOwner(signal);
    const guarded = (page: ProviderResultsPage) => { if (this.owner === signal && !signal.aborted) listener(page); };
    this.pageListeners.add(guarded);
    try { guarded(this.snapshot); } catch (error) { this.pageListeners.delete(guarded); throw error; }
    return () => { this.pageListeners.delete(guarded); };
  }
  setPage(page: number) {
    if (!this.owner || this.owner.aborted || this.snapshot.phase !== "ready" || !Number.isSafeInteger(page)) return;
    const bounded = Math.max(0,Math.min(page,Math.max(0,Math.ceil(this.rows.length/this.snapshot.pageSize)-1)));
    if (bounded !== this.snapshot.page) this.update({page:bounded,selectedUri:"",highlightedUri:""});
  }
  setPageSize(pageSize: number) {
    if (!this.owner || this.owner.aborted || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize === this.snapshot.pageSize) return;
    this.update({pageSize,page:0,selectedUri:"",highlightedUri:""});
  }
  select(uri: string) { this.setInteraction("selectedUri",uri); }
  highlight(uri: string) { this.setInteraction("highlightedUri",uri); }
  private setInteraction(field: "selectedUri" | "highlightedUri", uri: string) {
    if (!this.owner || this.owner.aborted || (uri && !this.snapshot.rows.some(row => row.uri === uri)) || this.snapshot[field] === uri) return;
    this.update({[field]:uri});
  }
}
