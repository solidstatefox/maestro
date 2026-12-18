"use client";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { Fragment, memo, useEffect, useState, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { CornerDownLeft } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { ResultCardFixture } from "@/canvas/workspace-fixtures";
import { DEFAULT_RECORD_TABLE, DEFAULT_RECORD_PROPERTY_CELL, DEFAULT_RECORD_VALUE_CELL, DEFAULT_RECORD_PROPERTY_BUTTON, DEFAULT_RECORD_VALUE_BUTTON } from "@/canvas/right/default-record-row-style";
import { RDF_TYPE_URI } from "@/canvas/utils/query-controller";
import type { ProviderResultRow } from "@/lib/provider-workspace-furniture";
import { getUriLabelRevision, knownUriLabel, loadSharedUriLabels, subscribeUriLabels, toLabel } from "@/lib/uri-labels";
import { compactFctIri } from "@/lib/fct-iri";
import type { FctResult, ScopeValue } from "@/canvas/utils/fct-response";
import type { MaestroOperationClock } from "@/lib/maestro-query-execution-clock";
type Preview = { kind: "record" | "facet"; label: string; direction: "forward" | "reverse" } | null;
/** Exact evidence remains available without mounting thousands of badges. */
const EvidenceBadges=memo(function EvidenceBadges({badges}:{badges:NonNullable<ProviderResultRow["badges"]>}) {
  const [page,setPage]=useState(0),size=16,offset=Math.min(page,Math.max(0,Math.ceil(badges.length/size)-1))*size;
  return <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3 py-2" aria-label="Resemblance evidence and distances">
    {badges.slice(offset,offset+size).map((badge,i)=>{const description=`${badge.label}: ${badge.value}${badge.distance!==undefined?` · Normalized distance (1 − closeness): ${badge.distance}`:""}${badge.raw!==undefined?` · ${badge.rawLabel??"Raw metric"}: ${badge.raw}`:""}${badge.note?` · ${badge.note}`:""}`;return <span key={offset+i} tabIndex={0} title={description} aria-label={description} className="inline-flex max-w-full flex-wrap items-baseline gap-1 rounded-md bg-muted px-2 py-1 text-[11px] font-normal text-muted-foreground">
                          <span className="font-medium text-foreground">{badge.label}</span><span className="max-w-[240px] truncate">{badge.value}</span>
                          {badge.distance!==undefined&&<span className="tabular-nums text-foreground">{((1-badge.distance)*100).toLocaleString(undefined,{maximumFractionDigits:2})}% · Distance {badge.distance.toPrecision(4)}</span>}
                          {badge.raw!==undefined&&<span className="tabular-nums">{badge.rawLabel??"Raw"}={badge.raw.toPrecision(5)}</span>}
                          {badge.winner&&<span className="font-medium">Best</span>}{badge.note&&<span>{badge.note}</span>}
</span>;})}
    {badges.length>size&&<div className="flex w-full items-center gap-2 text-xs"><button type="button" disabled={offset===0} onClick={()=>setPage(p=>p-1)}>Previous</button><span>{offset+1}–{Math.min(offset+size,badges.length)} / {badges.length}</span><button type="button" disabled={offset+size>=badges.length} onClick={()=>setPage(p=>p+1)}>Next</button></div>}
  </div>;
});
export interface BrowseResultsProps {
  results: FctResult[];
  labelAddr?: string;
  preferredLanguage?: string;
  scoreByUri?: ReadonlyMap<string, Pick<ProviderResultRow,"score"|"color"|"badges"|"blankNode">>;
  highlightedUri?: string;
  /** Opt-in for provider-owned cards; ordinary Browse retains its Record actions. */
  selectableCard?: boolean;
  onHighlightResult?: (uri: string) => void;
  emptyMessage?: string;
  seenUris?: ReadonlySet<string>;
  selectedUri: string;
  expandedUris: Set<string>;
  setExpandedUris: Dispatch<SetStateAction<Set<string>>>;
  showResultBadges: boolean;
  isRootView: boolean;
  liveQueryHasText: boolean;
  search: string;
  searchError: string;
  isLoading: boolean;
  operationClock?: MaestroOperationClock;
  endpointReady: boolean;
  facetHoverPreview: Preview;
  tutorialMode: boolean;
  onSelectResult: (uri: string, shiftKey: boolean) => void;
  onNavigateClass: (uri: string) => void;
  onNavigateMatchProperty: (uri: string) => void;
  renderBadge: (scope: ScopeValue, value: ScopeValue["values"][number], index: number) => ReactNode;
}
/** Preserve FCT's trusted <b> match highlighting while treating every other
 * markup tag as text. The excerpt is a snippet, not an RDF term or HTML page. */
export function recordMatchBoldMarkup(excerpt: string): string {
  return excerpt.replace(/&lt;(\/?)b&gt;/gi, "<$1b>")
    .replace(/<[^>]*>/g, tag => /^<\/?b>$/i.test(tag) ? tag : tag.replace(/</g, "&lt;").replace(/>/g, "&gt;"));
}
export function BrowseResults({ results, labelAddr = "", preferredLanguage = "en", seenUris, selectedUri, expandedUris, setExpandedUris, showResultBadges, isRootView, liveQueryHasText, search, searchError, isLoading, operationClock, endpointReady, facetHoverPreview, tutorialMode, onSelectResult, onNavigateClass, onNavigateMatchProperty, renderBadge, scoreByUri, highlightedUri, onHighlightResult, emptyMessage, selectableCard = false }: BrowseResultsProps) {
  // The Result set uses the same Wikidata-aware SPARQL label builder and URI
  // cache as Record. Load labels for the visible page so URI titles can update
  // in place when the asynchronous label query completes.
  const [, setUriLabelRevision] = useState(getUriLabelRevision);
  useEffect(() => subscribeUriLabels(() => setUriLabelRevision(getUriLabelRevision())), []);
  useEffect(() => {
    if (!labelAddr.trim()) return;
    const controller = new AbortController();
    const uris = results.filter(item => item.termType === "uri").map(item => item.uri).concat(
      results.flatMap(item => [
        ...(item.scopeValues ?? []).flatMap(scopeValue => [
          scopeValue.property,
          ...scopeValue.values.filter(term => term.type === "uri").map(term => term.value),
        ]),
        ...item.matches.map(match => match.predicate ?? ""),
      ]),
    );
    void loadSharedUriLabels({ addr: labelAddr, uris, preferredLanguage, signal: controller.signal }).catch(() => {});
    return () => controller.abort();
  }, [results, labelAddr, preferredLanguage]);
  return               <div data-results-scroll className="relative min-h-0 flex-1 overflow-y-auto p-2">
                {!facetHoverPreview && results.map((item, index) => {
                  const isExpanded = expandedUris.has(item.uri);
                  const decoration = scoreByUri?.get(item.uri);
                  const resultShortform = item.shortform ?? compactFctIri(item.uri);
                  const existingResultTitle = item.title && item.title !== item.uri && item.title !== resultShortform;
                  const displayTitle = item.termType === "uri"
                    ? (existingResultTitle ? item.title! : knownUriLabel(item.uri) ?? item.title ?? toLabel(item.uri, "Class"))
                    : item.title || item.uri;
                  const recordClasses = Array.from(new Set(
                    (item.scopeValues ?? [])
                      .filter((scopeValue) => scopeValue.property === RDF_TYPE_URI && scopeValue.direction === "forward")
                      .flatMap((scopeValue) => scopeValue.values)
                      .map((term) => term.value)
                      .filter((value) => Boolean(value) && value !== "-")
                  ));

                  return (
                    <ResultCardFixture
                      key={`${item.uri}-${index}`}
                      selected={selectedUri === item.uri}
                      onClick={selectableCard ? event => {
                        // Nested buttons own their actions; tooltip portals are not card surfaces.
                        const target = event.target as Element;
                        if (!event.currentTarget.contains(target) || target.closest?.("button, a, input, select, textarea, [role=button]")) return;
                        onSelectResult(item.uri, event.shiftKey);
                      } : undefined}
                      onMouseEnter={onHighlightResult ? () => onHighlightResult(item.uri) : undefined}
                      onMouseLeave={onHighlightResult ? () => onHighlightResult("") : undefined}
                      style={decoration?{contentVisibility:"auto",containIntrinsicSize:"auto 120px"}:undefined}
                      className={`${selectableCard ? "cursor-pointer" : ""} ${(selectableCard ? (selectedUri || highlightedUri) === item.uri : highlightedUri === item.uri) ? "ring-2 ring-ring" : ""}`}
                    >
                      {showResultBadges && item.termType === "uri" && recordClasses.length > 0 && (
                        <div
                          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-t-[5px] bg-sky-100 px-3 py-2 text-xs font-medium text-sky-950 dark:bg-sky-950/60 dark:text-sky-100"
                          aria-label="Record classes"
                        >
                          {recordClasses.map((classIri, classIndex) => (
                            <Fragment key={classIri}>
                              {classIndex > 0 && <span className="text-sky-600/70 dark:text-sky-300/70" aria-hidden="true">·</span>}
                              <button type="button" about={classIri} title={`Show all records of class ${classIri}`}
                                onClick={() => onNavigateClass(classIri)}
                                className="cursor-pointer break-words rounded px-1 hover:bg-sky-200 hover:text-sky-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring dark:hover:bg-sky-800 dark:hover:text-sky-100">{toLabel(classIri, "Class")}</button>
                            </Fragment>
                          ))}
                        </div>
                      )}
                      <div className="flex items-start gap-2 p-3">
                        <button
                          type="button"
                          aria-pressed={selectableCard ? selectedUri === item.uri : undefined}
                          onClick={(event) => onSelectResult(item.uri,event.shiftKey)}
                          className="min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <span className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm ${seenUris?.has(item.uri) ? "font-normal" : "font-medium"} cursor-pointer`}>
                            {decoration?.color && <span aria-hidden="true" className="inline-block size-2 rounded-full" style={{backgroundColor:decoration.color}} />}
                            <span about={item.termType === "uri" ? item.uri : undefined}>{displayTitle}</span>
                          </span>
                          <span className="mt-1 block break-all text-xs text-muted-foreground">
                            {decoration?.blankNode ? `_:${decoration.blankNode.label}` : item.uri}
                          </span>
                        </button>

                        {isRootView && liveQueryHasText && search.trim().length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedUris((previous) => {
                                const next = new Set(previous);

                                if (next.has(item.uri)) {
                                  next.delete(item.uri);
                                } else {
                                  next.add(item.uri);
                                }

                                return next;
                              })
                            }
                            className="shrink-0 rounded px-2 py-1 text-xs hover:bg-accent"
                            aria-expanded={isExpanded}
                          >
                            {isExpanded ? "Hide" : "Matches"} ({item.matches.length})
                          </button>
                        )}
                      </div>

                      {decoration?.score !== undefined && <div className="px-3 pb-3">
                        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>Score</span><span className="tabular-nums">{(decoration.score * 100).toFixed(1)}%</span></div>
                        <div role="meter" aria-label="Result score" aria-valuemin={0} aria-valuemax={100} aria-valuenow={decoration.score * 100} className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:`${decoration.score * 100}%`,backgroundColor:decoration.color}} /></div>
                      </div>}
                      {Boolean(decoration?.badges?.length) && <EvidenceBadges key={item.uri} badges={decoration!.badges!}/>}
                      {isRootView && liveQueryHasText && isExpanded && search.trim().length > 0 && (
                        <div className="border-t border-border px-3 py-2" aria-label="Matching Record properties">
                          <table className={DEFAULT_RECORD_TABLE}>
                            <tbody>{item.matches.map((match, matchIndex) => (
                              <tr key={`${item.uri}-match-${matchIndex}`} className={matchIndex ? "border-t border-border" : ""}
                                data-maestro-predicate={match.predicate ?? ""} data-maestro-direction="property">
                                <td className={DEFAULT_RECORD_PROPERTY_CELL}>
                                  {match.predicate ? <button type="button" about={match.predicate}
                                    data-maestro-predicate={match.predicate} data-maestro-direction="property"
                                    className={DEFAULT_RECORD_PROPERTY_BUTTON}
                                    title={`Open ${match.predicate} as a URI query`}
                                    onClick={() => onNavigateMatchProperty(match.predicate!)}>
                                    {toLabel(match.predicate, "Property")}
                                  </button> : <span className="text-muted-foreground">—</span>}
                                </td>
                                <td className={DEFAULT_RECORD_VALUE_CELL}>
                                  <Tooltip><TooltipTrigger render={<button type="button"
                                    className={DEFAULT_RECORD_VALUE_BUTTON}
                                    onClick={() => onSelectResult(item.uri, false)}
                                    title="Open this matching resource in Record">
                                    {match.excerpt ? <span className="break-all" dangerouslySetInnerHTML={{
                                      __html: recordMatchBoldMarkup(match.excerpt),
                                    }}/> : "(No excerpt available)"}
                                  </button>} /><TooltipContent>Open this resource in the Record viewer. This match excerpt is not an RDF term.</TooltipContent></Tooltip>
                                </td>
                              </tr>
                            ))}</tbody>
                          </table>
                        </div>
                      )}

                      {(showResultBadges && (item.scopeValues?.some((scopeValue) => !(scopeValue.property === RDF_TYPE_URI && scopeValue.direction === "forward") && scopeValue.values.some((term) => term.value && term.value !== "-")) ?? false)) && (
                        <div className="flex flex-wrap items-center gap-1.5 border-t border-border px-3 py-2" aria-label="Selected property values">
                          {item.scopeValues!.filter((scopeValue) => !(scopeValue.property === RDF_TYPE_URI && scopeValue.direction === "forward")).map((scopeValue) => scopeValue.values.filter((term) => term.value && term.value !== "-").map((term, termIndex) => {
                                return renderBadge(scopeValue, term, termIndex);
                              }))}
                        </div>
                      )}
                    </ResultCardFixture>
                  );
                })}

                {results.length === 0 && (
                  <p className="p-3 text-sm text-muted-foreground">
                    {searchError
                      ? "Search could not be completed."
                      : !endpointReady
                        ? "The selected graph server is not configured for this query. Review the graph-server selector."
                      : isLoading
                        ? <ElapsedStatus label="Locating" category="results" operationClock={operationClock} />
                        : emptyMessage ?? (!search.trim()
                          ? "No resources returned for the initial empty-text query."
                          : "No matching results.")}
                  </p>
                )}
                {/* Decorative missing-data placeholders share the REAL Results
                    pane with its established ElapsedStatus timer. They cannot
                    replace controls, swallow errors or launch requests. */}
                {!results.length && !searchError && endpointReady && isLoading && !facetHoverPreview && (
                  <div aria-hidden="true" className="contents">
                    {[0, 1, 2].map(index => <ResultCardFixture key={index}>
                      <div className="flex items-start gap-2 p-3">
                        <div className="min-w-0 flex-1">
                          <Skeleton className="h-5 w-2/5" />
                          <Skeleton className="mt-1 h-3 w-3/5" />
                        </div>
                        {isRootView && liveQueryHasText && search.trim().length > 0 && <Skeleton className="h-7 w-20 shrink-0" />}
                      </div>
                    </ResultCardFixture>)}
                  </div>
                )}
                {facetHoverPreview && tutorialMode && (
                  <div className="absolute inset-0 z-20 flex flex-col gap-3 bg-background/95 p-6" aria-live="polite" aria-label={facetHoverPreview.kind === "record" ? `Preview record ${facetHoverPreview.label}` : `Preview ${facetHoverPreview.label} ${facetHoverPreview.direction === "reverse" ? "role" : "property"} list`}>
                    <p className="text-base">{facetHoverPreview.kind === "record" ? <>Only the <span className="font-semibold text-purple-700 dark:text-purple-300">{facetHoverPreview.label}</span> item will load here</> : <>The <span className="font-semibold text-purple-700 dark:text-purple-300">{facetHoverPreview.label}</span> list will load here</>}</p>
                    <p className="flex items-center gap-2 text-sm text-muted-foreground"><CornerDownLeft className="size-4 shrink-0" aria-hidden="true" />{facetHoverPreview.kind === "record" ? "The filters for this record will appear on the left" : "The filters for this list will appear on the left"}</p>
                  </div>
                )}
              </div>;
}

