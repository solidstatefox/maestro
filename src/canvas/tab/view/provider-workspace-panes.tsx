"use client";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { QueryInspectorButton } from "@/canvas/utils/query-inspector";
import { ButtonGroup } from "@/components/ui/button-group";
import { ListTree } from "lucide-react";
import { BrowseResults } from "@/canvas/tab/browse/results-view";
import { BrowseQueryTreeCanvas } from "@/canvas/tab/browse/page";
import { CenterPaneBody, CenterPaneFrame, RightPaneBody, RightPaneFrame } from "@/canvas/workspace-pane-shells";
import { QueryContextValidationNotice } from "@/canvas/center/pane";
import { ResultsPageNavigation } from "@/canvas/center/results-page-navigation";
import { QueryTreeResizeHandle } from "@/canvas/center/query-tree-resize-handle";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { ErrorDetails } from "@/components/ui/error-details";
import { formatPagePosition } from "@/canvas/utils/pagination";
import { findQueryNode } from "@/canvas/utils/query-controller";
import { PerspectiveProviderRuntime, usePerspectiveFacetTerms } from "./perspective-provider-runtime";
import type { ProviderFurnitureChannel, ProviderWorkspaceMemo } from "@/lib/provider-workspace-furniture";
import type { WorkspaceController } from "@/canvas/utils/workspace-controller";
import type { FctResult } from "@/canvas/utils/fct-response";

/** Provider-owned rows use the actual Browse card renderer and Query Tree.
 * Selection, pagination and tree presentation are scoped to this mount. */
export function ProviderResultsPane({workspace, channel}: {workspace: WorkspaceController; channel: ProviderFurnitureChannel}) {
  const page = useSyncExternalStore(channel.subscribe, channel.getSnapshot, channel.getSnapshot);
  const [expandedUris,setExpandedUris] = useState<Set<string>>(() => new Set());
  const [treeOpen,setTreeOpen] = useState(true);
  const [treeHeight,setTreeHeight] = useState(workspace.queryTreeHeightPercent);
  const paneRef = useRef<HTMLElement | null>(null);
  const rows = useMemo<FctResult[]>(() => page.rows.map(row => ({uri:row.uri,title:row.title,termType:row.blankNode?"bnode":"uri",matches:[]})), [page.rows]);
  const scores = useMemo(() => new Map(page.rows.map(row => [row.uri,row])), [page.rows]);
  const totalPages = Math.max(1, Math.ceil(page.total/page.pageSize));
  return <CenterPaneFrame><CenterPaneBody paneRef={paneRef}>
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-sm">
      <span className="font-medium">Results {page.phase === "ready" && <span className="text-xs font-normal text-muted-foreground">({page.total})</span>}</span>
      <div className="flex items-center gap-2">
        <label htmlFor="provider-results-page-size" className="text-xs text-muted-foreground">in pages of</label>
        <Select value={String(page.pageSize)} onValueChange={value => { const size = Number(value); if (workspace.resultsPageSizeOptions.includes(size)) channel.setPageSize(size); }}>
          <SelectTrigger id="provider-results-page-size" aria-label="Results page size" className="h-9 w-auto shrink-0 text-sm"><SelectValue /></SelectTrigger>
          <SelectContent>{workspace.resultsPageSizeOptions.map(size => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}</SelectContent>
        </Select>
        <ButtonGroup
          aria-label="Results, badges, and query inspector"
          className="inline-flex min-w-0 shrink-0 items-center overflow-hidden rounded-md border border-input bg-background [&>*+*]:border-l [&>*+*]:border-input [&>button]:rounded-none [&>button]:border-0 [&>button]:shadow-none"
        >
          <Tooltip>
            <TooltipTrigger render={
              <Toggle pressed={treeOpen} onPressedChange={setTreeOpen}
                className="size-9 shrink-0 border-0 p-0 text-sm data-[state=on]:bg-black data-[state=on]:text-white dark:data-[state=on]:bg-black dark:data-[state=on]:text-white"
                aria-label={treeOpen ? "Hide Query Tree" : "Show Query Tree"}
                aria-controls="central-panel-query-tree" aria-expanded={treeOpen}>
                <ListTree aria-hidden="true" className="size-4" />
              </Toggle>
            } />
            <TooltipContent>{treeOpen ? "Hide Query Tree" : "Show Query Tree"}</TooltipContent>
          </Tooltip>
          {page.populationQuery&&<QueryInspectorButton toolbarButton buttonGroupTrigger label="Inspect unranked population" query={page.populationQuery.bnodeXml??page.populationQuery.xml} filename={page.populationQuery.bnodeXml?"bnode.xml":"candidate.xml"} codeOwner="Unranked provider population" codeDescription="Candidate FCT and SPARQL used to construct the provider population before ranking or analysis." primaryTabLabel={page.populationQuery.bnodeXml?"Bnode XML":"Candidate XML"} addr={page.populationQuery.addr} extraQueries={[...(page.populationQuery.bnodeXml?[{id:"bnode-sparql",label:"Bnode SPARQL",query:"# The prototype bnode is constructed locally from the live FCT XML. No SPARQL is compiled or executed for it.",filename:"bnode.sparql",language:"sparql" as const,executable:false},{id:"candidate-xml",label:"Candidate XML",query:page.populationQuery.xml||`<!-- Candidate XML unavailable: ${page.error||"not derived yet"} -->`,filename:"candidate.xml",language:"xml" as const,addr:page.populationQuery.addr,executable:false}]:[]),{id:"population-evidence",label:"Candidate SPARQL",query:page.populationQuery.sparql||`# Candidate SPARQL unavailable: ${page.error||"not compiled yet"}`,filename:"unranked-population.sparql",language:"sparql",addr:page.populationQuery.addr,executable:Boolean(page.populationQuery.sparql)}]}/>}
        </ButtonGroup>
      </div>
    </div>
    {page.phase === "ready" && totalPages > 1 && <ResultsPageNavigation position={formatPagePosition(page.page,totalPages)}
      previousDisabled={page.page === 0} nextDisabled={page.page+1 >= totalPages} onPrevious={() => channel.setPage(page.page-1)} onNext={() => channel.setPage(page.page+1)}/>}
    <QueryContextValidationNotice workspace={workspace} />
    {page.phase === "failed" && <ErrorDetails prefix="Provider Results" error={page.error}/>}
    <BrowseResults results={rows} selectableCard scoreByUri={scores} highlightedUri={page.highlightedUri} onHighlightResult={uri=>channel.highlight(uri)} selectedUri={page.selectedUri}
      expandedUris={expandedUris} setExpandedUris={setExpandedUris} showResultBadges={false} isRootView={false} liveQueryHasText={false} search="" searchError={page.error}
      isLoading={page.phase === "waiting"} endpointReady={true} facetHoverPreview={null} tutorialMode={false} emptyMessage="No provider results."
      onSelectResult={uri=>channel.select(channel.getSnapshot().selectedUri===uri?"":uri)} onNavigateClass={()=>{}} onNavigateMatchProperty={()=>{}} renderBadge={()=>null}/>
    {treeOpen && <QueryTreeResizeHandle centralPaneRef={paneRef} queryTreeHeightPercent={treeHeight} setQueryTreeHeightPercent={setTreeHeight}/>}
    <BrowseQueryTreeCanvas workspace={workspace} presentation={{open:treeOpen,heightPercent:treeHeight,description:workspace.selectedView?.editorTab === "axis" ? "This Query Tree defines the prototype blank node (bnode) against which candidate resources are compared and ranked by resemblance." : undefined}}/>
  </CenterPaneBody></CenterPaneFrame>;
}

const EMPTY_PAGE: readonly {uri:string;title:string}[] = [];
/** The right slot is the existing approved provider host, not a new renderer.
 * A provider subscribes to its own Results page rather than remounting XSLT. */
export function ProviderPresentationPane({workspace, channel, workspaceMemo}: {workspace: WorkspaceController; channel: ProviderFurnitureChannel; workspaceMemo?: ProviderWorkspaceMemo}) {
  const facets = usePerspectiveFacetTerms(workspace);
  const workspaceRef = useRef(workspace);
  useLayoutEffect(() => { workspaceRef.current = workspace; }, [workspace]);
  const navigate = useCallback((id: string) => {
    const current = workspaceRef.current;
    if (!current.foregroundCoordinator.isFurnitureAuthorized(current.foregroundGeneration)) throw new DOMException("Inactive provider workspace", "AbortError");
    if (id === "query-root" || id === current.queryTree.attributes.id) { current.handleRootBreadcrumbClick(); return; }
    const node = findQueryNode(current.queryTree.children,id);
    if (!node || (node.name !== "property" && node.name !== "property-of")) throw new Error("Query Tree navigation requires a current relationship node.");
    current.navigateToPropertyPath(node.id);
  }, []);
  const highlight = useCallback((id:string)=>workspaceRef.current.highlightProviderQueryNode(id),[]);
  const bind = useCallback((id:string,featureId:string,uri:string)=>workspaceRef.current.bindProviderQueryResource(id,featureId,uri),[]);
  const provider = workspace.authorizedView;
  return <RightPaneFrame><RightPaneBody>
    {provider && <PerspectiveProviderRuntime foregroundCoordinator={workspace.foregroundCoordinator} foregroundGeneration={workspace.foregroundGeneration} foregroundReady={workspace.foregroundCapabilities.perspective} provider={provider} queryXml={workspace.queryXml} queryTree={workspace.queryTree}
      addr={workspace.queryTree.attributes.addr ?? ""} pageRows={EMPTY_PAGE} pageKey="provider-owned-results" visibleFacetTerms={facets} furniture={channel} navigateQueryNode={navigate} workspaceMemo={workspaceMemo} highlightQueryNode={highlight} bindQueryNodeResource={workspace.foregroundCapabilities.axis?bind:undefined}/>}
  </RightPaneBody></RightPaneFrame>;
}
