import type { HistoryTriple } from './history-archive';
import { createSparqlBuilder } from './sparql-builder';
export const RDF_EXPORT_BATCH = 20_000;
type Row=Record<string,HistoryTriple['s']>;
/** Count and order each page, reject incomplete or duplicate pages and changed counts.
 * SPARQL has no cross-request snapshot guarantee; count checks cannot detect every concurrent edit. */
export async function readRdfArchive(graph:string,select:(query:string)=>Promise<Row[]>,signal:AbortSignal):Promise<HistoryTriple[]> {
  if(!/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(graph))throw new Error("Invalid archive graph IRI.");
  const builder=createSparqlBuilder();
  const where=`GRAPH <${graph}> { ?s ?p ?o }`;
  const count=async()=>{signal.throwIfAborted();const rows=await select(builder.buildQuery({kind:"select",projections:["(COUNT(*) AS ?ct)"],where:[where]}));const raw=rows[0]?.ct?.value;const n=Number(raw);if(rows.length!==1||typeof raw!=='string'||!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<0)throw new Error('Invalid archive count.');return n;};
  const total=await count(),triples:HistoryTriple[]=[],seen=new Set<string>();
  while(triples.length<total){
    signal.throwIfAborted();const page=await select(builder.buildQuery({kind:"select",projections:["?s","?p","?o"],where:[where],
      orderBy:["STR(?s)","STR(?p)","isIRI(?o)","STR(?o)",'IF(isLiteral(?o),LANG(?o),"")','IF(isLiteral(?o),STR(DATATYPE(?o)),"")'],
      limit:RDF_EXPORT_BATCH,offset:triples.length}));
    if(!page.length||page.length>RDF_EXPORT_BATCH||triples.length+page.length>total)throw new Error('Incomplete or changed RDF archive; retry export.');
    for(const {s,p,o} of page){
      if(s?.type!=='uri'||p?.type!=='uri'||!o?.type||!['uri','literal','typed-literal'].includes(o.type)||[s,p,o].some(t=>typeof t.value!=='string'))throw new Error('Archive requires named subjects and URI or literal objects; response-local blank nodes cannot be safely paginated.');
      const key=JSON.stringify([s.value,p.value,o.type==='uri'?'uri':'literal',o.value,o.datatype??'',o['xml:lang']??'']);
      if(seen.has(key))throw new Error('Duplicate RDF archive row; retry export.');seen.add(key);triples.push({s,p,o});
    }
  }
  if(await count()!==total)throw new Error('RDF graph changed during export; retry.');signal.throwIfAborted();return triples;
}
