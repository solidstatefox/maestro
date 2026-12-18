"use client";
import { ErrorDetails } from "@/components/ui/error-details";
import { LeftWidgetButtonTray } from "@/components/ui/left-widget-button-tray";
import { Code2 } from "lucide-react";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { cachedFetchFct, maestroQueryFetch } from "@/lib/client-query-cache";
import { proxyDebugHeaders } from "@/lib/proxy-debug";
import { propertyUsageFacetQuery, propertyUsageScope, selectedPropertyUsageValues, type PropertyUsageDirection } from "@/lib/property-usage-query";
import { serializeFctQuery, type FctQueryTree, type FctValue } from "@/lib/fct-query-api";
import { readFctResponse, facetValueKey, groupValueBinding, fctTermKey, type FctResult } from "@/canvas/utils/fct-response";
import { FACET_ITEM_GAP_CLASS } from "@/canvas/left/facet-layout";
import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { shortenCount } from "@/lib/utils";
import { formatPagePosition } from "@/canvas/utils/pagination";
import { getUriLabelRevision, knownUriLabel, loadSharedUriLabels, subscribeUriLabels, toLabel } from "@/lib/uri-labels";
import { compactFctIri } from "@/lib/fct-iri";
import { FCT_VIEW_TYPES } from "@/lib/fct-view-types";
import { compileFctXmlToSparql } from "@/lib/fct-sparql-translator";
import { createMaestroOperationClock } from "@/lib/maestro-query-execution-clock";

/** Built-in, property-class-only facets; intentionally not XSLT providers. */
export function PropertyUsageWidget({ tree, direction, limit, endpointReady, preferredLanguage = "en", onNavigate }: {
  tree: FctQueryTree;
  direction: PropertyUsageDirection;
  limit: number;
  endpointReady: boolean;
  preferredLanguage?: string;
  onNavigate: (direction: PropertyUsageDirection, selection?: { value: FctValue; checked: boolean }) => void;
}) {
  const title = direction === "subject" ? "Subjects" : "Values";
  const scope = propertyUsageScope(tree);
  // Match Categories: ten visible rows per page. Fetch one extra row to
  // distinguish a full last page from a page with more results.
  const PAGE_SIZE = 10;
  const [page, setPage] = useState(0);
  const pageOffset = page * PAGE_SIZE;
  const remainingLimit = Math.max(0, limit - pageOffset);
  const visibleRows = Math.min(PAGE_SIZE, remainingLimit);
  const queryPageLimit = Math.min(PAGE_SIZE + 1, visibleRows + 1);
  const queryXml = useMemo(() => scope && visibleRows > 0 ? serializeFctQuery(propertyUsageFacetQuery(tree, direction, queryPageLimit, pageOffset)) : "", [tree, direction, pageOffset, queryPageLimit, visibleRows, Boolean(scope)]);
  const [hasMore, setHasMore] = useState(false);
  const [knownTotal, setKnownTotal] = useState<number | null>(null);
  useEffect(() => { setPage(0); setKnownTotal(null); }, [tree, direction, limit]);
  // As Categories does, report the total number of distinct facet items, not
  // the transport batch size or a speculative "30+". This separate count
  // does not hold up the page rows and is canceled with the focus context.
  const countSourceXml = useMemo(() => scope ? serializeFctQuery(propertyUsageFacetQuery(tree, direction, 1, 0)) : "", [tree, direction, Boolean(scope)]);
  useEffect(() => {
    if (!endpointReady || !countSourceXml) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const countXml = countSourceXml.replace(/(<view\b[^>]*\btype=")[^"]+"/, `$1${FCT_VIEW_TYPES.COUNT_DISTINCT}"`);
        const response = await maestroQueryFetch("/proxy/api/fct", {
          method: "POST", cache: "no-store", signal: controller.signal,
          headers: { "Content-Type": "application/json", "x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query", ...proxyDebugHeaders("distinct-count-fct", `PropertyUsageCount:${direction}`) },
          body: JSON.stringify({ queryXml: countXml }),
        });
        if (!response.ok) return;
        const parsed = await readFctResponse(response);
        if (parsed.incomplete || parsed.viewType !== FCT_VIEW_TYPES.COUNT_DISTINCT) return;
        const count = Number(parsed.rows[0]?.[0]?.value);
        if (!controller.signal.aborted && Number.isSafeInteger(count) && count >= 0) setKnownTotal(count);
      } catch { /* An endpoint may time out counting all distinct terms; keep rows usable. */ }
    })();
    return () => controller.abort();
  }, [endpointReady, countSourceXml, tree.attributes.addr]);
  const [items, setItems] = useState<FctResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [incomplete, setIncomplete] = useState(false);
  const [countAvailable, setCountAvailable] = useState(true);
  const [operationClock] = useState(() => createMaestroOperationClock());
  useEffect(() => () => operationClock.dispose(), [operationClock]);
  const selectedValues = selectedPropertyUsageValues(tree, direction);
  const selectedKeys = new Set(selectedValues.map(value => fctTermKey(value.text, value.datatype, value.lang)));
  useSyncExternalStore(subscribeUriLabels, getUriLabelRevision, getUriLabelRevision);
  const usageLabelUrisKey = items.filter(item => item.termType === "uri").map(item => item.uri).sort().join("\\n");
  useEffect(() => {
    const addr = tree.attributes.addr ?? "";
    if (!addr.trim() || !usageLabelUrisKey) return;
    const controller = new AbortController();
    void loadSharedUriLabels({ addr, uris: usageLabelUrisKey.split("\\n").filter(Boolean), preferredLanguage, signal: controller.signal }).catch(() => {});
    return () => controller.abort();
  }, [tree.attributes.addr, usageLabelUrisKey, preferredLanguage]);

  useEffect(() => {
    if (!endpointReady || !queryXml || visibleRows < 1) { setItems([]); setHasMore(false); setIncomplete(false); setLoading(false); return; }
    const controller = new AbortController();
    operationClock.reset();
    setLoading(true);
    setError("");
    void (async () => {
      try {
        const load = async (xml: string) => {
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST", cache: "no-store",
            headers: {"x-maestro-view-tab": "shared", "x-maestro-view-ribbon": "query", 
              "Content-Type": "text/xml; charset=utf-8",
              "x-maestro-debug-source": "facet-load",
              "x-maestro-debug-component": `property-usage-${direction}`,
              "X-Maestro-Operation-Clock": operationClock.id,
            },
            body: xml, signal: controller.signal,
          });
          const parsed = await readFctResponse(response);
          if (parsed.viewType !== (direction === "subject" ? "list-subjects" : "list-objects"))
            throw new Error(`Expected a ${title} FCT response, received ${parsed.viewType}.`);
          return parsed;
        };
        let parsed = await load(queryXml);
        let hasCounts = true;
        // COUNT(DISTINCT ...) over a variable predicate can exceed the facet
        // deadline even when a plain DISTINCT SELECT returns immediately in
        // Virtuoso's editor. An incomplete zero-row aggregate is NOT a zero-
        // result facet: retry with the non-aggregate native list view.
        if (!parsed.results.length && parsed.incomplete && !controller.signal.aborted) {
          const fallback = propertyUsageFacetQuery(tree, direction, queryPageLimit, pageOffset);
          const fallbackView = (nodes: typeof fallback.children): void => {
            for (const node of nodes) {
              if ((node.uiKey === "query-view" || node.id === "query-view")) { node.attributes.sort = ""; return; }
              fallbackView(node.children);
            }
          };
          fallbackView(fallback.children);
          parsed = await load(serializeFctQuery(fallback));
          hasCounts = false;
        }
        if (!controller.signal.aborted) {
          setHasMore(pageOffset + visibleRows < limit && parsed.results.length > visibleRows);
          if (!parsed.incomplete && parsed.results.length <= visibleRows && pageOffset + visibleRows < limit) setKnownTotal(pageOffset + parsed.results.length);
          setItems(parsed.results.slice(0, visibleRows));
          setIncomplete(parsed.incomplete);
          setCountAvailable(hasCounts);
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : `Unable to load ${title}.`);
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [endpointReady, queryXml, title, page, pageOffset, visibleRows, limit, operationClock]);

  if (!scope) return null;
  const sparql = { key: `property-usage:${direction}:${queryXml}`, resolve: () => { try { return compileFctXmlToSparql(queryXml).query; } catch { return ""; } } };
  return <article className="flex min-w-0 flex-col" aria-label={title}>
    <header className="group/header flex items-start justify-between gap-2 border-b px-2 py-2">
      <div className="flex min-w-0 items-center gap-1">
        <button type="button" className="cursor-pointer text-sm font-semibold hover:underline underline-offset-2"
          onClick={() => onNavigate(direction)} title={`Show ${title.toLowerCase()} in Results`}>{title}</button>
        <LeftWidgetButtonTray threshold={4} actions={[{
          id: "inspector", label: `Inspect ${title} facet query`, icon: <Code2 className="size-4" />,
          render: <QueryInspectorButton query={queryXml} filename={`${direction}s-fct-query.xml`}
            codeOwner={title} codeDescription={`FCT and SPARQL used to inspect ${title.toLowerCase()} of the current resources.`}
            extraQueries={[{ id: "sparql", label: "SPARQL", query: sparql, filename: `${direction}s.sparql`, language: "sparql" }]} />,
        }]} />
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">{!endpointReady || loading ? <ElapsedStatus label={`Fetching ${title.toLowerCase()}`} category="personal" operationClock={operationClock} /> : incomplete && !items.length ? "Incomplete" : knownTotal === null ? "—" : shortenCount(knownTotal)}</span>
    </header>
    <div className={FACET_ITEM_GAP_CLASS}>
      {items.map(item => {
        const bound = groupValueBinding(item);
        const selected = selectedKeys.has(facetValueKey(item));
        const itemShortform = item.shortform ?? compactFctIri(item.uri);
        const existingItemTitle = item.title && item.title !== item.uri && item.title !== itemShortform;
        const itemLabel = item.termType === "uri"
          ? (existingItemTitle ? item.title! : knownUriLabel(item.uri) ?? item.title ?? toLabel(item.uri))
          : item.title || item.uri;
        return <div key={`${item.uri}:${item.termType ?? ""}:${item.lang ?? ""}`} className="flex w-full items-center gap-2 rounded-md px-2 py-0.5 text-sm hover:bg-accent/50">
          <input type="checkbox" checked={selected} onChange={event => onNavigate(direction, { value: bound, checked: event.target.checked })}
            className="size-4 shrink-0 accent-primary" aria-label={`Filter ${title.toLowerCase()} by ${item.title || item.uri}`} />
          <button type="button" about={item.termType === "uri" ? item.uri : undefined}
            className="min-w-0 flex-1 cursor-pointer break-all text-left underline-offset-2 hover:underline"
            onClick={() => onNavigate(direction, { value: bound, checked: true })} title={item.uri}>{itemLabel}</button>
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{(() => {
            const countColumn = item.columns?.find(column => column.attributes.var === "ct");
            return countAvailable && countColumn ? shortenCount(Number(countColumn.value)) : "—";
          })()}</span>
        </div>;
      })}
    </div>
    {(page > 0 || hasMore) && <div className="mt-2 mb-2 flex items-center justify-between gap-2 text-xs">
      <button type="button" disabled={page === 0 || loading} onClick={() => setPage(n => Math.max(0, n - 1))} className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
      <span className="text-muted-foreground">{formatPagePosition(page, knownTotal === null ? null : Math.max(1, Math.ceil(knownTotal / PAGE_SIZE)))}</span>
      <button type="button" disabled={!hasMore || loading} onClick={() => setPage(n => n + 1)} className="rounded border px-2 py-1 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
    </div>}
    {incomplete && !loading && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">Virtuoso returned an incomplete {title.toLowerCase()} page; counts may be unavailable.</p>}
    {error && <ErrorDetails error={error} prefix={`${title} facet`} className="mx-2 my-1" />}
  </article>;
}
