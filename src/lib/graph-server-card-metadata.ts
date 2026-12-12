"use client";
import type { CardSummary } from "./client-endpoint-discovery";
import { executeProviderEvidenceQuery } from "./maestro-provider-query-executor";
import { isValidRdfIri } from "./rdf-iri";
const scope={tab:"view",ribbon:"perspectives:gttp://ggg.maestro.ecosys/shacl/provider/entrypoint"} as const;
const prefixes=`PREFIX sd: <http://www.w3.org/ns/sparql-service-description#>
PREFIX void: <http://rdfs.org/ns/void#>
PREFIX dcat: <http://www.w3.org/ns/dcat#>
PREFIX dct: <http://purl.org/dc/terms/>
PREFIX schema: <https://schema.org/>
PREFIX schemaOld: <http://schema.org/>`;
const iri=(v:string)=>{if(!isValidRdfIri(v)||/[\s<>"{}|^`\\]/.test(v))throw new Error("Invalid graph card IRI");return `<${v}>`;};
const scoped=(addr:string,pattern:string)=>{const split=addr.lastIndexOf('@');if(split<0)throw new Error("Missing graph address");const graph=addr.slice(0,split);return graph&&graph!=="$ALL$"?`GRAPH ${iri(graph)} { ${pattern} }`:pattern;};
// Every related service must be reached from the actual page resource by an RDF relationship.
// Do not infer endpoint identity from an arbitrary dataset or named graph IRI.
const relatedService=(root:string)=>`{ ${root} dcat:accessService ?service . }
 UNION { ${root} dcat:endpointDescription ?service . }
 UNION { ?service dcat:endpointDescription ${root} . }
`;
const fields=[['endpoint','sd:endpoint'],['endpoint','void:sparqlEndpoint'],['endpoint','dcat:endpointURL'],['languages','sd:supportedLanguage'],['languages','dct:conformsTo'],['capabilities','sd:feature'],['capabilities','sd:defaultEntailmentRegime'],['inputFormats','sd:inputFormat'],['resultFormats','sd:resultFormat'],['resultFormats','schema:contentType'],['resultFormats','schemaOld:contentType']] as const;
export function graphCardSummaryQuery(addr:string,uris:readonly string[],offset=0){
 if(!Number.isSafeInteger(offset)||offset<0)throw new Error("Invalid metadata page");
 // Bind the actual root in a triple pattern, not a VALUES-only service branch
 // inside GRAPH. The latter can lose the binding when optimized by Virtuoso.
 const predicates=fields.map(([,p])=>p).join(', ');
 const branches=[...new Set(uris)].map(uri=>`{ ${scoped(addr,`{ ${iri(uri)} ?predicate ?value . } UNION { { ${relatedService(iri(uri))} } ?service ?predicate ?value . } FILTER(?predicate IN (${predicates}))`)} BIND(${iri(uri)} AS ?root) }`);
 return `${prefixes}\nSELECT DISTINCT ?root ?field ?value WHERE { { ${branches.join(' UNION ')} } VALUES (?predicate ?field) { ${fields.map(([field,p])=>`(${p} "${field}")`).join(' ')} } } ORDER BY ?root ?field ?value LIMIT 500 OFFSET ${offset}`;
}
const datasets=(service:string)=>`{ ${service} (sd:defaultDataset|dcat:servesDataset) ?dataset . } UNION { ${service} sd:availableGraphs ?dataset . ?dataset a sd:Dataset . } UNION { ${service} (sd:endpoint|dcat:endpointURL|void:sparqlEndpoint) ?endpoint . ?dataset void:sparqlEndpoint ?endpoint . } UNION { ?dataset void:sparqlEndpoint ${service} . }`;
export function graphCardDatasetCountQuery(addr:string,uris:readonly string[]){
 // Group actual matched identities; do not join independent scalar aggregate
 // subselects. A missing group means zero ONLY on a complete response.
 const branches=[...new Set(uris)].map(uri=>`{ ${scoped(addr,`{ ${datasets(iri(uri))} } UNION { { ${relatedService(iri(uri))} } { ${datasets('?service')} } }`)} BIND(${iri(uri)} AS ?root) }`);
 return `${prefixes}\nSELECT ?root (COUNT(DISTINCT ?dataset) AS ?count) WHERE { ${branches.join(' UNION ')} } GROUP BY ?root ORDER BY ?root`;
}
type Binding={type?:string;value?:string};type Row=Record<string,Binding>;
export type GraphCardDiagnostic={incomplete:boolean;message:string;error?:boolean};
async function read(addr:string,sparql:string,signal:AbortSignal,operationClockId?:string):Promise<{rows:Row[];incomplete:boolean;message:string}>{
 const result=await executeProviderEvidenceQuery({addr,sparql,timeoutMs:15000,maxResponseBytes:4_000_000,allowPartial:true},signal,scope,operationClockId);
 const raw=new TextDecoder().decode(result.bytes);let body:{incomplete?:boolean;error?:string;results?:{bindings?:Row[]}};
 try{body=JSON.parse(raw);}catch{throw new Error(`Invalid graph card SPARQL results.\n${sparql}\n${raw.slice(0,4000)}`);}
 signal.throwIfAborted();if(!Array.isArray(body.results?.bindings)||body.error)throw new Error(`Graph card SPARQL failed: ${body.error??"no usable bindings"}\n${sparql}\n${raw.slice(0,4000)}`);
 const incomplete=result.partial||body.incomplete===true;
 return {rows:body.results.bindings,incomplete,message:incomplete?(result.message||"Virtuoso Anytime returned incomplete metadata."):""};
}
const formatNames:Record<string,string>={Turtle:'Turtle',RDF_XML:'RDF/XML',JSON_LD:'JSON-LD','JSON-LD':'JSON-LD',N_Triples:'N-Triples','N-Triples':'N-Triples',SPARQL_Results_JSON:'SPARQL JSON',SPARQL_Results_XML:'SPARQL XML',SPARQL_Results_CSV:'CSV',SPARQL_Results_TSV:'TSV','text/turtle':'Turtle','application/rdf+xml':'RDF/XML','application/ld+json':'JSON-LD','application/n-triples':'N-Triples','application/sparql-results+json':'SPARQL JSON','application/sparql-results+xml':'SPARQL XML','text/csv':'CSV','text/tab-separated-values':'TSV',SPARQL11Query:'SPARQL 1.1 Query',SPARQL11Update:'SPARQL 1.1 Update',SPARQL10Query:'SPARQL 1.0 Query',BasicFederatedQuery:'Federated query',UnionDefaultGraph:'Union default graph'};
function display(v:string){const tail=v.startsWith('http://www.w3.org/ns/')||v.startsWith('http://www.w3.org/2001/')?v.split(/[#/]/).pop()??v:v;return formatNames[v]??formatNames[tail]??tail;}
export async function readGraphCardSummaries(addr:string,uris:readonly string[],signal:AbortSignal,onDiagnostic?:(diagnostic:GraphCardDiagnostic)=>void,operationClockId?:string):Promise<Map<string,CardSummary>>{
 const result=new Map<string,CardSummary>();let incomplete=false,error=false;const messages:string[]=[];
 for(let start=0;start<uris.length;start+=20){const batch=uris.slice(start,start+20);for(let offset=0;;offset+=500){
  try{signal.throwIfAborted();const page=await read(addr,graphCardSummaryQuery(addr,batch,offset),signal,operationClockId);const rows=page.rows;if(rows.length>500)throw new Error("Invalid summary page");
  for(const row of rows){const root=row.root?.value,field=row.field?.value as keyof CardSummary,value=row.value?.value;if(row.root?.type!=="uri"||!root||!batch.includes(root)||!value||!fields.some(([key])=>key===field))throw new Error("Invalid graph card metadata");
   if(field==='endpoint'&&row.value.type!=='uri')continue;if(field==='languages'&&!/sparql/i.test(value))continue;const entry=result.get(root)??{endpoint:[],languages:[],capabilities:[],inputFormats:[],resultFormats:[]};const text=field==='endpoint'?value:display(value);if(!entry[field].includes(text))entry[field].push(text);result.set(root,entry);
  }if(page.incomplete){incomplete=true;messages.push(page.message);break;}if(rows.length<500)break;if(offset>=4500){incomplete=true;messages.push("Graph card metadata reached its bounded summary budget.");break;}
 }catch(cause){signal.throwIfAborted();error=true;messages.push(cause instanceof Error?cause.message:String(cause));break;} }}signal.throwIfAborted();onDiagnostic?.({incomplete,message:[...new Set(messages)].join("; "),error});return result;
}
export async function readGraphCardDatasetCounts(addr:string,uris:readonly string[],signal:AbortSignal,onCount:(uri:string,count:number)=>void,onDiagnostic?:(diagnostic:GraphCardDiagnostic)=>void){
 let incomplete=false;const messages:string[]=[];let error=false;
 for(let start=0;start<uris.length;start+=20){const batch=uris.slice(start,start+20);try {const page=await read(addr,graphCardDatasetCountQuery(addr,batch),signal);const counts=new Map<string,number>();for(const row of page.rows){const root=row.root?.value,raw=row.count?.value;if(row.root?.type!=="uri"||!root||!batch.includes(root)||counts.has(root)||!raw||!(["literal","typed-literal"].includes(row.count?.type??""))||!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw new Error("Invalid dataset count");counts.set(root,Number(raw));}signal.throwIfAborted();if(page.incomplete){incomplete=true;messages.push(page.message);/* no inferred zeros for partial responses */}else for(const uri of batch)if(!counts.has(uri))counts.set(uri,0);counts.forEach((count,root)=>onCount(root,count));}catch(cause){signal.throwIfAborted();error=true;messages.push(cause instanceof Error?cause.message:String(cause));}}
 signal.throwIfAborted();onDiagnostic?.({incomplete,message:[...new Set(messages)].join("\n"),error});
}
