"use client";
import { MaestroSelect } from "@/components/ui/maestro-select";
import { getPredicateDatatypeEvidenceSync, initializeMaestroStorage, subscribePredicateDatatypeRegistry, getPredicateDatatypeRegistryRevision } from "@/lib/maestro-storage";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { ErrorDetails } from "@/components/ui/error-details";
import { MaestroEmptyResults } from "@/components/ui/maestro-empty-results";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { createBreadcrumbRenderers } from "@/canvas/top/breadcrumb-renderers";
import { findQueryNode } from "@/canvas/utils/query-controller";
import { RESULTS_PAGE_SIZE_STORAGE_KEY } from "@/canvas/sheet/settings";

import { AnalyzeHistogram, type AnalysisTable } from "@/canvas/tab/analyze/analysis-utils";
import { BookmarkCharts, isBookmarkAnalysis } from "@/canvas/tab/analyze/bookmark-charts";

import { toLabel } from "@/lib/uri-labels";
import { isImageDatatypeEvidence, isImageUrl } from "@/lib/image-datatype";

import { MaestroAnalysisDataTable, type MaestroDataCell, type MaestroDataColumn, type MaestroDataRow } from "@/components/maestro-analysis-data-table";

import { ArrowsFromAxisDashedVertical, Dot, Download } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { readOverviewPopulation, type OverviewPopulation } from "@/lib/overview-population";
import { OverviewNodeAnalytics } from "@/canvas/tab/view/overview-node-analytics";
import { NODE_ANALYTICS_ANALYSIS_URI } from "@/lib/overview-analytics-ids";
import { OVERVIEW_PERSPECTIVE_URI } from "@/lib/overview-metrics";
import { OverviewPerspective } from "@/canvas/tab/view/overview";
import { AnalyzePageProvider } from "@/canvas/tab/analyze/page-provider";
import { AnalyzeSankey } from "@/canvas/tab/analyze/sankey";
import { AnalyzePredicateClusters } from "@/canvas/tab/analyze/predicate-clusters";
import { PREDICATE_CLUSTERS_ANALYSIS_URI } from "@/lib/predicate-clusters-provider";
import { D3_SANKEY_ANALYSIS_URI } from "@/lib/d3-sankey-id";
import { FUNCTION_ANALYSIS_URI } from "@/lib/function-analysis-id";
import { AnalyzeFunctionAnalysis } from "./function-analysis";
import { SANKEY_ANALYSIS_URI } from "@/lib/sankey-coverage";
import { formatPagePosition } from "@/canvas/utils/pagination";
import { shortenCount } from "@/lib/utils";

import { maestroStorageSet } from "@/lib/maestro-storage";
import { inferRdfSortKind, type FctSortKind } from "@/lib/fct-sort-kind";
import type { MaestroDataKind } from "@/components/maestro-analysis-data-table";

import type { WorkspaceController } from "@/canvas/utils/workspace-controller";

function exportAnalysisTable(table:AnalysisTable,format:"csv"|"html",compare:boolean):void {
 const headings=["Resource URI","Label",...table.columns.slice(1).map(column=>column.label)];
 const records=table.rows.map(row=>[row.uri,row.label,...row.cells.map(cell=>compare?(cell.checked?"Present":"") : cell.values.join(" | "))]);
 const filename=(compare?"compare-table":"analyze-table")+"."+(format==="csv"?"csv":"html");
 const quote=(value:string)=>'"'+value.replace(/"/g,'""')+'"';
 let body:string,mime:string;
 if(format==="csv"){
  body="\uFEFF"+[headings,...records].map(record=>record.map(value=>quote(String(value))).join(",")).join("\r\n");
  mime="text/csv;charset=utf-8";
 }else{
  const escape=(value:string)=>String(value).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
  const htmlRecords = compare
   ? records.map(record=>record.map(escape))
   : table.rows.map(row=>[escape(row.uri),escape(row.label),...row.cells.map(cell=>cell.values.map(value=>isImageUrl(value)
      ? '<a href="'+escape(value)+'" target="_blank" rel="noopener noreferrer"><img src="'+escape(value)+'" alt="Image" loading="lazy" style="max-width:180px;max-height:120px;object-fit:contain;vertical-align:middle"></a>'
      : escape(value)).join(" "))]);
  body="<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>"+escape(compare?"Compare Table":"Analyze Table")+"</title><style>body{font:14px system-ui,sans-serif;margin:2rem}table{border-collapse:collapse;width:100%}th,td{border:1px solid #bbb;padding:.45rem;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{position:sticky;top:0;background:#eee}</style></head><body><h1>"+escape(compare?"Compare Table":"Analyze Table")+"</h1><table><thead><tr>"+headings.map(value=>"<th>"+escape(value)+"</th>").join("")+"</tr></thead><tbody>"+htmlRecords.map(record=>"<tr>"+record.map(value=>"<td>"+value+"</td>").join("")+"</tr>").join("")+"</tbody></table></body></html>";
  mime="text/html;charset=utf-8";
 }
 const url=URL.createObjectURL(new Blob([body],{type:mime}));
 const anchor=document.createElement("a");anchor.href=url;anchor.download=filename;anchor.hidden=true;document.body.appendChild(anchor);anchor.click();anchor.remove();URL.revokeObjectURL(url);
}

export function AnalyzeTabCanvas({ workspace }: { workspace: WorkspaceController }) {
 const { analysisColumnWidths, analysisSortCarrierId, analysisSort, analysisSorts, setAnalysisSort, analysisError, analysisLoading, analysisRowKeys, analysisSelectedKeys, analysisSelectionPageKey, analysisTable, analysisValuesError, analyzeBreadcrumbTrail, analyzeHistogram, analyzeTableHeaderNodes, availableCompareFacets, changeResultsPage, effectiveCompareFacet, effectivePageSize, effectiveResultsTotalCount, histogramColumns, isCompareAnalysis, isSearching, readyAnalysisValues, results, resultsBatchRequestPending, resultsPageComplete, resultsPageSize, resultsPageSizeOptions, resultsUiPage, selectedAnalysisUri, setAnalysisSelection, setCentralTab, setCompareFacet, setResultsPageSize, setResultsUiPage, setSelectedUri, setWorkspaceTab, toggleAnalysisRow, visibleResultsPage, workspaceTab } = workspace;
 const [compactColumns,setCompactColumns] = useState(true);
 useSyncExternalStore(subscribePredicateDatatypeRegistry, getPredicateDatatypeRegistryRevision, getPredicateDatatypeRegistryRevision);
 useEffect(() => { void initializeMaestroStorage(); }, []);
 const resultView = (() => {
  const findView = (nodes: typeof workspace.queryTree.children): (typeof workspace.queryTree.children)[number] | undefined => {
   for (const node of nodes) {
    if (node.name === "view") return node;
    const nested = findView(node.children);
    if (nested) return nested;
   }
   return undefined;
  };
  return findView(workspace.queryTree.children);
 })();
 const resultLimit = Number.parseInt(resultView?.attributes.limit ?? "", 10);
 const resultOffset = Number.parseInt(resultView?.attributes.offset ?? "", 10);
 const rowMarkerStartIndex = Number.isSafeInteger(resultLimit) && resultLimit > 0 &&
  Number.isSafeInteger(resultOffset) && resultOffset >= 0 ? resultOffset + 1 : 1;
 const { renderScopeValueBadge, renderColumnBreadcrumb } = createBreadcrumbRenderers(workspace);
 const analysisSortKinds = new Map(analyzeTableHeaderNodes.map(header => {
  const evidence = getPredicateDatatypeEvidenceSync(header.uri);
  const datatypes = [...evidence.original, ...evidence.discovered];
  return [header.id, inferRdfSortKind(datatypes.map(datatype => ({
   termType: "literal", datatype,
  })))] as const;
 }));
 const analysisDatatypeKinds = new Map(analyzeTableHeaderNodes.map(header => {
  const direction = header.name === "property-of" ? "reverse" : "forward";
  const terms = visibleResultsPage.flatMap(item => {
   const scopes = [...(item.scopeValues ?? []), ...(readyAnalysisValues?.get(item.uri) ?? [])];
   const scope = [...scopes].reverse().find(value => header.name === "a"
    ? value.id === header.id : value.property === header.uri && value.direction === direction);
   return scope?.values ?? [];
  });
  const kinds = terms.map(term => ({type:term.type,datatype:term.datatype,value:term.value}));
  const predicateEvidence = getPredicateDatatypeEvidenceSync(header.uri);
  const predicateDatatypes = [...predicateEvidence.original, ...predicateEvidence.discovered].map(value=>value.toLowerCase());
  let kind:MaestroDataKind="text";
  if(kinds.length && kinds.every(term=>term.type==="bnode")) kind="bnode";
  else if(predicateDatatypes.some(isImageDatatypeEvidence) || kinds.some(term=>isImageUrl(String(term.value ?? "")))) kind="image";
  else if(kinds.some(term=>term.type==="uri")) kind="uri";
  else if(predicateDatatypes.some(value=>/dateTime|dateTimeStamp/i.test(value))) kind="datetime";
  else if(predicateDatatypes.some(value=>/time$/i.test(value))) kind="time";
  else if(predicateDatatypes.some(value=>/date$|gYear|gMonth|gDay/i.test(value))) kind="date";
  else if(predicateDatatypes.some(value=>/XMLSchema#(integer|decimal|double|float|long|int|short|byte|nonNegativeInteger|positiveInteger|unsigned)/i.test(value))) kind="numeric";
  return [header.id,kind] as const;
 }));
 const nodeAnalyticsSelected = selectedAnalysisUri===NODE_ANALYTICS_ANALYSIS_URI;
 const overviewSelected = selectedAnalysisUri===OVERVIEW_PERSPECTIVE_URI;
 const pageProvider = workspace.analysisDefinitions.find(item => item.uri === selectedAnalysisUri && item.pageValidationShape);
 const eligibleSelected = workspace.analysisDefinitions.some(item => item.uri === selectedAnalysisUri);
 const predicateClustersProvider = workspace.analysisDefinitions.find(item => item.uri === PREDICATE_CLUSTERS_ANALYSIS_URI && item.uri === selectedAnalysisUri);
 const sankeySelected = eligibleSelected && selectedAnalysisUri===SANKEY_ANALYSIS_URI;
 const d3SankeySelected = eligibleSelected && selectedAnalysisUri===D3_SANKEY_ANALYSIS_URI;
 const [populationState,setPopulationState]=useState<{key:string;items:OverviewPopulation[];error:string}|null>(null);
 const populationKey=workspace.queryXml;
 const {foregroundCoordinator,foregroundGeneration,foregroundCapabilities}=workspace;
 const populationIdentity=JSON.stringify([foregroundGeneration,populationKey]);
 useEffect(()=>{
   if(!foregroundCapabilities.analysis || !nodeAnalyticsSelected)return;
   const controller=new AbortController();
   void foregroundCoordinator.execute({tab:"analyze",ribbon:NODE_ANALYTICS_ANALYSIS_URI},async signal=>{
      const items=await readOverviewPopulation(populationKey,signal);signal.throwIfAborted();setPopulationState({key:populationIdentity,items,error:""});
   },controller.signal,foregroundGeneration).catch(error=>{if(!controller.signal.aborted && !(error instanceof DOMException && error.name==="AbortError"))setPopulationState({key:populationIdentity,items:[],error:error instanceof Error?error.message:String(error)});});
   return ()=>controller.abort();
 },[foregroundCapabilities.analysis,nodeAnalyticsSelected,populationKey,populationIdentity,foregroundCoordinator,foregroundGeneration]);
 const pagePagination = <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-background px-3 py-2 text-xs">
                  <span className="text-muted-foreground">{formatPagePosition(resultsUiPage, effectiveResultsTotalCount === null ? null : Math.max(1, Math.ceil(effectiveResultsTotalCount / resultsPageSize)))}{effectiveResultsTotalCount !== null ? ` · ${shortenCount(effectiveResultsTotalCount)} results` : " · many results"}</span>
                  <div className="flex items-center gap-2"><label htmlFor="analyze-page-size">Per page</label>
                    <MaestroSelect id="analyze-page-size" value={effectivePageSize} onChange={(event) => { const n = Number(event.target.value); maestroStorageSet(RESULTS_PAGE_SIZE_STORAGE_KEY, String(n)); setResultsPageSize(n);setResultsUiPage(0);}} className="rounded border bg-background px-2 py-1">
                      {resultsPageSizeOptions.map((n) => <option key={n} value={n}>{n}</option>)}
                    </MaestroSelect>
                    <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={resultsUiPage===0 || isSearching} onClick={() => changeResultsPage(-1)}>Previous</button>
                    <button type="button" className="rounded border px-2 py-1 disabled:opacity-40" disabled={isSearching || (effectiveResultsTotalCount === null ? (results.length <= (resultsUiPage+1)*resultsPageSize && (resultsPageComplete || resultsBatchRequestPending.current)) : resultsUiPage+1 >= Math.ceil(effectiveResultsTotalCount/resultsPageSize))} onClick={() => changeResultsPage(1)}>Next</button>
                  </div>
                </div>;
 const populationCurrent=populationState?.key===populationIdentity?populationState:null;
 if(workspaceTab === "analyze" && !foregroundCapabilities.analysis) return <div className="p-4 text-sm text-muted-foreground" role="status">{workspace.queryExecutionCancelled ? "Analysis cancelled." : workspace.searchError || "Waiting for the selected Analysis execution context…"}</div>;
 if(workspaceTab === "analyze" && overviewSelected) return <OverviewPerspective key={foregroundGeneration} workspace={workspace}/>;
 if(workspaceTab === "analyze" && pageProvider) return <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{pagePagination}<AnalyzePageProvider workspace={workspace} definition={pageProvider}/></div>;
 if(workspaceTab === "analyze" && predicateClustersProvider) return <AnalyzePredicateClusters workspace={workspace} definition={predicateClustersProvider}/>;
 if(workspaceTab === "analyze" && eligibleSelected && selectedAnalysisUri===FUNCTION_ANALYSIS_URI) return <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{pagePagination}<AnalyzeFunctionAnalysis workspace={workspace}/></div>;
 if(workspaceTab === "analyze" && sankeySelected) return <AnalyzeSankey workspace={workspace}/>;
 if(workspaceTab === "analyze" && d3SankeySelected) return <AnalyzeSankey workspace={workspace} renderer="d3"/>;
 if(workspaceTab === "analyze" && nodeAnalyticsSelected) return <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Analyze Node Analytics canvas">
   <div className="min-h-0 flex-1 overflow-auto p-4">
     {populationCurrent?.error && <ErrorDetails prefix="Node analytics population" error={populationCurrent.error}/>}
     <OverviewNodeAnalytics key={foregroundGeneration} workspace={workspace} population={populationCurrent?.items ?? []} populationLoading={!populationCurrent || !workspace.endpointReadyForQuery}/>
   </div>
 </div>;
 if(workspaceTab === "analyze" && selectedAnalysisUri && !eligibleSelected) return <div className="p-4 text-sm text-muted-foreground" role="status">The selected Analysis is waiting for applicable, approved provider evidence. Choose a built-in analysis from the ribbon.</div>;
 return <>
{workspaceTab === "analyze" && <div className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-label="Analyze canvas">
                {pagePagination}
                {selectedAnalysisUri.includes("compare-table") && <div className="flex items-center gap-2 border-b px-3 py-2 text-sm">
                  <label htmlFor="maestro-compare-facet">Compare facet</label>
                  <MaestroSelect id="maestro-compare-facet" value={effectiveCompareFacet} onChange={(event) => setCompareFacet(event.target.value)} className="min-w-0 max-w-md flex-1 rounded-md border bg-background px-2 py-1">
                    {availableCompareFacets.map((facet) => <option key={facet.key} value={facet.key}>{facet.label}</option>)}
                  </MaestroSelect>
                </div>}
                {<div role="toolbar" aria-label="Analyze table actions" data-maestro-analysis-table-actions="true" className="flex shrink-0 items-center gap-2 border-b bg-muted/30 px-3 py-1 text-muted-foreground">
                   <button type="button" aria-label={compactColumns ? "Expand columns to fit cell values" : "Compact columns to fit header labels"} title={compactColumns ? "Expand columns to fit cell values" : "Compact columns to fit header labels"} aria-pressed={compactColumns} className="inline-flex items-center gap-1.5 rounded-none border-0 bg-background px-3 py-1 text-xs font-medium hover:bg-accent" onClick={()=>setCompactColumns(value=>!value)}><ArrowsFromAxisDashedVertical aria-hidden="true" className="size-4"/>{compactColumns ? "Expand columns" : "Compact columns"}</button>
                   <button type="button" className="inline-flex items-center gap-1.5 rounded border border-border/60 bg-background px-3 py-1 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50" onClick={()=>analysisTable&&exportAnalysisTable(analysisTable,"csv",isCompareAnalysis)} disabled={!analysisTable||analysisTable.rows.length===0}><Download aria-hidden="true" className="size-4"/>CSV</button>
                   <button type="button" className="inline-flex items-center gap-1.5 rounded border border-border/60 bg-background px-3 py-1 text-xs font-medium hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50" onClick={()=>analysisTable&&exportAnalysisTable(analysisTable,"html",isCompareAnalysis)} disabled={!analysisTable||analysisTable.rows.length===0}><Download aria-hidden="true" className="size-4"/>HTML</button>
                 </div>}
                {analysisError && !isBookmarkAnalysis(selectedAnalysisUri) && <ErrorDetails prefix="Analysis" error={analysisError} className="m-3" />}
                {analysisValuesError && <div className="m-3 flex items-center gap-2"><ErrorDetails prefix="Analysis facet values" error={analysisValuesError}/><button type="button" className="underline text-sm" onClick={()=>retryMaestroComponent("analyze-values")}>Retry</button></div>}
                {!["ready","failed","timedOut","cancelled"].includes(workspace.analysisProjectionPhase) && !workspace.queryExecutionCancelled && !isBookmarkAnalysis(selectedAnalysisUri) && !analysisTable && <p role="status" className="p-3 text-xs text-muted-foreground">{workspace.analysisProjectionPhase === "loading" ? "Projecting the current Results page…" : "Waiting for the current Results page…"}</p>}
                {analysisLoading && !analysisTable && !isBookmarkAnalysis(selectedAnalysisUri) && <p className="p-3 text-xs text-muted-foreground"><ElapsedStatus label="Building analysis" category="other" operationClock={workspace.analysisOperationClock} /></p>}
                <div className="min-h-0 flex-1 overflow-auto">
                  {eligibleSelected && isBookmarkAnalysis(selectedAnalysisUri) && <BookmarkCharts key={foregroundGeneration} foregroundCoordinator={foregroundCoordinator} foregroundGeneration={foregroundGeneration} onBrowse={() => setWorkspaceTab("browse")} queryXml={workspace.queryXml} providerUri={selectedAnalysisUri} stylesheet={workspace.analysisDefinitions.find((definition) => definition.uri === selectedAnalysisUri)?.stylesheet ?? ""} />}
                  {!nodeAnalyticsSelected && analysisTable && isCompareAnalysis && analyzeHistogram && <AnalyzeHistogram histogramColumns={histogramColumns} visibleCount={analysisTable.rows.length} />}
                  {!nodeAnalyticsSelected && analysisTable && analysisTable.rows.length === 0 && <MaestroEmptyResults onBrowse={() => setWorkspaceTab("browse")} title="No analysis results" description="No records match this analysis. Try the default Browse perspective."/>}
                  {!nodeAnalyticsSelected && analysisTable && analysisTable.rows.length > 0 && !(isCompareAnalysis && analyzeHistogram) && <MaestroAnalysisDataTable
                    label={isCompareAnalysis ? "Compare Table" : "Table"}
                    tableStyle={analysisTable.tableStyle} headerStyle={analysisTable.headerStyle} cellStyle={analysisTable.cellStyle} compactColumns={compactColumns}
                    sort={analysisSort}
                    sorts={analysisSorts}
                    onSortChange={setAnalysisSort}
                    selectedKeys={analysisSelectedKeys}
                    rowMarkerStartIndex={rowMarkerStartIndex}
                    onToggle={toggleAnalysisRow}
                    onToggleAll={(checked) => setAnalysisSelection({ pageKey: analysisSelectionPageKey, keys: checked ? analysisRowKeys : [] })}
                    columns={analysisTable.columns.map((col, i): MaestroDataColumn => ({
                      id: col.nodeId || `${col.kind}:${col.label}:${i}`,
                      sortKind: col.kind === "result" ? "text" : analysisSortKinds.get(col.nodeId) ?? "text",
                      datatypeKind: col.kind === "result" ? "uri" : analysisDatatypeKinds.get(col.nodeId) ?? "text",
                      sortNodeId: col.kind === "result" ? analysisSortCarrierId
                        : (() => {
                          const header = analyzeTableHeaderNodes.find(node => node.id === col.nodeId);
                          if (!header) return undefined;
                          // <a> IDs identify the transported column, not its SPARQL binding.
                          // Sort through the referenced terminal FCT node, as native Table does.
                          if (header.name === "a") return header.hops?.find(hop => hop.ref)?.ref;
                          return header.name === "property" || header.name === "property-of" ? header.id : undefined;
                        })(),
                      label: col.label,
                      visible: (() => { const header = col.nodeId ? findQueryNode(workspace.queryTree.children, col.nodeId) : undefined; return header ? !["no", "false", "0"].includes((header.attributes.isVisible ?? "true").trim().toLowerCase()) : true; })(),
                      onToggleVisibility: col.kind === "result" ? undefined : () => { const header = col.nodeId ? findQueryNode(workspace.queryTree.children, col.nodeId) : undefined; if (!header) return; const visible = !["no", "false", "0"].includes((header.attributes.isVisible ?? "true").trim().toLowerCase()); workspace.setNodeAttribute(header.id, "isVisible", visible ? "false" : null); },
                      width: analysisColumnWidths[col.nodeId || `${col.kind}:${col.label}`] ?? (i === 0 ? 240 : 190),
                      headerStyle: col.headerStyle,
                      heading: col.kind === "result"
                        ? renderColumnBreadcrumb(analyzeBreadcrumbTrail.at(-1) ?? null)
                        : (() => {
                          const header = analyzeTableHeaderNodes.find(node => node.id === col.nodeId);
                          return header ? renderColumnBreadcrumb(header, workspace.activeBreadcrumbIndex + 1) : col.label;
                        })(),
                    }))}
                    rows={analysisTable.rows.map((row, rowIndex): MaestroDataRow => ({
                      key: analysisRowKeys[rowIndex] ?? `${rowIndex}:${row.uri}`,
                      uri: row.uri,
                      activate: () => setSelectedUri(row.uri),
                      cellValues: [
                        { display: row.label, copy: row.uri, activate: () => setSelectedUri(row.uri) },
                        ...row.cells.map((cell, index) => {
                          if (isCompareAnalysis) return { display: cell.checked ? "●" : "", copy: cell.checked ? "Present" : "", align: "center" as const };
                          const column = analysisTable.columns[index + 1];
                          const header = analyzeTableHeaderNodes.find((crumb) => crumb.id === column?.nodeId);
                          if (!header) return { display: "—", copy: "" };
                          const direction = header.name === "property-of" ? "reverse" : "forward";
                          const currentResult = visibleResultsPage.find((item) => item.uri === row.uri);
                          const scopes = [...(currentResult?.scopeValues ?? []), ...(readyAnalysisValues?.get(row.uri) ?? [])];
                          const scope = [...scopes].reverse().find(value => header.name === "a"
                            ? value.id === header.id : value.property === header.uri && value.direction === direction);
                          const values = scope?.values.filter((value) => value.value && value.value !== "-") ?? [];
                          return values.length && scope ? {
                            display: values.map(value => value.type === "uri" ? toLabel(value.value, "OBJECT") : value.value).join(" "),
                            images: values.every(value => isImageUrl(value.value) || (analysisDatatypeKinds.get(header.id) === "image" && /^https?:\/\//i.test(value.value))) ? values.map(value => value.value) : undefined,
                            bubbles: values.every(value => value.type !== "literal") ? values.map(value => value.type === "uri" ? toLabel(value.value, "OBJECT") : value.value) : undefined,
                            literal: values.every(value => value.type === "literal"),
                            copy: values.map(value => value.value + (value.lang ? " @" + value.lang : "") + (value.datatype ? "^^" + value.datatype : "")).join(" | "),
                            termType: (values.length === 1 ? (values[0].type === "uri" ? "uri" : values[0].type === "bnode" ? "bnode" : "literal") : undefined) as MaestroDataCell["termType"],
                            datatype: values.length === 1 ? values[0].datatype : undefined,
                            lang: values.length === 1 ? values[0].lang : undefined,
                            activate: () => workspace.navigateResultBadge(scope.property, values[0], scope.direction),
                          } : { display: "—", copy: "" };
                        }),
                      ],
                      rowStyle: analysisTable.rowStyle,
                      cells: [<button key="result" type="button" className="max-w-full break-words text-left text-primary hover:underline" onClick={() => { setSelectedUri(row.uri); }}>{row.label}</button>,
                        ...row.cells.map((cell, index) => {
                          if (isCompareAnalysis) return cell.checked ? <Dot key={index} className="size-5" aria-label="Present"/> : null;
                          const column = analysisTable.columns[index + 1];
                          const header = analyzeTableHeaderNodes.find((crumb) => crumb.id === column?.nodeId);
                          if (!header) return <span key={index} className="text-muted-foreground">—</span>;
                          const direction = header.name === "property-of" ? "reverse" : "forward";
                          const currentResult = visibleResultsPage.find((item) => item.uri === row.uri);
                          const scopes = [...(currentResult?.scopeValues ?? []), ...(readyAnalysisValues?.get(row.uri) ?? [])];
                          const scope = [...scopes].reverse().find(value => header.name === "a"
                            ? value.id === header.id : value.property === header.uri && value.direction === direction);
                          const values = scope?.values.filter((value) => value.value && value.value !== "-") ?? [];
                          return values.length && scope ? <div key={index} className="flex flex-wrap gap-0.5">{values.map((value, j) => renderScopeValueBadge(scope, value, j, {valueOnly: true, style: cell.badgeStyle}))}</div>
                            : <span key={index} className="text-muted-foreground">—</span>;
                        })],
                    }))}
                  />}
                  {!nodeAnalyticsSelected && !isBookmarkAnalysis(selectedAnalysisUri) && !analysisLoading && !analysisTable && !analysisError && !analysisValuesError && workspace.analysisProjectionPhase === "ready" && <MaestroEmptyResults onBrowse={() => setWorkspaceTab("browse")} title="No analysis to display" description="Choose an analysis from the ribbon or try the default Browse perspective."/>}
                </div>

              </div>}
</>;
}
