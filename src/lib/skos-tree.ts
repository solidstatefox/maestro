import {compileFctScopeToSparql} from "./fct-sparql-translator";
import {splitCompiledSelect} from "./provider-fct-context";
import {parseFctExecutionAddress} from "./fct-execution-address";

export const SKOS="http://www.w3.org/2004/02/skos/core#";
const RDFS="http://www.w3.org/2000/01/rdf-schema#";
const RDF="http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const PREF_LABEL=SKOS+"prefLabel";
const validIri=(value:string)=>/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^`\\\\]+$/.test(value);

export type SkosConcept=Readonly<{iri:string;label:string;schemes:readonly string[];explicitTop:boolean}>;
export type SkosHierarchy=Readonly<{
 concepts:ReadonlyMap<string,SkosConcept>;
 schemeLabels:ReadonlyMap<string,string>;
 parents:ReadonlyMap<string,readonly string[]>;
 children:ReadonlyMap<string,readonly string[]>;
 roots:readonly string[];
 cycleEdges:readonly Readonly<{parent:string;child:string}>[];
}>;
export type SkosNumericValue=Readonly<{sampleId:string;value:number}>;
export type SkosNumericCell=Readonly<{count:number;sum:number;min:number|null;max:number|null;values:readonly SkosNumericValue[]}>;
export type SkosNumericRollups=ReadonlyMap<string,ReadonlyMap<string,SkosNumericCell>>;
export type SkosAggregateCard=Readonly<{id:string;label:string;expression:string}>;

const freezeMap=<K,V>(map:Map<K,V>)=>map as ReadonlyMap<K,V>;

/** Build a multi-parent SKOS hierarchy. Transitive-only edges are retained only
 * when no direct broader/narrower path already establishes that ancestry. */
export function buildSkosHierarchy(input:ReadonlyArray<{subject:string;predicate:string;object:string;label?:string}>,additionalConcepts:readonly string[]=[]):SkosHierarchy{
 const schemeNodes=new Set<string>(),schemeLabels=new Map<string,string>();
 for(const row of input){
  if(row.predicate===SKOS+"hasTopConcept"&&validIri(row.subject))schemeNodes.add(row.subject);
  if(row.predicate===SKOS+"topConceptOf"&&validIri(row.object))schemeNodes.add(row.object);
  if(row.predicate===RDF+"type"&&row.object===SKOS+"ConceptScheme"&&validIri(row.subject))schemeNodes.add(row.subject);
 }
 const labels=new Map<string,string>(),schemes=new Map<string,Set<string>>(),top=new Set<string>();
 const direct=new Map<string,Set<string>>(),transitive=new Map<string,Set<string>>(),concepts=new Set<string>();
 const add=(map:Map<string,Set<string>>,parent:string,child:string)=>{const values=map.get(parent)??new Set<string>();values.add(child);map.set(parent,values);};
 for(const row of input){
  if(!validIri(row.subject))continue;
  if(row.predicate===RDFS+"label"||row.predicate===PREF_LABEL){if(schemeNodes.has(row.subject)){if(row.label&&(!schemeLabels.has(row.subject)||row.predicate===PREF_LABEL))schemeLabels.set(row.subject,row.label);}else{concepts.add(row.subject);if(row.label&&(!labels.has(row.subject)||row.predicate===PREF_LABEL))labels.set(row.subject,row.label);}continue;}
  if(row.predicate===RDF+"type"&&row.object===SKOS+"ConceptScheme")continue;
  if(!validIri(row.object))continue;
  if(row.predicate===SKOS+"broader"){concepts.add(row.subject);concepts.add(row.object);add(direct,row.object,row.subject);}
  else if(row.predicate===SKOS+"narrower"){concepts.add(row.subject);concepts.add(row.object);add(direct,row.subject,row.object);}
  else if(row.predicate===SKOS+"broaderTransitive"){concepts.add(row.subject);concepts.add(row.object);add(transitive,row.object,row.subject);}
  else if(row.predicate===SKOS+"narrowerTransitive"){concepts.add(row.subject);concepts.add(row.object);add(transitive,row.subject,row.object);}
  else if(row.predicate===SKOS+"inScheme"){concepts.add(row.subject);const set=schemes.get(row.subject)??new Set<string>();set.add(row.object);schemes.set(row.subject,set);}
  else if(row.predicate===SKOS+"hasTopConcept"){top.add(row.object);concepts.add(row.object);const set=schemes.get(row.object)??new Set<string>();set.add(row.subject);schemes.set(row.object,set);}
  else if(row.predicate===SKOS+"topConceptOf"){top.add(row.subject);concepts.add(row.subject);const set=schemes.get(row.subject)??new Set<string>();set.add(row.object);schemes.set(row.subject,set);}
 }
 for(const iri of additionalConcepts)if(validIri(iri)&&!schemeNodes.has(iri))concepts.add(iri);
 const parents=new Map<string,Set<string>>(),children=new Map<string,Set<string>>();
 for(const [parent,values] of direct)for(const child of values){add(children,parent,child);add(parents,child,parent);}
 const directReachable=(start:string,target:string)=>{const seen=new Set<string>(),stack=[start];while(stack.length){const current=stack.pop()!;if(current===target)return true;if(seen.has(current))continue;seen.add(current);for(const child of children.get(current)??[])stack.push(child);}return false;};
 for(const [parent,values] of transitive)for(const child of values){
  if(directReachable(parent,child)||directReachable(child,parent))continue;
  add(children,parent,child);add(parents,child,parent);
 }
 const schemesByConcept=new Map<string,readonly string[]>([...schemes].map(([iri,values])=>[iri,[...values].sort()]));
 const nodes=new Map<string,SkosConcept>();
 for(const iri of concepts)nodes.set(iri,Object.freeze({iri,label:labels.get(iri)||iri,schemes:schemesByConcept.get(iri)??[],explicitTop:top.has(iri)}));
 const roots=[...concepts].filter(iri=>top.has(iri)||!(parents.get(iri)?.size)).sort();
 const reachable=new Set<string>(),mark=(iri:string)=>{if(reachable.has(iri))return;reachable.add(iri);for(const child of children.get(iri)??[])mark(child);};
 roots.forEach(mark);for(const iri of [...concepts].sort())if(!reachable.has(iri)){roots.push(iri);mark(iri);}roots.sort();
 const cycleEdges:{parent:string;child:string}[]=[],visitState=new Map<string,0|1|2>();
 const visit=(iri:string)=>{visitState.set(iri,1);for(const child of children.get(iri)??[]){const state=visitState.get(child)??0;if(state===1)cycleEdges.push({parent:iri,child});else if(state===0)visit(child);}visitState.set(iri,2);};
 for(const iri of concepts)if(!visitState.has(iri))visit(iri);
 return Object.freeze({concepts:freezeMap(nodes),schemeLabels:freezeMap(schemeLabels),parents:freezeMap(new Map([...parents].map(([k,v])=>[k,Object.freeze([...v].sort())]))),children:freezeMap(new Map([...children].map(([k,v])=>[k,Object.freeze([...v].sort())]))),roots:Object.freeze(roots),cycleEdges:Object.freeze(cycleEdges)});
}

/** Aggregate each concept's own numeric samples plus the unique samples of all
 * reachable descendants. Shared descendants are counted once per ancestor,
 * even when the hierarchy has multiple parent paths. */
export function rollupSkosNumericValues(
 hierarchy:SkosHierarchy,
 own:ReadonlyMap<string,ReadonlyMap<string,readonly SkosNumericValue[]>>,
):SkosNumericRollups{
 const output=new Map<string,ReadonlyMap<string,SkosNumericCell>>();
 for(const iri of hierarchy.concepts.keys()){
  const descendants=new Set<string>(),stack=[iri];
  while(stack.length){const current=stack.pop()!;if(descendants.has(current))continue;descendants.add(current);for(const child of hierarchy.children.get(current)??[])stack.push(child);}
  const facets=new Set<string>();for(const node of descendants)for(const facet of own.get(node)?.keys()??[])facets.add(facet);
  const cells=new Map<string,SkosNumericCell>();
  for(const facet of facets){
   const samples=new Map<string,SkosNumericValue>();
   for(const node of descendants)for(const sample of own.get(node)?.get(facet)??[]){
    if(!sample.sampleId||!Number.isFinite(sample.value))continue;
    const prior=samples.get(sample.sampleId);
    if(prior&&prior.value!==sample.value)throw new Error(`Conflicting numeric values for sample ${sample.sampleId} in facet ${facet}.`);
    if(!prior)samples.set(sample.sampleId,Object.freeze({sampleId:sample.sampleId,value:sample.value}));
   }
   const values=[...samples.values()],numbers=values.map(v=>v.value),sum=numbers.reduce((a,b)=>a+b,0);
   cells.set(facet,Object.freeze({count:values.length,sum,min:numbers.length?Math.min(...numbers):null,max:numbers.length?Math.max(...numbers):null,values:Object.freeze(values)}));
  }
  output.set(iri,freezeMap(cells));
 }
 return freezeMap(output);
}

/** Accept one aggregate expression, not a SPARQL query or graph pattern. */
export function validateSkosAggregateExpression(expression:string):string{
 const value=expression.trim();
 if(!value||value.length>512||/[{}<>]/.test(value)||/\b(SELECT|WHERE|SERVICE|GRAPH|FROM|PREFIX|BASE|INSERT|DELETE|LOAD|CLEAR|DROP|BIND|VALUES|OPTIONAL|UNION)\b/i.test(value))
  throw new Error("Enter one aggregate expression, such as COUNT(DISTINCT ?resource) or AVG(?value).");
 const allowed=/^(?:(?:COUNT|SUM|AVG|MIN|MAX|SAMPLE|GROUP_CONCAT)\s*\(\s*(?:DISTINCT\s+)?(?:\?[A-Za-z_][A-Za-z0-9_]*|\*|\?[A-Za-z_][A-Za-z0-9_]*\s*;\s*SEPARATOR\s*=\s*["'][^"']{0,40}["'])\s*\))(?:\s*[+*/-]\s*(?:\d+(?:\.\d+)?|(?:COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(?:DISTINCT\s+)?\?[A-Za-z_][A-Za-z0-9_]*\s*\)))*$/i;
 if(!allowed.test(value))throw new Error("Only a single COUNT, SUM, AVG, MIN, MAX, SAMPLE, or GROUP_CONCAT aggregate expression is supported.");
 return value;
}

export function buildSkosPerspectiveQueries(queryXml:string,aggregateCards:readonly SkosAggregateCard[]=[]): {addr:string;hierarchyQuery:string;numericQuery:string;aggregateQuery:string|null;aggregateColumns:readonly {id:string;column:string}[];aggregateErrors:Map<string,string>}{
 const compiled=compileFctScopeToSparql(queryXml);
 if(!/^\?[A-Za-z][A-Za-z0-9_]*$/.test(compiled.target))throw new Error("The active FCT view must focus resources.");
 const {prefix,where}=splitCompiledSelect(compiled.query);
 const addr=new DOMParser().parseFromString(queryXml,"application/xml").documentElement.getAttribute("addr")??"";
 const address=parseFctExecutionAddress(addr);
 if(!address)throw new Error("The active FCT query has no valid graph-server execution address.");
 const focus=compiled.target,scope=`{ SELECT DISTINCT ${focus} WHERE { ${where} } }`;
 const relation=`{ ?concept ?relation ?related . BIND(true AS ?outgoing) FILTER(?relation IN (<${SKOS}broader>, <${SKOS}narrower>, <${SKOS}broaderTransitive>, <${SKOS}narrowerTransitive>, <${SKOS}inScheme>, <${SKOS}hasTopConcept>, <${SKOS}topConceptOf>, <${SKOS}prefLabel>, <${RDFS}label>, <${RDF}type>)) } UNION { ?related ?relation ?concept . BIND(false AS ?outgoing) FILTER(?relation IN (<${SKOS}broader>, <${SKOS}narrower>, <${SKOS}broaderTransitive>, <${SKOS}narrowerTransitive>, <${SKOS}hasTopConcept>)) }`;
 const hierarchyQuery=`${prefix} SELECT DISTINCT ?concept ?relation ?related ?outgoing WHERE {
  ${scope}
  ?focus (<${SKOS}broader>|^<${SKOS}broader>|<${SKOS}narrower>|^<${SKOS}narrower>|<${SKOS}broaderTransitive>|^<${SKOS}broaderTransitive>|<${SKOS}narrowerTransitive>|^<${SKOS}narrowerTransitive>|<${SKOS}hasTopConcept>|^<${SKOS}hasTopConcept>|<${SKOS}inScheme>|^<${SKOS}inScheme>)* ?concept .
  OPTIONAL { ${relation} }
 }`;
 const numericQuery=`${prefix} SELECT DISTINCT ?concept ?numericPredicate ?numericValue WHERE {\n  ${scope}\n  ?focus (<${SKOS}broader>|^<${SKOS}broader>|<${SKOS}narrower>|^<${SKOS}narrower>|<${SKOS}broaderTransitive>|^<${SKOS}broaderTransitive>|<${SKOS}narrowerTransitive>|^<${SKOS}narrowerTransitive>|<${SKOS}hasTopConcept>|^<${SKOS}hasTopConcept>)* ?concept .\n  ?concept ?numericPredicate ?numericValue . FILTER(isNumeric(?numericValue))\n }`;
 let aggregateQuery:string|null=null;const aggregateColumns:{id:string;column:string}[]=[],aggregateErrors=new Map<string,string>();
 if(aggregateCards.length>4)throw new Error("At most four custom aggregate cards are supported.");
 const projections=aggregateCards.flatMap(card=>{try{const column=`aggregate${aggregateColumns.length+1}`;aggregateColumns.push({id:card.id,column});return [`(${validateSkosAggregateExpression(card.expression)} AS ?${column})`];}catch(error){aggregateErrors.set(card.id,error instanceof Error?error.message:String(error));return [];}}).join(" ");
 if(projections)aggregateQuery=`${prefix} SELECT ${projections} WHERE { ${scope} }`;
 return {addr,hierarchyQuery,numericQuery,aggregateQuery,aggregateColumns:Object.freeze(aggregateColumns),aggregateErrors};
}

export type SkosPerspectiveData=Readonly<{
 hierarchy:SkosHierarchy;
 numericFacets:readonly string[];
 numericOwn:ReadonlyMap<string,ReadonlyMap<string,readonly SkosNumericValue[]>>;
 numericRollups:SkosNumericRollups;
 aggregates:ReadonlyMap<string,string|null>;
 incomplete:boolean;
 incompleteMessage:string;
}>;

type Binding=Readonly<{value?:string;type?:string;datatype?:string;["xml:lang"]?:string}>;
type SparqlJson=Readonly<{results?:{bindings?:ReadonlyArray<Record<string,Binding>>};error?:string;message?:string}>;

async function selectSkosQuery(addr:string,query:string,signal:AbortSignal,transport:(input:RequestInfo|URL,init:RequestInit)=>Promise<Response>,label:string):Promise<{bindings:ReadonlyArray<Record<string,Binding>>;incomplete:boolean;message:string}>{
 const response=await transport("/proxy/api/sparql",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/sparql-results+json","x-maestro-debug-source":"urn:maestro:component:SkosTree","x-maestro-debug-component":"Tree Perspective"},body:JSON.stringify({addr,query}),signal});
 if(!response.ok)throw new Error(`Tree ${label} query failed (HTTP ${response.status}).`);
 const data=await response.json() as SparqlJson & {incomplete?:boolean};
 if(data.error||!Array.isArray(data.results?.bindings))throw new Error(data.error||data.message||`Tree ${label} query returned no bindings.`);
 if(data.results.bindings.length>50000)throw new Error(`Tree ${label} query exceeded the 50,000-row safety limit.`);
 const incomplete=response.status===206||data.incomplete===true||response.headers.get("X-Maestro-Incomplete")==="true";
 const message=response.headers.get("X-Maestro-Upstream-SQL-Message")||data.message||(incomplete?"Virtuoso Anytime returned an incomplete result.":"");
 return {bindings:data.results.bindings,incomplete,message};
}

/** Execute every Tree projection against the exact current FCT WHERE clause.
 * No result-page sampling and no provider-specific query rewriting. */
export async function readSkosPerspectiveData(
 queryXml:string,
 aggregateCards:readonly SkosAggregateCard[],
 signal:AbortSignal,
 transport:(input:RequestInfo|URL,init:RequestInit)=>Promise<Response>,
):Promise<SkosPerspectiveData>{
 const queries=buildSkosPerspectiveQueries(queryXml,aggregateCards);
 const [hierarchyResult,numericResult]=await Promise.all([
  selectSkosQuery(queries.addr,queries.hierarchyQuery,signal,transport,"hierarchy"),
  selectSkosQuery(queries.addr,queries.numericQuery,signal,transport,"numeric facets"),
 ]);
 const hierarchyRows=hierarchyResult.bindings,numericRows=numericResult.bindings;
 let incomplete=hierarchyResult.incomplete||numericResult.incomplete;
 const incompleteMessages=[hierarchyResult.message,numericResult.message].filter(Boolean);
 signal.throwIfAborted();
 let aggregateRows:ReadonlyArray<Record<string,Binding>>=[];
 if(queries.aggregateQuery){try{const aggregate=await selectSkosQuery(queries.addr,queries.aggregateQuery,signal,transport,"aggregate");if(aggregate.incomplete){incomplete=true;incompleteMessages.push(aggregate.message||"Aggregate query returned incomplete results.");for(const card of queries.aggregateColumns)queries.aggregateErrors.set(card.id,"Incomplete aggregate results; retry to obtain an exact value.");}else aggregateRows=aggregate.bindings;}catch(error){signal.throwIfAborted();for(const card of queries.aggregateColumns)queries.aggregateErrors.set(card.id,error instanceof Error?error.message:String(error));}}
 signal.throwIfAborted();
 const hierarchyInput:Array<{subject:string;predicate:string;object:string;label?:string}>=[],focusConcepts=new Set<string>();
 for(const row of hierarchyRows){
  const concept=row.concept?.value??"",predicate=row.relation?.value??"",related=row.related?.value??"";
  if(validIri(concept))focusConcepts.add(concept);
  if(!concept||!predicate||!related)continue;
  const outgoing=row.outgoing?.value!=="false",subject=outgoing?concept:related,object=outgoing?related:concept;
  if(predicate===RDFS+"label"||predicate===PREF_LABEL)hierarchyInput.push({subject,predicate,object,label:object});
  else hierarchyInput.push({subject,predicate,object});
 }
 const hierarchy=buildSkosHierarchy(hierarchyInput,[...focusConcepts]);
 const mutable=new Map<string,Map<string,SkosNumericValue[]>>();
 const numericFacets=new Set<string>();
 for(const row of numericRows){
  const concept=row.concept?.value??"",predicate=row.numericPredicate?.value??"",lexical=row.numericValue?.value??"";
  const value=Number(lexical);
  if(!hierarchy.concepts.has(concept)||!validIri(predicate)||!lexical||!Number.isFinite(value))continue;
  numericFacets.add(predicate);
  const facets=mutable.get(concept)??new Map<string,SkosNumericValue[]>();
  const values=facets.get(predicate)??[];
  values.push(Object.freeze({sampleId:`${concept}\u0000${predicate}\u0000${lexical}\u0000${row.numericValue?.datatype??""}\u0000${row.numericValue?.["xml:lang"]??""}`,value}));
  facets.set(predicate,values);mutable.set(concept,facets);
 }
 const numericOwn=new Map<string,ReadonlyMap<string,readonly SkosNumericValue[]>>();
 for(const [concept,facets] of mutable)numericOwn.set(concept,new Map([...facets].map(([predicate,values])=>[predicate,Object.freeze(values)])));
 const aggregates=new Map<string,string|null>();
 const first=aggregateRows[0];
 for(const card of aggregateCards){const error=queries.aggregateErrors.get(card.id);const column=queries.aggregateColumns.find(item=>item.id===card.id)?.column;aggregates.set(card.id,error?`Error: ${error}`:column?first?.[column]?.value??null:null);}
 return Object.freeze({hierarchy,numericFacets:Object.freeze([...numericFacets].sort()),numericOwn,numericRollups:rollupSkosNumericValues(hierarchy,numericOwn),aggregates,incomplete,incompleteMessage:[...new Set(incompleteMessages)].join(" ")});
}


export type WebDavResource = Readonly<{
 href: string;
 displayName: string;
 collection: boolean;
 contentLength?: number;
 lastModified?: string;
 contentType?: string;
}>;

/** Lazily enumerate one authenticated WebDAV collection. Only the immediate
 * children are requested; callers expand a collection to request its next level. */
export async function readWebDavChildren(collectionUri:string,signal:AbortSignal):Promise<WebDavResource[]>{
 let collection:URL;
 try{collection=new URL(collectionUri);}catch{throw new Error("Enter a valid WebDAV collection URI.");}
 if(!["http:","https:"].includes(collection.protocol))throw new Error("WebDAV requires an HTTP or HTTPS collection URI.");
 const body='<?xml version="1.0" encoding="utf-8"?>'+
  '<d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getcontenttype/></d:prop></d:propfind>';
 const response=await fetch(collection.toString(),{
  method:"PROPFIND",
  headers:{"Depth":"1","Content-Type":"application/xml; charset=utf-8","Accept":"application/xml, text/xml"},
  body,credentials:"include",signal,
 });
 if(!response.ok)throw new Error("WebDAV PROPFIND failed (HTTP "+response.status+"). The server must allow authenticated browser WebDAV requests.");
 const source=await response.text();
 const document=new DOMParser().parseFromString(source,"application/xml");
 if(document.querySelector("parsererror"))throw new Error("WebDAV returned malformed multistatus XML.");
 const responses=Array.from(document.getElementsByTagNameNS("DAV:","response"));
 const canonical=(url:URL)=>url.origin+url.pathname.replace(/\/+$/,"");
 const parentKey=canonical(collection);
 const entries:WebDavResource[]=[];
 for(const item of responses){
  const href=item.getElementsByTagNameNS("DAV:","href")[0]?.textContent?.trim();
  if(!href)continue;
  let resource:URL;
  try{resource=new URL(href,collection);}catch{continue;}
  if(resource.origin!==collection.origin)continue;
  if(canonical(resource)===parentKey)continue;
  const prop=item.getElementsByTagNameNS("DAV:","prop")[0];
  if(!prop)continue;
  const text=(name:string)=>prop.getElementsByTagNameNS("DAV:",name)[0]?.textContent?.trim()??"";
  const collectionNode=prop.getElementsByTagNameNS("DAV:","resourcetype")[0]?.getElementsByTagNameNS("DAV:","collection").length??0;
  const lengthText=text("getcontentlength"),length=lengthText?Number(lengthText):NaN;
  let displayName=text("displayname");
  if(!displayName){const parts=resource.pathname.split("/").filter(Boolean);try{displayName=decodeURIComponent(parts.at(-1)??resource.pathname);}catch{displayName=parts.at(-1)??resource.pathname;}}
  entries.push(Object.freeze({
   href:resource.toString(),displayName,collection:collectionNode>0,
   ...(Number.isFinite(length)&&length>=0?{contentLength:length}:{}),
   ...(text("getlastmodified")?{lastModified:text("getlastmodified")}:{}),
   ...(text("getcontenttype")?{contentType:text("getcontenttype")}:{}),
  }));
 }
 return entries.sort((a,b)=>Number(b.collection)-Number(a.collection)||a.displayName.localeCompare(b.displayName,undefined,{sensitivity:"base"}));
}
