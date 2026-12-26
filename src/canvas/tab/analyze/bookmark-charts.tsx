"use client";
import { MaestroSelect } from "@/components/ui/maestro-select";
import { MaestroEmptyResults } from "@/components/ui/maestro-empty-results";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { isVirtuosoAnytime,virtuosoAnytimeMessage } from "@/lib/virtuoso-anytime";
import { ErrorDetails } from "@/components/ui/error-details";
import { cachedFetchFct } from "@/lib/client-query-cache";
import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import { createProviderXsltContext } from "@/lib/maestro-provider-xslt";
import { parseFctResponse, groupValueBinding } from "@/canvas/utils/fct-response";
import { parseFctQueryXml } from "@/canvas/utils/query-controller";
import { serializeFctQuery } from "@/lib/fct-query-api";
import { activeTransportedFacets } from "@/lib/fct-facet-alias";
import { createGroupValuesQuery } from "@/lib/fct-query-derived";
import { toLabel } from "@/lib/uri-labels";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const BOOKMARK_ACTIVITY_URI = "gttp://ggg.maestro.ecosys/analyze/bookmark-activity";
export const BOOKMARK_TAGS_URI = "gttp://ggg.maestro.ecosys/analyze/bookmark-tags";
export const isBookmarkAnalysis = (uri: string) => uri === BOOKMARK_ACTIVITY_URI || uri === BOOKMARK_TAGS_URI;

type Row = { label: string; weekday: string; hour: string; count: number };
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const PERIODS = ["Morning", "Afternoon", "Evening", "Twilight"];
const chartColors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
/** The four periods are disjoint; "twilight" spans early dawn and dusk. */
const periodFor = (hour: number) => hour >= 5 && hour < 7 || hour >= 18 && hour < 20
  ? "Twilight" : hour >= 7 && hour < 12 ? "Morning" : hour >= 12 && hour < 18
  ? "Afternoon" : "Evening";

import { bindForegroundTask } from "@/lib/app-lifecycle/foreground-task";
import type { MaestroQueryViewCoordinator } from "@/lib/app-lifecycle/query-view-ownership";
export function BookmarkCharts({ queryXml, providerUri, stylesheet, onBrowse, foregroundCoordinator, foregroundGeneration }: { foregroundCoordinator:MaestroQueryViewCoordinator;foregroundGeneration:number; queryXml: string; providerUri: string; stylesheet: string; onBrowse: () => void }) {
  const [execute] = useState(()=>bindForegroundTask(foregroundCoordinator,{tab:"analyze",ribbon:providerUri},foregroundGeneration));
  const [anytime,setAnytime]=useState("");const [aliasAnytime,setAliasAnytime]=useState("");const [retry,setRetry]=useState(0);const [aliasRetry,setAliasRetry]=useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const kind = providerUri === BOOKMARK_ACTIVITY_URI ? "activity" : "tags";
  // A Bookmark Analysis has fixed native dimensions (activity/tags). Its
  // additional transported dimensions belong to the SAME ancestor FCT scope
  // and use the canonical Group By query builder, never a local-predicate
  // substitution. No additional work occurs when there is no active <a>.
  const aliases = useMemo(() => {
    const tree = parseFctQueryXml(queryXml);
    return tree ? activeTransportedFacets(tree).filter(alias => alias.descendant).map(alias => ({
      id: alias.id, parentId: alias.parentId, targetId: alias.href,
      uri: alias.target.attributes.iri || "",
      direction: alias.target.name === "property-of" ? "reverse" as const : "forward" as const,
      label: alias.path.map(hop => `${toLabel(hop.iri, hop.direction === "reverse" ? "Role" : "Property")}${hop.direction === "reverse" ? " of" : ""}`).join(" › "),
    })) : [];
  }, [queryXml]);
  const [selectedAlias, setSelectedAlias] = useState("");
  const [aliasRows, setAliasRows] = useState<{label:string;count:number}[]>([]);
  const [aliasLoading, setAliasLoading] = useState(false);
  const [aliasError, setAliasError] = useState("");
  useEffect(() => setSelectedAlias(""), [queryXml]);
  useEffect(() => {
    if (!selectedAlias) { setAliasRows([]); setAliasError(""); setAliasLoading(false); return; }
    const tree = parseFctQueryXml(queryXml);
    const alias = tree && activeTransportedFacets(tree).find(item => item.id === selectedAlias);
    if (!tree || !alias) { setAliasRows([]); setAliasError("The transported facet is no longer in the current Bookmark scope."); return; }
    const controller = new AbortController();
    setAliasRows([]); setAliasError(""); setAliasAnytime("");setAliasLoading(true);
    void execute(async signal => {
      try {
        const counts = new Map<string,{label:string;count:number}>();
        const size = 500;
        for (let offset=0; offset<=4500; offset+=size) {
          if (signal.aborted) return;
          const query = createGroupValuesQuery(tree, {
            key: `alias:${alias.id}`, uri: alias.target.attributes.iri || "",
            direction: alias.target.name === "property-of" ? "reverse" : "forward",
            label: alias.path.map(hop => hop.iri).join(" › "),
            nodeId: alias.href, anchorId: alias.id, parentId: alias.parentId,
          }, { limit:size, offset });
          const response = await cachedFetchFct("/proxy/api/fct", {
            method:"POST", cache:"no-store", signal,
            headers:{"Content-Type":"text/xml; charset=utf-8", "x-maestro-view-tab":"analyze", "x-maestro-view-ribbon":providerUri}, body:serializeFctQuery(query),
          });
          const raw = await response.text();
          signal.throwIfAborted();
          if (!response.ok) throw new Error(`Bookmark transported facet HTTP ${response.status}: ${raw.slice(0,250)}`);
          const parsed = parseFctResponse(raw);
          if (parsed.error) throw new Error(parsed.error);
          const partial=parsed.incomplete||isVirtuosoAnytime(response,raw);if(partial)setAliasAnytime(parsed.warning||parsed.sqlMessage||virtuosoAnytimeMessage(response));
          for (const item of parsed.results) {
            const count = Number(item.columns?.[1]?.value);
            if (!Number.isSafeInteger(count) || count <= 0) continue;
            const identity = JSON.stringify(groupValueBinding(item));
            const prev = counts.get(identity);
            if (!prev) counts.set(identity,{label:item.title || item.uri,count});
          }
          if (partial||parsed.results.length < size) break;
          if (offset===4500) throw new Error("Bookmark transported facet exceeds the bounded 5,000-group projection.");
        }
        if (!signal.aborted) setAliasRows([...counts.values()].sort((a,b)=>b.count-a.count).slice(0,100));
      } catch (cause) {
        if (!signal.aborted) setAliasError(cause instanceof Error ? cause.message : "Transported Bookmark analysis failed.");
      } finally { if (!signal.aborted) setAliasLoading(false); }
    },controller.signal).catch(()=>{/* revoked foreground intent */});
    return () => controller.abort();
  }, [execute,selectedAlias, queryXml,aliasRetry]);
  useEffect(() => {
    const controller = new AbortController();
    setRows([]); setError("");setAnytime(""); setLoading(true);
    void execute(async signal => {
      try {
        if (!stylesheet) throw new Error("The Bookmark Analysis mui:Provider has no query XSLT stylesheet.");
        // The provider XSLT receives the live FCT DOM. It produces a NEW FCT
        // grouped list query without inspecting generated SPARQL or mutating Browse.
        const plan = await transformWithMaestroSaxon(stylesheet,
          createProviderXsltContext({ queryXml }), { signal });
        signal.throwIfAborted();
        const planDoc = new DOMParser().parseFromString(plan, "application/xml");
        if (planDoc.querySelector("parsererror") || planDoc.documentElement.localName !== "analysis-query")
          throw new Error("Bookmark Analysis provider returned invalid FCT query XML.");
        const root = Array.from(planDoc.documentElement.children).find(el => el.localName === "query");
        const view = root && Array.from(root.getElementsByTagName("*")).find(el => el.localName === "view");
        if (!root || !view || view.getAttribute("type") !== "list" || !Array.from(root.getElementsByTagName("*")).some(el => (el.localName === "property" || el.localName === "property-of") && el.getAttribute("group") === "true"))
          throw new Error("Bookmark Analysis provider did not generate a grouped list FCT view.");
        const pageLimit = 500;
        const allRows: Row[] = [];
        for (let offset = 0; offset <= 100000; offset += pageLimit) {
          if (signal.aborted) return;
          view.setAttribute("offset", String(offset));
          view.setAttribute("limit", String(pageLimit));
          const response = await cachedFetchFct("/proxy/api/fct", {
            method: "POST", cache: "no-store", signal,
            headers: { "Content-Type": "text/xml; charset=utf-8", "x-maestro-view-tab": "analyze", "x-maestro-view-ribbon":providerUri },
            body: new XMLSerializer().serializeToString(root),
          });
          const xml = await response.text();
          signal.throwIfAborted();
          if (!response.ok) throw new Error(`Bookmark groups FCT returned HTTP ${response.status}: ${xml.slice(0, 250)}`);
          const parsed = parseFctResponse(xml);
          if(parsed.error)throw new Error(parsed.error);const partial=parsed.incomplete||isVirtuosoAnytime(response,xml);if(partial)setAnytime(parsed.warning||parsed.sqlMessage||virtuosoAnytimeMessage(response));
          const items = parsed.results;
          for (const item of items) {
            const cells = item.columns ?? [];
            const number = Number(cells[kind === "activity" ? 2 : 1]?.value ?? NaN);
            if (!Number.isFinite(number) || number <= 0) continue;
            allRows.push(kind === "activity"
              ? { label: "", weekday: cells[0]?.value ?? "", hour: cells[1]?.value ?? "", count: number }
              : { label: cells[0]?.value ?? "", weekday: "", hour: "", count: number });
          }
          if (partial||items.length < pageLimit) break;
          if (offset === 100000) throw new Error("Bookmark analysis exceeds the bounded 100,500-group projection.");
        }
        if (!signal.aborted) setRows(allRows);
      } catch (cause) {
        if (!signal.aborted) setError(cause instanceof Error ? cause.message : "Bookmark analysis failed.");
      } finally { if (!signal.aborted) setLoading(false); }
    },controller.signal).catch(()=>{/* revoked foreground intent */});
    return () => controller.abort();
  }, [execute,kind, queryXml, stylesheet,retry]);
  const days = useMemo(() => DAYS.map(day => ({
    label: day.slice(0, 3), count: rows.filter(r => r.weekday.toLowerCase() === day.toLowerCase()).reduce((a,r)=>a+r.count,0),
  })), [rows]);
  const periods = useMemo(() => PERIODS.map(period => ({
    label: period,
    count: rows.filter(r => Number.isInteger(Number(r.hour)) && periodFor(Number(r.hour)) === period).reduce((a,r)=>a+r.count,0),
  })), [rows]);
  const tags = useMemo(() => rows.filter(r=>r.label).sort((a,b)=>b.count-a.count).slice(0,100).map(r=>({label:r.label,count:r.count})),[rows]);
  const aliasChoice = aliases.length > 0 ? <div className="flex items-center gap-2 text-xs">
    <label htmlFor="bookmark-analysis-transported-axis">Analysis dimension</label>
    <MaestroSelect id="bookmark-analysis-transported-axis" className="max-w-full rounded border bg-background px-2 py-1"
      value={selectedAlias} onChange={event => setSelectedAlias(event.target.value)}>
      <option value="">{kind === "activity" ? "Bookmark activity" : "Bookmark tags"}</option>
      {aliases.map(alias => <option key={alias.id} value={alias.id}>{alias.label}</option>)}
    </MaestroSelect>
  </div> : null;
  if (selectedAlias) return <section className="flex min-h-0 w-full flex-col gap-3 p-4" aria-label="Bookmark transported facet analysis">
    {aliasChoice}
    <IncompleteWidgetIndicator source="Bookmark transported groups" localStatus={{incomplete:!!aliasAnytime,message:aliasAnytime}} onRetry={()=>setAliasRetry(v=>v+1)}/>
    <h2 className="text-sm font-medium">Bookmarks grouped by {aliases.find(alias=>alias.id===selectedAlias)?.label ?? "transported facet"}</h2>
    <p className="text-xs text-muted-foreground">Distinct bookmarks per remote value, traversing the complete anchored FCT relationship path.</p>
    {aliasLoading ? <p className="text-sm text-muted-foreground">Loading transported groups…</p>
      : aliasError ? <ErrorDetails prefix="Bookmark transported facet" error={aliasError}/>
      : aliasRows.length ? <div className="min-h-64 w-full" style={{height:Math.min(660,Math.max(240,aliasRows.length*30))}}>
        <ResponsiveContainer width="100%" height="100%"><BarChart data={aliasRows.slice(0,20)} layout="vertical" margin={{top:10,right:24,bottom:12,left:0}}>
          <XAxis type="number" allowDecimals={false}/><YAxis type="category" dataKey="label" width={180} tick={{fontSize:10}}/>
          <Tooltip formatter={value=>[value,"Bookmarks"]}/><Bar dataKey="count" fill="var(--chart-1)" maxBarSize={20}/>
        </BarChart></ResponsiveContainer>
      </div> : <MaestroEmptyResults title="No transported facet groups" description="The anchored path has no values in these bookmarks." onBrowse={onBrowse}/>}
  </section>;
  if (loading) return <p className="p-4 text-sm text-muted-foreground">Analyzing bookmarks…</p>;
  if (error) return <ErrorDetails prefix="Bookmark analysis" error={error} className="m-4" />;
  const marker=<IncompleteWidgetIndicator source="Bookmark analysis" localStatus={{incomplete:!!anytime,message:anytime}} onRetry={()=>setRetry(v=>v+1)}/>;
  if(!rows.length&&anytime)return <div className="p-4">{marker}</div>;
  if (!rows.length) return <MaestroEmptyResults title="No bookmark analysis results" description="No bookmarked records match this analysis. Try the default Browse perspective." onBrowse={onBrowse}/>;
  if (kind === "tags") return <section className="min-h-0 w-full p-4" aria-label="Bookmark tags pie chart">{marker}
    {aliasChoice}
    <h2 className="mb-2 text-sm font-medium">Bookmark tags</h2>
    <p className="mb-4 text-xs text-muted-foreground">Distinct matching bookmarks per tag. A bookmark with several tags contributes to each tag.</p>
    <div className="h-[min(65vh,560px)] min-h-64 w-full" role="img" aria-label={tags.map(t=>`${t.label}: ${t.count}`).join(", ")}>
      <ResponsiveContainer width="100%" height="100%"><PieChart>
        <Pie data={tags} dataKey="count" nameKey="label" cx="50%" cy="50%" innerRadius="20%" outerRadius="76%" label={({name,percent})=>`${name ?? ""} ${Math.round((percent ?? 0)*100)}%`}>
          {tags.map((item,i)=><Cell key={`${item.label}:${i}`} fill={chartColors[i%chartColors.length]}/>)}
        </Pie><Tooltip formatter={(value)=>[value,"Bookmarks"]}/><Legend/>
      </PieChart></ResponsiveContainer>
    </div>
  </section>;
  return <section className="flex min-h-0 w-full flex-col gap-4 p-4" aria-label="Bookmark activity histogram">{marker}
    {aliasChoice}
    <h2 className="text-sm font-medium">Bookmarking activity</h2>
    <p className="text-xs text-muted-foreground">Distinct bookmarks in the current faceted query. Time periods: Morning 07–11, Afternoon 12–17, Twilight 05–06 and 18–19, Evening 20–04 (timestamp hour).</p>
    {([{label:"By day of week",data:days},{label:"By time of day",data:periods}] as const).map(chart=><div key={chart.label} className="min-h-64 w-full" style={{height:280}}>
      <h3 className="mb-2 text-xs font-semibold">{chart.label}</h3>
      <ResponsiveContainer width="100%" height="90%"><BarChart data={chart.data} margin={{top:10,right:14,bottom:12,left:4}}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)"/>
        <XAxis dataKey="label" tick={{fontSize:11}}/><YAxis allowDecimals={false} tick={{fontSize:11}}/>
        <Tooltip formatter={(value)=>[value,"Bookmarks"]}/><Bar dataKey="count" fill="var(--chart-1)" maxBarSize={64} radius={[4,4,0,0]}/>
      </BarChart></ResponsiveContainer>
    </div>)}
  </section>;
}
