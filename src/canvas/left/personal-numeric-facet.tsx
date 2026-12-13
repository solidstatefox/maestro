"use client";
import { useFacetProviderRendered } from "@/canvas/diagnostics/facet-provider-progress";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { isVirtuosoAnytime,virtuosoAnytimeMessage } from "@/lib/virtuoso-anytime";
import { ErrorDetails } from "@/components/ui/error-details";
import { useProviderWidgetLifecycle } from "@/canvas/diagnostics/use-provider-widget-lifecycle";
import { useEffect, useMemo, useRef, useState } from "react";
import { Slider } from "@/components/ui/slider";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { createMaestroOperationClock, type MaestroOperationClock } from "@/lib/maestro-query-execution-clock";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { sanitizeUpstreamDiagnostic } from "@/lib/upstream-error";
import { serializeFctQuery } from "@/lib/fct-query-api";
import { fctQueryIriContext } from "@/lib/fct-iri";
import { cloneFctQueryTree } from "@/lib/fct-query-clone";
import { buildFctCountSparql } from "@/lib/fct-count-sparql";
import type { FctQueryNode, FctQueryTree } from "@/lib/fct-query-api";
import type { NumericFacetProvider } from "@/canvas/left/personal-date-facet";

const numeric = (value: string | undefined): number | null => {
  if (!value?.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};
const format = (number: number) => Number(number.toPrecision(10)).toString();
/** Compact display only; range values and SPARQL bounds retain full precision. */
const display = (number: number) => new Intl.NumberFormat(typeof navigator !== "undefined" ? navigator.language : "en-US", {
  notation: "compact", maximumSignificantDigits: 5,
}).format(number);

/** Pure exact domain request shared by the slider and its Code Block. */
export function compileNumericFacetDomain(tree:FctQueryTree, property:string, provider:NumericFacetProvider, selected?:FctQueryNode, nativeFiniteScope=false) {
    // Expand the property for provider/SPARQL matching but retain the raw
    // FCT token at the UI callback boundary.
    const iriContext = fctQueryIriContext(serializeFctQuery(tree));
    const propertyIri = iriContext.expand(property);
    // Exclude only this facet's existing range from domain discovery; the
    // remaining live FCT constraints must be honored.
    const copy = cloneFctQueryTree(tree, "data");
    const stripCurrentScope = (nodes: FctQueryNode[]): boolean => {
      if (nodes.some(node => node.name === "view")) {
        for (const node of nodes) {
          if ((node.name === "property" || node.name === "property-of") && (selected?.id ? node.id === selected.id : iriContext.expand(node.attributes.iri ?? "") === propertyIri))
            node.children = node.children.filter(child => !(child.name === "value" &&
              (child.attributes.rangeStart !== undefined || child.attributes.rangeEnd !== undefined)));
        }
        return true;
      }
      for (const node of nodes) if (stripCurrentScope(node.children)) return true;
      return false;
    };
    stripCurrentScope(copy.children);
    const xml = serializeFctQuery(copy);
    const widened = selected?.children.some(child=>child.name==="value" && (child.attributes.rangeStart!==undefined || child.attributes.rangeEnd!==undefined));
    try { return {xml, sparql: buildFctCountSparql(copy, { predicate: propertyIri, nodeId: selected?.id, projections: provider.projections, nativeFiniteScope: !!selected && nativeFiniteScope && !widened }), error: ""}; }
    catch (reason) { return {xml, sparql: null, error: reason instanceof Error ? reason.message : String(reason)}; }
}

/** Numeric-range widget mounted alongside the checkbox list; no independent
 * facet and no hard-coded property IRIs. The provider supplies the additional
 * projections; Maestro compiles them into the existing FCT count scope. */
export function NumericFacetContent({ provider, tree, property, selected, onRangeChange, nativeFiniteScope = false }: {
  provider: NumericFacetProvider;
  tree: FctQueryTree;
  property: string;
  selected?: FctQueryNode;
  nativeFiniteScope?: boolean;
  onRangeChange: (property: string, start: string, end: string, nodeId?: string) => void;
}) {
  const start = selected?.children.find(node => node.name === "value" && node.attributes.rangeStart !== undefined)?.attributes.rangeStart;
  const end = selected?.children.find(node => node.name === "value" && node.attributes.rangeEnd !== undefined)?.attributes.rangeEnd;
  const domainCompilation = useMemo(() => compileNumericFacetDomain(tree, property, provider, selected, nativeFiniteScope), [tree, property, provider, selected, nativeFiniteScope]);
  const query = domainCompilation.sparql;
  const [anytime,setAnytime]=useState("");const [retry,setRetry]=useState(0);
  const [domain, setDomain] = useState<[number, number] | null>(null);
  const [domainKey, setDomainKey] = useState("");
  const [settledDomainKey, setSettledDomainKey] = useState("");
  const scopeKey = `${tree.attributes.addr}\u0000${query}`;
  const [operationClock, setOperationClock] = useState<MaestroOperationClock | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<[number, number] | null>(null);
  const [editingBound, setEditingBound] = useState<"lower" | "upper" | null>(null);
  const [editingText, setEditingText] = useState("");
  const editingRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editingBound) { editingRef.current?.focus(); editingRef.current?.select(); }
  }, [editingBound]);
  const widgetPhase = useProviderWidgetLifecycle(`${provider.uri}|${property}|${tree.attributes.addr}`, {
    loading, ready: Boolean(domain) && domainKey === `${tree.attributes.addr}\u0000${query}`, error,
  });
  useEffect(() => {
    const controller = new AbortController();
    const clock = createMaestroOperationClock();
    setOperationClock(clock);
    // Keep the last valid same-endpoint domain mounted while the next FCT
    // scope is being measured. The slider is disabled until the new scope is
    // confirmed; no stale bound can be committed to the live query.
    setLoading(true); setDraft(null); setEditingBound(null); setError(""); setSettledDomainKey("");setAnytime("");
    if (!query) { setDomain(null); setError(domainCompilation.error || "Numeric domain could not be compiled for this FCT query scope."); setLoading(false); setSettledDomainKey(scopeKey); return () => { controller.abort(); clock.dispose(); }; }
    void (async () => {
      try {
        const response = await maestroQueryFetch("/proxy/api/sparql", {
          method: "POST", signal: controller.signal, cache: "no-store",
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "application/json", "X-Maestro-Query-Label": "NumericFacet:count-projection",
            ...proxyDebugHeaders("facet:count:numeric-domain", `NumericFacet:${provider.uri}:${property}`),
            "X-Maestro-Operation-Clock": clock.id },
          body: JSON.stringify({ facetValueCount: { addr: tree.attributes.addr, sparql: query, numericDomain: true } }),
        });
        const responseBody = await response.text();
        let data: { error?: string; incomplete?: boolean; min?: string | null; max?: string | null } = {};
        try { data = JSON.parse(responseBody) as typeof data; } catch { /* retain the raw upstream failure */ }
        const diagnostic = (message:string) => sanitizeUpstreamDiagnostic(`${message}\nEndpoint: ${tree.attributes.addr}\nDomain XML:\n${domainCompilation.xml}\nCount projection SPARQL:\n${query}\nHTTP ${response.status} ${response.statusText}\nResponse:\n${responseBody}`,Infinity);
        if (!response.ok) throw new Error(diagnostic(`Numeric domain HTTP ${response.status} ${response.statusText}; ${data.error ?? "Endpoint request failed."}`));

        const min = numeric(data.min ?? undefined);const max = numeric(data.max ?? undefined);
        if (controller.signal.aborted) return;
        const partial=isVirtuosoAnytime(response,responseBody);setAnytime(partial?virtuosoAnytimeMessage(response,responseBody):"");
        if(partial&&(data.min==null||data.max==null)){setDomain(null);return;}
        if (data.min == null && data.max == null) throw new Error(diagnostic("No finite numeric values in this FCT query scope."));
        if (min === null || max === null || min > max) throw new Error(diagnostic(`Numeric facet returned an invalid MIN/MAX domain: ${String(data.min)} / ${String(data.max)}.`));
        setDomain([min, max]);
        setDomainKey(`${tree.attributes.addr}\u0000${query}`);
      } catch (reason) {
        if (!controller.signal.aborted) { setDomain(null); setError(reason instanceof Error ? reason.message : "Numeric domain unavailable"); }
      } finally {
        if (!controller.signal.aborted) { setLoading(false); setSettledDomainKey(scopeKey); }
      }
    })();
    return () => { controller.abort(); clock.dispose(); };
  }, [query, domainCompilation.error, domainCompilation.xml, tree.attributes.addr,retry]);
  const domainIsCurrent = Boolean(domain && domainKey === scopeKey);
  const canRetainDomain = Boolean(domain && domainKey.startsWith(`${tree.attributes.addr}\u0000`));
  const refreshing = !domainIsCurrent || loading;
  useFacetProviderRendered(!loading && settledDomainKey === scopeKey);
  // Never display one graph server's numeric domain as another server's domain.
  const marker=<IncompleteWidgetIndicator source={`NumericFacet:${provider.uri}:${property}`} localStatus={{incomplete:!!anytime,message:anytime}} onRetry={()=>setRetry(v=>v+1)}/>;
  if ((!domain||!canRetainDomain)&&anytime&&!loading&&!error)return <div className="flex items-center gap-1">{marker}</div>;
  if (!domain || !canRetainDomain) return error ? <ErrorDetails prefix="Numeric facet" error={error} /> :
    <div data-provider-phase={widgetPhase} className="flex h-56 w-[104px] shrink-0 flex-col items-center gap-3 overflow-hidden border-r pr-2 text-[10px] leading-tight" aria-label="Loading numeric facet domain">
      <span className="block w-full min-w-0 text-center text-[10px] leading-tight [&>span]:flex [&>span]:flex-wrap [&>span]:justify-center [&>span]:gap-0.5 [&>span]:whitespace-normal"><ElapsedStatus label="Updating range…" category="counts" operationClock={operationClock ?? undefined} /></span>
      <div className="mx-auto h-full w-1.5 animate-pulse rounded bg-muted" />
    </div>;
  const [min,max] = domain;
  if (min === max) return <div data-provider-phase={widgetPhase} aria-busy={refreshing} className="flex h-56 w-[104px] shrink-0 flex-col items-center justify-center gap-2 border-r pr-2 text-xs text-muted-foreground" aria-label="Constant numeric domain">{marker}
    {(refreshing || error) && <span className="w-full min-w-0 break-words text-center text-[10px] leading-tight">{error ? "Domain unavailable" : "Updating range…"}</span>}
    {display(min)}
    <button type="button" disabled={refreshing || Boolean(error)} className="rounded px-1 underline hover:text-foreground" onClick={() => {setDraft(null);onRangeChange(property,"","",selected?.id);}}>Reset</button>
  </div>;
  const lower = Math.max(min, Math.min(max, numeric(start) ?? min));
  const upper = Math.max(lower, Math.min(max, numeric(end) ?? max));
  const current = draft ?? [lower, upper];
  const step = Number.isInteger(min) && Number.isInteger(max) ? 1 : (max - min) / 1000;
  const beginBoundEdit = (bound: "lower" | "upper") => {
    setEditingText(format(bound === "lower" ? current[0] : current[1]));
    setEditingBound(bound);
  };
  const commitBoundEdit = (bound: "lower" | "upper") => {
    if (editingBound !== bound) return;
    setEditingBound(null);
    const next = numeric(editingText);
    if (next === null) return; // An invalid numeric string cannot become an FCT range.
    const lowerBound = bound === "lower" ? Math.max(min, Math.min(current[1], next)) : current[0];
    const upperBound = bound === "upper" ? Math.min(max, Math.max(lowerBound, next)) : current[1];
    setDraft(null);
    // Commit the FCT <value> only. The ordinary query pipeline re-renders the
    // slider; no imperative slider or sibling-widget synchronization is added.
    onRangeChange(property, format(lowerBound), format(upperBound),selected?.id);
  };
  // Radix places MAX at the top of a vertical slider and MIN at the bottom.
  // The first value is the lower bound (bottom thumb), the second is the
  // upper bound (top thumb). Keep those labels in the same visual order.
  return <div data-provider-phase={widgetPhase} aria-busy={refreshing} className={`flex h-56 w-[104px] shrink-0 flex-col items-center gap-1 border-r pr-2 text-[10px] tabular-nums ${refreshing ? "opacity-50" : ""}`} data-numeric-facet-provider={provider.uri}>{marker}
    {(refreshing || error) && <div role="status" className="w-full min-w-0 text-center text-[10px] leading-tight text-muted-foreground">{error ? "Domain unavailable" : <span className="block w-full min-w-0 text-center text-[10px] leading-tight [&>span]:flex [&>span]:flex-wrap [&>span]:justify-center [&>span]:gap-0.5 [&>span]:whitespace-normal"><ElapsedStatus label="Updating range…" category="counts" operationClock={operationClock ?? undefined} /></span>}</div>}
    <div className="w-full text-center leading-tight" aria-label={`Domain maximum ${format(max)}; selected upper bound ${format(current[1])}`}>
      <div className="text-muted-foreground">Max {display(max)}</div>
      {editingBound === "upper" ? <input ref={editingRef} aria-label="Edit selected upper bound" inputMode="decimal" type="text"
        value={editingText} onChange={event => setEditingText(event.target.value)}
        onBlur={() => commitBoundEdit("upper")}
        className="w-full rounded border border-input bg-background px-0.5 text-center text-[10px]" /> :
        <button type="button" disabled={refreshing || Boolean(error)} onClick={() => beginBoundEdit("upper")}
          className="w-full rounded underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label={`Edit selected upper bound ${format(current[1])}`}>To {display(current[1])}</button>}
    </div>
    <div className="min-h-0 flex-1 py-1">
      <Slider orientation="vertical" disabled={refreshing || Boolean(error)} min={min} max={max} step={step} value={current}
        aria-label={`Numeric range for ${property}`}
        onValueChange={values => setDraft([values[0] ?? min,values[1] ?? max])}
        onValueCommit={values => {setDraft(null);onRangeChange(property, format(values[0] ?? min), format(values[1] ?? max),selected?.id);}}/>
    </div>
    <div className="w-full text-center leading-tight" aria-label={`Selected lower bound ${format(current[0])}; domain minimum ${format(min)}`}>
      {editingBound === "lower" ? <input ref={editingRef} aria-label="Edit selected lower bound" inputMode="decimal" type="text"
        value={editingText} onChange={event => setEditingText(event.target.value)}
        onBlur={() => commitBoundEdit("lower")}
        className="w-full rounded border border-input bg-background px-0.5 text-center text-[10px]" /> :
        <button type="button" disabled={refreshing || Boolean(error)} onClick={() => beginBoundEdit("lower")}
          className="w-full rounded underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label={`Edit selected lower bound ${format(current[0])}`}>From {display(current[0])}</button>}
      <div className="text-muted-foreground">Min {display(min)}</div>
    </div>
    <button type="button" disabled={refreshing || Boolean(error)} className="rounded px-1 text-muted-foreground underline hover:text-foreground" onClick={() => {setDraft(null);onRangeChange(property,"","",selected?.id);}}>Reset</button>
  </div>;
}
