"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { installMaestroProviderBridge, mountMaestroProviderHtml, registerMaestroProviderMount, unregisterMaestroProviderMount, registerProviderFurniture } from "@/lib/maestro-provider-dom";
import type { ProviderFurnitureChannel, ProviderWorkspaceMemo } from "@/lib/provider-workspace-furniture";
import { transformProviderXslt } from "@/lib/maestro-provider-xslt";

/** Wafer-thin React boundary for approved XSLT UI providers.
 * The stylesheet authors the markup, scripts, queries and interactions.
 * Maestro only supplies an addressable mount, the existing XML transform,
 * installed libraries, and the existing subscriber-driven refresh lifecycle.
 */
export function MaestroProviderHost({ providerUri, componentUrn, stylesheet, queryXml, resultXml,
  describeXml, approved, metadata, facetValues, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource }: {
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
}) {
  const activeFurnitureMount = useRef<AbortController | null>(null);
  // Revoke furniture capability before a replacement workspace can become
  // interactive. The actual async transform still uses the ordinary host effect.
  useLayoutEffect(() => () => {
    const current = activeFurnitureMount.current;
    if (!current) return;
    current.abort();
    unregisterMaestroProviderMount(componentUrn, current.signal);
    activeFurnitureMount.current = null;
  }, [providerUri, componentUrn, stylesheet, queryXml, resultXml, describeXml, approved, metadata, facetValues, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource]);
  useEffect(() => {
    const controller = new AbortController();
    const target = document.getElementById(componentUrn);
    if (!target) return () => controller.abort();
    if (!approved) { target.replaceChildren(); return () => controller.abort(); }
    installMaestroProviderBridge();
    registerMaestroProviderMount(componentUrn, controller.signal, {tab:"view",ribbon:`perspectives:${providerUri}`});
    if (furniture) { target.replaceChildren(); target.removeAttribute("role"); registerProviderFurniture(controller.signal, furniture, navigateQueryNode, {queryXml, hostUrn:componentUrn, memo:workspaceMemo, highlightNode:highlightQueryNode, bindResource:bindQueryNodeResource}); activeFurnitureMount.current = controller; }
    void transformProviderXslt(stylesheet, {
      queryXml, describeXml, resultXml, componentUrn, metadata, facetValues,
    }, controller.signal).then(markup => {
      if (!controller.signal.aborted && window.MaestroProvider?.getMountSignal(componentUrn) === controller.signal) mountMaestroProviderHtml(componentUrn, markup);
    }).catch(error => {
      if (!controller.signal.aborted && window.MaestroProvider?.getMountSignal(componentUrn) === controller.signal) {
        target.textContent = error instanceof Error ? error.message : "Provider rendering failed.";
        target.setAttribute("role", "alert");
        furniture?.fail(controller.signal, target.textContent ?? "Provider rendering failed.");
      }
    });
    return () => {
      const current = window.MaestroProvider?.getMountSignal(componentUrn);
      controller.abort();
      unregisterMaestroProviderMount(componentUrn, controller.signal);
      if (activeFurnitureMount.current === controller) activeFurnitureMount.current = null;
      if (!current || current === controller.signal) window.MaestroProvider?.clearFacetDecorations(providerUri);
    };
  }, [providerUri, componentUrn, stylesheet, queryXml, resultXml, describeXml, approved, metadata, facetValues, furniture, navigateQueryNode, workspaceMemo, highlightQueryNode, bindQueryNodeResource]);

  return <div className="flex min-h-0 min-w-0 w-full flex-1 flex-col" id={componentUrn} data-maestro-provider={providerUri} data-approved={approved ? "true" : "false"} />;
}
