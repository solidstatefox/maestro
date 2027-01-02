"use client";
import {personalContext,askPersonal,type PersonalContext,type PersonalRows} from './client-personal-sparql';
import {readPersonalGraphs,measurePersonalGraph,parseGraphStatistics,refreshPersonalGraphStatistics,measureStatisticsWithFallback,type GraphMeasurement} from './client-personal-graph-manager';
import {foregroundSparqlTransport} from './app-lifecycle/foreground-sparql';
import type {MaestroQueryScope} from './app-lifecycle/query-view-ownership';
import {GRAPH,resolveGraph} from '../constants';
import {validGraphServerUrl} from './graph-server-directory';
import {isValidRdfIri} from './rdf-iri';
import {graphServerTree,type PersonalGraphCount,type GraphStatistics} from './personal-graph-tree';
import {createSparqlBuilder} from './sparql-builder';
const SD='http://www.w3.org/ns/sparql-service-description#',VOID='http://rdfs.org/ns/void#';
export const GRAPH_PAGE_SIZE=1000;
const iri=(s:string)=>{if(!isValidRdfIri(s)||/[\s<>"{}|^`\\]/.test(s))throw new Error('Invalid RDF IRI.');return `<${s}>`;};
export type GraphServerInventoryContext={endpoint:string;personal?:PersonalContext;notice?:string};
/** A directory assertion is classification, not a credential or permission grant. */
export function personalServerAsk(base:string,endpoint:string){return createSparqlBuilder().buildQuery({kind:"ask",where:[`GRAPH ${iri(resolveGraph(GRAPH.GRAPH_SERVERS,base))} { ?entry a <gttp://ggg.maestro.ecosys/ns/ui#PersonalGraphServer> ; <https://schema.org/url> ${iri(endpoint)} . }`]});}
export async function graphServerInventoryContext(endpoint:string,signal:AbortSignal,scope:MaestroQueryScope):Promise<GraphServerInventoryContext>{
 const url=validGraphServerUrl(endpoint);if(!url)throw new Error('Select a graph server.');
 let ctx:PersonalContext;try{ctx=await personalContext();}catch{signal.throwIfAborted();return {endpoint:url};}
 signal.throwIfAborted();
 const read=validGraphServerUrl(ctx.session.graphStore),auth=validGraphServerUrl(ctx.addr.slice(ctx.addr.lastIndexOf('@')+1));
 // Registry lookups use only the current authenticated store, never the selected remote endpoint.
 let registered=false;
 try{registered=await askPersonal(personalServerAsk(ctx.base,url===auth&&read?read:url),ctx,signal,'GraphManager:PersonalServer',scope);}catch(e){signal.throwIfAborted();if(url===read||url===auth)throw e;return {endpoint:url,notice:'Personal server classification unavailable; read-only.'};}
 signal.throwIfAborted();
 if(registered&&(url===read||url===auth))return {endpoint:url,personal:ctx};
 return {endpoint:url,notice:registered?'Registered personal server has no matching authenticated session; read-only.':undefined};
}
/** Published SD/VoID metadata, not a global quad-store enumeration. A VoID
 * dataset URI or URI-space pattern alone is not evidence of a named graph. */
const publishedPattern=(endpoint:string)=>`?service sd:endpoint ${iri(endpoint)} ; (sd:availableGraphs|sd:defaultDataset) ?collection .
 ?collection sd:namedGraph ?entry . ?entry sd:name ?g . FILTER(isIRI(?g))`;
const builder=createSparqlBuilder();
const pageOffset=(offset:number)=>{if(!Number.isSafeInteger(offset)||offset<0)throw new Error('Invalid graph page offset.');return offset;};
export function publishedGraphIdentitiesSelect(endpoint:string,offset=0){return builder.buildQuery({kind:"select",distinct:true,projections:["?g"],prefixes:[{prefix:"sd",iri:SD},{prefix:"void",iri:VOID}],where:[publishedPattern(endpoint)],orderBy:["?g"],limit:GRAPH_PAGE_SIZE,offset:pageOffset(offset)});}
export function publishedNamedGraphsSelect(endpoint:string,targets:readonly string[]){return builder.buildQuery({kind:"select",distinct:true,projections:["?g","?n","?ns","?np","?no"],prefixes:[{prefix:"sd",iri:SD},{prefix:"void",iri:VOID}],where:[`VALUES ?g { ${targets.map(iri).join(" ")} }`,publishedPattern(endpoint),"OPTIONAL { ?entry sd:graph ?description . }","BIND(COALESCE(?description,?g) AS ?stats)","OPTIONAL { ?stats void:triples ?n . }","OPTIONAL { ?stats void:distinctSubjects ?ns . }","OPTIONAL { ?stats void:properties ?np . }","OPTIONAL { ?stats void:distinctObjects ?no . }"],orderBy:["?g"]});}
export function publicGraphStatisticsSelect(target:string){return builder.buildQuery({kind:"select",projections:["(COUNT(*) AS ?n)","(COUNT(DISTINCT ?s) AS ?ns)","(COUNT(DISTINCT ?p) AS ?np)","(COUNT(DISTINCT ?o) AS ?no)"],where:[`GRAPH ${iri(target)} { ?s ?p ?o . }`]});}
async function publicSelect(endpoint:string,query:string,signal:AbortSignal,scope:MaestroQueryScope,onIncomplete?:(message:string)=>void):Promise<PersonalRows>{
 signal.throwIfAborted();const response=await foregroundSparqlTransport(scope)('/proxy/api/sparql',{method:'POST',signal,headers:{'Content-Type':'application/json','Accept':'application/json','x-maestro-debug-source':'urn:maestro:component:GraphManager','x-maestro-debug-component':'GraphManager','x-maestro-component-retry':'1'},body:JSON.stringify({addr:`@${endpoint}`,query})});
 const text=await response.text();let data:{incomplete?:boolean;results?:{bindings?:PersonalRows}};
 try{data=JSON.parse(text);}catch{throw new Error(`Graph Manager public SPARQL HTTP ${response.status}: invalid response.\n${query}\n${text}`);}
 if(!response.ok)throw new Error(`Graph Manager public SPARQL HTTP ${response.status}: failed response.\n${query}\n${text}`);
 const partial=data.incomplete===true||response.status===206||response.headers.get('X-Maestro-Incomplete')==='true'||response.headers.get('X-Maestro-Upstream-SQL-State')==='S1TAT';
 if(partial){const message=`Graph Manager public SPARQL HTTP ${response.status}: incomplete response.\n${response.headers.get('X-Maestro-Upstream-SQL-Message')??''}\n${query}\n${text}`;if(!onIncomplete)throw new Error(message);signal.throwIfAborted();onIncomplete(message);}
 if(!Array.isArray(data.results?.bindings))throw new Error(`Graph Manager public SPARQL HTTP ${response.status}: invalid bindings.\n${query}\n${text}`);
 signal.throwIfAborted();return data.results.bindings;
}
export function parsePublishedNamedGraphs(endpoint:string,rows:PersonalRows,incomplete=false):PersonalGraphCount[]{
 const result=new Map<string,PersonalGraphCount>();
 for(const row of rows){const g=row.g?.value;if(row.g?.type!=='uri'||!g||!isValidRdfIri(g))throw new Error('Invalid published named graph.');
  const next:PersonalGraphCount=result.get(g)??{iri:g,count:null,subjects:null,predicates:null,objects:null,...(incomplete?{incomplete:true}:{})};
  for(const [key,v] of [['count','n'],['subjects','ns'],['predicates','np'],['objects','no']] as const){const term=row[v];if(!term)continue;const value=Number(term.value);if(!['literal','typed-literal'].includes(term.type??'')||!/^\+?\d+$/.test(term.value??'')||term['xml:lang']||!Number.isSafeInteger(value)||value<0)throw new Error('Invalid published VoID statistic.');if(next[key]!==null&&next[key]!==undefined&&next[key]!==value)throw new Error('Conflicting published VoID statistics.');next[key]=value;}
  result.set(g,next);
 }const graphs=[...result.values()];graphServerTree(endpoint,graphs);return graphs;
}
export const boundedPublicDiscoverySelect=(offset=0)=>builder.buildQuery({kind:"select",distinct:true,projections:["?g"],where:["GRAPH ?g { ?s ?p ?o . }","FILTER(isIRI(?g))"],orderBy:["?g"],limit:GRAPH_PAGE_SIZE,offset:pageOffset(offset)});
/** Page identities, not joined metadata rows. Never silently accept overlaps,
 * missing hydration, incomplete transport responses or an overfull page. */
export async function readGraphServerInventory(c:GraphServerInventoryContext,signal:AbortSignal,scope:MaestroQueryScope,allowDiscovery=false,onPage?:(rows:PersonalGraphCount[])=>void,onIncomplete?:(message:string)=>void){
 if(c.personal)return readPersonalGraphs(c.personal,signal,scope,onIncomplete);
 let incomplete=false;const report=onIncomplete?(message:string)=>{incomplete=true;onIncomplete(message);}:undefined;
 const readPages=async(published:boolean)=>{
  const result:PersonalGraphCount[]=[],seen=new Set<string>();
  for(let offset=0;;offset+=GRAPH_PAGE_SIZE){
   signal.throwIfAborted();
   const bindings=await publicSelect(c.endpoint,published?publishedGraphIdentitiesSelect(c.endpoint,offset):boundedPublicDiscoverySelect(offset),signal,scope,report);
   const identities=parsePublishedNamedGraphs(c.endpoint,bindings,incomplete);
   if(bindings.length>GRAPH_PAGE_SIZE||identities.length!==bindings.length||identities.some(g=>seen.has(g.iri)))throw new Error('Invalid or overlapping named graph inventory page.');
   if(!identities.length)break;
   let rows=identities;
   if(published){
    // Bound request size even for long IRIs; hydrate in smaller chunks of the
    // same 1000-identity page. No OFFSET on multivalued metadata bindings.
    rows=[];
    for(let start=0;start<identities.length;){
     const targets:string[]=[];let length=0;
     while(start<identities.length&&targets.length<100&&length+identities[start].iri.length+3<=90000){const target=identities[start++].iri;targets.push(target);length+=target.length+3;}
     if(!targets.length)throw new Error('Graph IRI exceeds metadata query budget.');
     const hydrated=parsePublishedNamedGraphs(c.endpoint,await publicSelect(c.endpoint,publishedNamedGraphsSelect(c.endpoint,targets),signal,scope,report),incomplete);
     if((!incomplete&&hydrated.length!==targets.length)||hydrated.some(g=>!targets.includes(g.iri)))throw new Error('Incomplete named graph metadata page.');
     const byIri=new Map(hydrated.map(row=>[row.iri,row]));rows.push(...targets.map(iri=>byIri.get(iri)??{iri,count:null,subjects:null,predicates:null,objects:null}));
    }
   }
   rows.forEach(g=>seen.add(g.iri));result.push(...rows);
   signal.throwIfAborted();onPage?.([...result]);
   if(incomplete||identities.length<GRAPH_PAGE_SIZE)break;
  }
  return result;
 };
 const published=await readPages(true);
 return incomplete||published.length||!allowDiscovery?published:readPages(false);
}
export async function measureGraphServerGraph(c:GraphServerInventoryContext,target:string,signal:AbortSignal,scope:MaestroQueryScope,persistIndex=false):Promise<Required<GraphStatistics>>{return c.personal?measurePersonalGraph(c.personal,target,signal,scope,persistIndex):parseGraphStatistics(await publicSelect(c.endpoint,publicGraphStatisticsSelect(target),signal,scope));}

/** Combined fast path, then at most four independent reads on incomplete
 * aggregates. The caller keeps the row-local diagnostic and cached values. */
export async function refreshGraphServerStatistics(c:GraphServerInventoryContext,target:string,previous:GraphStatistics,signal:AbortSignal,scope:MaestroQueryScope,persistIndex=false):Promise<GraphMeasurement>{
 if(c.personal)return refreshPersonalGraphStatistics(c.personal,target,previous,signal,scope,persistIndex);
 const pattern=`GRAPH ${iri(target)} { ?s ?p ?o . }`;
 return measureStatisticsWithFallback((q,onIncomplete)=>publicSelect(c.endpoint,q,signal,scope,onIncomplete),pattern,previous,signal);
}
