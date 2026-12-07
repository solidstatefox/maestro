"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { installMaestroProviderBridge, mountMaestroProviderHtml, registerMaestroProviderMount, unregisterMaestroProviderMount, registerProviderFurniture, updateProviderFacetValues, registerProviderShareNavigation } from "@/lib/maestro-provider-dom";
import type { ProviderFurnitureChannel, ProviderWorkspaceMemo } from "@/lib/provider-workspace-furniture";
import { transformProviderXslt } from "@/lib/maestro-provider-xslt";
import type { MaestroQueryViewCoordinator } from "@/lib/app-lifecycle/query-view-ownership";

/** React proposes a mount; the foreground XState invocation owns its entire
 * lifetime, including XSLT, scripts, subscriptions and local worker processing. */
export function MaestroProviderHost({ providerUri, componentUrn, stylesheet, queryXml, resultXml,
  describeXml, approved, metadata, facetValues, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource,
  foregroundCoordinator, foregroundGeneration, foregroundReady, onOpenShareUrl }: {
  providerUri: string;
  componentUrn: string;
  stylesheet: string;
  queryXml: string;
  resultXml?: string;
  describeXml?: string;
  approved: boolean;
  metadata?: Record<string, string>;
  facetValues?: Record<string, string[]>;
  furniture?: ProviderFurnitureChannel;
  workspaceMemo?: ProviderWorkspaceMemo;
  highlightQueryNode?: (id:string)=>void;
  bindQueryNodeResource?: (id:string,featureId:string,uri:string)=>void;
  navigateQueryNode?: (nodeId: string) => void;
  foregroundCoordinator: MaestroQueryViewCoordinator;
  foregroundGeneration: number;
  foregroundReady: boolean;
  onOpenShareUrl?: (url:string)=>boolean;
}) {
  const [incomplete,setIncomplete]=useState(false);
  const [incompleteMessage,setIncompleteMessage]=useState("");
  const [retryRevision,setRetryRevision]=useState(0);
  const facetSnapshot=useRef(facetValues);
  const shareNavigation=useRef(onOpenShareUrl);
  useLayoutEffect(()=>{shareNavigation.current=onOpenShareUrl;},[onOpenShareUrl]);
  useLayoutEffect(()=>{
    const receive=(event:Event)=>{
      const detail=(event as CustomEvent<{componentUrn?:string;incomplete?:boolean;message?:string}>).detail;
      if(detail?.componentUrn!==componentUrn)return;
      setIncomplete(detail.incomplete===true);
      setIncompleteMessage(detail.message??"");
    };
    window.addEventListener("maestro:provider-incomplete",receive);
    return()=>window.removeEventListener("maestro:provider-incomplete",receive);
  },[componentUrn]);
  const mountedLease=useRef<AbortSignal | null>(null);
  useLayoutEffect(() => {
    facetSnapshot.current=facetValues;
    const lease=mountedLease.current;
    if(lease && !lease.aborted && window.MaestroProvider?.getMountSignal(componentUrn)===lease) updateProviderFacetValues(lease,facetValues);
  },[componentUrn,facetValues]);
  useLayoutEffect(() => {
    const target = document.getElementById(componentUrn);
    if (!target) return;
    if (!approved || !foregroundReady || !foregroundCoordinator) return;
    // This controller is only the caller's withdrawal signal. It does not
    // authorize work or become the bridge mount signal.
    const intent = new AbortController();
    setIncomplete(false);setIncompleteMessage("");
    const scope = {tab:"view",ribbon:`perspectives:${providerUri}`} as const;
    void foregroundCoordinator.execute(scope, async signal => {
      signal.throwIfAborted();
      installMaestroProviderBridge();
      const current = () => !signal.aborted && window.MaestroProvider?.getMountSignal(componentUrn) === signal;
      // Keep the invoked operation alive after the transform. The provider's
      // scripts and subscriptions can continue to use the exact actor lease.
      let finish!: () => void;
      const lifetime = new Promise<void>(resolve => { finish = resolve; });
      const cleanup = () => {
        try {
          const wasCurrent = window.MaestroProvider?.getMountSignal(componentUrn) === signal;
          if(mountedLease.current===signal)mountedLease.current=null;
          unregisterMaestroProviderMount(componentUrn, signal);
          if (wasCurrent) window.MaestroProvider?.clearFacetDecorations(providerUri);
        } finally { finish(); }
      };
      signal.addEventListener("abort", cleanup, {once:true});
      try {
        registerMaestroProviderMount(componentUrn, signal, scope);
        if(shareNavigation.current)registerProviderShareNavigation(signal,{queryXml,openShareUrl:url=>shareNavigation.current?.(url)??false});
        mountedLease.current=signal;
        updateProviderFacetValues(signal,facetSnapshot.current);
        if (furniture) { target.replaceChildren(); target.removeAttribute("role"); registerProviderFurniture(signal, furniture, navigateQueryNode, {queryXml, hostUrn:componentUrn, memo:workspaceMemo, highlightNode:highlightQueryNode, bindResource:bindQueryNodeResource}); }
        const markup = await transformProviderXslt(stylesheet, {queryXml, describeXml, resultXml, componentUrn, metadata, facetValues:facetSnapshot.current}, signal);
        if (current()) mountMaestroProviderHtml(componentUrn, markup);
      } catch (error) {
        if (current()) {
          target.textContent = error instanceof Error ? error.message : "Provider rendering failed.";
          target.setAttribute("role", "alert");
          furniture?.fail(signal, target.textContent ?? "Provider rendering failed.");
        }
      }
      await lifetime;
    }, intent.signal, foregroundGeneration).catch(error => {
      // A withdrawn or stale intent is expected and never starts a retry.
      if (!intent.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        target.textContent = error instanceof Error ? error.message : "Provider execution failed.";
        target.setAttribute("role", "alert");
      }
    });
    return () => intent.abort();
  }, [providerUri, componentUrn, stylesheet, queryXml, resultXml, describeXml, approved, metadata, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource, foregroundCoordinator, foregroundGeneration, foregroundReady, retryRevision]);
  return <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col">
    <IncompleteWidgetIndicator source={providerUri} localStatus={{incomplete,message:incompleteMessage}} onRetry={()=>setRetryRevision(value=>value+1)}/>
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col" id={componentUrn} data-maestro-provider={providerUri} data-approved={approved ? "true" : "false"} />
  </div>;
}
