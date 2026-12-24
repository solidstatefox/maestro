"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { ErrorDetails } from "@/components/ui/error-details";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { changeProviderScriptPermission } from "@/lib/approval-update";
import { installMaestroProviderBridge, mountMaestroProviderHtml, registerMaestroProviderMount, unregisterMaestroProviderMount, registerProviderFurniture, updateProviderFacetValues, registerProviderShareNavigation } from "@/lib/maestro-provider-dom";
import type { ProviderFurnitureChannel, ProviderWorkspaceMemo } from "@/lib/provider-workspace-furniture";
import { transformProviderXslt } from "@/lib/maestro-provider-xslt";
import { readClientProviderScriptPermissions } from "@/lib/client-policy-approvals";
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
  const [permissionDialogOpen,setPermissionDialogOpen]=useState(false);
  const [permissionSaving,setPermissionSaving]=useState(false);
  const facetSnapshot=useRef(facetValues);
  const shareNavigation=useRef(onOpenShareUrl);
  const renderedCallback=useRef(onRendered);
  useLayoutEffect(()=>{shareNavigation.current=onOpenShareUrl;},[onOpenShareUrl]);
  useLayoutEffect(()=>{renderedCallback.current=onRendered;},[onRendered]);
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
      if (detail?.componentUrn === componentUrn) renderedCallback.current?.();
    };
    const receiveScriptPermissionChange = (event: Event) => {
      const detail=(event as CustomEvent<{providerUri?:string}>).detail;
      if(detail?.providerUri===providerUri)setRetryRevision(value=>value+1);
    };
    const receiveProviderError = (event: Event) => {
      const detail = (event as CustomEvent<{message?:string;terminal?:boolean}>).detail;
      setProviderError(detail?.message ?? "The provider reported an unspecified error.");
      // Providers may report a recoverable/partial diagnostic while other
      // requests are still running. They mark those events terminal:false;
      // an unqualified error is a terminal failure and releases the indicator.
      if (detail?.terminal !== false) renderedCallback.current?.();
    };
    window.addEventListener("maestro:provider-script-permission-changed", receiveScriptPermissionChange);
    target.addEventListener("maestro:provider-rendered", receiveRendered);
    target.addEventListener("maestro:provider-error", receiveProviderError);
    target.addEventListener("maestro:provider-action-error", receiveProviderError);
    setProviderError(metadata?.error ?? "");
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
        let allowScripts=false;
        let permissionLookupFailed=false;
        try {
          const permissions=await readClientProviderScriptPermissions([providerUri],signal,scope);
          allowScripts=permissions.get(providerUri)===true;
        } catch {
          // Fail closed for executable content while preserving provider markup.
          permissionLookupFailed=true;
        }
        if (current()) {
          mountMaestroProviderHtml(componentUrn, markup, "html", {allowScripts});
          if (!allowScripts && /<script\b/i.test(markup)) {
            setProviderError(permissionLookupFailed
              ? "Maestro could not verify this provider's script permission. Its scripts were kept inactive."
              : "This provider needs script permission to finish rendering. Its scripts are currently inactive.");
            // Inert markup is not an in-progress render. Surface the terminal
            // permission state and release the facet loading indicator now.
            renderedCallback.current?.();
          }
        }
      } catch (error) {
        if (current()) {
          const message = error instanceof Error ? error.message : "Provider rendering failed.";
          setProviderError(message);
          target.replaceChildren();
          target.removeAttribute("role");
          furniture?.fail(signal, message);
          renderedCallback.current?.();
        }
      }
      await lifetime;
    }, intent.signal, foregroundGeneration).catch(error => {
      // A withdrawn or stale intent is expected and never starts a retry.
      if (!intent.signal.aborted && !(error instanceof DOMException && error.name === "AbortError")) {
        setProviderError(error instanceof Error ? error.message : "Provider execution failed.");
        target.replaceChildren();
        target.removeAttribute("role");
        renderedCallback.current?.();
      }
    });
    return () => {
       intent.abort();
       window.removeEventListener("maestro:provider-script-permission-changed", receiveScriptPermissionChange);
      target.removeEventListener("maestro:provider-rendered", receiveRendered);
      target.removeEventListener("maestro:provider-error", receiveProviderError);
      target.removeEventListener("maestro:provider-action-error", receiveProviderError);
    };
  }, [providerUri, componentUrn, stylesheet, queryXml, resultXml, describeXml, approved, metadata, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource, foregroundCoordinator, foregroundGeneration, foregroundReady, providerScope, retryRevision, populationEvidence, providerAnnotations]);
  const permissionRequired = /script permission|scripts were kept inactive/i.test(providerError);
  const requestScriptPermission = async () => {
    setPermissionSaving(true);
    try {
      await changeProviderScriptPermission(providerUri,true,queryXml);
      setPermissionDialogOpen(false);
      window.dispatchEvent(new CustomEvent("maestro:provider-script-permission-changed",{detail:{providerUri}}));
    } catch (error) {
      setProviderError(error instanceof Error ? error.message : "Could not save provider script permission.");
    } finally {
      setPermissionSaving(false);
    }
  };
  return <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col">
    <IncompleteWidgetIndicator source={providerUri} localStatus={{incomplete,message:incompleteMessage}} onRetry={()=>setRetryRevision(value=>value+1)}/>
    {providerError && (permissionRequired
      ? <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 p-2 text-sm text-destructive">
          <span className="min-w-0 flex-1">{providerError}</span>
          <Button type="button" size="sm" variant="outline" onClick={()=>setPermissionDialogOpen(true)}>Review script permission</Button>
        </div>
      : <ErrorDetails prefix="Facet provider" error={providerError} onRetry={()=>setRetryRevision(value=>value+1)} />)}
    <Dialog open={permissionDialogOpen} onOpenChange={setPermissionDialogOpen}>
      <DialogContent aria-label="Provider script permission">
        <div className="space-y-2">
          <h2 className="text-base font-semibold">Provider script permission required</h2>
          <p className="text-sm text-muted-foreground">This provider includes JavaScript needed to complete its rendering and interactions. Maestro has kept those scripts inactive because permission has not been granted for this provider implementation.</p>
          <p className="break-all text-xs text-muted-foreground">{providerUri}</p>
          <p className="text-sm">Grant permission for this implementation? A changed implementation will require permission again.</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={()=>setPermissionDialogOpen(false)}>Not now</Button>
          <Button type="button" disabled={permissionSaving} onClick={()=>void requestScriptPermission()}>{permissionSaving ? "Saving…" : "Allow provider scripts"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col" id={componentUrn} data-maestro-provider={providerUri} data-approved={approved ? "true" : "false"} data-maestro-stylesheet={stylesheet} />
  </div>;
}
