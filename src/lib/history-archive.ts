/** A bounded, portable History graph archive. N-Triples is a subset of Turtle.
 * Maestro's History projection uses named resources, including its query nodes;
 * rejecting blank subjects/objects makes replay idempotent across stores. */
export const HISTORY_ARCHIVE_TRIPLES = 20_000;
export const HISTORY_ARCHIVE_CHARS = 1_950_000;
const VFCT = "https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const BOOKMARK = "http://www.w3.org/2002/01/bookmark#";
type Term = {type?:string;value?:string;datatype?:string;"xml:lang"?:string};
export type HistoryTriple = {s:Term;p:Term;o:Term};
const validIri = (v:string) => /^[a-z][a-z\d+.-]*:[^\s<>"{}|^`\\\u0000-\u001f]+$/i.test(v);
function iri(value:string|undefined):string {
  if(!value || !validIri(value)) throw new Error("History archive contains an invalid IRI.");
  return `<${value}>`;
}
function term(t:Term,object=false):string {
  if(t.type==="uri")return iri(t.value);
  if(!object || !["literal","typed-literal"].includes(t.type??"") || typeof t.value!=="string")throw new Error("History archives require named subjects and URI or literal objects.");
  const lexical=JSON.stringify(t.value);
  const lang=t["xml:lang"];
  if(lang){if(!/^[a-z]+(?:-[a-z0-9]+)*$/i.test(lang))throw new Error("Invalid History language tag.");return `${lexical}@${lang.toLowerCase()}`;}
  return t.datatype&&t.datatype!==XSD+"string"?`${lexical}^^${iri(t.datatype)}`:lexical;
}
export const historyTripleLine=(t:HistoryTriple)=>`${term(t.s)} ${term(t.p)} ${term(t.o,true)} .`;
export function historyArchiveText(triples:readonly HistoryTriple[]):string {
  if(triples.length>HISTORY_ARCHIVE_TRIPLES)throw new Error("History exceeds the 20,000-triple archive safety limit.");
  const text=[...new Set(triples.map(historyTripleLine))].sort().join("\n");
  if(text.length>HISTORY_ARCHIVE_CHARS)throw new Error("History exceeds the 1.95-million-character archive safety limit.");
  return text;
}
/** Validate native History shape, without assuming a destination graph prefix.
 * Every subject must belong to a visit or its linked query projection. */
export function validateHistoryArchive(triples:readonly HistoryTriple[], bounded=true):void {
  if(bounded)historyArchiveText(triples);else for(const triple of triples)historyTripleLine(triple);
  const bySubject=new Map<string,HistoryTriple[]>();
  for(const t of triples){const s=t.s.value!;const group=bySubject.get(s)??[];group.push(t);bySubject.set(s,group);}
  const visits=[...bySubject].filter(([,ts])=>ts.some(t=>t.p.value===RDF+"type"&&t.o.type==="uri"&&t.o.value===VFCT+"QueryHistoryVisit"));
  const seen=new Set<string>();
  const queue:string[]=[];
  for(const [id,ts] of visits){
    const xml=ts.filter(t=>t.p.value===VFCT+"historyQueryXML");
    const created=ts.filter(t=>t.p.value===VFCT+"historyCreated");
    if(xml.length!==1||!xml[0].o.value?.trim().match(/^(?:<\?xml[^>]*>\s*)?<query\b/)||created.length!==1||!Number.isFinite(Date.parse(created[0].o.value??"")))throw new Error(`Invalid History visit: ${id}`);
    queue.push(id);
  }
  const linkPredicates=new Set([BOOKMARK+"recalls",VFCT+"child",VFCT+"attribute"]);
  for(let i=0;i<queue.length;i++){
    const id=queue[i];if(seen.has(id))continue;seen.add(id);
    const group=bySubject.get(id);if(!group)throw new Error(`Incomplete History projection: ${id}`);
    for(const t of group)if(linkPredicates.has(t.p.value??"")){
      if(t.o.type!=="uri")throw new Error("Invalid History projection link.");queue.push(t.o.value!);
    }
  }
  if(seen.size!==bySubject.size)throw new Error("Archive contains RDF subjects outside History visits and their query projections.");
}
/** Existing subjects are immutable during import. An identical archive is a
 * no-op; a conflicting subject aborts before the single INSERT DATA operation. */
export function historyMergeStatements(incoming:readonly HistoryTriple[],existing:readonly HistoryTriple[]):string[] {
  validateHistoryArchive(incoming);
  const existingSubjects=new Set(existing.map(t=>t.s.value));
  const old=new Set(existing.map(historyTripleLine));
  const next=new Set<string>();
  for(const t of incoming){const statement=historyTripleLine(t);if(old.has(statement))continue;
    if(existingSubjects.has(t.s.value))throw new Error(`History import conflicts with existing RDF subject: ${t.s.value}`);
    next.add(statement);
  }
  return [...next];
}
