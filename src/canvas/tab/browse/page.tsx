"use client";
import { ErrorDetails } from "@/components/ui/error-details";
import { ElapsedStatus } from "@/components/ui/elapsed-status";
import { createBreadcrumbRenderers } from "@/canvas/top/breadcrumb-renderers";

import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { groupValueKey, groupValueBinding } from "@/canvas/utils/fct-response";

import { findQueryNode, RDF_TYPE_URI } from "@/canvas/utils/query-controller";

import { MaestroChatPane } from "@/canvas/center/chat";

import { BrowseResults } from "@/canvas/tab/browse/results-view";
import { FctSortControl, FctSortToggleGroup } from "@/components/ui/fct-sort-control";
import { createBrowseSortToggleDefinitions } from "@/lib/sparql-builder";
import { getCachedGraphServerCompilerProfile } from "@/lib/graph-server-compiler-profile-cache";

import { Fragment } from "react";
import { PresentationQueryLease } from "@/canvas/workspace-pane-shells";

import { toLabel } from "@/lib/uri-labels";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { shortenCount } from "@/lib/utils";


import type { WorkspaceController } from "@/canvas/utils/workspace-controller";

/** BrowseResultsCanvas: Browse-only content, using the shared query and result state. */
export function BrowseResultsCanvas({ workspace }: { workspace: WorkspaceController }) {
 const { activeQueryIdentityRef, centralTab, endpointReadyForQuery, expandedUris, facetHoverPreview, initialBrowseTriggered, isRootView, isSearching, liveQueryHasText, navigateResultBadge, results, resultsLoadedQueryIdentityRef, resultsBatchRequestPending, resultsPageComplete, resultsUiPage, resultsPageSize, search, searchError, selectedUri, setExpandedUris, setSelectedUri, showResultBadges, tutorialMode, urlStateInitialized, visibleResultsPage, workspaceTab } = workspace;
 const { recordStatus } = workspace;
 const stateFilteredResults = visibleResultsPage; // Server applies state filters before LIMIT/OFFSET.
 const { renderScopeValueBadge } = createBreadcrumbRenderers(workspace);
 const rootId = workspace.queryTree.attributes.id ?? "s1";
 const rootLabelProperties = workspace.queryTree.children.filter(node =>
   node.name === "property" && /^(true|1|yes)$/i.test(node.attributes.isLabel ?? "") &&
   /^[a-z][a-z0-9]*$/.test(node.id) && Boolean(node.attributes.iri));
 const labelSortExpression = rootLabelProperties.length
   ? `ROOT_LABEL(?${rootId},${rootLabelProperties.map(node => `?${node.id}`).join(",")})`
   : "";
 const resultView = findQueryNode(workspace.queryTree.children, "query-view");
 const labelSortDirection = resultView?.attributes["sort-desc"] === labelSortExpression
   ? true : resultView?.attributes["sort-asc"] === labelSortExpression ? false : null;
 const showBrowseTextSort = isRootView && resultView?.attributes.type === "list" && Boolean(labelSortExpression);
 const queryAddress=workspace.queryTree.attributes.addr??"";
 const addressSeparator=queryAddress.indexOf("@");
 const graphServerEndpoint=addressSeparator>=0?queryAddress.slice(addressSeparator+1):queryAddress;
 const compilerProfile=getCachedGraphServerCompilerProfile(graphServerEndpoint);
 const profileSortToggles=createBrowseSortToggleDefinitions(compilerProfile,rootId,
   (sparql,direction)=>workspace.setBrowseSort(sparql,direction==="DESC"));
 const activeProfileSortDirection=resultView?.attributes["sort-desc"]?.includes("<LONG::IRI_RANK>")?"DESC":
   resultView?.attributes["sort-asc"]?.includes("<LONG::IRI_RANK>")?"ASC":undefined;
 const activeProfileSort=resultView?.attributes["sort-desc"]??resultView?.attributes["sort-asc"];
 return <>
{workspaceTab === "browse" && centralTab === "results" && (
                <PresentationQueryLease coordinator={workspace.foregroundCoordinator} ownerKey={workspace.foregroundOwner.key} scope="results">
                <div
                  id="central-panel-results"
                  role="tabpanel"
                  aria-labelledby="central-tab-results"
                  className="flex min-h-0 flex-1 flex-col overflow-hidden"
                >
              {isRootView && resultView?.attributes.type === "list" && profileSortToggles.length>0 && (
                <div className="flex shrink-0 items-center justify-end gap-1 px-2 py-1" data-maestro-browse-sort="profile">
                  <FctSortToggleGroup definitions={profileSortToggles} activeSort={activeProfileSort} activeDirection={activeProfileSortDirection}/>
                </div>
              )}
              {showBrowseTextSort && (
                <div className="flex shrink-0 items-center justify-end gap-1 px-2 py-1" data-maestro-browse-sort="text">
                  <span className="text-xs text-muted-foreground">Sort by label</span>
                  <FctSortControl kind="text" desc={labelSortDirection === true}
                    onChange={(desc) => workspace.setBrowseSort(labelSortExpression, desc)} />
                </div>
              )}
              <BrowseResults results={stateFilteredResults} seenUris={recordStatus.enabled ? new Set(Object.entries(recordStatus.statuses).filter(([, statuses]) => statuses.includes("Seen")).map(([uri]) => uri)) : undefined} selectedUri={selectedUri} expandedUris={expandedUris} setExpandedUris={setExpandedUris} showResultBadges={showResultBadges} isRootView={isRootView} liveQueryHasText={liveQueryHasText} search={search} searchError={searchError} endpointReady={endpointReadyForQuery} operationClock={workspace.resultsOperationClock ?? undefined} isLoading={isSearching || resultsBatchRequestPending.current || (!resultsPageComplete && resultsUiPage * resultsPageSize >= results.length) || !urlStateInitialized || !endpointReadyForQuery || !initialBrowseTriggered || resultsLoadedQueryIdentityRef.current !== activeQueryIdentityRef.current} facetHoverPreview={facetHoverPreview} tutorialMode={tutorialMode} onSelectResult={workspace.selectBrowseResult} onNavigateClass={(iri) => navigateResultBadge(RDF_TYPE_URI, { value: iri, type: "uri" }, "forward", true)} onNavigateMatchProperty={workspace.openRecordPropertyUri} renderBadge={(scope, term, index) => renderScopeValueBadge(scope, term, index)} />
                </div>
                </PresentationQueryLease>
              )}
</>;
}

/** BrowseChatCanvas: Browse-only content, using the shared query and result state. */
export function BrowseChatCanvas({ workspace }: { workspace: WorkspaceController }) {
 const { assistantPendingPrompt, assistantPromptDraft, authSession, centralTab, setAssistantPendingPrompt, setAssistantPromptDraft, setCentralTab, workspaceTab } = workspace;
 return <>
{workspaceTab === "browse" && centralTab === "chat" && (
                <MaestroChatPane
                  authSession={authSession}
                  assistantPromptDraft={assistantPromptDraft}
                  assistantPendingPrompt={assistantPendingPrompt}
                  onShowResults={() => { setAssistantPromptDraft(""); setCentralTab("results"); }}
                  onPendingPromptConsumed={(id) => setAssistantPendingPrompt((current) => current?.id === id ? null : current)}
                />
              )}
</>;
}

/** BrowseGroupsCanvas: Browse-only content, using the shared query and result state. */
export function BrowseGroupsCanvas({ workspace }: { workspace: WorkspaceController }) {
 const { activeLeafId, centralTab, groupByOptions, groupCardRefs, groupMembers, groupValues, groupValuesError, groupValuesLoading, isLoadingClasses, isGroupByCategory, queryTree, results, selectedGroupByOption, selectedUri, setPropertyValue, setRoleValue, setSelectedUri, visibleGroupValues, workspaceTab } = workspace;
 return <>
{workspaceTab === "browse" && centralTab === "groups" && selectedGroupByOption && (
                <PresentationQueryLease coordinator={workspace.foregroundCoordinator} ownerKey={workspace.foregroundOwner.key} scope="groups">
                <div id="central-panel-groups" role="tabpanel" aria-labelledby="central-tab-groups" className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {groupByOptions.length > 0 ? (
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                      {groupValuesLoading ? <p className="m-3 shrink-0 rounded-md border border-dashed p-4 text-sm text-muted-foreground"><ElapsedStatus label="Loading group values" category="groups" operationClock={workspace.groupValuesOperationClock ?? undefined} /></p> : null}
                      {groupValuesError ? <ErrorDetails prefix="Grouped results" error={groupValuesError} /> : null}
                      {!groupValuesLoading && !groupValuesError && groupValues.length === 0 && !(isGroupByCategory && isLoadingClasses) ? <p className="m-3 shrink-0 rounded-md border border-dashed p-4 text-sm text-muted-foreground">No values found for this relationship in the current scope.</p> : null}
                      <div className="min-w-0 flex-1 overflow-y-auto p-3">
                        <div className="flex flex-col gap-3">
                        {visibleGroupValues.map((groupValue) => {
                          const groupValueLabel = groupValue.termType === "uri" ? toLabel(groupValue.uri, "OBJECT") : groupValue.title || groupValue.uri;
                          const memberKey = `${selectedGroupByOption!.key}::${groupValueKey(groupValue)}`;
                          // A missing member state is not evidence of an active request.
                          // In particular, an aborted request must not leave this card spinning forever.
                          const members = groupMembers[memberKey] ?? { results: [], loading: true, error: "", queryXml: undefined, sparql: undefined, executionAddr: undefined };
                          const selectedRelationshipNode = findQueryNode(queryTree.children, selectedGroupByOption!.nodeId);
                          const expectedBinding = groupValueBinding(groupValue);
                          const bound = (selectedRelationshipNode?.children ?? []).some((child) => child.name === "value" && child.text === expectedBinding.text && (child.attributes.datatype ?? "uri") === expectedBinding.datatype && (child.attributes["xml:lang"] ?? "") === (expectedBinding.lang ?? ""));
                          return <article key={memberKey} ref={(element) => { if (element) groupCardRefs.current.set(memberKey, element); else groupCardRefs.current.delete(memberKey); }} data-group-card="true" className="flex min-w-0 flex-col rounded-md border border-border">
                            <header className="group/header flex items-start gap-2 border-b border-border bg-muted px-3 py-2">
                              <input type="checkbox" checked={bound} onChange={(event) => {
                                if (selectedGroupByOption!.direction === "forward") setPropertyValue(activeLeafId, selectedGroupByOption!.uri, { text: expectedBinding.text, datatype: expectedBinding.datatype, ...(expectedBinding.lang ? { lang: expectedBinding.lang } : {}) }, event.currentTarget.checked);
                                else setRoleValue(selectedGroupByOption!.uri, { text: expectedBinding.text, datatype: expectedBinding.datatype, ...(expectedBinding.lang ? { lang: expectedBinding.lang } : {}) }, event.currentTarget.checked);
                              }} aria-label={`Filter ${selectedGroupByOption!.label} by ${groupValueLabel}`} className="mt-0.5 size-4 shrink-0 accent-current" />
                              <div className="min-w-0 flex-1">
                                <Tooltip><TooltipTrigger render={<button type="button" onClick={() => setSelectedUri(groupValue.uri)} className="block max-w-full cursor-pointer break-words text-left text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{groupValueLabel}</button>} /><TooltipContent>{"Load this group value in the Record viewer"}</TooltipContent></Tooltip>
                                <p className="mt-0.5 break-all text-xs text-muted-foreground">{groupValue.uri}</p>
                              </div>
                              <span className="shrink-0 text-xs text-muted-foreground">{shortenCount(Number(groupValue.columns?.[1]?.value ?? 0))} in group</span>
                              <QueryInspectorButton query={members.queryXml || "<!-- Group member query has not been submitted. -->"} filename={`group-${groupValueLabel.replace(/[^a-z0-9_-]+/gi, "-")}.xml`} codeOwner={`Group members: ${groupValueLabel}`} codeDescription="FCT and SPARQL used to list resources that belong to this group value." primaryTabLabel="XML" extraQueries={[{id:"group-members-sparql",label:"SPARQL",query:members.sparql || "# Compiled Group member SPARQL is unavailable.",filename:"group-members.sparql",language:"sparql",addr:members.executionAddr,executable:Boolean(members.sparql)}]} />
                            </header>
                            <div className="flex flex-col gap-1 p-2">
                              {members.error ? <ErrorDetails prefix="Group members" error={members.error} /> : members.loading ? <p className="px-2 py-2 text-xs text-muted-foreground"><ElapsedStatus label="Loading matching Results items" category="groups" operationClock={members.operationClock} /></p> : members.results.length > 0 ? members.results.map((item) => <button key={item.uri} type="button" onClick={() => setSelectedUri(item.uri)} className={`flex min-w-0 flex-col rounded-md px-2 py-2 text-left hover:bg-accent/50 ${selectedUri === item.uri ? "bg-accent/40" : ""}`}><span className="break-words text-sm font-medium cursor-pointer">{item.termType === "uri" ? toLabel(item.uri, "Class") : item.title || item.uri}</span><span className="mt-0.5 break-all text-xs text-muted-foreground">{item.uri}</span></button>) : <p className="px-2 py-2 text-xs text-muted-foreground">No Results items match this value.</p>}
                            </div>
                          </article>;
                        })}
                        </div>
                      </div>
                    </div>
                  ) : <p className="m-3 rounded-md border border-dashed p-4 text-sm text-muted-foreground">Select a property or role in Focus, then choose it from Group by.</p>}
                </div>
                </PresentationQueryLease>
              )}
</>;
}

/** BrowseQueryTreeCanvas: Browse-only content, using the shared query and result state. */
export function BrowseQueryTreeCanvas({ workspace, presentation }: { workspace: WorkspaceController; presentation?: {open: boolean; heightPercent: number; description?: string} }) {
 const { queryTree, renderQueryNode, search, searchNode, uriNode, workspaceTab } = workspace;
 const queryTreeOpen = presentation?.open ?? workspace.queryTreeOpen;
 const queryTreeHeightPercent = presentation?.heightPercent ?? workspace.queryTreeHeightPercent;
 return <>
{(workspaceTab === "browse" || presentation !== undefined) && <div
                id="central-panel-query-tree"
                role="region"
                aria-label="Query Tree"
                aria-hidden={!queryTreeOpen}
                style={{ height: queryTreeOpen ? `${queryTreeHeightPercent}%` : "0%" }}
                className={`shrink-0 overflow-hidden bg-background ${queryTreeOpen ? "visible border-t" : "invisible"}`}
              >
                <div className="h-full overflow-auto p-3">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    {workspace.pickingReferenceTarget ? <>
                      <p className="text-xs font-medium">Select a root, property, or role node for the value reference. Press Escape to cancel.</p>
                      <button type="button" data-maestro-reference-cancel onClick={workspace.cancelReferenceTargetPick}
                        className="rounded border px-2 py-1 text-xs" aria-label="Cancel reference target selection">Cancel</button>
                    </> : <p className="text-xs text-muted-foreground">
                      {presentation?.description ?? "Live query structure. Hold Shift over a successor to preview its green path; Shift+click to toggle a transported facet."}
                    </p>}
                  </div>
                  {workspace.pickingReferenceTarget && workspace.valueReferenceError ? <p role="alert" className="mb-2 text-xs text-destructive">{workspace.valueReferenceError}</p> : null}
                  <ul className="space-y-1" aria-label="Root FCT query" onClickCapture={workspace.captureReferenceTargetClick}>
                    {workspace.pickingReferenceTarget && <li data-maestro-query-node={queryTree.attributes.id ?? "a"} className="px-2 py-1">
                      <button type="button" className="rounded px-1 text-sm hover:bg-accent">Root (whole query)</button>
                    </li>}
                    {!search.trim() && !searchNode && !uriNode?.text?.trim() && renderQueryNode({
                      id: queryTree.attributes.id ?? "a",
                      name: "query",
                      attributes: queryTree.attributes,
                      children: [],
                    })}
                    {/* <text> and <value> always lead the tree; the sort is stable, so the rest keep query order. */}
                    {queryTree.children
                      .filter((node) => node.name !== "class" && node.name !== "axis")
                      .sort((left, right) => Number(right.name === "text" || right.name === "value") - Number(left.name === "text" || left.name === "value"))
                      .map((node) => <Fragment key={node.id}>{renderQueryNode(node)}</Fragment>)}
                  </ul>
                  {workspace.renderValueReferenceDialog()}
                </div>
              </div>}
</>;
}
