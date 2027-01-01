"use client";
import { maestroQueryFetch } from "@/lib/client-query-cache";
import { facetButtonFactory, completeFacetButton } from "@/components/ui/facet-button-factory";
import { attributedSparqlFetch } from "@/lib/sparql-request-attribution";

import { ErrorDetails } from "@/components/ui/error-details";

import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Code2, X, Copy, Check } from "lucide-react";
import { createCopyButton } from "@/components/ui/copy-button";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { Dialog, DialogFooter, DialogContent } from "@/components/ui/dialog";
import { CodeBlock } from "@/components/ui/code-block";

const CopyExecutionResultButton = createCopyButton(<Copy className="size-4" aria-hidden="true" />, <Check className="size-4" aria-hidden="true" />);
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { WidgetButtonFactory } from "@/components/ui/widget-button-factory";
import { fctQueryExecutionAddress, withFctQueryExecutionAddress } from "@/lib/fct-query-clone";\nimport { resolveGraphServerHydraMetadata } from "@/lib/graph-server-directory";\nimport type { SparqlHydraEndpoint } from "@/lib/fct-execution-address";
import { subscribeProviderInspectorQueries } from "@/lib/provider-xslt-sparql-registry";

export type LazyCodeQuery = { key: string; resolve: () => string };
export type CodeQuerySource = string | LazyCodeQuery;
type InspectorExtraQuery = {
  id: string;
  label: string;
  query: CodeQuerySource;
  filename: string;
  language?: "xml" | "sparql" | "json";
  addr?: string;
  executable?: boolean;
  personalRead?: boolean;
  source?: "provider" | "xslt";
  content?: ReactNode;
};
const querySourceKey = (source: CodeQuerySource | null | undefined) =>
  source == null ? "" : typeof source === "string" ? source : `lazy:${source.key}`;
const resolveQuerySource = (source: CodeQuerySource) => typeof source === "string" ? source : source.resolve();
const displayedQueryIdentity = (query: CodeQuerySource, extra: { id: string; query: CodeQuerySource; addr?: string }[], addr?: string, countAddr?: string, countQuery?: CodeQuerySource | null) =>
  `${addr ?? ""}\u0000${countAddr ?? ""}\u0000${querySourceKey(query)}\u0000${querySourceKey(countQuery)}\u0000${extra.map(item => `${item.id}:${querySourceKey(item.query)}:${item.addr ?? ""}`).join("\u0000")}`;

/** Hover-only query inspector for any widget backed by an FCT or SPARQL request. */
export function QueryInspectorButton({
  query,
  language = "xml",
  filename,
  label = "View query",
  countQuery,
  countFilename,
  countAddr,
  extraQueries = [],
  headerTone = false,
  toolbarButton = false,
  inputGroupTrigger = false,
  buttonGroupTrigger = false,
  buttonText,
  buttonVariant,
  buttonSize,
  buttonClassName,
  buttonIcon,
  leadingActions = [],
  groupedActions = true,
  primaryTabLabel,
  primaryExecutable = true,
  codeOwner,
  codeDescription,
  addr,
  executionScope,
  controlledOpen,
  onControlledOpenChange,
  providerComponentUrn,
}: {
  query: CodeQuerySource;
  language?: "xml" | "sparql" | "json";
  filename: string;
  label?: string;
  countQuery?: CodeQuerySource | null;
  countFilename?: string;
  countAddr?: string;
  extraQueries?: InspectorExtraQuery[];
  headerTone?: boolean;
  toolbarButton?: boolean;
  inputGroupTrigger?: boolean;
  buttonGroupTrigger?: boolean;
  /** Labeled toolbar trigger; existing widget trays retain the icon-only trigger. */
  buttonText?: string;
  /** Optional native shadcn Button treatment for labeled toolbar triggers. */
  buttonVariant?: ComponentProps<typeof Button>["variant"];
  buttonSize?: ComponentProps<typeof Button>["size"];
  buttonClassName?: string;
  buttonIcon?: ReactNode;
  /** Icon-only actions grouped with the query-inspector trigger. */
  leadingActions?: ReactNode[];
  /** Keep utility controls visually independent when they are not a joined button group. */
  groupedActions?: boolean;
  primaryTabLabel?: string;
  /** Disable execution when a tab intentionally groups several actual queries. */
  primaryExecutable?: boolean;
  /** Short name of the widget or analysis stage that owns this source. */
  codeOwner: string;
  /** What the displayed FCT/SPARQL code does for that owner. */
  codeDescription: string;
  addr?: string;
  executionScope?: {tab: "record"; ribbon: "session"} | {tab: "shared"; ribbon: "query"};
  controlledOpen?: boolean;
  onControlledOpenChange?: (open:boolean)=>void;
  providerComponentUrn?: string;
}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open=controlledOpen??localOpen;
  const setOpen=onControlledOpenChange??setLocalOpen;
  const [activeTab, setActiveTab] = useState<string>("widget");
  const [providerQueries, setProviderQueries] = useState<InspectorExtraQuery[]>([]);
  useEffect(() => {
    setProviderQueries([]);
    if (!providerComponentUrn) return;
    return subscribeProviderInspectorQueries(providerComponentUrn, queries => {
      setProviderQueries(queries.map(item => ({
        id:item.id, label:item.label, query:item.query,
        filename:item.kind === "fct" ? "provider-" + item.id + ".xml" : "provider-" + item.id + ".sparql",
        language:item.kind === "fct" ? "xml" as const : "sparql" as const,
        ...(item.addr ? {addr:item.addr} : {}),
        ...(item.kind === "fct" ? {executable:false as const} : {personalRead:true as const}),
        source:"provider" as const,
      })));
    });
  }, [providerComponentUrn]);
  const allExtraQueries = useMemo<InspectorExtraQuery[]>(() => [...extraQueries, ...providerQueries], [extraQueries, providerQueries]);
  const [execution, setExecution] = useState<{ code: string; error: string; loading: boolean }>({ code: "", error: "", loading: false });\n  const [sparqlHydraEndpoint, setSparqlHydraEndpoint] = useState<SparqlHydraEndpoint>();
  const queryIdentity = displayedQueryIdentity(query, allExtraQueries, addr, countAddr, countQuery);
  const [resolvedQuery, setResolvedQuery] = useState<{ key: string; code: string }>({ key: "", code: "" });
  useEffect(() => { setExecution({ code: "", error: "", loading: false }); }, [activeTab, queryIdentity]);
  const sourceAddr = language === "xml" && typeof query === "string" ? fctQueryExecutionAddress(query) : undefined;
  // Each tab may have its own execution target. Never borrow the Browse query's.
  const selectedExtraQuery = allExtraQueries.find((item) => item.id === activeTab);
  const showingCount = Boolean(countQuery && (typeof countQuery !== "string" || countQuery.trim())) && activeTab === "count";
  // Discovery/execution tabs can disappear on scope changes. Return selection
  // to the primary tab rather than leaving a stale query active.
  useEffect(() => {
    if (activeTab !== "widget" && !showingCount && !selectedExtraQuery) setActiveTab("widget");
  }, [activeTab, showingCount, selectedExtraQuery]);
  const displayedExecutionAddr = selectedExtraQuery && "executable" in selectedExtraQuery && selectedExtraQuery.executable === false ? undefined : (showingCount ? countAddr : selectedExtraQuery?.addr) ?? addr ?? sourceAddr;\n  const selectedSource: CodeQuerySource = showingCount ? countQuery! : selectedExtraQuery?.query ?? query;
  const selectedSourceKey = `${queryIdentity}\u0000${activeTab}`;
  const selectedSourceRef = useRef(selectedSource);
  selectedSourceRef.current = selectedSource;
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (!open) { wasOpenRef.current = false; return; }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      if (activeTab !== "widget") { setActiveTab("widget"); return; }
    }
    try { setResolvedQuery({ key: selectedSourceKey, code: resolveQuerySource(selectedSourceRef.current) }); }
    catch (error) { setResolvedQuery({ key: selectedSourceKey, code: `# Query preparation failed: ${error instanceof Error ? error.message : String(error)}` }); }
  }, [open, activeTab, queryIdentity]);
  const isResolved = typeof selectedSource === "string" || resolvedQuery.key === selectedSourceKey;
  const selectedCode = typeof selectedSource === "string" ? selectedSource : isResolved ? resolvedQuery.code : "# Select this tab to prepare its query.";
  const displayedLanguage = showingCount ? "sparql" : selectedExtraQuery?.language ?? language;\n  useEffect(() => {
    let live = true;
    setSparqlHydraEndpoint(undefined);
    if (!open || displayedLanguage !== "sparql" || !displayedExecutionAddr) return () => { live = false; };
    const endpoint = displayedExecutionAddr.slice(displayedExecutionAddr.lastIndexOf("@") + 1);
    void resolveGraphServerHydraMetadata(endpoint).then(metadata => {
      if (live && metadata?.urlParameters && metadata.editorUrlParameters)
        setSparqlHydraEndpoint(metadata as SparqlHydraEndpoint);
    }).catch(() => { if (live) setSparqlHydraEndpoint(undefined); });
    return () => { live = false; };
  }, [open, displayedLanguage, displayedExecutionAddr]);
  // A derived XML inspector and its SPARQL Execute action share one address.
  const displayedCode = (() => {
    if (displayedLanguage !== "xml" || !displayedExecutionAddr || fctQueryExecutionAddress(selectedCode)===displayedExecutionAddr) return selectedCode;
    try { return withFctQueryExecutionAddress(selectedCode, displayedExecutionAddr); }
    catch { return selectedCode; } // Non-FCT XML/debug text is not a query clone.
  })();
  const displayedFilename = showingCount ? (countFilename ?? "first-item-count.sparql").replace(/\.xml$/i, ".sparql") : selectedExtraQuery?.filename ?? filename;
  const execute = async () => {
    if ((selectedExtraQuery && "executable" in selectedExtraQuery && selectedExtraQuery.executable === false) || !displayedExecutionAddr || !displayedCode.trim() || displayedLanguage !== "sparql") return;
    const operation = new AbortController();
    setExecution({ code: "", error: "", loading: true });
    try {
      if (selectedExtraQuery?.personalRead) {
        if (!executionScope) throw new Error("Personal Record query has no execution scope.");
        const { personalContext, selectPersonal, askPersonal } = await import("@/lib/client-personal-sparql");
        const ctx = await personalContext();
        // Discovery tabs retain the server address from when the query was captured.
        // Execute against the current authenticated personal context instead: the
        // query inspector can outlive a personal graph-server switch.
        const source = executionScope.tab === "shared" ? "QueryInspector:FacetProvider" : "QueryInspector:Record";
        const value = /^\s*ASK\b/i.test(displayedCode)
          ? { boolean: await askPersonal(displayedCode,ctx,operation.signal,source,executionScope) }
          : { results: { bindings: await selectPersonal(displayedCode,ctx,operation.signal,source,"view",executionScope) } };
        setExecution({ code: JSON.stringify(value,null,2), error: "", loading: false });
        return;
      }
      const requestHeaders = {"x-maestro-debug-source":"urn:maestro:component:QueryInspector","x-maestro-debug-component":"QueryInspector", "Content-Type": "application/json"};
      const requestInit: RequestInit = { method: "POST", cache: "no-store", signal: operation.signal,
        body: JSON.stringify({ query: displayedCode, addr: displayedExecutionAddr }) };
      const response = executionScope
        ? await maestroQueryFetch("/proxy/api/sparql", { ...requestInit, headers: { ...requestHeaders, "x-maestro-view-tab": executionScope.tab, "x-maestro-view-ribbon": executionScope.ribbon } })
        : await attributedSparqlFetch("/proxy/api/sparql", { ...requestInit, headers: requestHeaders });
      const value = await response.json();
      if (!response.ok) throw new Error(typeof value.error === "string" ? value.error : `SPARQL HTTP ${response.status}`);
      setExecution({ code: JSON.stringify(value, null, 2), error: "", loading: false });
    } catch (error) {
      setExecution({ code: "", error: error instanceof Error ? error.message : String(error), loading: false });
    }
  };
  if (typeof query === "string" && !query.trim()) return null;
  const inspectorButton = buttonGroupTrigger && !buttonText ? (
    <Toggle pressed={open} onPressedChange={setOpen}
      className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
      aria-label={`${label}: ${filename}`}>
      <Code2 aria-hidden="true" className="size-4" />
    </Toggle>
  ) : buttonText && buttonVariant ? (
    <Button
      type="button"
      variant={buttonVariant}
      size={buttonSize ?? "sm"}
      onClick={() => { setActiveTab("widget"); setOpen(true); }}
      aria-label={buttonText}
      className={buttonClassName ?? "cursor-pointer gap-1"}
    >
      {buttonIcon ?? <Code2 className="size-3.5" aria-hidden="true" />}
      {buttonText}
    </Button>
  ) : buttonText ? (
    completeFacetButton(facetButtonFactory(<><Code2 className="size-3.5" aria-hidden="true" /> {buttonText}</>, { content: true }), {
      type: "button",
      onClick: () => { setActiveTab("widget"); setOpen(true); },
      "aria-label": buttonText,
      className: `cursor-pointer opacity-100 ${inputGroupTrigger ? "h-full rounded-none border-0 shadow-none" : ""}`,
    })
  ) : (
    completeFacetButton(facetButtonFactory(<Code2 className="size-4" aria-hidden="true" />), {"type":"button", "onClick":(() => { setActiveTab("widget"); setOpen(true); }), "aria-label":(`${label}: ${filename}`), "className":(`${toolbarButton ? "opacity-100" : ""} ${headerTone ? "border-[var(--maestro-configure-header-border)] bg-[var(--maestro-configure-header-background)] text-[var(--maestro-configure-header-foreground)] hover:brightness-95 dark:hover:brightness-110" : ""} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${buttonClassName ?? ""}`)})
  );
  return (
    <>
      <WidgetButtonFactory ariaLabel={`${codeOwner} query controls`} iconButtons={leadingActions} grouped={groupedActions} mainButton={toolbarButton ? (
        <Tooltip>
          <TooltipTrigger render={inspectorButton} />
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ) : (
        <Tooltip>
          <TooltipTrigger render={inspectorButton} />
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      )} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-label={`${label}: ${filename}`} className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden p-3">
            <header className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">{codeOwner}</h2>
                <p className="text-xs text-muted-foreground">{codeDescription}</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-accent" aria-label="Close query viewer"><X className="size-4" /></button>
            </header>
            {(Boolean(countQuery && (typeof countQuery !== "string" || countQuery.trim())) || allExtraQueries.length > 0) && (
              <div role="tablist" aria-label="Widget queries" className="mb-3 flex flex-wrap gap-1 border-b">
                <button type="button" role="tab" aria-selected={activeTab === "widget"} onClick={() => setActiveTab("widget")} className={`rounded-t-md px-3 py-2 text-sm ${activeTab === "widget" ? "border border-b-0 bg-background font-medium" : "text-muted-foreground hover:bg-accent/50"}`}>{primaryTabLabel ?? (countQuery && (typeof countQuery !== "string" || countQuery.trim()) ? "Results SPARQL" : "FCT query")}</button>
                {countQuery && (typeof countQuery !== "string" || countQuery.trim()) && <button type="button" role="tab" aria-selected={activeTab === "count"} onClick={() => setActiveTab("count")} className={`rounded-t-md px-3 py-2 text-sm ${activeTab === "count" ? "border border-b-0 bg-background font-medium" : "text-muted-foreground hover:bg-accent/50"}`}>Count SPARQL query</button>}
                {allExtraQueries.map((item) => { const providerTab = item.source === "provider" || item.source === "xslt"; return <button key={item.id} type="button" role="tab" aria-selected={activeTab === item.id} data-active={activeTab === item.id} onClick={() => setActiveTab(item.id)} className={`rounded-t-md px-3 py-2 text-sm ${activeTab === item.id ? "border border-b-0 bg-background font-medium" : "text-muted-foreground hover:bg-accent/50"} ${providerTab ? "maestro-provider-query-tab" : ""}`}>{item.label}</button>; })}
              </div>
            )}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{displayedFilename} · {displayedLanguage.toUpperCase()}</span>
              {(!selectedExtraQuery || !("executable" in selectedExtraQuery) || selectedExtraQuery.executable !== false) && (selectedExtraQuery ? true : primaryExecutable) && displayedLanguage === "sparql" && displayedExecutionAddr && <button type="button" onClick={() => void execute()} disabled={!isResolved || execution.loading || !/\b(?:SELECT|ASK)\b/i.test(displayedCode)}
                className="rounded border border-input px-3 py-1 text-foreground hover:bg-accent disabled:opacity-50">{execution.loading ? "Executing…" : "Execute Query"}</button>}
            </div>
            {execution.error && <ErrorDetails prefix="Query execution" error={execution.error} />}
            {execution.code && <div className="max-h-44 overflow-auto rounded border p-2"><div className="mb-2 flex justify-end"><CopyExecutionResultButton text={execution.code} className="inline-flex size-7 items-center justify-center rounded border border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div><pre className="whitespace-pre-wrap break-all text-xs">{execution.code}</pre></div>}
            {(selectedExtraQuery && "content" in selectedExtraQuery ? selectedExtraQuery.content : undefined) ?? <CodeBlock className="min-h-0 flex-1" code={displayedCode} language={displayedLanguage} filename={displayedFilename} executionAddr={displayedExecutionAddr} sparqlHydraEndpoint={sparqlHydraEndpoint} />}
        <DialogFooter className="-mx-3 -mb-3"><Button variant="outline" onClick={()=>setOpen(false)}>Close</Button></DialogFooter>
    </DialogContent>
      </Dialog>
    </>
  );
}

