"use client";
import { ContextMenu } from "@base-ui/react/context-menu";
import { useState, type ReactNode, type MouseEvent as ReactMouseEvent } from "react";
import { Copy, ExternalLink, FileCode2, Info, Link2, ListFilter } from "lucide-react";
export type RecordContextTarget="subject"|"property"|"value";
export type RecordContext={target:RecordContextTarget;subject?:string;predicate?:string;value?:string;termType?:"uri"|"blank-node"|"literal";datatype?:string;language?:string;direction?:"forward"|"inverse";isHttpUri:boolean;rdfa:string;element:Element};
const uriTerm=(v:string)=>v.startsWith("_:")?v:`<${v}>`;
const literalTerm=(v:string,l?:string,d?:string)=>`"${v.replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\n/g,"\\n").replace(/\r/g,"\\r")}"${l?`@${l}`:d?`^^<${d}>`:""}`;
const isHttp=(v?:string)=>{try{const u=new URL(v??"");return u.protocol==="http:"||u.protocol==="https:";}catch{return false;}};
/** Resolve RDFa identity, never formatted display text. */
export function resolveRecordContext(target:Element,fallbackSubject=""):RecordContext|null{
 const propertyLabel=target.closest("[data-maestro-property-label],dt[data-maestro-predicate],th[data-maestro-predicate],button[about][data-maestro-predicate],[data-maestro-filter-property]");
 const valueNode=target.closest("[data-maestro-property-value],[resource],[content],[data-maestro-record-uri],[data-maestro-iri],[data-maestro-literal]");
 const subjectNode=target.closest("[data-maestro-record-subject],[about]");
 const predicateNode=propertyLabel??valueNode?.closest("[data-maestro-predicate],[data-predicate],[rel],[rev],[property]");
 const predicate=predicateNode?.getAttribute("data-maestro-predicate")||predicateNode?.getAttribute("data-predicate")||predicateNode?.getAttribute("rel")||predicateNode?.getAttribute("rev")||predicateNode?.getAttribute("property")||propertyLabel?.getAttribute("data-maestro-filter-property")||undefined;
 const subject=fallbackSubject||subjectNode?.getAttribute("about")||undefined;
 const resource=valueNode?.getAttribute("data-maestro-record-uri")||valueNode?.getAttribute("data-maestro-iri")||valueNode?.getAttribute("resource")||(valueNode?.matches("a[href]")?valueNode.getAttribute("href"):"")||"";
 const lexical=valueNode?.getAttribute("content")??valueNode?.getAttribute("data-maestro-literal")??(valueNode&&!resource?(valueNode.textContent??"").trim():"");
 const value=resource||(valueNode?lexical:""),termType=resource?(resource.startsWith("_:")?"blank-node":"uri"):valueNode?"literal":undefined;
 const kind:RecordContextTarget=propertyLabel?"property":valueNode?"value":"subject",chosen=kind==="property"?predicate:kind==="value"?value:subject;
 if(!chosen&&!subject&&!predicate)return null;
 const rdfaNode=target.closest("[data-maestro-property-value],[data-maestro-property-label],[property],[rel],[rev],[resource],[content],[about]")??target;
 return {target:kind,subject,predicate,value:value||undefined,termType,datatype:valueNode?.getAttribute("datatype")||undefined,language:valueNode?.getAttribute("lang")||valueNode?.getAttribute("xml:lang")||undefined,direction:predicateNode?.hasAttribute("rev")||predicateNode?.getAttribute("data-maestro-direction")==="property-of"?"inverse":"forward",isHttpUri:isHttp(chosen),rdfa:rdfaNode.outerHTML,element:rdfaNode};
}
type Props={children:ReactNode;subject?:string;onAddFacet?:(predicate:string)=>void};
/** XSLT inherits this menu through RDFa. data-maestro-context-menu-hide and -labels modify stable actions; custom action IDs dispatch an event, never formatter code. */
export function RecordContextMenu({children,subject,onAddFacet}:Props){
 const [context,setContext]=useState<RecordContext|null>(null),[details,setDetails]=useState(false),[copied,setCopied]=useState(""),[open,setOpen]=useState(false);
 const hidden=new Set((context?.element.getAttribute("data-maestro-context-menu-hide")??"").split(/[ ,]+/).filter(Boolean));
 let labels:Record<string,string>={};try{labels=JSON.parse(context?.element.getAttribute("data-maestro-context-menu-labels")??"{}");}catch{}
 const customAction=context?.element.getAttribute("data-maestro-context-menu-action")||"",customLabel=context?.element.getAttribute("data-maestro-context-menu-action-label")||customAction;
 const term=context?.target==="property"&&context.predicate?uriTerm(context.predicate):context?.target==="subject"&&context.subject?uriTerm(context.subject):context?.termType==="uri"?uriTerm(context.value??""):context?.termType==="blank-node"?context.value??"":context?.termType==="literal"?literalTerm(context.value??"",context.language,context.datatype):"";
 const navigable=context?.target==="subject"?context.subject:context?.value;
 const copy=(id:string,value:string)=>{if(value&&typeof navigator!=="undefined"&&navigator.clipboard)void navigator.clipboard.writeText(value).then(()=>setCopied(id)).catch(()=>setCopied(""));};
 const item=(id:string,label:string,icon:ReactNode,run:()=>void)=>!hidden.has(id)&&<ContextMenu.Item key={id} onClick={run} className="flex cursor-default select-none items-center gap-2 rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground"><span className="size-4">{icon}</span>{labels[id]||label}{copied===id?" · Copied":""}</ContextMenu.Item>;
 return <ContextMenu.Root open={open} onOpenChange={setOpen}><ContextMenu.Trigger render={<div className="contents" onContextMenuCapture={(event:ReactMouseEvent<HTMLDivElement>)=>{const n=event.target;setDetails(false);setCopied("");setContext(n instanceof Element?resolveRecordContext(n,subject):null);}}/>}>{children}</ContextMenu.Trigger>
 <ContextMenu.Portal><ContextMenu.Positioner sideOffset={4} className="z-[240]"><ContextMenu.Popup className="min-w-52 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg outline-none">
 {context?.isHttpUri&&(context.target==="subject"||context.termType==="uri")&&<>{item("record.open-uri",`Go to ${navigable}`,<ExternalLink className="size-4"/>,()=>{if(navigable&&isHttp(navigable))window.open(navigable,"_blank","noopener,noreferrer");})}{item("record.copy-link-address","Copy link address",<Link2 className="size-4"/>,()=>copy("record.copy-link-address",navigable??""))}<ContextMenu.Separator className="my-1 h-px bg-border"/></>}
 {context?.target==="property"&&context.predicate&&item("record.add-facet","Add property as facet",<ListFilter className="size-4"/>,()=>onAddFacet?.(context.predicate!))}
 {context?.target==="property"&&context.predicate&&item("record.copy-property-uri","Copy property URI",<Copy className="size-4"/>,()=>copy("record.copy-property-uri",context.predicate!))}
 {context&&item("record.copy-value","Copy value",<Copy className="size-4"/>,()=>copy("record.copy-value",context.target==="property"?context.predicate??"":context.target==="subject"?context.subject??"":context.value??""))}
 {term&&item("record.copy-rdf-term","Copy RDF term",<Copy className="size-4"/>,()=>copy("record.copy-rdf-term",term))}
 {context&&!hidden.has("record.show-term-details")&&<ContextMenu.Item onClick={event=>{event.preventDefault();setDetails(v=>!v);setOpen(true);}} className="flex cursor-default items-center gap-2 rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent">{<Info className="size-4"/>}{labels["record.show-term-details"]||(details?"Hide term details":"Show term details")}</ContextMenu.Item>}
 {context&&item("record.copy-rdfa","Copy RDFa",<FileCode2 className="size-4"/>,()=>copy("record.copy-rdfa",context.rdfa))}
 {customAction&&!hidden.has(customAction)&&<ContextMenu.Item onClick={()=>context?.element.dispatchEvent(new CustomEvent("maestro:record-context-action",{bubbles:true,detail:{actionId:customAction,context}}))} className="flex cursor-default items-center gap-2 rounded px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent">{customLabel}</ContextMenu.Item>}
 {details&&context&&<><ContextMenu.Separator className="my-1 h-px bg-border"/><pre className="max-w-80 whitespace-pre-wrap break-all px-2 py-1 text-xs text-muted-foreground">{JSON.stringify({target:context.target,subject:context.subject,predicate:context.predicate,object:context.value,termType:context.termType,datatype:context.datatype,language:context.language,direction:context.direction},null,2)}</pre></>}
 </ContextMenu.Popup></ContextMenu.Positioner></ContextMenu.Portal></ContextMenu.Root>;
}
