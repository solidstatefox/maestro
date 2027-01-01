"use client";
import { facetButtonFactory, completeFacetButton } from "@/components/ui/facet-button-factory";
import { ErrorDetails } from "@/components/ui/error-details";
import { CodeBlock } from "@/components/ui/code-block";
import { Fragment, useMemo, useState } from "react";
import { Pencil, Regex, X } from "lucide-react";
import { Dialog, DialogFooter, DialogContent } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { useFctQuery, type FctQueryNode, type FctQueryTree } from "@/lib/fct-query";
import { editRegexDerivedFacet, spawnRegexDerivedFacets, type DerivedRegexField } from "@/lib/fct-derived-facets";
import type { FctResult } from "@/canvas/utils/fct-response";

function updateRegex(tree:FctQueryTree,relationshipId:string,action:{type:"add";name:string;pattern:string}|{type:"toggle";id:string;enabled:boolean}):FctQueryTree {
  let modified=false;
  const update=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.map(node=>{
    if(node.id!==relationshipId)return {...node,children:update(node.children)};
    if(node.name!=="property"&&node.name!=="property-of")return node;
    modified=true;
    if(action.type==="add")return {...node,children:[...node.children,{id:`named-regex-${encodeURIComponent(action.name)}-${Date.now()}`,name:"value",
      attributes:{name:action.name,op:"regex",datatype:"string",enabled:"false"},text:action.pattern,children:[]}]};
    return {...node,children:node.children.map(value=>value.id===action.id?{...value,attributes:{...value.attributes,enabled:action.enabled?"true":"false"}}:value)};
  });
  const children=update(tree.children);return modified?{...tree,children}:tree;
}
function addRegexToUnboundFacet(tree:FctQueryTree,propertyUri:string,action:{type:"add";name:string;pattern:string}):FctQueryTree {
  let inserted=false;
  const visit=(nodes:FctQueryNode[]):FctQueryNode[]=>{
    if(nodes.some(node=>node.name==="view")){
      inserted=true;const source=nodes.find(node=>node.name==="property"&&node.attributes.iri===propertyUri);
      if(source)return updateRegex({...tree,children:nodes},source.id,action).children;
      const created:FctQueryNode={id:`regex-facet-${encodeURIComponent(propertyUri)}`,name:"property",attributes:{iri:propertyUri},children:[]};
      return updateRegex({...tree,children:[...nodes,created]},created.id,action).children;
    }
    return nodes.map(node=>({...node,children:visit(node.children)}));
  };
  const children=visit(tree.children);if(!inserted)throw new Error("No active FCT view scope is available for the regex filter.");return {...tree,children};
}
function regexCaptureGroupNumbers(pattern:string):number[] {
  let count=0,escaped=false,inClass=false;
  for(let i=0;i<pattern.length;i++){
    const ch=pattern[i];if(escaped){escaped=false;continue;}if(ch==="\\"){escaped=true;continue;}
    if(ch==="["&&!inClass){inClass=true;continue;}if(ch==="]"&&inClass){inClass=false;continue;}
    if(ch!=="("||inClass)continue;
    if(pattern[i+1]!=="?"){count++;continue;}
    if(pattern[i+2]==="<"&&pattern[i+3]!=="="&&pattern[i+3]!=="!")count++;
  }
  return Array.from({length:count},(_,i)=>i+1);
}
function regexDerivedSiblings(nodes:FctQueryNode[],pid:string):FctQueryNode[] {
  const found:FctQueryNode[]=[];
  for(const node of nodes){if(node.attributes.derive==="regex"&&node.attributes.pid===pid)found.push(node);found.push(...regexDerivedSiblings(node.children,pid));}
  return found;
}
export function NamedRegexCreateButton({relationship,propertyUri,sampleValues,editNode}:{relationship?:FctQueryNode;propertyUri:string;sampleValues:readonly FctResult[];editNode?:FctQueryNode}) {
  const {tree,replaceTree}=useFctQuery();
  const [open,setOpen]=useState(false),[tab,setTab]=useState<"match"|"derived">("match");
  const [name,setName]=useState(""),[matchPattern,setMatchPattern]=useState(""),[derivedPattern,setDerivedPattern]=useState("");
  const [captureNames,setCaptureNames]=useState<Record<number,string>>({}),[error,setError]=useState("");
  const captureGroups=useMemo(()=>regexCaptureGroupNumbers(derivedPattern),[derivedPattern]);
  const previewPattern=tab==="match"?matchPattern:derivedPattern;
  const preview=useMemo(()=>{
    if(!previewPattern.trim())return {error:"Enter a pattern to preview.",rows:[] as Array<{source:string;matched:boolean;captures:string[]}>};
    try{
      const expression=new RegExp(previewPattern);
      return {error:"",rows:sampleValues.slice(0,8).map(value=>{
        const source=value.title??value.uri;
        const match=expression.exec(source);
        expression.lastIndex=0;
        return {source,matched:Boolean(match),captures:match?match.slice(1).map(capture=>capture??""):[]};
      })};
    }catch(problem){
      return {error:problem instanceof Error?problem.message:"Invalid regular expression.",rows:[] as Array<{source:string;matched:boolean;captures:string[]}>};
    }
  },[previewPattern,sampleValues]);
  const close=()=>{setOpen(false);setError("");};
  const openEditor=()=>{
    setError("");
    if(editNode){
      const siblings=regexDerivedSiblings(tree.children,editNode.attributes.pid??"");
      setDerivedPattern(editNode.attributes.pattern??"");
      setCaptureNames(Object.fromEntries(siblings.map(node=>[Number(node.attributes.capture),node.attributes.label??""])));
      setTab("derived");
    }else setTab("match");
    setOpen(true);
  };
  const applyMatch=()=>{
    if(!name.trim()||!matchPattern.trim()){setError("Enter a name and a regular expression.");return;}
    if(matchPattern.length>2000||name.length>120){setError("Regex patterns must be under 2001 characters and names under 121.");return;}
    try{new RegExp(matchPattern);}catch(e){setError(e instanceof Error?e.message:"Invalid regex");return;}
    try{replaceTree(relationship?updateRegex(tree,relationship.id,{type:"add",name:name.trim(),pattern:matchPattern}):addRegexToUnboundFacet(tree,propertyUri,{type:"add",name:name.trim(),pattern:matchPattern}));close();setName("");setMatchPattern("");}
    catch(e){setError(e instanceof Error?e.message:String(e));}
  };
  const applyDerived=()=>{
    if(!relationship){setError("Select a property or role before creating derived facets.");return;}
    if(!derivedPattern.trim()){setError("Enter a regular expression.");return;}
    if(derivedPattern.length>2000){setError("Regex patterns must be under 2001 characters.");return;}
    try{new RegExp(derivedPattern);}catch(e){setError(e instanceof Error?e.message:"Invalid regex");return;}
    if(!captureGroups.length){setError("The pattern must contain at least one capturing group.");return;}
    if(captureGroups.length>9){setError("At most nine capture groups are supported.");return;}
    const missing=captureGroups.find(group=>!captureNames[group]?.trim());if(missing){setError(`Enter a name for Facet ${missing}.`);return;}
    try{
      if(editNode){
        const siblings=regexDerivedSiblings(tree.children,editNode.attributes.pid??"");
        const byCapture=new Map(siblings.map(node=>[node.attributes.capture??"",node]));
        if(siblings.length!==captureGroups.length||captureGroups.some(group=>!byCapture.has(String(group))))
          throw new Error("Keep the same number of capture groups when editing this derived facet.");
        let next=tree;
        for(const group of captureGroups){
          const node=byCapture.get(String(group))!;
          next=editRegexDerivedFacet(next,node.id,captureNames[group].trim(),"regex",derivedPattern,String(group),"",node.attributes.sourceValuePredicate??"");
        }
        replaceTree(next);
      }else{
        const stamp=Date.now().toString(36);
        const fields:DerivedRegexField[]=captureGroups.map(group=>({iri:`urn:maestro:derived:user-regex:${stamp}-${group}`,label:captureNames[group].trim(),pattern:derivedPattern,capture:String(group),mode:"regex"}));
        replaceTree(spawnRegexDerivedFacets(tree,relationship!.id,fields));
      }
      close();setDerivedPattern("");setCaptureNames({});
    }catch(e){setError(e instanceof Error?e.message:String(e));}
  };
  return <>
    <Tooltip><TooltipTrigger render={completeFacetButton(facetButtonFactory(editNode?<Pencil className="size-4"/>:<Regex className="size-4"/>),{"type":"button","onClick":openEditor,"aria-label":editNode?"Edit regex-derived facet":"Add regex filter or derived facets","className":"opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100"})}/><TooltipContent>{editNode?"Edit regex-derived facet":"Regex filter / capture-group facets"}</TooltipContent></Tooltip>
    <Dialog open={open} onOpenChange={setOpen}><DialogContent aria-label="Regular expression" className="w-full max-w-2xl space-y-3 p-4">
      <header className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold">Regular expression</h2><button type="button" aria-label="Cancel regex dialog" onClick={close}><X className="size-4"/></button></header>
      <Tabs value={tab} onValueChange={value=>{setTab(value as "match"|"derived");setError("");}}>
        <TabsList className={editNode?"w-full":"grid w-full grid-cols-2"}>{!editNode&&<TabsTrigger value="match">Match</TabsTrigger>}<TabsTrigger value="derived">Derived</TabsTrigger></TabsList>
        {!editNode&&<TabsContent value="match" className="space-y-3">
          <label className="block space-y-1 text-sm">Name<input className="w-full rounded border bg-background px-2 py-1.5" value={name} onChange={e=>setName(e.target.value)} maxLength={120} placeholder="e.g. University domains"/></label>
          <div className="space-y-1 text-sm"><label>Regex pattern</label><CodeBlock code={matchPattern} language="regex" filename="match.regex" editable onChange={setMatchPattern} className="h-36 w-full"/></div>
          <section className="space-y-2 rounded-md border p-3" aria-label="Match preview">
            <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold">Preview from facet values</h3><span className="text-xs text-muted-foreground">Sample of {Math.min(sampleValues.length,8)} / {sampleValues.length}</span></div>
            {preview.error?<p className="text-xs text-muted-foreground">{preview.error}</p>:preview.rows.length===0?<p className="text-xs text-muted-foreground">No facet values are available to preview.</p>:
              <ul className="space-y-1">{preview.rows.map((row,index)=><li key={index} className="flex min-w-0 items-start gap-2 text-xs">
                <span className={row.matched?"text-emerald-600 dark:text-emerald-400":"text-muted-foreground"}>{row.matched?"Match":"No match"}</span>
                <code className="min-w-0 break-all">{row.source}</code>
              </li>)}</ul>}
          </section>
          <p className="text-xs text-muted-foreground">New filters are saved unchecked. Check one in the facet list to apply it; multiple checked patterns use AND.</p>
        </TabsContent>}
        <TabsContent value="derived" className="space-y-3">
          <div className="space-y-1 text-sm"><label>Regex pattern with capture groups</label><CodeBlock code={derivedPattern} language="regex" filename="derived.regex" editable onChange={value=>{setDerivedPattern(value);setError("");}} className="h-36 w-full"/></div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{captureGroups.length} facet{captureGroups.length===1?"":"s"} detected</span><span>Facets 1–9 supported</span></div>
          {captureGroups.map(group=><label key={group} className="grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-2 text-sm"><span className="font-mono text-xs text-muted-foreground">Facet {group}</span><input className="min-w-0 rounded border bg-background px-2 py-1.5" value={captureNames[group]??""} onChange={e=>setCaptureNames(current=>({...current,[group]:e.target.value}))} maxLength={120} placeholder={group===1?"e.g. First name":"e.g. Last name"}/></label>)}
          {!editNode&&<section className="space-y-2 rounded-md border p-3" aria-label="Derived capture preview">
            <div className="flex items-center justify-between gap-2"><h3 className="text-xs font-semibold">Preview from facet values</h3><span className="text-xs text-muted-foreground">Sample of {Math.min(sampleValues.length,8)} / {sampleValues.length}</span></div>
            {preview.error?<p className="text-xs text-muted-foreground">{preview.error}</p>:preview.rows.length===0?<p className="text-xs text-muted-foreground">No facet values are available to preview.</p>:
              <ul className="space-y-2">{preview.rows.map((row,index)=><li key={index} className="min-w-0 space-y-1 text-xs">
                <code className="block break-all">{row.source}</code>
                {row.matched?<div className="grid grid-cols-[minmax(4rem,auto)_minmax(0,1fr)] gap-x-2 gap-y-1 pl-3">{captureGroups.map((group,captureIndex)=><Fragment key={group}><span className="text-muted-foreground">{captureNames[group]?.trim()||`Facet ${group}`}</span><code className="break-all">{row.captures[captureIndex]||"—"}</code></Fragment>)}</div>:<span className="pl-3 text-muted-foreground">No match</span>}
              </li>)}</ul>}
          </section>}
          {!editNode&&!relationship&&<p className="text-xs text-muted-foreground">Select a property or role to create derived facets.</p>}
          <p className="text-xs text-muted-foreground">Each named capture becomes a separate derived facet; the source facet remains unchanged.</p>
        </TabsContent>
      </Tabs>
      {error&&<ErrorDetails prefix="Facet regex" error={error}/>}
      <DialogFooter className="-mx-4 -mb-4"><button className="rounded border px-3 py-1.5 text-sm hover:bg-accent" onClick={close}>Cancel</button>
        {tab==="match"?<button className="rounded bg-primary px-3 py-1.5 text-sm text-primary-foreground" onClick={applyMatch}>Save match</button>
          :<button className="rounded bg-primary px-3 py-1.5 text-sm text-primary-foreground" disabled={(!editNode&&!relationship)||!captureGroups.length||captureGroups.length>9} onClick={applyDerived}>{editNode?"Save changes":"Create derived facets"}</button>}
      </DialogFooter>
    </DialogContent></Dialog>
  </>;
}
export function NamedRegexList({relationship}:{relationship:FctQueryNode}) {
  const {tree,replaceTree}=useFctQuery();
  const regexes=relationship.children.filter(node=>node.name==="value"&&node.attributes.op==="regex"&&node.attributes.name);
  if(!regexes.length)return null;
  return <div className="mb-2 space-y-1 border-b px-1 pb-2" aria-label="Saved regex filters">
    {regexes.map(node=><label key={node.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs hover:bg-accent/50">
      <input type="checkbox" checked={node.attributes.enabled==="true"} onChange={event=>replaceTree(updateRegex(tree,relationship.id,{type:"toggle",id:node.id,enabled:event.target.checked}))} aria-label={`Apply regex ${node.attributes.name}`}/>
      <Tooltip><TooltipTrigger render={<span className="truncate" title={node.attributes.name}>{node.attributes.name}</span>}/><TooltipContent><code className="break-all">{node.text}</code></TooltipContent></Tooltip>
    </label>)}
  </div>;
}
