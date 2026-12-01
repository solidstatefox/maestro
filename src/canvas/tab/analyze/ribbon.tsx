"use client";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Table2, TableProperties, ChartColumn, ChartPie, Network, ChartNoAxesCombined, ChartRadar, DiagramSankey, Workflow } from "lucide-react";
import { NODE_ANALYTICS_ANALYSIS_URI } from "@/lib/overview-analytics-ids";
import { OVERVIEW_PERSPECTIVE_URI } from "@/lib/overview-metrics";
type AnalysisDefinition = { uri: string; label: string; icon: string };
// Only built-in Maestro Analyze resources live before the separator.
// Every other discovered provider is external, irrespective of URI or label.
import { BUILTIN_ANALYSES, BUILTIN_ANALYSIS_URIS as NATIVE_ANALYZE_URIS, COMPARE_TABLE_URI } from "@/lib/builtin-analyses";
export interface AnalyzeRibbonProps {
  analysisDefinitions: AnalysisDefinition[];
  discoveryPhase?: string; discoveryError?: string; discoveryWaiting?: string; onRetryDiscovery?: () => void;
  selectedAnalysisUri: string;
  analyzeHistogram: boolean;
  isCompareAnalysis: boolean;
  firstBreadcrumbLabel?: string;
  firstResultTitle?: string;
  onSelectAnalysis: (uri: string) => void;
  onSelectHistogram: (uri: string) => void;
}
export function AnalyzeRibbon({ analysisDefinitions, selectedAnalysisUri, analyzeHistogram, isCompareAnalysis, firstBreadcrumbLabel, firstResultTitle, onSelectAnalysis, onSelectHistogram, discoveryPhase, discoveryError, discoveryWaiting, onRetryDiscovery }: AnalyzeRibbonProps) {
  return <div className="flex min-h-[78px] flex-wrap items-center gap-3 bg-background px-4 py-2" role="toolbar" aria-label="Analyze presentations">
          <button type="button" aria-pressed={selectedAnalysisUri===OVERVIEW_PERSPECTIVE_URI && !analyzeHistogram}
            onClick={()=>onSelectAnalysis(OVERVIEW_PERSPECTIVE_URI)}
            className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${selectedAnalysisUri===OVERVIEW_PERSPECTIVE_URI && !analyzeHistogram ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
            <ChartNoAxesCombined className="size-7" strokeWidth={1} aria-hidden="true"/>Overview
          </button>
          {BUILTIN_ANALYSES.map((definition) => {
            const active = selectedAnalysisUri === definition.uri && !analyzeHistogram;
            const Icon = definition.icon === "table-properties" ? TableProperties : definition.icon === "chart-column" ? ChartColumn : definition.icon === "chart-pie" ? ChartPie : Table2;
            return <Tooltip key={definition.uri} disableHoverablePopup={false}>
              <TooltipTrigger render={<button type="button" onClick={() => { onSelectAnalysis(definition.uri); }} aria-pressed={active && !analyzeHistogram}
                className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${active ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                <Icon className="size-7" strokeWidth={1} aria-hidden="true"/>{definition.label}
              </button>} />
              <TooltipContent side="bottom" className="z-[100] w-64 p-3" >
                <div className="mb-2 font-semibold">{definition.label} preview</div>
                {definition.icon.startsWith("chart-") ? <p className="text-xs text-muted-foreground">Analyze all matching bookmarks in the current faceted query.</p> : <div className="rounded border bg-background p-2 text-foreground">
                  <table className="w-full border-collapse text-[10px]"><thead><tr><th className="border p-1 text-left">Result</th><th className="border p-1 text-left">{definition.icon === "table-properties" ? "Value A" : (firstBreadcrumbLabel || "Property")}</th><th className="border p-1 text-left">{definition.icon === "table-properties" ? "Value B" : "Property 2"}</th></tr></thead><tbody>
                  <tr><td className="border p-1">{firstResultTitle ?? "Resource"}</td><td className="border p-1">{definition.icon === "table-properties" ? "✓" : "Value"}</td><td className="border p-1">—</td></tr></tbody></table>
                </div>}
                <p className="mt-2 text-xs text-muted-foreground">Choose this built-in analysis.</p>
              </TooltipContent>
            </Tooltip>;
          })}
          {(
            <Tooltip>
              <TooltipTrigger render={<button type="button" aria-pressed={isCompareAnalysis && analyzeHistogram}
                onClick={() => onSelectHistogram(COMPARE_TABLE_URI)}
                className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${isCompareAnalysis && analyzeHistogram ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                <ChartColumn className="size-7" strokeWidth={1} aria-hidden="true"/>Histogram
              </button>} />
              <TooltipContent side="bottom">Count checked Compare Table cells for each column value.</TooltipContent>
            </Tooltip>
          )}
          <button type="button" aria-pressed={selectedAnalysisUri===NODE_ANALYTICS_ANALYSIS_URI && !analyzeHistogram}
            onClick={()=>onSelectAnalysis(NODE_ANALYTICS_ANALYSIS_URI)}
            className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${selectedAnalysisUri===NODE_ANALYTICS_ANALYSIS_URI && !analyzeHistogram ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
            <Network className="size-7" strokeWidth={1} aria-hidden="true"/>Node Analytics
          </button>
          {analysisDefinitions.some((definition) => !NATIVE_ANALYZE_URIS.has(definition.uri)) && <div className="mx-1 h-11 self-center border-l border-border" role="separator" aria-orientation="vertical" aria-label="SHACL-provided analyses" />}
          {analysisDefinitions.filter((definition) => !NATIVE_ANALYZE_URIS.has(definition.uri)).map((definition) => {
            const active = selectedAnalysisUri === definition.uri && !analyzeHistogram;
            const Icon = definition.icon === "chart-radar" ? ChartRadar : definition.icon === "diagram-sankey" ? DiagramSankey : definition.icon === "workflow" ? Workflow : definition.icon === "network" ? Network : definition.icon === "chart-pie" ? ChartPie : ChartColumn;
            return <Tooltip key={definition.uri} disableHoverablePopup={false}>
              <TooltipTrigger render={<button type="button" onClick={() => onSelectAnalysis(definition.uri)} aria-pressed={active}
                className={`flex min-w-24 cursor-pointer flex-col items-center gap-1 rounded-md px-3 py-2 text-xs transition-colors ${active ? "bg-sky-100 font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-300" : "text-muted-foreground hover:bg-accent hover:text-foreground"}`}>
                <Icon className="size-7" strokeWidth={1} aria-hidden="true" />{definition.label}
              </button>} />
              <TooltipContent side="bottom">SHACL-provided {definition.label} analysis of the current faceted scope.</TooltipContent>
            </Tooltip>;
          })}

          {discoveryPhase && discoveryPhase !== "inactive" && (discoveryPhase !== "ready" || discoveryWaiting || discoveryError) && <div role="status" className="max-w-72 space-y-1 text-xs text-muted-foreground">
            <div>{discoveryWaiting || (discoveryPhase === "loading" ? "Discovering Analysis providers…" : `Provider discovery: ${discoveryPhase}`)}</div>
            {discoveryError && <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words">{discoveryError}</pre>}
            {["failed", "partial", "timedOut", "waiting"].includes(discoveryPhase) && <button type="button" className="underline" onClick={onRetryDiscovery}>Retry discovery</button>}
          </div>}
        </div>;
}
