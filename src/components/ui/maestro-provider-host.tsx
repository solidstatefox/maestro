"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { readClientProviderScriptPermissions } from "@/lib/client-policy-approvals";
import { changeProviderScriptPermission } from "@/lib/approval-update";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { ErrorDetails } from "@/components/ui/error-details";
import { installMaestroProviderBridge, mountMaestroProviderHtml, registerMaestroProviderMount, unregisterMaestroProviderMount, registerProviderFurniture, updateProviderFacetValues, registerProviderShareNavigation } from "@/lib/maestro-provider-dom";
import type { ProviderFurnitureChannel, ProviderWorkspaceMemo } from "@/lib/provider-workspace-furniture";
import { transformProviderXslt } from "@/lib/maestro-provider-xslt";
import type { MaestroQueryScope, MaestroQueryViewCoordinator } from "@/lib/app-lifecycle/query-view-ownership";
import type { ProviderPopulationEvidence } from "@/lib/maestro-provider-xslt";

/** React proposes a mount; the foreground XState invocation owns its entire
 * lifetime, including XSLT, scripts, subscriptions and local worker processing. */
export function MaestroProviderHost({ providerUri, componentUrn, stylesheet, queryXml, resultXml,
  describeXml, approved, metadata, facetValues, populationEvidence, providerAnnotations, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource,
  foregroundCoordinator, foregroundGeneration, foregroundReady, scope: providerScope, onRendered, onOpenShareUrl }: {
  providerUri: string;
  componentUrn: string;
  stylesheet: string;
  queryXml: string;
  resultXml?: string;
  describeXml?: string;
  approved: boolean;
  metadata?: Record<string, string>;
  facetValues?: Record<string, string[]>;
  populationEvidence?: ProviderPopulationEvidence;
  providerAnnotations?: Array<{ name: string; value: string; kind?: "iri" | "literal" }>;
  furniture?: ProviderFurnitureChannel;
  workspaceMemo?: ProviderWorkspaceMemo;
  highlightQueryNode?: (id:string)=>void;
  bindQueryNodeResource?: (id:string,featureId:string,uri:string)=>void;
  navigateQueryNode?: (nodeId: string) => void;
  foregroundCoordinator: MaestroQueryViewCoordinator;
  foregroundGeneration: number;
  foregroundReady: boolean;
  scope?: MaestroQueryScope;
  onRendered?: () => void;
  onOpenShareUrl?: (url:string)=>boolean;
}) {
  const [incomplete,setIncomplete]=useState(false);
  const [incompleteMessage,setIncompleteMessage]=useState("");
  const [providerError,setProviderError]=useState("");
  const [retryRevision,setRetryRevision]=useState(0);
  const [scriptPermissionOpen,setScriptPermissionOpen]=useState(false);
  const [scriptPermissionBusy,setScriptPermissionBusy]=useState(false);
  const pendingScript=useRef<{markup:string;signal:AbortSignal}|null>(null);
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
    // The execution coordinator validates the supplied ownership scope and
    // generation. Do not compare the selected Perspective URI with providerUri:
    // the selected Perspective and its implementation provider are distinct IDs.
    const receiveRendered = (event: Event) => {
      const detail = (event as CustomEvent<{componentUrn?:string}>).detail;
      if (detail?.componentUrn === componentUrn) onRendered?.();
    };
    const receiveProviderError = (event: Event) => {
      const detail = (event as CustomEvent<{message?:string}>).detail;
      setProviderError(detail?.message ?? "The provider reported an unspecified error.");
    };
    target.addEventListener("maestro:provider-rendered", receiveRendered);
    target.addEventListener("maestro:provider-error", receiveProviderError);
    target.addEventListener("maestro:provider-action-error", receiveProviderError);
    setProviderError(metadata?.error ?? "");
    setScriptPermissionOpen(false);
    pendingScript.current=null;
    // This controller is only the caller's withdrawal signal. It does not
    // authorize work or become the bridge mount signal.
    const intent = new AbortController();
    setIncomplete(false);setIncompleteMessage("");
    const scope = providerScope ?? {tab:"view",ribbon:`perspectives:${providerUri}`} as const;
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
           if (pendingScript.current?.signal === signal) { pendingScript.current = null; setScriptPermissionOpen(false); }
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
        const markup = await transformProviderXslt(stylesheet, {queryXml, describeXml, resultXml, componentUrn, metadata, facetValues:facetSnapshot.current, populationEvidence, providerAnnotations}, signal);
        if (current()) {
          const containsScript = /<\\s*script\\b/i.test(markup);
          mountMaestroProviderHtml(componentUrn, markup, "html", {allowScripts:false});
          if (containsScript) {
            let allowed = false;
            try {
              allowed = (await readClientProviderScriptPermissions([providerUri], signal, scope)).get(providerUri) === true;
            } catch (permissionError) {
              if (signal.aborted) throw permissionError;
            }
            if (current() && allowed) {
              mountMaestroProviderHtml(componentUrn, markup, "html", {allowScripts:true});
            } else if (current()) {
              pendingScript.current = {markup,signal};
              setScriptPermissionOpen(true);
            }
          }
        }
      } catch (error) {
        if (current()) {
          const message = error instanceof Error ? error.message : "Provider rendering failed.";
          setProviderError(message);
          target.replaceChildren();
          target.removeAttribute("role");
          furniture?.fail(signal, message);
          onRendered?.();
        }
      }
      await lifetime;
    }, intent.signal, foregroundGeneration).catch(error => {
      // A withdrawn or stale intent is expected and never starts a retry.
      if (!intent.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        setProviderError(error instanceof Error ? error.message : "Provider execution failed.");
        target.replaceChildren();
        target.removeAttribute("role");
        onRendered?.();
      }
    });
    return () => {
      intent.abort();
      target.removeEventListener("maestro:provider-rendered", receiveRendered);
      target.removeEventListener("maestro:provider-error", receiveProviderError);
      target.removeEventListener("maestro:provider-action-error", receiveProviderError);
    };
  }, [providerUri, componentUrn, stylesheet, queryXml, resultXml, describeXml, approved, metadata, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource, foregroundCoordinator, foregroundGeneration, foregroundReady, providerScope, onRendered, retryRevision, populationEvidence, providerAnnotations]);
  const grantProviderScripts = async () => {
    const pending = pendingScript.current;
    if (!pending || pending.signal.aborted || scriptPermissionBusy) return;
    setScriptPermissionBusy(true);
    try {
      await changeProviderScriptPermission(providerUri, true, queryXml, pending.signal);
      if (pending.signal.aborted || window.MaestroProvider?.getMountSignal(componentUrn) !== pending.signal) return;
      mountMaestroProviderHtml(componentUrn, pending.markup, "html", {allowScripts:true});
      pendingScript.current = null;
      setScriptPermissionOpen(false);
    } catch (error) {
      if (!pending.signal.aborted) setProviderError(error instanceof Error ? error.message : "Provider script permission could not be saved.");
    } finally {
      setScriptPermissionBusy(false);
    }
  };
  return <>
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col">
      <IncompleteWidgetIndicator source={providerUri} localStatus={{incomplete,message:incompleteMessage}} onRetry={()=>setRetryRevision(value=>value+1)}/>
      {providerError && <ErrorDetails prefix="Facet provider" error={providerError} onRetry={()=>setRetryRevision(value=>value+1)} />}
      <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col" id={componentUrn} data-maestro-provider={providerUri} data-approved={approved ? "true" : "false"} data-maestro-stylesheet={stylesheet} />
    </div>
    <Dialog open={scriptPermissionOpen} onOpenChange={open=>{if(!scriptPermissionBusy&&!open)setScriptPermissionOpen(false);}}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Allow provider scripts?</DialogTitle>
          <DialogDescription>
            This approved provider includes executable JavaScript. Its non-script output is available, but its script will remain disabled until you grant this provider script permission. Provider: {providerUri}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <button type="button" className="rounded-md border px-3 py-2 text-sm" disabled={scriptPermissionBusy} onClick={()=>setScriptPermissionOpen(false)}>Not now</button>
          <button type="button" className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-50" disabled={scriptPermissionBusy} onClick={()=>void grantProviderScripts()}>{scriptPermissionBusy?"Saving…":"Allow scripts"}</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
