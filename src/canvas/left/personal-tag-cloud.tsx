"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cachedFetchFct } from "@/lib/client-query-cache";
import { readFctResponse } from "@/canvas/utils/fct-response";
import { serializeFctQuery } from "@/lib/fct-query-api";
import { compileFctXmlToSparql } from "@/lib/fct-sparql-translator";
import { createCooccurringPropertyWidgetQuery } from "@/lib/fct-query-derived";
import { toLabel } from "@/lib/uri-labels";
import { groupValueBinding, distinctFacetValues, countedFacetValues, facetMembershipCount, type FctResult } from "@/canvas/utils/fct-response";
import type { FctQueryTree, FctQueryNode } from "@/lib/fct-query-api";
import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import { useFacetProviderRendered } from "@/canvas/diagnostics/facet-provider-progress";

/** Provider TTL supplies the complete XSLT view. This component supplies
 * query inputs and term-toggle events; React does not render Tag Cloud markup. */
export function PersonalTagCloud({ property, values, tree, selected, enabled, busy, stylesheet, onChange, onInspectorQuery }: {
  property: string; values: FctResult[]; tree: FctQueryTree; selected?: FctQueryNode;
  enabled: boolean; busy: boolean; stylesheet: string;
  onChange: (value: ReturnType<typeof groupValueBinding>, enabled: boolean) => void;
  onInspectorQuery?: (query: string | undefined) => void;
}) {
  const projectionXml = useMemo(() => selected?.children.some(node => node.name === "value")
    ? serializeFctQuery(createCooccurringPropertyWidgetQuery(tree, property, selected.id)) : "",
    [tree, property, selected]);
  const inspectorSparql = useMemo(() => {
    if (!projectionXml) return undefined;
    try { return compileFctXmlToSparql(projectionXml).query; }
    catch (error) { return `# Unable to compile co-occurring Tag Cloud query: ${error instanceof Error ? error.message : String(error)}`; }
  }, [projectionXml]);
  useEffect(() => { onInspectorQuery?.(enabled ? inspectorSparql : undefined); },
    [enabled, inspectorSparql, onInspectorQuery]);
  const [cooccurrence, setCooccurrence] = useState<{ key: string; values: FctResult[] | null; error: string }>(
    { key: "", values: null, error: "" });
  const cooccurrenceKey = enabled ? projectionXml : "";
  useEffect(() => {
    if (!cooccurrenceKey) return;
    const controller = new AbortController();
    setCooccurrence(current => current.key === cooccurrenceKey
      ? { ...current, error: "" } : { key: cooccurrenceKey, values: null, error: "" });
    void (async () => {
      try {
        const response = await cachedFetchFct("/proxy/api/fct", { method: "POST", cache: "no-store",
          headers: {"x-maestro-view-tab":"shared","x-maestro-view-ribbon":"query","Content-Type":"text/xml; charset=utf-8","X-Maestro-Query-Label":"TagCloud:cooccurring-values"},
          body: projectionXml, signal: controller.signal });
        const data = await readFctResponse(response);
        if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
        if (!controller.signal.aborted) setCooccurrence({key:cooccurrenceKey,values:countedFacetValues(data.results??[]),error:""});
      } catch(error) {
        if (!controller.signal.aborted) setCooccurrence(current=>current.key===cooccurrenceKey
          ? {...current,error:error instanceof Error?error.message:"Co-occurring tags request failed"}:current);
      }
    })();
    return ()=>controller.abort();
  },[cooccurrenceKey,projectionXml]);
  const cooccurring=cooccurrence.key===cooccurrenceKey?cooccurrence.values:null;
  const cooccurringError=cooccurrence.key===cooccurrenceKey?cooccurrence.error:"";
  const shownValues=useMemo(()=>distinctFacetValues([...values,...(cooccurring??[])]),[cooccurring,values]);
  // The provider stylesheet owns selection matching and visibility filtering.
  // TypeScript supplies the selected query terms and the raw facet-value data.
  const selectedValues=(selected?.children??[]).filter(node=>node.name==="value"&&Boolean(node.text));
  const items=shownValues.map(value=>({
    value,count:facetMembershipCount(value),
    label:value.termType==="uri"?toLabel(value.uri,"OBJECT"):value.title||value.uri
  }));
  const inputXml=useMemo(()=>{
    const esc=(value:string)=>value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
    const selectedXml=selectedValues.map(node=>{
      const lang=node.attributes["xml:lang"]??"";
      const datatype=node.attributes.datatype??(lang?"":"string");
      return `<value text="${esc(node.text??"")}" datatype="${esc(datatype)}" lang="${esc(lang)}"/>`;
    }).join("");
    const itemXml=items.map((item,index)=>{
      const value=item.value;
      const datatype=value.datatype??(value.lang?"":value.termType==="uri"?"uri":"string");
      return `<item index="${index}" uri="${esc(value.uri)}" label="${esc(item.label)}" count="${typeof item.count==="number"?item.count:""}" datatype="${esc(datatype)}" lang="${esc(value.lang??"")}"/>`;
    }).join("");
    return `<facet busy="${busy?"true":"false"}"><error>${esc(cooccurringError)}</error><selected>${selectedXml}</selected>${itemXml}</facet>`;
  },[busy,cooccurringError,items,selectedValues]);
  const renderKey=`${stylesheet}|${inputXml}`;
  const [rendered,setRendered]=useState<{key:string;html:string;error:string}>({key:"",html:"",error:""});
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!stylesheet)return;
    const controller=new AbortController();
    void transformWithMaestroSaxon(stylesheet,inputXml,{signal:controller.signal})
      .then(html=>{if(!controller.signal.aborted)setRendered({key:renderKey,html,error:""});})
      .catch(error=>{if(!controller.signal.aborted)setRendered({key:renderKey,html:"",error:error instanceof Error?error.message:String(error)});});
    return ()=>controller.abort();
  },[stylesheet,inputXml,renderKey]);
  useEffect(()=>{
    const node=root.current;if(!node)return;
    const activate=(event:MouseEvent)=>{
      const button=(event.target as Element|null)?.closest?.("button[data-index]");
      if(!button||!node.contains(button)||busy)return;
      const index=Number(button.getAttribute("data-index"));
      if(Number.isInteger(index)&&index>=0&&index<items.length){
        const item=items[index];onChange(groupValueBinding(item.value),!item.selected);
      }
    };
    node.addEventListener("click",activate);
    return ()=>node.removeEventListener("click",activate);
  },[items,busy,onChange]);
  useFacetProviderRendered(!busy&&(!cooccurrenceKey||cooccurring!==null||Boolean(cooccurringError)));
  if(rendered.key!==renderKey)return <div role="status" className="px-1 py-2 text-xs text-muted-foreground">Rendering Tag Cloud…</div>;
  if(rendered.error)return <div role="alert" className="px-1 py-2 text-xs text-destructive">{rendered.error}</div>;
  return <div ref={root} className="min-w-0" dangerouslySetInnerHTML={{__html:rendered.html}}/>;
}
