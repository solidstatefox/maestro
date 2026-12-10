import type { HistoryTriple } from './history-archive';
export const RDF_EXPORT_BATCH = 20_000;
type Row=Record<string,HistoryTriple['s']>;
/** Count and order each page, reject incomplete or duplicate pages and changed counts.
 * SPARQL has no cross-request snapshot guarantee; count checks cannot detect every concurrent edit. */
export async function readRdfArchive(graph:string,select:(query:string)=>Promise<Row[]>,signal:AbortSignal):Promise<HistoryTriple[]> {
  if(!/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(graph))throw new Error("Invalid archive graph IRI.");
  const where=`GRAPH <${graph}> { ?s ?p ?o }`;
  const count=async(final=false)=>{signal.throwIfAborted();const rows=await select(`SELECT (COUNT(*) AS ?ct) WHERE { ${where} }${final?" # verify archive count":""}`);const raw=rows[0]?.ct?.value;const n=Number(raw);if(rows.length!==1||typeof raw!=='string'||!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<0)throw new Error('Invalid archive count.');return n;};
  const total=await count(),triples:HistoryTriple[]=[],seen=new Set<string>();
  while(triples.length<total){
    signal.throwIfAborted();const page=await select(`SELECT ?s ?p ?o WHERE { ${where} } ORDER BY STR(?s) STR(?p) isIRI(?o) STR(?o) (IF(isLiteral(?o),LANG(?o),"")) (IF(isLiteral(?o),STR(DATATYPE(?o)),"")) LIMIT ${RDF_EXPORT_BATCH} OFFSET ${triples.length}`);
    if(!page.length||page.length>RDF_EXPORT_BATCH||triples.length+page.length>total)throw new Error('Incomplete or changed RDF archive; retry export.');
    for(const {s,p,o} of page){
      if(s?.type!=='uri'||p?.type!=='uri'||!o?.type||!['uri','literal','typed-literal'].includes(o.type)||[s,p,o].some(t=>typeof t.value!=='string'))throw new Error('Archive requires named subjects and URI or literal objects; response-local blank nodes cannot be safely paginated.');
      const key=JSON.stringify([s.value,p.value,o.type==='uri'?'uri':'literal',o.value,o.datatype??'',o['xml:lang']??'']);
      if(seen.has(key))throw new Error('Duplicate RDF archive row; retry export.');seen.add(key);triples.push({s,p,o});
    }
  }
  if(await count(true)!==total)throw new Error('RDF graph changed during export; retry.');signal.throwIfAborted();return triples;
}
