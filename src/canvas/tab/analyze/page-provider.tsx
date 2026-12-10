"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { RadarPresentation } from "@/components/ui/radar-presentation";
import { retryMaestroComponent } from "@/lib/maestro-component-retry";
import { ErrorDetails } from "@/components/ui/error-details";
import { ValidationNotice } from "@/components/ui/validation-notice";
import { createMaestroProviderValidationController, selectProviderValidation } from "@/lib/app-lifecycle/provider-validation";
import { loadProviderPolicy, validateProviderPage } from "@/lib/client-provider-validation";
import { parseProviderPageProgram } from "@/lib/provider-page-program";
import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import type { WorkspaceController } from "@/canvas/utils/workspace-controller";
import type { AnalysisDefinition } from "./analysis-utils";
const NS="gttp://ggg.maestro.ecosys/ns/xslt/context#";
function pageXml(workspace:WorkspaceController){
 const doc=document.implementation.createDocument(NS,"m:context",null);const root=doc.documentElement;
 const add=(parent:Element,name:string,attrs:Record<string,string>={})=>{const el=doc.createElementNS(NS,`m:${name}`);for(const [key,value] of Object.entries(attrs))el.setAttribute(key,value);parent.appendChild(el);return el;};
 const query=new DOMParser().parseFromString(workspace.queryXml,"application/xml");if(query.getElementsByTagName("parsererror").length)throw new Error("Invalid live query.");
 add(root,"query").appendChild(doc.importNode(query.documentElement,true));
 const headers=add(root,"breadcrumbs");
 for(const node of workspace.analyzeTableHeaderNodes){const direction=node.name==="a"?(node.hops?.[0]?.direction??"forward"):node.name==="property-of"?"reverse":"forward";add(headers,"breadcrumb",{id:node.id,iri:node.uri,label:node.label,direction,"anchor-id":node.name==="a"?node.id:""});}
 const results=add(root,"results");
 for(const item of workspace.visibleResultsPage){const row=add(results,"result",{uri:item.uri,label:item.title||item.uri});for(const scope of workspace.readyAnalysisValues?.get(item.uri)??[]){for(const value of scope.values){if(value.value==="-")continue;add(row,"value",{property:scope.property,direction:scope.direction,"node-id":scope.id||"",type:value.type||"literal",datatype:value.datatype||"",lang:value.lang||""}).textContent=value.value;}}}
 return new XMLSerializer().serializeToString(doc);
}


export function AnalyzePageProvider({workspace,definition}:{workspace:WorkspaceController;definition:AnalysisDefinition}){
 const [controller]=useState(createMaestroProviderValidationController);const [retry,setRetry]=useState(0);const [dismissed,setDismissed]=useState("");
 const snapshot=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
 const {foregroundCoordinator,foregroundGeneration,foregroundCapabilities}=workspace;
 const scope = {tab:"analyze",ribbon:definition.uri} as const;
 const eligible=Boolean(definition.pageValidationShape&&foregroundCapabilities.analysis&&workspace.perspectivePageReady&&!workspace.analysisValuesError);
 const noProjectionNeeded=!workspace.visibleResultsPage.length||!workspace.analyzeTableHeaderNodes.length;
 const source=eligible&&(workspace.readyAnalysisValues||noProjectionNeeded)?pageXml(workspace):"";
 const key=source?JSON.stringify([foregroundGeneration,definition.uri,definition.stylesheet,definition.pageValidationShape,workspace.authSession?.graphStore,workspace.authSession?.graphPrefix,workspace.authSession?.userName??workspace.authSession?.username,workspace.policyApprovalRevision,workspace.queryRefreshRevision,source,retry]):"";
 const state=selectProviderValidation(snapshot,key);
 useEffect(()=>{controller.start();return()=>controller.stop();},[controller]);
 useEffect(()=>{if(!key){controller.cancel();return;}const shape=definition.pageValidationShape!;controller.validate(key,{prepare:intent=>foregroundCoordinator.execute(scope,async signal=>parseProviderPageProgram(await transformWithMaestroSaxon(definition.stylesheet,source,{signal,outputLimit:1000000})),intent,foregroundGeneration),load:intent=>foregroundCoordinator.execute(scope,signal=>loadProviderPolicy(shape,workspace.policyApprovalRevision,signal,scope),intent,foregroundGeneration),validate:(program,policy,intent)=>foregroundCoordinator.execute(scope,signal=>validateProviderPage(shape,policy,program.data,signal),intent,foregroundGeneration)});},[controller,key,foregroundCoordinator,foregroundGeneration]);
 return <section className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6" aria-label={definition.label}><div className="w-full min-w-0 space-y-4"><header className="border-b pb-3"><h2 className="text-lg font-semibold">{definition.label}</h2><p className="text-xs text-muted-foreground">{state.program?.description}</p></header>{workspace.analysisValuesError&&<div className="flex items-center gap-2"><ErrorDetails prefix="Analysis projection" error={workspace.analysisValuesError}/><button type="button" className="underline text-sm" onClick={()=>retryMaestroComponent("analyze-values")}>Retry</button></div>} {eligible&&!source&&<p role="status" className="text-sm text-muted-foreground">Projecting the page with the FCT merge-values view…</p>}{state.phase==="preparing"&&<p role="status">Preparing provider page…</p>}{state.phase==="loadingPolicy"&&<p role="status">Retrieving provider SHACL policy…</p>}{state.phase==="validating"&&<p role="status">Validating provider data with SHACL Core…</p>}{state.error&&<div className="flex items-center gap-2"><ErrorDetails prefix="Provider validation" error={state.error}/><button type="button" className="underline text-sm" onClick={()=>setRetry(v=>v+1)}>Retry</button></div>}{state.report&&dismissed!==key&&<ValidationNotice report={state.report} onDismiss={()=>setDismissed(key)}/>} {state.program?.message&&(state.phase==="empty"||state.phase==="ready")&&<p className="text-sm text-muted-foreground">{state.program.message}</p>}{state.phase==="ready"&&state.program?.radar&&<RadarPresentation key={key} chart={state.program.radar}/>}</div></section>;
}
