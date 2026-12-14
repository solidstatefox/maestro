"use client";
import { useFacetProviderQueue, useFacetProviderRendered } from "@/canvas/diagnostics/facet-provider-progress";
import type { FacetProviderActivity } from "@/lib/app-lifecycle/facet-provider-progress";
import { discoverClientFacetProviders, facetProviderDiscoveryProperties, createFacetProviderReadSession, facetDatatypeEvidenceKey } from "@/lib/client-facet-providers";
import { ErrorDetails } from "@/components/ui/error-details";
import { useProviderWidgetLifecycle } from "@/canvas/diagnostics/use-provider-widget-lifecycle";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { serializeFctQuery, snapshotFctQueryXml, type FctQueryNode } from "@/lib/fct-query-api";
import { spawnInlineDerivedFacet } from "@/lib/fct-derived-facets";
import { readMaestroWidgetTimeouts } from "@/lib/maestro-query-timeouts";
import { cachedFetchFct, maestroQueryFetch } from "@/lib/client-query-cache";
import { buildFctTemporalDomainSparql } from "@/lib/fct-count-sparql";
import { parseFctQueryXml } from "@/canvas/utils/query-controller";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { isVirtuosoAnytime,virtuosoAnytimeMessage } from "@/lib/virtuoso-anytime";
import { readFctResponse } from "@/canvas/utils/fct-response";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ButtonGroup } from "@/components/ui/button-group";
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { calendarDayExpression, temporalDayDomain, temporalPageOverlapsDomain } from "@/lib/temporal-domain-bounds";
import { restoredCalendarDate, restoredCalendarWeekStart } from "@/lib/temporal-calendar-restoration";
import { fctQueryIriContext } from "@/lib/fct-iri";
import { findTemporalPropertyCarrier } from "@/lib/temporal-property-carrier";
import {
  createMaestroProviderDiscoveryController, selectProviderMatches, facetProviderApplicabilityKey,
  type DateProviderMatch, type NumericProviderMatch, type TagProviderMatch, type FacetDiscoveryQuery,
} from "@/lib/app-lifecycle/providers";

export type TemporalFacetProvider = { uri: string; property: string; label: string; icon: string; dateFormats?: string[] };
type Provider = TemporalFacetProvider;
type Resolution = "years" | "months" | "weeks" | "days";
type Props = {
  properties: string[];
  scopeNodes: FctQueryNode[];
  queryXml: string;
  onRangeChange: (property: string, start: string, end: string, selection?: { resolution: Resolution; cell: string }) => void;
};
const DAY_MS = 86400000;
const iso = (date: Date) => date.toISOString().slice(0, 10);
function localDate(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return "";
  const shifted = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return shifted.toISOString().slice(0, 16);
}
function utcDate(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString().replace(/\.\d{3}Z$/, "Z") : "";
}
function normalizedBucket(value: string, resolution: Resolution) {
  if (resolution === "years") return /^\d{4}/.exec(value)?.[0] ?? "";
  if (resolution === "months") return /^\d{4}-\d{2}/.exec(value)?.[0] ?? "";
  return /^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? "";
}
/** Clone the live query, remove only this facet's date range, and move its view
 * to the matching Personal property, retaining graph scope and other filters. */
function calendarQuery(queryXml: string, property: string, formats?: readonly string[]): string | null {
  const sourceXml = snapshotFctQueryXml(queryXml, "data");
  const tree = parseFctQueryXml(sourceXml);
  if (!tree) return null;

  // Locate the active view and its owning scope. The date property may either
  // be a sibling of the view or the relationship that currently owns it.
  const locateView = (
    nodes: FctQueryNode[],
    parent: FctQueryNode | null = null,
  ): { view: FctQueryNode; viewParent: FctQueryNode | null; viewSiblings: FctQueryNode[] } | null => {
    const current = nodes.find(node => node.name === "view");
    if (current) return { view: current, viewParent: parent, viewSiblings: nodes };
    for (const node of nodes) {
      const nested = locateView(node.children, node);
      if (nested) return nested;
    }
    return null;
  };
  const locatedView = locateView(tree.children);
  if (!locatedView) return null;
  const { view, viewParent, viewSiblings } = locatedView;

  const iriContext = fctQueryIriContext(queryXml);
  const matchesProperty = (node: FctQueryNode) =>
    (node.name === "property" || node.name === "property-of") &&
    iriContext.equals(node.attributes.iri ?? "", property);
  const source = findTemporalPropertyCarrier(viewParent, viewSiblings ?? [], matchesProperty);
  if (!source || !source.attributes.rid) return null;

  const carrierId = source.id;
  if (!/^[a-z][a-z0-9]*$/.test(carrierId) || !/^[a-z][a-z0-9]*$/.test(tree.attributes.id ?? "")) return null;
  const dayExpression = calendarDayExpression(`?${carrierId}`, "min", formats);

  // Remove the active view and only this source property's existing value
  // constraints from the detached clone. The live query is never mutated.
  const stripView = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.flatMap(node => {
    if (node.name === "view") return [];
    const children = stripView(node.children);
    return node.id === source.id
      ? [{ ...node, children: children.filter(child => child.name !== "value") }]
      : [{ ...node, children }];
  });
  const withoutView = { ...tree, children: stripView(tree.children) };

  // Use the existing FCT Derived Facet contract. The compiler binds the
  // normalized day expression to a canonical derived node ID; the ordinary
  // LIST view then groups/counts those bound values like any other facet.
  const priorIds = new Set<string>();
  const collectIds = (nodes: FctQueryNode[]) => nodes.forEach(node => {
    priorIds.add(node.id);
    collectIds(node.children);
  });
  collectIds(tree.children);
  const derivedTree = spawnInlineDerivedFacet(withoutView, source.id, "Calendar day", dayExpression, "inline");
  const findNewDerived = (nodes: FctQueryNode[]): FctQueryNode | null => {
    for (const node of nodes) {
      if (!priorIds.has(node.id) && node.attributes.derive === "inline" && node.attributes.pid === source.attributes.rid) {
        return node;
      }
      const nested = findNewDerived(node.children);
      if (nested) return nested;
    }
    return null;
  };
  const derived = findNewDerived(derivedTree.children);
  if (!derived) return null;

  const listView: FctQueryNode = {
    ...view,
    attributes: {
      ...view.attributes,
      type: "list",
      "count-expr": `COUNT(DISTINCT ?${tree.attributes.id})`,
      "sort-asc": `?${derived.id}`,
      limit: "500",
      offset: "0",
    },
    children: [],
  };
  const attachView = (nodes: FctQueryNode[]): FctQueryNode[] => nodes.map(node =>
    node.id === derived.id ? { ...node, children: [...node.children, listView] }
      : { ...node, children: attachView(node.children) }
  );
  return serializeFctQuery({ ...derivedTree, children: attachView(derivedTree.children) });
}
/** Preserve the live query's focus, removing only this facet's own range. */
type TemporalDomainRequest = { query: string; addr: string } | { error: string };
function temporalDomainQuery(queryXml: string, property: string, formats?: readonly string[]): TemporalDomainRequest {
  // A temporal domain is a domain of facet values, not the parent focus.
  // Move the view to the exact same date-property carrier as calendarQuery.
  let sourceXml = "";
  try {
    sourceXml = snapshotFctQueryXml(queryXml, "data");
  } catch (cause) {
    return { error: `Construction stage: FCT snapshot. Could not snapshot the active query: ${cause instanceof Error ? cause.message : String(cause)}` };
  }
  const doc = new DOMParser().parseFromString(sourceXml, "application/xml");
  const parserError = doc.querySelector("parsererror");
  if (parserError) return { error: `Construction stage: XML parse. The active FCT snapshot is not valid XML. Parser: ${parserError.textContent ?? "unknown parser error"}\n\nFCT XML:\n${sourceXml}` };

  const view = Array.from(doc.getElementsByTagName("*")).find(el => el.localName === "view");
  if (!view?.parentElement) return { error: `Construction stage: locate Results view. No view with a parent scope was found in the active FCT query.\n\nFCT XML:\n${sourceXml}` };
  const parent = view.parentElement;
  const iriContext = fctQueryIriContext(queryXml);
  const matchesProperty = (el: Element) =>
    (el.localName === "property" || el.localName === "property-of") &&
    iriContext.equals(el.getAttribute("iri") ?? "", property, el);
  const facet = findTemporalPropertyCarrier(parent, Array.from(parent.children), matchesProperty);
  if (!facet) return { error: `Construction stage: locate temporal property. Property <${property}> is neither the Results view's owner nor a sibling in the active FCT query.\n\nFCT XML:\n${sourceXml}` };

  Array.from(facet.children).filter(el => el.localName === "value" &&
    (el.hasAttribute("rangeStart") || el.hasAttribute("rangeEnd"))).forEach(el => el.remove());
  view.remove();
  facet.appendChild(view);
  const relocatedXml = new XMLSerializer().serializeToString(doc);
  const tree = parseFctQueryXml(relocatedXml);
  if (!tree) return { error: `Construction stage: parse relocated FCT query. The FCT parser rejected the query after moving the view to <${property}>.\n\nRelocated FCT XML:\n${relocatedXml}` };

  const address = tree.attributes.addr ?? "";
  const delimiter = address.indexOf("@");
  if (delimiter < 0 || !address.slice(delimiter + 1).trim())
    return { error: `Construction stage: graph address. The FCT addr must contain graph@graph-server; received: ${address || "(missing)"}.\n\nRelocated FCT XML:\n${relocatedXml}` };
  if (!property.trim())
    return { error: `Construction stage: temporal predicate. The selected date property is empty.\n\nRelocated FCT XML:\n${relocatedXml}` };

  const query = buildFctTemporalDomainSparql(tree, property, formats);
  if (!query) return { error: `Construction stage: FCT temporal count compiler. The relocated query parsed, but buildFctTemporalDomainSparql returned null. No temporal-domain SPARQL request was sent.\nGraph address: ${address}\nTemporal predicate: ${property}\n\nRelocated FCT XML:\n${relocatedXml}` };
  return { query, addr: address };
}
function selectionBounds(start: Date, endExclusive: Date): [string, string] {
  return [start.toISOString().replace(/\.\d{3}Z$/, "Z"), new Date(endExclusive.getTime() - 1000).toISOString().replace(/\.\d{3}Z$/, "Z")];
}
function dateAt(year: number, month: number, day = 1) { return new Date(Date.UTC(year, month, day)); }

export function TemporalFacetContent({ provider, scopeNodes, queryXml, onRangeChange }: {
  provider: Provider; scopeNodes: FctQueryNode[]; queryXml: string; onRangeChange: Props["onRangeChange"];
}) {
  const [selectedCalendarCell, setSelectedCalendarCell] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [resolution, setResolution] = useState<Resolution>("years");
  const [year, setYear] = useState(() => new Date().getUTCFullYear());
  const [month, setMonth] = useState(() => new Date().getUTCMonth());
  const [weekStart, setWeekStart] = useState(() => dateAt(new Date().getUTCFullYear(),new Date().getUTCMonth(),1));
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  const [domain, setDomain] = useState<{ min: string; max: string } | null>(null);
  const [domainAnytime,setDomainAnytime]=useState("");const [bucketAnytime,setBucketAnytime]=useState("");const [anytimeRetry,setAnytimeRetry]=useState(0);
  const [domainLoading, setDomainLoading] = useState(true);
  const [domainError, setDomainError] = useState("");
  const [fetching, setFetching] = useState(false);
  const [countsLoaded, setCountsLoaded] = useState(false);
  const [error, setError] = useState("");
  const widgetPhase = useProviderWidgetLifecycle(`${provider.uri}|${provider.property}`, {
    loading: fetching || domainLoading, ready: Boolean(domain) || countsLoaded,
    error: error || domainError,
  });
  useEffect(()=>{console.info("[MAESTRO-FACET-PROVIDER]",{stage:"date.widget.lifecycle",providerUri:provider.uri,property:provider.property,label:provider.label,phase:widgetPhase,domainReady:Boolean(domain),countsLoaded,domainLoading,fetching,error:error||domainError||null});},[provider.uri,provider.property,provider.label,widgetPhase,domain,countsLoaded,domainLoading,fetching,error,domainError]);
  const existing = scopeNodes.find(node => node.name === "property" && node.attributes.iri === provider.property);
  const range = existing?.children.find(node => node.name === "value" &&
    (node.attributes.rangeStart !== undefined || node.attributes.rangeEnd !== undefined));
  const savedStart = range?.attributes.rangeStart ?? "";
  const savedEnd = range?.attributes.rangeEnd ?? "";
  const savedResolution = range?.attributes.uiResolution ?? "";
  const savedCell = range?.attributes.uiCell ?? "";
  // Committed selectors are hydrated only from the active FCT <value>. A
  // historical or shared query must never inherit the prior calendar's tab.
  useEffect(() => {
    setFrom(localDate(savedStart)); setTo(localDate(savedEnd));
    setSelectedCalendarCell(savedCell);
    setResolution(["years", "months", "weeks", "days"].includes(savedResolution)
      ? savedResolution as Resolution : "years");
    // Restored FCT range, never the current date picker tab: From wins;
    // one-sided To is equally valid. A new facet without a bound starts today.
    const focus = restoredCalendarDate(savedStart, savedEnd);
    setYear(focus.getUTCFullYear());
    setMonth(focus.getUTCMonth());
    setWeekStart(restoredCalendarWeekStart(focus));
  }, [provider.property, savedStart, savedEnd, savedResolution, savedCell]);
  const providerFormatsKey = (provider.dateFormats ?? []).join("\u0000");
  const providerFormats = providerFormatsKey ? providerFormatsKey.split("\u0000") : undefined;
  const domainRequest = useMemo(() => temporalDomainQuery(queryXml, provider.property, providerFormats), [queryXml, provider.property, providerFormatsKey]);
  const [settledDomain, setSettledDomain] = useState<{ request: typeof domainRequest } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setDomainLoading(true); setDomainError(""); setSettledDomain(null);setDomainAnytime("");
    if ("error" in domainRequest) { console.error("[MAESTRO-FACET-PROVIDER]",{stage:"date.domain.construct.failed",providerUri:provider.uri,property:provider.property,error:domainRequest.error,queryXml}); setDomain(null); setDomainError(domainRequest.error); setDomainLoading(false); setSettledDomain({request:domainRequest}); return () => controller.abort(); }
    void (async () => {
      let response: Response | null = null;
      let responseBody = "";
      try {
        console.info("[MAESTRO-FACET-PROVIDER]",{stage:"date.domain.request",providerUri:provider.uri,property:provider.property,endpoint:domainRequest.addr,query:domainRequest.query});
        response = await maestroQueryFetch("/proxy/api/sparql", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query", "x-maestro-debug-source":"urn:maestro:component:TemporalFacet:Domain","x-maestro-debug-component":"TemporalFacet:Domain", "Content-Type": "application/json", "X-Maestro-Query-Label": `TemporalFacet:domain:${provider.property}` },
          body: JSON.stringify({ facetValueCount: { ...domainRequest, sparql: domainRequest.query, temporalDomain: true } }),
        });
        responseBody = await response.text();
        let data: { error?: string; incomplete?: boolean; min?: string | null; max?: string | null } = {};
        if (responseBody) {
          try { data = JSON.parse(responseBody) as typeof data; }
          catch { throw new Error(`The temporal-domain endpoint returned non-JSON content: ${responseBody}`); }
        }
        console.info("[MAESTRO-FACET-PROVIDER]",{stage:"date.domain.response",providerUri:provider.uri,property:provider.property,endpoint:domainRequest.addr,status:response.status,contentType:response.headers.get("Content-Type"),responseBody,min:data.min??null,max:data.max??null,incomplete:data.incomplete===true});
        if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status} ${response.statusText}`);
        if(controller.signal.aborted)return;const partial=data.incomplete===true||isVirtuosoAnytime(response);setDomainAnytime(partial?virtuosoAnytimeMessage(response):"");

        const min = temporalDayDomain(data.min, "min"), max = temporalDayDomain(data.max, "max");
        if(partial&&(!min||!max)){setDomain(null);return;}
        if (!min || !max || min > max)
          throw new Error("No valid date domain returned for this property.");
        if (!controller.signal.aborted) setDomain({ min, max });
      } catch (cause) {
        if (!controller.signal.aborted) {
          const message = cause instanceof Error ? cause.message : "Date domain unavailable";
          const requestDiagnostic = [
            message,
            "",
            "REQUEST",
            "POST /proxy/api/sparql",
            `Address: ${domainRequest.addr}`,
            "",
            "Temporal-domain SPARQL:",
            domainRequest.query,
          ];
          if (response) {
            requestDiagnostic.push("", "RESPONSE", `HTTP ${response.status} ${response.statusText}`);
            for (const name of ["Content-Type", "X-Maestro-Upstream-Status", "X-Maestro-Failure-Origin", "X-Maestro-Incomplete", "X-Maestro-Upstream-SQL-State"]) {
              const value = response.headers.get(name);
              if (value) requestDiagnostic.push(`${name}: ${value}`);
            }
            requestDiagnostic.push("", "Response body:", responseBody || "(empty)");
          } else {
            requestDiagnostic.push("", "RESPONSE", "No HTTP request was sent.");
          }
          console.error("[MAESTRO-FACET-PROVIDER]",{stage:"date.domain.failed",providerUri:provider.uri,property:provider.property,endpoint:domainRequest.addr,query:domainRequest.query,status:response?.status??null,responseBody,errorName:cause instanceof Error?cause.name:"UnknownError",errorMessage:message,stack:cause instanceof Error?cause.stack:null,diagnostic:requestDiagnostic.join("\n")});
          setDomainError(requestDiagnostic.join("\n"));
          setDomain(null);
        }
      } finally { if (!controller.signal.aborted) { setDomainLoading(false); setSettledDomain({request:domainRequest}); } }
    })();
    return () => controller.abort();
  }, [domainRequest, provider.property,anytimeRetry]);
  // Async domain arrival must not overwrite the bound From/To with the
  // dataset minimum. A manually navigated in-domain month stays put.
  useEffect(() => {
    if (!domain) return;
    const visibleMonth = `${year}-${String(month + 1).padStart(2, "0")}`;
    const bound = Boolean(savedStart || savedEnd);
    if (bound || visibleMonth < domain.min.slice(0, 7) || visibleMonth > domain.max.slice(0, 7)) {
      const focus = restoredCalendarDate(savedStart, savedEnd, domain);
      setYear(focus.getUTCFullYear());
      setMonth(focus.getUTCMonth());
      setWeekStart(restoredCalendarWeekStart(focus));
    } else {
      // A selected week may have gone out of scope after a domain change.
      const end = iso(new Date(weekStart.getTime() + 6 * DAY_MS));
      if (iso(weekStart) > domain.max || end < domain.min)
        setWeekStart(restoredCalendarWeekStart(dateAt(year, month)));
    }
  // Deliberately do not depend on visible year/month/week: user navigation
  // must not snap back to the saved range. Only domain/bindings restore it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain?.min, domain?.max, savedStart, savedEnd, provider.property]);
  // Year zoom shows month counts; month zoom shows week counts; week and day
  // zoom show individual day counts. These are bucket views on one property.
  const bucketView: Resolution = "days";
  const query = useMemo(() => calendarQuery(queryXml, provider.property, providerFormats), [queryXml, provider.property, bucketView, providerFormatsKey]);
  const [settledBuckets, setSettledBuckets] = useState<{ query: typeof query } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setSettledBuckets(null);
    if (!query) { setCounts(new Map()); setFetching(false); setCountsLoaded(false); setSettledBuckets({query}); return () => controller.abort(); }
    setFetching(true); setCountsLoaded(false); setError("");setBucketAnytime("");
    void (async () => {
      try {
        console.info("[MAESTRO-FACET-PROVIDER]",{stage:"date.buckets.request",providerUri:provider.uri,property:provider.property,query});
        const response = await cachedFetchFct("/proxy/api/fct", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query",  "Content-Type": "text/xml; charset=utf-8", "X-Maestro-Query-Label": `TemporalFacet:${provider.property}` }, body: query,
        });
        const data = await readFctResponse(response);
        console.info("[MAESTRO-FACET-PROVIDER]",{stage:"date.buckets.response",providerUri:provider.uri,property:provider.property,status:response.status,ok:response.ok,rowCount:data.rows.length,incomplete:data.incomplete===true,error:data.error??null,warning:data.warning??null,sqlMessage:data.sqlMessage??null});
        if (data.error) throw new Error(String(data.error));
        if (controller.signal.aborted) return;
        setBucketAnytime(data.incomplete?data.warning||data.sqlMessage||"Virtuoso Anytime results are incomplete.":"");
        const totals = new Map<string, number>();
        for (const columns of data.rows) {
          const key = normalizedBucket(columns[0]?.value ?? "", bucketView);
          const number = Number(columns[1]?.value ?? 0);
          if (key && Number.isFinite(number) && number >= 0) totals.set(key, (totals.get(key) ?? 0) + number);
        }
        setCounts(totals);
        setCountsLoaded(true);
      } catch (cause) {
        if (!controller.signal.aborted) { console.error("[MAESTRO-FACET-PROVIDER]",{stage:"date.buckets.failed",providerUri:provider.uri,property:provider.property,query,errorName:cause instanceof Error?cause.name:"UnknownError",errorMessage:cause instanceof Error?cause.message:String(cause),stack:cause instanceof Error?cause.stack:null}); setCounts(new Map()); setCountsLoaded(false); setError(cause instanceof Error ? cause.message : "Calendar counts unavailable"); }
      } finally { if (!controller.signal.aborted) { setFetching(false); setSettledBuckets({query}); } }
    })();
    return () => controller.abort();
  }, [query, bucketView, provider.property,anytimeRetry]);
  // The day buckets originate from the same date facet as the visible calendar.
  // A domain aggregate must not reject dates for which the facet returned data.
  // Conservative reconciliation also prevents mismatched zoom levels.
  const observedDates = Array.from(counts.entries()).filter(([key, n]) => n > 0 && /^\d{4}-\d{2}-\d{2}$/.test(key)).map(([key]) => key).sort();
  const observedMin = observedDates[0];
  const observedMax = observedDates[observedDates.length - 1];
  const effectiveDomain = domain ? {
    min: observedMin && observedMin < domain.min ? observedMin : domain.min,
    max: observedMax && observedMax > domain.max ? observedMax : domain.max,
  } : observedMin && observedMax ? { min: observedMin, max: observedMax } : null;
  // Apply only complete, ordered ranges. Individual picker edits are immediate;
  // no Apply button or blur event is necessary.
  const updateRange = (nextFrom: string, nextTo: string) => {
    // An explicit From/To edit tears down any prior calendar-cell selection.
    setSelectedCalendarCell("");
    setFrom(nextFrom); setTo(nextTo);
    const fits = (value: string) => !value || !effectiveDomain || (value.slice(0,10) >= effectiveDomain.min && value.slice(0,10) <= effectiveDomain.max);
    if (nextFrom && nextTo && nextFrom <= nextTo && fits(nextFrom) && fits(nextTo)) onRangeChange(provider.property, utcDate(nextFrom), utcDate(nextTo), { resolution, cell: "" });
  };
  const invalid = Boolean(from && to && from > to);
  const outside = (date: string) => Boolean(effectiveDomain && (date < effectiveDomain.min || date > effectiveDomain.max));
  const intersects = (start: Date, endExclusive: Date) => !effectiveDomain ||
    (iso(start) <= effectiveDomain.max && iso(new Date(endExclusive.getTime() - DAY_MS)) >= effectiveDomain.min);
  const clampStart = (start: Date) => effectiveDomain && iso(start) < effectiveDomain.min ? new Date(`${effectiveDomain.min}T00:00:00Z`) : start;
  const clampEnd = (end: Date) => effectiveDomain && iso(new Date(end.getTime()-DAY_MS)) > effectiveDomain.max ? new Date(Date.parse(`${effectiveDomain.max}T00:00:00Z`) + DAY_MS) : end;
  const choose = (start: Date, end: Date, cellKey: string) => {
    setSelectedCalendarCell(cellKey);
    if (!intersects(start, end)) return;
    const [a,b] = selectionBounds(clampStart(start),clampEnd(end));
    setFrom(localDate(a)); setTo(localDate(b));
    onRangeChange(provider.property,a,b, { resolution, cell: cellKey });
  };
  const monthLabel = new Intl.DateTimeFormat(undefined,{month:"long",timeZone:"UTC"}).format(dateAt(year,month));
  const countFor = (date: Date) => counts.get(normalizedBucket(iso(date), bucketView)) ?? 0;
  const selectionFrom = (savedStart || from).slice(0, 10);
  const selectionTo = (savedEnd || to).slice(0, 10);
  const selectedCalendarStyle = (key: string) => selectedCalendarCell === key
    ? "border-border bg-muted/70 text-foreground ring-1 ring-border/60 dark:border-border dark:bg-muted/50 dark:text-foreground"
    : "";
  const isSelectedInterval = (start: string, end: string) => Boolean(selectionFrom && selectionTo &&
    start <= selectionTo && end >= selectionFrom);
  const intervalStyle = (start: string, end: string) => isSelectedInterval(start, end)
    ? "border-primary/60 bg-primary/10 text-foreground" : "";
  const mutedIfZero = (count: number) => countsLoaded && !fetching && !error && count === 0
    ? "bg-muted/30 text-muted-foreground/50 opacity-50"
    : "hover:bg-accent";
  const weekdayName = (date: Date) => new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(date);
  const weekCount = (start: Date) => Array.from({length:7},(_,i)=> new Date(start.getTime()+i*DAY_MS))
    .filter(day => day.getUTCFullYear() === year && day.getUTCMonth() === month)
    .reduce((sum,day)=>sum+countFor(day),0);
  const shiftCalendar = (direction: number) => {
    if (resolution === "years") { setYear(value=>value+direction); return; }
    if (resolution === "weeks") {
      const next = new Date(weekStart.getTime()+direction*7*DAY_MS);
      setWeekStart(next); setYear(next.getUTCFullYear()); setMonth(next.getUTCMonth()); return;
    }
    const next = dateAt(year, month+direction);
    setYear(next.getUTCFullYear()); setMonth(next.getUTCMonth());
  };
  const previousPage = resolution === "years" ? dateAt(year-1,0) : resolution === "weeks"
    ? new Date(weekStart.getTime()-7*DAY_MS) : dateAt(year,month-1);
  const nextPage = resolution === "years" ? dateAt(year+1,0) : resolution === "weeks"
    ? new Date(weekStart.getTime()+7*DAY_MS) : dateAt(year,month+1);
  const pageInterval = (start: Date): {start: string; end: string} => {
    if (resolution === "years") return { start: iso(dateAt(start.getUTCFullYear(), 0)), end: iso(dateAt(start.getUTCFullYear()+1, 0)) };
    if (resolution === "weeks") return { start: iso(start), end: iso(new Date(start.getTime() + 7*DAY_MS)) };
    return { start: iso(dateAt(start.getUTCFullYear(), start.getUTCMonth())), end: iso(dateAt(start.getUTCFullYear(), start.getUTCMonth()+1)) };
  };
  const previousDisabled = !temporalPageOverlapsDomain(pageInterval(previousPage), effectiveDomain);
  const nextDisabled = !temporalPageOverlapsDomain(pageInterval(nextPage), effectiveDomain);
  const weeks = Array.from({length:6}, (_,i)=> {
    const first = dateAt(year,month,1);
    return new Date(first.getTime() - ((first.getUTCDay()+6)%7)*DAY_MS + i*7*DAY_MS);
  }).filter(start => start < dateAt(year,month+1,1) && start.getTime()+7*DAY_MS > dateAt(year,month,1).getTime());
  const days = resolution === "weeks"
    ? Array.from({length:7},(_,i)=>new Date(weekStart.getTime()+i*DAY_MS))
    : Array.from({length:new Date(Date.UTC(year,month+1,0)).getUTCDate()},(_,i)=>dateAt(year,month,i+1));
  useFacetProviderRendered(Boolean(settledDomain && settledDomain.request === domainRequest &&
    settledBuckets && settledBuckets.query === query && !domainLoading && !fetching));
  return <div data-provider-phase={widgetPhase} className="flex min-w-0 flex-col gap-2" aria-label={`${provider.label} calendar and range`}>
    <IncompleteWidgetIndicator source={`TemporalFacet:${provider.property}`} localStatus={{incomplete:!!(domainAnytime||bucketAnytime),message:[domainAnytime,bucketAnytime].filter(Boolean).join("\n")}} onRetry={()=>setAnytimeRetry(v=>v+1)}/>
    <div className="flex flex-col gap-2">
      <DateTimePicker label={`From (min: ${effectiveDomain?.min ?? (domainLoading ? "loading…" : "unknown")})`} value={from} minDate={effectiveDomain?.min} maxDate={effectiveDomain?.max} onChange={next => updateRange(next, to)} />
      <DateTimePicker label={`To (max: ${effectiveDomain?.max ?? (domainLoading ? "loading…" : "unknown")})`} value={to} minDate={effectiveDomain?.min} maxDate={effectiveDomain?.max} onChange={next => updateRange(from, next)} />
      {domainError && !effectiveDomain && <ErrorDetails prefix="Date domain (calendar remains available)" error={domainError} />}
      {(from && outside(from.slice(0,10)) || to && outside(to.slice(0,10))) && <span className="text-xs text-destructive">Date selection is outside the available range.</span>}
      {invalid && <span className="text-xs text-destructive">From must not be after To.</span>}
      <div className="flex gap-2">
        {range && <button type="button" className="rounded-md border px-2 py-1 text-xs hover:bg-accent" onClick={()=>{setSelectedCalendarCell("");setFrom("");setTo("");onRangeChange(provider.property,"","");}}>Clear</button>}
      </div>
      <div className="mt-2 flex flex-col gap-2 border-t pt-2" aria-label="Temporal calendar">
        <ButtonGroup aria-label="Calendar resolution" className="w-full">
          <ToggleGroup type="single" value={resolution} onValueChange={value=>{ if(value) {
            setResolution(value as Resolution);
            if (savedStart && savedEnd) onRangeChange(provider.property, savedStart, savedEnd,
              { resolution: value as Resolution, cell: selectedCalendarCell });
          } }} className="w-full">
            {([ ["years","Year"],["months","Month"],["weeks","Week"],["days","Day"] ] as const).map(([value,label])=><ToggleGroupItem key={value} value={value} className="flex-1">{label}</ToggleGroupItem>)}
          </ToggleGroup>
        </ButtonGroup>
        <div className="flex items-center justify-between gap-2 text-xs">
          <button aria-label={`Previous ${resolution === "years" ? "year" : resolution === "weeks" ? "week" : "month"}`} type="button" disabled={previousDisabled} onClick={()=>shiftCalendar(-1)} className="rounded p-1 hover:bg-accent disabled:opacity-30"><ChevronLeft className="size-4"/></button>
          <span className="font-medium">{resolution === "years" ? year : resolution === "weeks" ? `Week of ${iso(weekStart)}` : `${monthLabel} ${year}`}</span>
          <button aria-label={`Next ${resolution === "years" ? "year" : resolution === "weeks" ? "week" : "month"}`} type="button" disabled={nextDisabled} onClick={()=>shiftCalendar(1)} className="rounded p-1 hover:bg-accent disabled:opacity-30"><ChevronRight className="size-4"/></button>
        </div>
        <div className={`grid gap-1 ${resolution === "days" || resolution === "weeks" ? "grid-cols-7" : "grid-cols-3"}`}>
          {resolution === "years" && Array.from({length:12},(_,i)=>i).map(m=>{
            const monthKey = `${year}-${String(m+1).padStart(2,"0")}`;
            const count = Array.from(counts, ([key, value]) => key.startsWith(`${monthKey}-`) ? value : 0).reduce((a,b) => a+b,0);
            return <button key={m} type="button" disabled={!intersects(dateAt(year,m),dateAt(year,m+1))} onClick={()=>{choose(dateAt(year,m),dateAt(year,m+1), `month:${year}-${m}`);setMonth(m);}} className={`flex flex-col items-center rounded border px-1 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-25 ${selectedCalendarCell === `month:${year}-${m}` ? selectedCalendarStyle(`month:${year}-${m}`) : intervalStyle(iso(dateAt(year,m)), iso(new Date(dateAt(year,m+1).getTime() - DAY_MS))) || mutedIfZero(count)}`}><span>{new Intl.DateTimeFormat(undefined,{month:"short",timeZone:"UTC"}).format(dateAt(year,m))}</span><span className="text-muted-foreground">{count}</span></button>;
          })}
          {resolution === "months" && weeks.map(start=>{
            const count = weekCount(start);
            return <button key={iso(start)} type="button" disabled={!intersects(start,new Date(start.getTime()+7*DAY_MS))} onClick={()=>{choose(start,new Date(start.getTime()+7*DAY_MS), `week:${iso(start)}`);setWeekStart(start);}} className={`flex flex-col items-center rounded border px-1 py-2 text-xs disabled:cursor-not-allowed disabled:opacity-25 ${selectedCalendarCell === `week:${iso(start)}` ? selectedCalendarStyle(`week:${iso(start)}`) : intervalStyle(iso(start), iso(new Date(start.getTime()+6*DAY_MS))) || mutedIfZero(count)}`}><span>{iso(start).slice(5)}</span><span className="text-muted-foreground">{count}</span></button>;
          })}
          {(resolution === "days" || resolution === "weeks") && days.map(day=>{
            const count = countFor(day);
            return <button key={iso(day)} type="button" disabled={outside(iso(day))} onClick={()=>choose(day,new Date(day.getTime()+DAY_MS), `day:${iso(day)}`)} className={`flex flex-col items-center rounded border px-1 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-25 ${selectedCalendarCell === `day:${iso(day)}` ? selectedCalendarStyle(`day:${iso(day)}`) : intervalStyle(iso(day), iso(day)) || mutedIfZero(count)}`}><span>{resolution === "weeks" ? weekdayName(day) : day.getUTCDate()}</span><span className="text-muted-foreground">{count}</span></button>;
          })}
        </div>
        {fetching && <span className="text-xs text-muted-foreground">Fetching calendar counts…</span>}
        {error && <ErrorDetails prefix="Calendar" error={error} />}
      </div>
    </div>
  </div>;
}
export type TagCloudFacetProvider = TagProviderMatch;
export type NumericFacetProvider = NumericProviderMatch;
/** SHACL + approval are browser-orchestrated against the personal RDF graph. XState owns scope, invalidation,
 * lifecycle, and verified UI projection. A fresh login or approval revision
 * requires a new validation; there is no legacy provider cache. */
export function usePersonalFacetProviders(
  properties: string[], queryXml = "", datatypeEvidence: Record<string, string[]> = {},
  options: { enabled?: boolean; approvalRevision?: number; refreshRevision?: number; sessionKey?: string; provenanceQueryXml?:string;
    nodes?:readonly {id:string;iri:string}[];nodeDatatypeEvidence?:Record<string,string[]>;dateFormatEvidence?:Record<string,{format:string;count:number}[]>;
     numericFiniteEvidence?:Record<string,boolean>;numericLexicalEvidence?:Record<string,boolean>;
     nodeNumericFiniteEvidence?:Record<string,boolean>;nodeNumericLexicalEvidence?:Record<string,boolean> } = {},
): { temporal: Map<string, TemporalFacetProvider[]>; numeric: NumericFacetProvider[]; tags: Map<string, TagCloudFacetProvider>; phase: string; error: string; activity: FacetProviderActivity; participating: ReadonlySet<string>; potential: ReadonlySet<string>; tagsResolved: boolean; discoveryQueries: readonly FacetDiscoveryQuery[] } {
  const provenance = useRef(options.provenanceQueryXml ?? queryXml);
  useLayoutEffect(()=>{provenance.current=options.provenanceQueryXml ?? queryXml;},[options.provenanceQueryXml,queryXml]);
  const rawKey = [...new Set(properties)].sort().join("\n");
  const rawProperties = rawKey ? rawKey.split("\n") : [];
  const key = facetProviderDiscoveryProperties(rawProperties, queryXml).sort().join("\n");
  const evidenceKey = facetDatatypeEvidenceKey(rawProperties, datatypeEvidence, queryXml);
  const nodeEvidenceKey=JSON.stringify([(options.nodes??[]).map(node=>[node.id,node.iri,
    [...new Set(options.nodeDatatypeEvidence?.[node.id]??[])].sort(),
    options.nodeNumericFiniteEvidence?.[node.id]===true,
    options.nodeNumericLexicalEvidence?.[node.id]===true]),options.dateFormatEvidence??{},
    options.numericFiniteEvidence??{},options.numericLexicalEvidence??{}]);
  const enabled = options.enabled !== false && Boolean(options.sessionKey ?? "local");
  const applicabilityKey = useMemo(()=>enabled && key
    ? JSON.stringify([options.sessionKey ?? "", options.approvalRevision ?? 0, key, facetProviderApplicabilityKey(queryXml, key.split("\n"))]) : "",[enabled,key,queryXml,options.sessionKey,options.approvalRevision]);
  const readScope = enabled && key
    ? JSON.stringify([applicabilityKey, queryXml, options.refreshRevision??0]) : "";
  const scope = readScope ? JSON.stringify([readScope,evidenceKey,nodeEvidenceKey]) : "";
  const { queued, watch } = useFacetProviderQueue(readScope);
  const participating = useMemo(() => new Set(facetProviderDiscoveryProperties(rawProperties, queryXml)), [key, queryXml]);
  const [registry] = useState(createMaestroProviderDiscoveryController);
  const discoveryTraceId = useRef("");
  const snapshot = useSyncExternalStore(registry.subscribe, registry.getSnapshot, registry.getSnapshot);
  useLayoutEffect(() => { registry.start(); return () => registry.stop(); }, [registry]);
  useEffect(() => {
    if (!scope) { registry.send({ type: "DISCOVERY_INACTIVE" }); return; }
    const controller = new AbortController();
    const session=registry.acquireReadScope(readScope,createFacetProviderReadSession,watch);
    const requestId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `date-${Date.now()}-${Math.random().toString(36).slice(2,10)}`;
    discoveryTraceId.current = requestId;
    console.info("[MAESTRO-FACET-PROVIDER]",{requestId,stage:"activation.discovery.started",scope,applicabilityKey,endpointHint:undefined,properties:rawProperties,propertyCount:rawProperties.length,enabled});
    registry.send({ type: "DISCOVERY_STARTED", requestKey: scope, applicabilityKey, evidenceKey });
    let published=false;
    void discoverClientFacetProviders({traceId:requestId,properties:rawProperties,queryXml:provenance.current,namespaceQueryXml:queryXml,datatypeEvidence:JSON.parse(evidenceKey),
      dateFormatEvidence:options.dateFormatEvidence,nodes:options.nodes,nodeDatatypeEvidence:options.nodeDatatypeEvidence,
      numericFiniteEvidence:options.numericFiniteEvidence,numericLexicalEvidence:options.numericLexicalEvidence,
      nodeNumericFiniteEvidence:options.nodeNumericFiniteEvidence,nodeNumericLexicalEvidence:options.nodeNumericLexicalEvidence},controller.signal,
      (tags) => {
        if (!controller.signal.aborted) registry.send({ type: "DISCOVERY_TAGS_RESOLVED", requestKey: scope, tags });
      },session,matches=>{if(!controller.signal.aborted){published=true;console.info("[MAESTRO-FACET-PROVIDER]",{requestId,stage:"activation.discovery.resolved",matches});registry.send({type:"DISCOVERY_RESOLVED",requestKey:scope,matches,evidenceKey});}},(family,matches)=>{if(!controller.signal.aborted){console.info("[MAESTRO-FACET-PROVIDER]",{requestId,stage:"activation.family.resolved",family,matches});registry.send({type:"DISCOVERY_FAMILY_RESOLVED",requestKey:scope,family,matches,evidenceKey});}},error=>{if(!controller.signal.aborted){console.error("[MAESTRO-FACET-PROVIDER]",{requestId,stage:"activation.discovery.diagnostic",error});registry.send({type:"DISCOVERY_DIAGNOSTIC",requestKey:scope,error});}},query=>{if(!controller.signal.aborted){console.info("[MAESTRO-FACET-PROVIDER]",{requestId,stage:"activation.discovery.query",query});registry.send({type:"DISCOVERY_QUERY",requestKey:scope,query});}})
      .then(matches => {
        if(!controller.signal.aborted&&!published){console.info("[MAESTRO-FACET-PROVIDER]",{requestId,stage:"activation.discovery.promise.complete",matches});registry.send({type:"DISCOVERY_RESOLVED",requestKey:scope,matches,evidenceKey});}
      }).catch(cause=>{
        if(!controller.signal.aborted){console.error("[MAESTRO-FACET-PROVIDER]",{requestId,stage:"activation.discovery.failed",errorName:cause instanceof Error?cause.name:"UnknownError",errorMessage:cause instanceof Error?cause.message:String(cause),stack:cause instanceof Error?cause.stack:null});registry.send({type:"DISCOVERY_FAILED",requestKey:scope,
          error:cause instanceof Error?cause.message:"Provider discovery failed"});}
      });
    return () => { controller.abort(); };
  }, [registry, scope, readScope, applicabilityKey, key, rawKey, queryXml, evidenceKey, nodeEvidenceKey, watch]);
  const selected = selectProviderMatches(snapshot, scope, applicabilityKey, evidenceKey);
  useEffect(()=>{if(!scope)return;console.info("[MAESTRO-FACET-PROVIDER]",{requestId:discoveryTraceId.current,stage:"activation.registry.snapshot",scope,phase:selected.phase,error:selected.error,temporalProviderMatches:selected.temporal.map(item=>({uri:item.uri,property:item.property,label:item.label,icon:item.icon})),numericProviderCount:selected.numeric.length,tagProviderCount:selected.tags.length});},[scope,selected.phase,selected.error,selected.temporal,selected.numeric,selected.tags]);
  // Preserve explicit path-bound Calendar policies first while retaining
  // every approved provider that qualifies for the same property.
  const temporal = useMemo(() => {
    const byProperty = new Map<string, TemporalFacetProvider[]>();
    for (const item of selected.temporal) {
      const matches = byProperty.get(item.property) ?? [];
      if (!matches.some(existing => existing.uri === item.uri)) matches.push(item);
      byProperty.set(item.property, matches);
    }
    return byProperty;
  }, [selected.temporal]);
  const tags = useMemo(() => new Map(selected.tags.map(item => [item.property, item])), [selected.tags]);
  return { temporal, numeric: selected.numeric, tags, phase: selected.phase, error: selected.error,
    activity: { attempt: readScope, queued, discovering: selected.phase === "discovering" }, participating,
    potential: new Set(snapshot.context.requestKey===scope?snapshot.context.positiveProperties:[]),
    tagsResolved: snapshot.context.requestKey === scope && snapshot.context.tagsResolved,
    discoveryQueries: scope && snapshot.context.requestKey === scope ? snapshot.context.discoveryQueries : [] };
}
