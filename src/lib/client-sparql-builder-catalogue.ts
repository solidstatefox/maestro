"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal, type PersonalRows, type PersonalTransportAuthority } from "@/lib/client-personal-sparql";
import { parseSparqlBuilderBoolean, setActiveSparqlBuilderCatalogue, type SparqlBuilderCatalogue, type SparqlBuilderProfile, type SparqlBuilderSortToggle, type SparqlBuilderTemplate } from "./sparql-builder-catalogue-store";

const NS="https://w3id.org/maestro/sparql-builder#";
const MUI="gttp://ggg.maestro.ecosys/ns/ui#";
const RDF_TYPE="http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const MAX_TRIPLES=512;
type Triple={s:string;p:string;o:string;kind:"uri"|"literal";datatype?:string};
type CacheRecord={key:string;endpoint:string;graph:string;digest:string;triples:Triple[];storedAt:number};
const memory=new Map<string,CacheRecord>();
const DB_NAME="maestro-sparql-builder-catalogue",DB_VERSION=1,STORE="catalogues";
let dbPromise:Promise<IDBDatabase>|null=null;
function openDb():Promise<IDBDatabase>{
 if(dbPromise)return dbPromise;
 dbPromise=new Promise<IDBDatabase>((resolve,reject)=>{
  if(typeof indexedDB==="undefined"){reject(new Error("IndexedDB is unavailable."));return;}
  const request=indexedDB.open(DB_NAME,DB_VERSION);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:"key"});};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error??new Error("Could not open builder catalogue cache."));
 }).catch(error=>{dbPromise=null;throw error;});
 return dbPromise;
}
const keyFor=(endpoint:string,graph:string,username:string,authType:string)=>`${endpoint}\u0000${graph}\u0000${authType}\u0000${username}`;
async function readIndexed(key:string):Promise<CacheRecord|null>{
 try{const db=await openDb(),tx=db.transaction(STORE,"readonly"),request=tx.objectStore(STORE).get(key);
  return await new Promise((resolve,reject)=>{request.onsuccess=()=>resolve((request.result as CacheRecord|undefined)??null);request.onerror=()=>reject(request.error);});
 }catch{return null;}
}
async function writeIndexed(record:CacheRecord):Promise<void>{
 try{const db=await openDb(),tx=db.transaction(STORE,"readwrite");tx.objectStore(STORE).put(record);await new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}catch{/* IndexedDB is an optional persistence tier. */}
}
function validateTriples(rows:PersonalRows):Triple[]{
 const counts=rows.filter(row=>row.total!==undefined),total=counts[0]?.total?.value;
 if(counts.length!==1||counts[0].s||counts[0].p||counts[0].o||!total||!/^\d+$/.test(total)||Number(total)>MAX_TRIPLES)
  throw new Error("Builder RDF graph is missing, oversized, or returned an invalid completeness witness.");
 const evidence=rows.filter(row=>row.total===undefined);
 if(evidence.length!==Number(total))throw new Error("Builder RDF graph response was incomplete.");
 return evidence.map(row=>{
  const s=row.s?.value,p=row.p?.value,o=row.o?.value,kind=row.o?.type;
  if(!s||!p||o===undefined||row.s?.type!=="uri"||row.p?.type!=="uri"||!["uri","literal","typed-literal"].includes(kind??""))
   throw new Error("Builder RDF graph contains an unsupported RDF term.");
  return {s,p,o,kind:kind==="uri"?"uri":"literal",...(row.o?.datatype?{datatype:row.o.datatype}:{})};
 });
}
async function digestTriples(triples:readonly Triple[]):Promise<string>{
 const canonical=[...triples].map(t=>JSON.stringify([t.s,t.p,t.o,t.kind,t.datatype??""])).sort().join("\n");
 const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}
function catalogueFromTriples(triples:readonly Triple[],digest:string):SparqlBuilderCatalogue{
 const bySubject=new Map<string,Map<string,Triple[]>>();
 for(const triple of triples){let predicates=bySubject.get(triple.s);if(!predicates){predicates=new Map();bySubject.set(triple.s,predicates);}const values=predicates.get(triple.p)??[];values.push(triple);predicates.set(triple.p,values);}
 const objects=(s:string,p:string)=>bySubject.get(s)?.get(p)??[];
 const values=(s:string,p:string)=>objects(s,p).map(t=>t.o);
 const one=(s:string,p:string)=>{const found=values(s,p);if(found.length!==1)throw new Error(`Builder RDF requires exactly one ${p} for ${s}.`);return found[0];};
 const types=(type:string)=>triples.filter(t=>t.p===RDF_TYPE&&t.o===NS+type).map(t=>t.s);
 const methods=new Set(["buildTextMatch","buildTextExcerpt","buildResourceRank","buildTripleOptions","buildPrologue"]);
 const operations=new Set(["PortableSubstringMatch","VirtuosoBifContains","PlainStringExcerpt","VirtuosoSearchExcerpt","StringIriRank","VirtuosoLongIriRank","NoVendorTripleOptions","VirtuosoInputOptions","NoVendorDirectives","VirtuosoDefinePragmas"]);
 const capabilities=new Set(["BifContains","BifVector","BifSearchExcerpt","IriRank","InferenceRuleSets","SameAsValues"]);
 const declaredCapabilities=new Set(types("Capability").map(id=>id.slice(NS.length)));
 const catalogueSubject=NS+"catalogue",version=one(catalogueSubject,NS+"catalogueVersion");
 const defaultProfile=one(catalogueSubject,NS+"defaultProfile");
 const fallbackPolicy=one(catalogueSubject,NS+"unknownCapabilityPolicy");
 const evidencePolicy=one(catalogueSubject,NS+"capabilityEvidencePolicy");
 if(version!=="2"||!types("Catalogue").includes(catalogueSubject)||!types("CapabilityFallbackPolicy").includes(fallbackPolicy)||fallbackPolicy!==NS+"UsePortableDefault"||!types("CapabilityEvidencePolicy").includes(evidencePolicy)||evidencePolicy!==NS+"PositiveVerifiedEvidenceOnly")
  throw new Error("Unsupported or unsafe SPARQL builder catalogue version/policy.");
 const templates:SparqlBuilderTemplate[]=types("Template").map(id=>{
  const method=one(id,NS+"method"),operation=one(id,NS+"operation"),required=values(id,NS+"requiresCapability").map(value=>value.slice(NS.length));
  if(!methods.has(method)||!operation.startsWith(NS)||!operations.has(operation.slice(NS.length))||required.some(cap=>!capabilities.has(cap)||!declaredCapabilities.has(cap)))
   throw new Error(`Builder template ${id} contains an unknown method, operation, or capability.`);
  const fallback=values(id,NS+"fallback");
  if(fallback.length>1)throw new Error(`Builder template ${id} has multiple fallbacks.`);
  const defaultTerms=objects(id,NS+"default");
  if(defaultTerms.length>1)throw new Error(`Builder template ${id} has multiple default flags.`);
  const defaultTerm=defaultTerms[0],defaultValue=defaultTerm?parseSparqlBuilderBoolean(defaultTerm.o):false;
  if(defaultTerm&&(defaultTerm.kind!=="literal"||(defaultTerm.datatype&&defaultTerm.datatype!=="http://www.w3.org/2001/XMLSchema#boolean")||defaultValue===null))
   throw new Error(`Builder template ${id} has an invalid default flag.`);
  return Object.freeze({id,method:method as SparqlBuilderTemplate["method"],operation:operation.slice(NS.length),requiresCapability:Object.freeze(required),...(fallback[0]?{fallback:fallback[0]}:{}),isDefault:defaultValue===true});
 });
 const templateIds=new Set(templates.map(t=>t.id));
 for(const template of templates)if(template.fallback&&!templateIds.has(template.fallback))throw new Error(`Builder template ${template.id} has an unknown fallback.`);
 const subclassPredicate="http://www.w3.org/2000/01/rdf-schema#subClassOf";
 const rdfsClass="http://www.w3.org/2000/01/rdf-schema#Class";
 const rawProfiles=types("GSProfile");
 if(!triples.some(t=>t.s===NS+"GSProfile"&&t.p===RDF_TYPE&&t.o===rdfsClass)||rawProfiles.length===0)
  throw new Error("Builder RDF is missing the GSProfile class or its profile declarations.");
 if(rawProfiles.some(id=>!objects(id,RDF_TYPE).some(t=>t.o===rdfsClass)))
  throw new Error("Every GSProfile declaration must be an RDFS class with a GSProfile type.");
 const profiles:SparqlBuilderProfile[]=rawProfiles.map(id=>{
  const brand=one(id,"https://schema.org/brand"),versionMajor=values(id,"https://schema.org/softwareVersion").map(Number);
  if(!["unknown","virtuoso","graphdb"].includes(brand)||versionMajor.some(v=>!Number.isInteger(v)||v<1||v>99))
   throw new Error(`Invalid graph-server profile ${id}.`);
  return Object.freeze({id,brand,versionMajor:Object.freeze(versionMajor),templates:Object.freeze([]),sortToggles:Object.freeze([])});
 });
 const profileIds=new Set(profiles.map(p=>p.id));
 const profileTemplates=new Map<string,readonly string[]>();
 const ancestors=(id:string,seen=new Set<string>()):string[]=>{
  if(seen.has(id))throw new Error("Graph-server profile rdfs:subClassOf cycle detected.");
  seen.add(id);
  const parents=objects(id,subclassPredicate).filter(t=>t.kind==="uri").map(t=>t.o);
  for(const parent of parents)if(!profileIds.has(parent))throw new Error(`Unknown GSProfile superclass ${parent}.`);
  return [...parents,...parents.flatMap(parent=>ancestors(parent,new Set(seen)))];
 };
 for(const profile of profiles){
  const lineage=[profile.id,...ancestors(profile.id)];
  const ids=[...new Set(lineage.flatMap(subject=>values(subject,NS+"template")))];
  if(ids.some(id=>!templateIds.has(id)))throw new Error(`GSProfile ${profile.id} references an unknown template.`);
  profileTemplates.set(profile.id,Object.freeze(ids));
 }
 for(const profile of profiles)for(const method of methods){
  if(!(profileTemplates.get(profile.id)??[]).some(id=>templates.some(template=>template.id===id&&template.method===method)))
   throw new Error("GSProfile hierarchy omits required method "+method+".");
 }
 if(!profiles.some(p=>p.id===defaultProfile&&p.brand==="unknown"))throw new Error("Default GSProfile must be the unknown/portable profile.");
 const sortButtonIds=triples.filter(t=>t.p===RDF_TYPE&&t.o===MUI+"SortButton").map(t=>t.s);
 const sortToggles:SparqlBuilderSortToggle[]=sortButtonIds.map(id=>{
  const identifier=one(id,"https://schema.org/identifier"),label=one(id,"https://schema.org/name"),type=one(id,"https://schema.org/category");
  const icon=one(id,MUI+"icon"),direction=one(id,MUI+"direction"),sparql=one(id,MUI+"sparqlExpression");
  const required=values(id,MUI+"requiresCapability").map(value=>value.slice(NS.length));
  const safeExpression=sparql.replace("?{nodeId}","?maestroSortNode");
  if(!/^[a-z0-9-]+$/.test(identifier)||!label.trim()||!/^[a-z][a-z0-9-]*$/.test(type)||!/^[a-z0-9-]+$/.test(icon)||!(direction==="ASC"||direction==="DESC")||!sparql.includes("?{nodeId}")||(sparql.match(/\?\{nodeId\}/g)??[]).length!==1||sparql.length>8192||!/^[A-Za-z0-9_<>:?(),. +*\/-]+$/.test(safeExpression)||required.some(cap=>!capabilities.has(cap)||!declaredCapabilities.has(cap)))
   throw new Error(`Invalid mui:SortButton definition ${id}.`);
  return Object.freeze({id:identifier,provider:"",type,label,icon,direction,sparql,requiresCapability:Object.freeze(required)});
 });
 const sortToggleByResource=new Map(sortButtonIds.map((id,index)=>[id,sortToggles[index]]));
 const sortProviders=triples.filter(t=>t.p===RDF_TYPE&&t.o===MUI+"Provider").map(t=>t.s)
  .filter(id=>values(id,MUI+"widget").includes(MUI+"SortWidget")).map(id=>{
   const profile=one(id,MUI+"profile");
   if(!profileIds.has(profile))throw new Error(`Sort provider ${id} references unknown GSProfile ${profile}.`);
   const buttons=values(id,MUI+"sortButton").map(button=>{
    const definition=sortToggleByResource.get(button);
    if(!definition)throw new Error(`Sort provider ${id} references unknown mui:SortButton ${button}.`);
    return Object.freeze({...definition,provider:id});
   });
   if(!buttons.length)throw new Error(`Sort provider ${id} supplies no sort buttons.`);
   return Object.freeze({id,profile,sortButtons:Object.freeze(buttons)});
  });
 const hydratedProfiles=profiles.map(profile=>Object.freeze({...profile,templates:profileTemplates.get(profile.id)??[],sortToggles:Object.freeze([])}));
 return Object.freeze({version,defaultProfile,profiles:Object.freeze(hydratedProfiles),templates:Object.freeze(templates),sortToggles:Object.freeze(sortToggles),sortProviders:Object.freeze(sortProviders),digest});
}
async function readPersonalCatalogue(signal?:AbortSignal,authority:PersonalTransportAuthority="view"):Promise<CacheRecord>{
 const ctx=await personalContext(),graph=resolveGraph(GRAPH.BUILDER,ctx.base),key=keyFor(ctx.session.graphStore,graph,ctx.session.username??ctx.session.userName??"",ctx.session.authType);
 const query=`SELECT ?s ?p ?o ?total WHERE {
  { SELECT (COUNT(*) AS ?total) WHERE { GRAPH <${graph}> { ?s ?p ?o } } }
  UNION { GRAPH <${graph}> { ?s ?p ?o } }
 } LIMIT ${MAX_TRIPLES+1}`;
 const rows=await selectPersonal(query,ctx,signal,"SparqlBuilderCatalogue:hydrate",authority,{tab:"personal",ribbon:"session"});
 const triples=validateTriples(rows),digest=await digestTriples(triples);
 return {key,endpoint:ctx.session.graphStore,graph,digest,triples,storedAt:Date.now()};
}
/** Startup hydration is intentionally source-first: Personal Graph Server -> IndexedDB -> memory. */
export async function hydrateSparqlBuilderCatalogue(signal?:AbortSignal):Promise<SparqlBuilderCatalogue>{
 signal?.throwIfAborted();
 // Always re-pull from the authoritative Personal Graph Server, then compare
 // the content digest with the last accepted version. Local cache presence is
 // never treated as evidence that the source is unchanged.
 const record=await readPersonalCatalogue(signal,"personal-initialization");
 signal?.throwIfAborted();
 const previous=memory.get(record.key)??await readIndexed(record.key);
 const unchanged=previous?.digest===record.digest;
 const catalogue=catalogueFromTriples(record.triples,record.digest);
 if(!unchanged)await writeIndexed(record);
 signal?.throwIfAborted();
 memory.set(record.key,record);setActiveSparqlBuilderCatalogue(catalogue);
 return catalogue;
}
/** Consultation order is the reverse cascade: memory -> IndexedDB -> Personal Graph Server.
 * Each lower-tier hit is written through to every higher tier. */
export async function getSparqlBuilderCatalogue(signal?:AbortSignal):Promise<SparqlBuilderCatalogue>{
 const ctx=await personalContext(),graph=resolveGraph(GRAPH.BUILDER,ctx.base),key=keyFor(ctx.session.graphStore,graph,ctx.session.username??ctx.session.userName??"",ctx.session.authType);
 const hot=memory.get(key);
 if(hot){const catalogue=catalogueFromTriples(hot.triples,hot.digest);setActiveSparqlBuilderCatalogue(catalogue);return catalogue;}
 const persisted=await readIndexed(key);
 if(persisted){signal?.throwIfAborted();memory.set(key,persisted);const catalogue=catalogueFromTriples(persisted.triples,persisted.digest);setActiveSparqlBuilderCatalogue(catalogue);return catalogue;}
 const source=await readPersonalCatalogue(signal,"view"),catalogue=catalogueFromTriples(source.triples,source.digest);
 await writeIndexed(source);signal?.throwIfAborted();memory.set(key,source);setActiveSparqlBuilderCatalogue(catalogue);return catalogue;
}
export function clearSparqlBuilderCatalogueCache():void{memory.clear();setActiveSparqlBuilderCatalogue(null);}
if(typeof window!=="undefined")window.addEventListener("maestro:personal-session-cleared",clearSparqlBuilderCatalogueCache);
