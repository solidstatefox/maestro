"use client";
import { Parser } from "n3";
import { parseFctQuerySnapshot } from "./fct-query-clone";
import { personalContext, selectPersonal, updatePersonal, type PersonalContext } from "@/lib/client-personal-sparql";
import { GRAPH, resolveGraph } from "@/constants";
import { HISTORY_ARCHIVE_CHARS, historyMergeStatements, validateHistoryArchive, type HistoryTriple } from "./history-archive";
import { readRdfArchive } from "./paged-rdf-archive";
import { archiveZip } from "./rdf-archive-zip";
import { historyBatchEntries } from "./rdf-archive-batches";
import { createSparqlBuilder } from "./sparql-builder";
const scope={tab:"personal",ribbon:"session"} as const;
async function rows(ctx:PersonalContext,signal:AbortSignal):Promise<HistoryTriple[]> {
  return readRdfArchive(resolveGraph(GRAPH.HISTORY,ctx.base),query=>selectPersonal(query,ctx,signal,"HistoryTransfer:read","view",scope),signal);
}
export async function exportHistoryTurtle(signal:AbortSignal):Promise<{blob:Blob;count:number;batches:number}> {
  const ctx=await personalContext();const triples=await rows(ctx,signal);
  validateHistoryArchive(triples,false);
  const entries=historyBatchEntries(triples);
  const blob=archiveZip([...entries,{name:"manifest.json",content:JSON.stringify({format:"maestro-history-turtle-batches",version:1,count:triples.length,batches:entries.length,note:"Turtle fragments together represent the entire graph; individual fragments may not contain complete History projections."},null,2)}]);
  signal.throwIfAborted();if((await personalContext()).session!==ctx.session)throw new Error("Personal session changed.");
  return {blob,count:triples.length,batches:entries.length};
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
    const update=createSparqlBuilder().buildQuery({kind:"update",insertData:`GRAPH <${graph}> { ${statements.join("\n")} }`,where:[]});
    if(update.length>2_000_000)throw new Error("History import exceeds the bounded update limit; nothing was imported.");
    await updatePersonal(update,signal,undefined,"HistoryTransfer:import",ctx.session,"view",scope);
  }
  signal.throwIfAborted();return statements.length;
}
