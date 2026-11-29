"use client";
import { Parser } from "n3";
import { parseFctQuerySnapshot } from "./fct-query-clone";
import { personalContext, selectPersonal, updatePersonal, type PersonalContext } from "@/lib/client-personal-sparql";
import { GRAPH, resolveGraph } from "@/lib/constants/graphs";
import { HISTORY_ARCHIVE_TRIPLES, HISTORY_ARCHIVE_CHARS, historyArchiveText, historyMergeStatements, validateHistoryArchive, type HistoryTriple } from "./history-archive";
const scope={tab:"personal",ribbon:"session"} as const;
async function rows(ctx:PersonalContext,signal:AbortSignal):Promise<HistoryTriple[]> {
  const graph=resolveGraph(GRAPH.HISTORY,ctx.base);
  const bindings=await selectPersonal(`SELECT ?s ?p ?o WHERE { GRAPH <${graph}> { ?s ?p ?o } } LIMIT ${HISTORY_ARCHIVE_TRIPLES+1}`,ctx,signal,"HistoryTransfer:read","view",scope);
  if(bindings.length>HISTORY_ARCHIVE_TRIPLES)throw new Error("History exceeds the 20,000-triple archive safety limit.");
  return bindings.map(row=>{if(!row.s||!row.p||!row.o)throw new Error("Incomplete History RDF result.");return {s:row.s,p:row.p,o:row.o};});
}
export async function exportHistoryTurtle(signal:AbortSignal):Promise<{content:string;count:number}> {
  const ctx=await personalContext();const triples=await rows(ctx,signal);
  signal.throwIfAborted();if((await personalContext()).session!==ctx.session)throw new Error("Personal session changed.");
  validateHistoryArchive(triples);
  return {content:historyArchiveText(triples)+"\n",count:triples.length};
}
export async function importHistoryTurtle(content:string,signal:AbortSignal):Promise<number> {
  const ctx=await personalContext();
  if(content.length>HISTORY_ARCHIVE_CHARS+1)throw new Error("History file exceeds the archive safety limit.");
  const quads=new Parser({format:"Turtle"}).parse(content);
  const incoming:HistoryTriple[]=quads.map(q=>{
    if(q.graph.termType!=="DefaultGraph" || q.subject.termType!=="NamedNode" || q.predicate.termType!=="NamedNode" || !["NamedNode","Literal"].includes(q.object.termType))throw new Error("History imports require Turtle with named query nodes and no named graph override.");
    return {s:{type:"uri",value:q.subject.value},p:{type:"uri",value:q.predicate.value},o:q.object.termType==="Literal"?{type:"literal",value:q.object.value,datatype:q.object.datatype.value,"xml:lang":q.object.language}:{type:"uri",value:q.object.value}};
  });
  validateHistoryArchive(incoming);
  for (const t of incoming) if(t.p.value==="https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#historyQueryXML")parseFctQuerySnapshot(t.o.value!);
  signal.throwIfAborted();
  const existing=await rows(ctx,signal);
  const statements=historyMergeStatements(incoming,existing);
  signal.throwIfAborted();if((await personalContext()).session!==ctx.session)throw new Error("Personal session changed.");
  if(statements.length){const graph=resolveGraph(GRAPH.HISTORY,ctx.base);
    const update=`INSERT DATA { GRAPH <${graph}> { ${statements.join("\n")} } }`;
    if(update.length>2_000_000)throw new Error("History import exceeds the bounded update limit; nothing was imported.");
    await updatePersonal(update,signal,undefined,"HistoryTransfer:import",ctx.session,"view",scope);
  }
  signal.throwIfAborted();return statements.length;
}
