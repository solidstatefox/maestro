"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { CalendarDateRangePicker, DateTimePicker } from "@/components/ui/date-time-picker";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { FacetWidgetPagination } from "@/canvas/left/facet-widget-layout";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { changeProviderScriptPermission } from "@/lib/approval-update";
import { readClientProviderScriptPermissions } from "@/lib/client-policy-approvals";
import { useAskBeforeRunningScriptsSettings } from "@/canvas/sheet/settings";
import { IncompleteWidgetIndicator } from "@/canvas/utils/incomplete-widget";
import { ErrorDetails } from "@/components/ui/error-details";
import { installMaestroProviderBridge, mountMaestroProviderHtml, providerMarkupContainsScripts, registerMaestroProviderMount, unregisterMaestroProviderMount, registerProviderFurniture, updateProviderFacetValues, registerProviderShareNavigation } from "@/lib/maestro-provider-dom";
import type { ProviderFurnitureChannel, ProviderWorkspaceMemo } from "@/lib/provider-workspace-furniture";
import { transformProviderXslt } from "@/lib/maestro-provider-xslt";
import type { MaestroQueryScope, MaestroQueryViewCoordinator } from "@/lib/app-lifecycle/query-view-ownership";
import type { ProviderPopulationEvidence } from "@/lib/maestro-provider-xslt";

type ProviderCalendarMount = { element: HTMLElement; root: Root; listener: EventListener };
type ProviderGalleryPagination = {
  page: number;
  pageCount: number;
  onPrevious: () => void;
  onNext: (event: MouseEvent<HTMLButtonElement>) => void;
};
type ProviderGalleryPaginationMount = { element: HTMLElement; root: Root };
const providerGalleryPaginationMounts = new WeakMap<HTMLElement, ProviderGalleryPaginationMount[]>();

// Cleanup runs while the host React tree is committing, where a synchronous unmount is not allowed.
// Every remount creates new container elements, so the old root can safely finish afterwards.
function deferUnmount(root: Root) {
  setTimeout(() => root.unmount());
}

function unmountProviderGalleryPagination(target: HTMLElement | null) {
  if (!target) return;
  for (const mount of providerGalleryPaginationMounts.get(target) ?? []) deferUnmount(mount.root);
  providerGalleryPaginationMounts.delete(target);
}

function mountProviderGalleryPagination(target: HTMLElement, pagination?: ProviderGalleryPagination) {
  unmountProviderGalleryPagination(target);
  if (!pagination) return;
  for (const element of Array.from(target.querySelectorAll<HTMLElement>("[data-maestro-gallery-pagination]"))) {
    const root = createRoot(element);
    root.render(<FacetWidgetPagination page={pagination.page} pageCount={pagination.pageCount}
      label={`${pagination.page + 1}/${pagination.pageCount}`}
      onPrevious={pagination.onPrevious} onNext={pagination.onNext} />);
    const mounts = providerGalleryPaginationMounts.get(target) ?? [];
    mounts.push({ element, root });
    providerGalleryPaginationMounts.set(target, mounts);
  }
}

type ProviderCalendarTabsProps = { element: HTMLElement };
function ProviderCalendarTabs({ element }: ProviderCalendarTabsProps) {
  const [value, setValue] = useState<"years" | "months" | "weeks" | "days">(
    ((element.closest("[data-maestro-calendar]") as HTMLElement | null)?.dataset.resolution as "years" | "months" | "weeks" | "days") || "years"
  );
  const panels = useRef<Record<string, HTMLDivElement | null>>({});
  useLayoutEffect(() => {
    const calendar = element.closest("[data-maestro-calendar]");
    const navigation = calendar?.querySelector<HTMLElement>("[data-title]")?.parentElement;
    const grid = calendar?.querySelector<HTMLElement>("[data-grid]");
    const panel = panels.current[value];
    if (panel) {
      if (navigation) panel.appendChild(navigation);
      if (grid) panel.appendChild(grid);
    }
  }, [element, value]);
  const change = (next: string) => {
    if (!["years", "months", "weeks", "days"].includes(next)) return;
    element.closest("[data-maestro-calendar]")?.querySelector<HTMLButtonElement>('[data-zoom="' + next + '"]')?.click();
    setValue(next as typeof value);
  };
  return <Tabs value={value} onValueChange={change} className="w-full">
    <TabsList className="grid h-9 w-full grid-cols-4">
      <TabsTrigger value="years" className="px-2 text-xs">Year</TabsTrigger>
      <TabsTrigger value="months" className="px-2 text-xs">Month</TabsTrigger>
      <TabsTrigger value="weeks" className="px-2 text-xs">Week</TabsTrigger>
      <TabsTrigger value="days" className="px-2 text-xs">Day</TabsTrigger>
    </TabsList>
    {(["years", "months", "weeks", "days"] as const).map(tab =>
      <TabsContent key={tab} value={tab} ref={node => { panels.current[tab] = node; }} className="flex flex-col gap-2 pt-2" />
    )}
  </Tabs>;
}
const providerCalendarTabsMounts = new WeakMap<HTMLElement, Root[]>();
function unmountProviderCalendarTabs(target: HTMLElement | null) {
  if (!target) return;
  for (const root of providerCalendarTabsMounts.get(target) ?? []) deferUnmount(root);
  providerCalendarTabsMounts.delete(target);
}
function mountProviderCalendarTabs(componentUrn: string) {
  const target = document.getElementById(componentUrn);
  if (!target) return;
  const roots: Root[] = [];
  for (const element of Array.from(target.querySelectorAll<HTMLElement>("[data-maestro-calendar-tabs]"))) {
    const root = createRoot(element);
    flushSync(() => root.render(<ProviderCalendarTabs element={element} />));
    roots.push(root);
  }
  providerCalendarTabsMounts.set(target, roots);
}

const providerCalendarInputMounts = new WeakMap<HTMLElement, ProviderCalendarMount[]>();

function unmountProviderCalendarDateTimeInputs(target: HTMLElement | null) {
  if (!target) return;
  for (const mount of providerCalendarInputMounts.get(target) ?? []) {
    mount.element.removeEventListener("maestro:calendar-input-state", mount.listener);
    deferUnmount(mount.root);
  }
  providerCalendarInputMounts.delete(target);
}

function mountProviderCalendarDateTimeInputs(componentUrn: string) {
  const target = document.getElementById(componentUrn);
  if (!target) return;
  const mounts: ProviderCalendarMount[] = [];
  for (const element of Array.from(target.querySelectorAll<HTMLElement>("[data-maestro-calendar-input]"))) {
    const field = element.dataset.maestroCalendarInput;
    if (field !== "from" && field !== "to") continue;
    const root = createRoot(element);
    const render = () => flushSync(() => root.render(<DateTimePicker
      label={element.dataset.label ?? (field === "from" ? "From" : "To")}
      value={element.dataset.value ?? ""}
      minDate={element.dataset.minDate}
      maxDate={element.dataset.maxDate}
      onChange={next => {
        element.dataset.value = next;
        const input = element.parentElement?.querySelector<HTMLInputElement>(`input[data-${field}]`);
        if (input) {
          input.value = next;
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }
        render();
      }}
    />));
    const listener: EventListener = () => render();
    element.addEventListener("maestro:calendar-input-state", listener);
    mounts.push({ element, root, listener });
    render();
  }
  providerCalendarInputMounts.set(target, mounts);
}

const providerCalendarMounts = new WeakMap<HTMLElement, ProviderCalendarMount[]>();

function unmountProviderCalendarPickers(target: HTMLElement | null) {
  if (!target) return;
  for (const mount of providerCalendarMounts.get(target) ?? []) {
    mount.element.removeEventListener("maestro:calendar-domain-ready", mount.listener);
    deferUnmount(mount.root);
  }
  providerCalendarMounts.delete(target);
}

function mountProviderCalendarPickers(componentUrn: string) {
  const target = document.getElementById(componentUrn);
  if (!target) return;
  const mounts: ProviderCalendarMount[] = [];
  for (const element of Array.from(target.querySelectorAll<HTMLElement>("[data-maestro-calendar-picker]"))) {
    const root = createRoot(element);
    const render = () => {
      const ready = element.dataset.domainReady === "true";
      const error = element.dataset.domainError ?? "";
      if (error) {
        root.render(<div role="alert" className="px-2 py-2 text-xs text-destructive">{error}</div>);
      } else if (!ready) {
        root.render(<div className="px-2 py-3 text-xs text-muted-foreground" aria-live="polite">Finding date range…</div>);
      } else {
        root.render(<CalendarDateRangePicker
          nodeId={element.dataset.nodeId ?? ""}
          minDate={element.dataset.minDate ?? ""}
          maxDate={element.dataset.maxDate ?? ""}
          start={element.dataset.start ?? ""}
          end={element.dataset.end ?? ""}
        />);
      }
    };
    const listener: EventListener = () => render();
    element.addEventListener("maestro:calendar-domain-ready", listener);
    mounts.push({ element, root, listener });
    render();
  }
  providerCalendarMounts.set(target, mounts);
}

function mountProviderMarkup(componentUrn: string, markup: string, galleryPagination?: ProviderGalleryPagination) {
  const target = document.getElementById(componentUrn);
  unmountProviderCalendarPickers(target);
  unmountProviderCalendarDateTimeInputs(target);
  unmountProviderCalendarTabs(target);
  unmountProviderGalleryPagination(target);
  mountMaestroProviderHtml(componentUrn, markup);
  mountProviderCalendarPickers(componentUrn);
  mountProviderCalendarDateTimeInputs(componentUrn);
  mountProviderCalendarTabs(componentUrn);
  if (target) mountProviderGalleryPagination(target, galleryPagination);
}


/** React proposes a mount; the foreground XState invocation owns its entire
 * lifetime, including XSLT, scripts, subscriptions and local worker processing. */
export function MaestroProviderHost({ providerUri, componentUrn, stylesheet, queryXml, resultXml,
  describeXml, approved, metadata, facetValues, galleryPagination, populationEvidence, providerAnnotations, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource,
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
  galleryPagination?: ProviderGalleryPagination;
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
  const [permissionRequired,setPermissionRequired]=useState(false);
  const [permissionDialogOpen,setPermissionDialogOpen]=useState(false);
  const [permissionSaving,setPermissionSaving]=useState(false);
  const [retryRevision,setRetryRevision]=useState(0);
  const { askBeforeRunningScripts, loaded: scriptPermissionSettingLoaded } = useAskBeforeRunningScriptsSettings();
  const permissionSignal=useRef<AbortSignal|null>(null);
  const pendingScriptMarkup=useRef<string|null>(null);
  const facetSnapshot=useRef(facetValues);
  const galleryPaginationSnapshot=useRef(galleryPagination);
  const shareNavigation=useRef(onOpenShareUrl);
  const renderedCallback=useRef(onRendered);
  useLayoutEffect(()=>{shareNavigation.current=onOpenShareUrl;},[onOpenShareUrl]);
  useLayoutEffect(()=>{galleryPaginationSnapshot.current=galleryPagination;},[galleryPagination]);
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
    if (!approved || !foregroundReady || !foregroundCoordinator || !scriptPermissionSettingLoaded) return;
    // The execution coordinator validates the supplied ownership scope and
    // generation. Do not compare the selected Perspective URI with providerUri:
    // the selected Perspective and its implementation provider are distinct IDs.
    const receiveRendered = (event: Event) => {
      const detail = (event as CustomEvent<{componentUrn?:string}>).detail;
      if (detail?.componentUrn === componentUrn) renderedCallback.current?.();
    };
    const receiveProviderError = (event: Event) => {
      const detail = (event as CustomEvent<{message?:string;terminal?:boolean}>).detail;
      setProviderError(detail?.message ?? "The provider reported an unspecified error.");
      // Providers may report a recoverable/partial diagnostic while other
      // requests are still running. They mark those events terminal:false;
      // an unqualified error is a terminal failure and releases the indicator.
      if (detail?.terminal !== false) renderedCallback.current?.();
    };
    target.addEventListener("maestro:provider-rendered", receiveRendered);
    target.addEventListener("maestro:provider-error", receiveProviderError);
    target.addEventListener("maestro:provider-action-error", receiveProviderError);
    setProviderError(metadata?.error ?? "");
    setPermissionRequired(false);
    setPermissionDialogOpen(false);
    permissionSignal.current=null;
    pendingScriptMarkup.current=null;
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
          unmountProviderCalendarPickers(target);
          unmountProviderCalendarDateTimeInputs(target);
          unmountProviderCalendarTabs(target);
          unmountProviderGalleryPagination(target);
          const wasCurrent = window.MaestroProvider?.getMountSignal(componentUrn) === signal;
          if(mountedLease.current===signal)mountedLease.current=null;
          unregisterMaestroProviderMount(componentUrn, signal);
          if (wasCurrent) window.MaestroProvider?.clearFacetDecorations(providerUri);
        } finally { finish(); }
      };
      signal.addEventListener("abort", cleanup, {once:true});
      try {
        registerMaestroProviderMount(componentUrn, signal, scope, queryXml, stylesheet);
        if(shareNavigation.current)registerProviderShareNavigation(signal,{queryXml,openShareUrl:url=>shareNavigation.current?.(url)??false});
        mountedLease.current=signal;
        updateProviderFacetValues(signal,facetSnapshot.current);
        if (furniture) { target.replaceChildren(); target.removeAttribute("role"); registerProviderFurniture(signal, furniture, navigateQueryNode, {queryXml, hostUrn:componentUrn, memo:workspaceMemo, highlightNode:highlightQueryNode, bindResource:bindQueryNodeResource}); }
        const markup = await transformProviderXslt(stylesheet, {queryXml, describeXml, resultXml, componentUrn, metadata, facetValues:facetSnapshot.current, populationEvidence, providerAnnotations}, signal);
        if (current()) {
          // OFF is a hard bypass: do not inspect script permissions, read the
          // Status graph, or display a permission prompt. The transformed
          // provider output is mounted and its scripts run normally.
          const containsScripts = providerMarkupContainsScripts(markup);
          if (!askBeforeRunningScripts || !containsScripts) {
            mountProviderMarkup(componentUrn, markup, galleryPaginationSnapshot.current);
            // A script-free transform has no provider-owned asynchronous
            // readiness event to await: the host has completed its render.
            // Keep scripted providers on their explicit ready/error signal.
            if (!containsScripts) renderedCallback.current?.();
          } else {
            const permissions = await readClientProviderScriptPermissions([providerUri], signal, scope);
            signal.throwIfAborted();
            if (current() && permissions.get(providerUri) === true) {
              mountProviderMarkup(componentUrn, markup, galleryPaginationSnapshot.current);
            } else if (current()) {
              permissionSignal.current=signal;
              pendingScriptMarkup.current=markup;
              setPermissionRequired(true);
              setProviderError("This provider's current implementation has not been granted script permission.");
              setPermissionDialogOpen(true);
              renderedCallback.current?.();
            }
          }
        }
      } catch (error) {
        if (current()) {
          const message = error instanceof Error ? error.message : "Provider rendering failed.";
          setProviderError(message);
          unmountProviderCalendarPickers(target);
          unmountProviderCalendarDateTimeInputs(target);
          unmountProviderGalleryPagination(target);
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
      target.removeEventListener("maestro:provider-rendered", receiveRendered);
      target.removeEventListener("maestro:provider-error", receiveProviderError);
      target.removeEventListener("maestro:provider-action-error", receiveProviderError);
    };
  }, [providerUri, componentUrn, stylesheet, queryXml, resultXml, describeXml, approved, metadata, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource, foregroundCoordinator, foregroundGeneration, foregroundReady, providerScope, retryRevision, populationEvidence, providerAnnotations, askBeforeRunningScripts, scriptPermissionSettingLoaded]);
  const requestScriptPermission = async () => {
    const signal=permissionSignal.current;
    const markup=pendingScriptMarkup.current;
    if (!signal || signal.aborted || !markup || permissionSaving) return;
    setPermissionSaving(true);
    try {
      await changeProviderScriptPermission(providerUri,true,queryXml,signal);
      if (signal.aborted || window.MaestroProvider?.getMountSignal(componentUrn)!==signal) return;
      mountProviderMarkup(componentUrn,markup,galleryPaginationSnapshot.current);
      pendingScriptMarkup.current=null;
      permissionSignal.current=null;
      setPermissionRequired(false);
      setPermissionDialogOpen(false);
      setProviderError("");
      renderedCallback.current?.();
    } catch (error) {
      setProviderError(error instanceof Error ? error.message : "Could not save provider script permission.");
    } finally {
      setPermissionSaving(false);
    }
  };
  return <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col">
    <IncompleteWidgetIndicator source={providerUri} localStatus={{incomplete,message:incompleteMessage}} onRetry={()=>setRetryRevision(value=>value+1)}/>
    {permissionRequired && providerError && <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 p-2 text-sm text-destructive">
      <span className="min-w-0 flex-1">{providerError}</span>
      <Button type="button" size="sm" variant="outline" onClick={()=>setPermissionDialogOpen(true)}>Review script permission</Button>
    </div>}
    {providerError && !permissionRequired && <ErrorDetails prefix="Facet provider" error={providerError} onRetry={()=>setRetryRevision(value=>value+1)} />}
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
    <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col" id={componentUrn} data-maestro-provider={providerUri} data-approved={approved ? "true" : "false"} />
  </div>;
}
