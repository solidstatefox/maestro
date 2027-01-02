"use client";
import { GRAPH, resolveGraph } from "@/constants";
import { personalContext, selectPersonal, type PersonalRows, type PersonalTransportAuthority } from "@/lib/client-personal-sparql";
import { parseSparqlBuilderBoolean, setActiveSparqlBuilderCatalogue, type SparqlBuilderCatalogue, type SparqlBuilderProfile, type SparqlBuilderTemplate, type SparqlBuilderSortMetadata } from "./sparql-builder-catalogue-store";
import { createSparqlBuilder } from "./sparql-builder";

const NS="https://w3id.org/maestro/sparql-builder#";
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
 const methods=new Set(["buildTextSearch","buildTextExcerpt","buildResourceRank","buildOrderByClause","buildTripleOptions","buildPrologue","buildUriLabelPattern"]);
 const operations=new Set(["PortableTextSearch","VirtuosoTextSearch","PlainStringExcerpt","VirtuosoSearchExcerpt","StringIriRank","VirtuosoLongIriRank","PortableOrderBy","VirtuosoOrderBy","GraphDBOrderBy","NoVendorTripleOptions","VirtuosoInputOptions","NoVendorDirectives","VirtuosoDefinePragmas","GenericUriLabelPattern","WikibaseLabelServicePattern"]);
 const capabilities=new Set(["BifContains","BifVector","BifSearchExcerpt","IriRank","InferenceRuleSets","SameAsValues","WikibaseLabelService"]);
 const declaredCapabilities=new Set(types("Capability").map(id=>id.slice(NS.length)));
 const catalogueSubject=NS+"catalogue",version=one(catalogueSubject,NS+"catalogueVersion");
 const defaultProfile=one(catalogueSubject,NS+"defaultProfile");
 const fallbackPolicy=one(catalogueSubject,NS+"unknownCapabilityPolicy");
 const evidencePolicy=one(catalogueSubject,NS+"capabilityEvidencePolicy");
 if(version!=="7"||!types("Catalogue").includes(catalogueSubject)||!types("CapabilityFallbackPolicy").includes(fallbackPolicy)||fallbackPolicy!==NS+"UsePortableDefault"||!types("CapabilityEvidencePolicy").includes(evidencePolicy)||evidencePolicy!==NS+"PositiveVerifiedEvidenceOnly")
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
 const sortIcons=new Set(["arrow-down-a-z","arrow-down-z-a","arrow-down-0-1","arrow-down-1-0","clock-arrow-up","clock-arrow-down","calendar-arrow-up","calendar-arrow-down"]);
 const sortMetadata:SparqlBuilderSortMetadata[]=types("SortMetadata").map(id=>{
  const kind=one(id,NS+"sortKind"),label=one(id,"http://www.w3.org/2000/01/rdf-schema#label");
  const ascendingLabel=one(id,NS+"ascendingLabel"),descendingLabel=one(id,NS+"descendingLabel");
  const ascendingIcon=one(id,NS+"ascendingIcon"),descendingIcon=one(id,NS+"descendingIcon");
  const order=Number(one(id,NS+"sortOrder"));
  if(!["text","numeric","time","date"].includes(kind)||!label.trim()||!ascendingLabel.trim()||!descendingLabel.trim()||
    !sortIcons.has(ascendingIcon)||!sortIcons.has(descendingIcon)||!Number.isInteger(order)||order<0)
    throw new Error("Builder RDF contains invalid sort-button metadata.");
  return Object.freeze({kind:kind as SparqlBuilderSortMetadata["kind"],label,ascendingLabel,descendingLabel,ascendingIcon,descendingIcon,order});
 }).sort((a,b)=>a.order-b.order);
 if(sortMetadata.length!==4||new Set(sortMetadata.map(item=>item.kind)).size!==4||new Set(sortMetadata.map(item=>item.order)).size!==4)
  throw new Error("Builder RDF must declare exactly one metadata entry for each supported sort kind.");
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
  return Object.freeze({id,brand,versionMajor:Object.freeze(versionMajor),templates:Object.freeze([])});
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
 const hydratedProfiles=profiles.map(profile=>Object.freeze({...profile,templates:profileTemplates.get(profile.id)??[]}));
 return Object.freeze({version,defaultProfile,profiles:Object.freeze(hydratedProfiles),templates:Object.freeze(templates),sortMetadata:Object.freeze(sortMetadata),digest});
}
async function readPersonalCatalogue(signal?:AbortSignal,authority:PersonalTransportAuthority="view"):Promise<CacheRecord>{
 const ctx=await personalContext(),graph=resolveGraph(GRAPH.BUILDER,ctx.base),key=keyFor(ctx.session.graphStore,graph,ctx.session.username??ctx.session.userName??"",ctx.session.authType);
 const builder=createSparqlBuilder();
 const count=builder.buildQuery({kind:"select",projections:["(COUNT(*) AS ?total)"],where:[`GRAPH <${graph}> { ?s ?p ?o }`]});
 const query=builder.buildQuery({kind:"select",projections:["?s","?p","?o","?total"],where:[`{ ${count} } UNION { GRAPH <${graph}> { ?s ?p ?o } }`],limit:MAX_TRIPLES+1});
 const rows=await selectPersonal(query,ctx,signal,"SparqlBuilderCatalogue:hydrate",authority,{tab:"personal",ribbon:"session"});
 const triples=validateTriples(rows),digest=await digestTriples(triples);
 return {key,endpoint:ctx.session.graphStore,graph,digest,triples,storedAt:Date.now()};
}
/** Verify the Personal Graph Server copy and replace local data only when its content digest changes. */
export async function hydrateSparqlBuilderCatalogue(signal?:AbortSignal):Promise<SparqlBuilderCatalogue>{
 signal?.throwIfAborted();
 // Always re-pull from the authoritative Personal Graph Server, then compare
 // the content digest with the last accepted version. Local cache presence is
 // never treated as evidence that the source is unchanged.
 const record=await readPersonalCatalogue(signal,"personal-initialization");
 signal?.throwIfAborted();
 const previous=memory.get(record.key)??await readIndexed(record.key);
 const unchanged=previous?.digest===record.digest;
 const accepted=unchanged&&previous?previous:record;
 const catalogue=catalogueFromTriples(accepted.triples,accepted.digest);
 if(!unchanged)await writeIndexed(record);
 signal?.throwIfAborted();
 if(!unchanged||!previous)memory.set(record.key,accepted);
 setActiveSparqlBuilderCatalogue(catalogue);
 return catalogue;
}
/** Restore the last accepted catalogue without a network request; null means cache miss. */
export async function restoreSparqlBuilderCatalogue(signal?:AbortSignal):Promise<SparqlBuilderCatalogue|null>{
 const ctx=await personalContext(),graph=resolveGraph(GRAPH.BUILDER,ctx.base),key=keyFor(ctx.session.graphStore,graph,ctx.session.username??ctx.session.userName??"",ctx.session.authType);
 const hot=memory.get(key);
 if(hot){signal?.throwIfAborted();const catalogue=catalogueFromTriples(hot.triples,hot.digest);setActiveSparqlBuilderCatalogue(catalogue);return catalogue;}
 const persisted=await readIndexed(key);
 if(persisted){signal?.throwIfAborted();memory.set(key,persisted);const catalogue=catalogueFromTriples(persisted.triples,persisted.digest);setActiveSparqlBuilderCatalogue(catalogue);return catalogue;}
 return null;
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
