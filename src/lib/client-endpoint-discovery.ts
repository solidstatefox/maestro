"use client";
import { fctProjectPage, type Projection, type ProjectedRecord } from "./fct-client";
import { validGraphServerUrl } from "./graph-server-directory";
import type { EndpointOption } from "@/canvas/top/appbar";

const SD = "http://www.w3.org/ns/sparql-service-description#";
const DCAT = "http://www.w3.org/ns/dcat#";
const DCT = "http://purl.org/dc/terms/";
const SCHEMA = "https://schema.org/";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const RDFS_LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
export type GraphServerPageItem = {uri:string; title?:string; termType?:string};
export type CardSummary = {endpoint:string[]; languages:string[]; capabilities:string[]; inputFormats:string[]; resultFormats:string[]};
export type GraphServerApplicability = "applicable" | "not-applicable" | "unknown";
export type GraphServerRow = {types:string[]; applicability:GraphServerApplicability; uri:string; title:string; endpoint:string; description:string; services:string[]; standards:string[]; datasets:string[]; datasetLabels:string[]; endpointId:string; group:string; likelySparql:boolean; endpointAlternatives?:{endpoint:string;endpointId:string}[]; summary?:CardSummary; inheritedEndpoint?:boolean; metadataError?:string};
export type EndpointCandidate = {endpoint:string; title:string; services:string[]; standards:string[]; likelySparql:boolean; description?:string};
const projections: Projection[] = [RDF_TYPE, SCHEMA+"url", SCHEMA+"description", RDFS_LABEL,
  DCAT+"endpointURL", DCAT+"accessURL", SD+"endpoint", SD+"supportedLanguage", DCT+"title", DCT+"description", DCT+"conformsTo"].map(property => ({property,direction:"forward"}));
const distinct = (items:string[]) => [...new Set(items.filter(Boolean))];
const normalized = (value:string) => validGraphServerUrl(value);
const configuredFor = (url:string, registry:readonly EndpointOption[]) => registry.find(option => normalized(option.url) === url);
function nativeRegistration(row:GraphServerPageItem, registry:readonly EndpointOption[]) {
  const exact = registry.find(option => option.url === row.uri || option.id === row.uri || row.uri.endsWith(`#endpoint-${encodeURIComponent(option.url)}`));
  if (exact) return exact;
  const labels=row.title ? registry.filter(option=>option.label.trim().toLowerCase()===row.title!.trim().toLowerCase()) : [];
  return labels.length===1 ? labels[0] : undefined;
}
/** All rows come from the current FCT page. DCAT metadata is mapped to the
 * existing schema:EntryPoint card contract, never a second result population.
 * A catalog resource URI is provenance, not the URL of a SPARQL server. */
export function normalizeGraphServerPage(page:readonly GraphServerPageItem[], records:readonly ProjectedRecord[], registry:readonly EndpointOption[], dcat:boolean, summaries:ReadonlyMap<string,CardSummary>=new Map(), acceptedClasses:readonly string[]=[], completeTypeEvidence=true):GraphServerRow[] {
  const byUri=new Map(records.map(record=>[record.uri,record]));
  const rows:GraphServerRow[]=[];
  for(const item of page) {
    const isResource=!item.termType || item.termType==="uri";
    const record=isResource?byUri.get(item.uri):undefined;
    const terms=(property:string)=>record?.properties.get(property)??[];
    const values=(property:string)=>terms(property).map(term=>term.value);
    const preferred=(property:string)=>{const all=terms(property).filter(term=>term.value.trim());return (all.find(term=>term.lang==='en'||term.lang?.startsWith('en-'))??all.find(term=>!term.lang)??all[0])?.value.trim()??'';};
    const types=distinct(terms(RDF_TYPE).filter(term=>term.type==="uri" || (!term.type && /^[a-z][a-z0-9+.-]*:/i.test(term.value))).map(term=>term.value));
    const applicability:GraphServerApplicability = !completeTypeEvidence || !acceptedClasses.length || !types.length ? "unknown" : types.some(type=>acceptedClasses.includes(type)) ? "applicable" : "not-applicable";
    const dcatUrls=distinct([...values(DCAT+'endpointURL'),...values(DCAT+'accessURL')].map(value=>normalized(value)??''));
    const sdUrls=distinct(values(SD+'endpoint').map(value=>normalized(value)??''));
    const summary=isResource?summaries.get(item.uri):undefined;
    const sdService=types.includes(SD+'Service')||sdUrls.length>0;
    const native=types.includes(SCHEMA+'EntryPoint');
    const registration=native?nativeRegistration(item,registry):undefined;
    const assertedNativeUrls=distinct(values(SCHEMA+'url').map(value=>normalized(value)??''));
    const nativeUrls=native?(assertedNativeUrls.length?assertedNativeUrls:distinct([normalized(registration?.url??item.uri)??''])):[];
    const urls=distinct([...sdUrls,...dcatUrls,...nativeUrls,...(summary?.endpoint??[]).map(value=>normalized(value)??'')]);
    const inheritedEndpoint=!!urls[0]&&!sdUrls.includes(urls[0])&&!dcatUrls.includes(urls[0])&&!nativeUrls.includes(urls[0]);
    const title=preferred(DCT+'title')||preferred(RDFS_LABEL)||item.title||item.uri;
    const description=preferred(DCT+'description')||preferred(SCHEMA+'description');
    const standards=distinct([...values(DCT+'conformsTo'),...values(SD+'supportedLanguage')]);
    const datasets=distinct(values(DCAT+'servesDataset'));
    // A service resource is a result row, not an endpoint identity. Keep its
    // page position even if another service has the exact same endpoint URL.
    // A service uses the first valid endpoint as its primary action. Additional
    // SD endpoint actions remain on that same card; no extra result cards.
    const endpoint=urls[0]??'';
    const option=endpoint&&applicability==="applicable"?configuredFor(endpoint,registry):undefined;
    rows.push({types,applicability,uri:item.uri,title:dcat?title||option?.label||endpoint||item.uri:option?.label||title||endpoint||item.uri,endpoint,description,
      services:isResource?[item.uri]:[],standards,datasets,datasetLabels:[],endpointId:option?.id??'',group:option?.group??'',
      likelySparql:Boolean(endpoint)&&(native||sdService||inheritedEndpoint||/sparql/i.test(endpoint)||standards.some(value=>/sparql/i.test(value))),
      summary,inheritedEndpoint,
      ...(sdService||summary?.endpoint.length?{endpointAlternatives:urls.filter(url=>url!==endpoint).map(url=>({endpoint:url,endpointId:applicability==="applicable"?configuredFor(url,registry)?.id??'':''}))}:{})});
  }
  return rows;
}
/** Select an evidenced matching endpoint on its existing card, without changing
 * Results membership or order. Never promote a muted resource or insert a row. */
export function selectPageGraphServer(rows:readonly GraphServerRow[],selected:EndpointOption|undefined):GraphServerRow[] {
  const endpoint=selected&&normalized(selected.url);
  if(!selected||!endpoint)return [...rows];
  const eligible=(row:GraphServerRow)=>row.applicability==="applicable";
  const direct=rows.findIndex(row=>eligible(row)&&row.endpoint===endpoint&&!row.inheritedEndpoint);
  const index=direct>=0?direct:rows.findIndex(row=>eligible(row)&&row.endpoint===endpoint);
  if(index>=0)return rows.map((row,i)=>i===index?{...row,endpointId:selected.id,group:selected.group}:row);
  const alternativeIndex=rows.findIndex(row=>eligible(row)&&row.endpointAlternatives?.some(item=>item.endpoint===endpoint));
  return rows.map((row,i)=>i===alternativeIndex?{...row,endpoint,endpointId:selected.id,group:selected.group,
    endpointAlternatives:[...(row.endpoint?[{endpoint:row.endpoint,endpointId:row.endpointId}]:[]),...(row.endpointAlternatives??[]).filter(item=>item.endpoint!==endpoint)]}:row);
}
const visibleDatasetLimit=3;
function datasetFallback(uri:string):string {
  if(uri.length<=64)return uri;
  try {const url=new URL(uri);return `${url.hostname}/…/${uri.slice(-32)}`;}catch{return `${uri.slice(0,30)}…${uri.slice(-24)}`;}
}
export function compactDatasetLabels(row:GraphServerRow):string {
  const labels=(row.datasetLabels.length?row.datasetLabels:row.datasets.slice(0,visibleDatasetLimit).map(datasetFallback)).map(label=>label.length>150?`${label.slice(0,149)}…`:label);
  const more=row.datasets.length-labels.length;
  return labels.join(' · ')+(more>0?` · +${more} more`: '');
}

/** Preserve the existing FCT projection for core card fields. Optional high-level
 * summary evidence is page scoped; dataset counts are acquired separately. */
export async function projectGraphServerPage(liveXml:string,page:readonly GraphServerPageItem[],registry:readonly EndpointOption[],dcat:boolean,signal:AbortSignal,readSummary?:(uris:readonly string[],signal:AbortSignal)=>Promise<ReadonlyMap<string,CardSummary>>,onSummaryError?:(error:unknown)=>void,onProjectionIncomplete?:(message:string)=>void,acceptedClasses:readonly string[]=[]):Promise<GraphServerRow[]> {
  signal.throwIfAborted();
  let records:ProjectedRecord[]=[];
  const uris=distinct(page.filter(row=>!row.termType || row.termType==="uri").map(row=>row.uri));
  let completeTypeEvidence=true;
  if(uris.length)try{records=await fctProjectPage(liveXml,uris,projections,signal,false,false,{tab:"view",ribbon:"perspectives:gttp://ggg.maestro.ecosys/shacl/provider/entrypoint"},message=>{completeTypeEvidence=false;onProjectionIncomplete?.(message);});}catch(error){signal.throwIfAborted();completeTypeEvidence=false;if(!onSummaryError)throw error;onSummaryError(error);}
  signal.throwIfAborted();
  let summaries:ReadonlyMap<string,CardSummary>=new Map();
  if(readSummary&&uris.length){try {summaries=await readSummary(uris,signal);}catch (error) {signal.throwIfAborted();onSummaryError?.(error); /* optional metadata must not erase the page */}}
  signal.throwIfAborted();
  return normalizeGraphServerPage(page,records,registry,dcat,summaries,acceptedClasses,completeTypeEvidence);
}
