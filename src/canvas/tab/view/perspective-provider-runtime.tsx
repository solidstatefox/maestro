"use client";
import { useMemo } from "react";
import { facetValueKey, fctTermKey } from "@/canvas/utils/fct-response";
import type { WorkspaceController } from "@/canvas/utils/workspace-controller";
import { MaestroProviderHost } from "@/components/ui/maestro-provider-host";
import type { ProviderFurnitureChannel, ProviderWorkspaceMemo } from "@/lib/provider-workspace-furniture";
import type { FctQueryTree } from "@/lib/fct-query-api";
import type { DiscoveredViewProvider } from "@/lib/personal-sparql-reads";

/** Domain-neutral renderer: the selected mui:Provider owns its UI and behavior
 * in the RDF-hosted XSLT. This React boundary only supplies source XML and the
 * generic host; domain-specific behavior belongs entirely to the provider. */
export function PerspectiveProviderRuntime({ provider, queryXml, pageRows, pageKey, visibleFacetTerms, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource, foregroundCoordinator, foregroundGeneration, foregroundReady, onOpenShareUrl }: {
  provider: DiscoveredViewProvider;
  foregroundCoordinator: WorkspaceController["foregroundCoordinator"];
  foregroundGeneration: number;
  foregroundReady: boolean;
  onOpenShareUrl?: (url:string)=>boolean;
  queryXml: string;
  pageRows: readonly {uri:string;title:string}[];
  pageKey: string;
  queryTree: FctQueryTree;
  addr: string;
  visibleFacetTerms: Record<string, string[]>;
  furniture?: ProviderFurnitureChannel;
  workspaceMemo?: ProviderWorkspaceMemo;
  highlightQueryNode?: (id:string)=>void;
  bindQueryNodeResource?: (id:string,featureId:string,uri:string)=>void;
  navigateQueryNode?: (nodeId: string) => void;
}) {
  const metadata = useMemo(() => ({ providerUri: provider.uri, shapeUri: provider.shapeUri ?? "",
    queryStylesheet: provider.queryStylesheet ?? "", resultStylesheet: provider.resultStylesheet ?? "",
    paletteStylesheet: provider.paletteStylesheet ?? "", facetStylesheet: provider.stylesheet,
  }), [provider.uri, provider.shapeUri, provider.queryStylesheet, provider.resultStylesheet, provider.paletteStylesheet, provider.stylesheet]);
  const pageJson=JSON.stringify(pageRows);
  const pageMetadata=useMemo(()=>({...metadata, pageRows:pageJson,pageKey}),[metadata,pageJson,pageKey]);
  const facetValuesKey = JSON.stringify(Object.entries(visibleFacetTerms).sort(([a],[b]) => a.localeCompare(b)).map(([key, values]) => [key, [...new Set(values)].sort()]));
  const stableFacetTerms = useMemo(() => Object.fromEntries(JSON.parse(facetValuesKey)) as Record<string, string[]>, [facetValuesKey]);
  return <MaestroProviderHost
    foregroundCoordinator={foregroundCoordinator}
    foregroundGeneration={foregroundGeneration}
    foregroundReady={foregroundReady}
    providerUri={provider.uri}
    componentUrn="urn:maestro:component:view:provider"
    stylesheet={provider.stylesheet}
    queryXml={queryXml}
    approved={true}
    metadata={pageMetadata}
    facetValues={stableFacetTerms}
    furniture={furniture}
    workspaceMemo={workspaceMemo}
    highlightQueryNode={highlightQueryNode}
    bindQueryNodeResource={bindQueryNodeResource}
    navigateQueryNode={navigateQueryNode}
    onOpenShareUrl={onOpenShareUrl}
  />;
}

/** Same facet context for both ordinary and multi-pane approved Perspectives. */
export function usePerspectiveFacetTerms(workspace: WorkspaceController) {
 return useMemo(() => ({
   ...Object.fromEntries(workspace.personalWidgets.map(widget => [
     widget.anchor ? `alias:${widget.anchor.id}` : `forward|${widget.uri}`, widget.values.map(facetValueKey),
   ])),
   "class|http://www.w3.org/1999/02/22-rdf-syntax-ns#type": workspace.classFacets.map(facet => fctTermKey(facet.uri, "uri")),
 }), [workspace.personalWidgets, workspace.classFacets]);
}
