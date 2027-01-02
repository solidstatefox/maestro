"use client";
import { GRAPH, resolveGraph } from "@/constants";

import { personalContext, personalExists, selectPersonal } from "@/lib/client-personal-sparql";
import { createSparqlBuilder } from "@/lib/sparql-builder";

const OTC = "gttp://ggg.openlink.sw/nlp/transcoder#";
const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const DCT = "http://purl.org/dc/terms/";
const safeIri = (value: string) => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(value) && value.length <= 2048;

/** Catalog lookup is pure client code; the authenticated graph server decides access. */
export async function clientListTranscoders(rulesGraph: string, signal?: AbortSignal) {
  if (!safeIri(rulesGraph)) throw new Error("Invalid OTC rules graph IRI.");
  const ctx = await personalContext();
  const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?transcoder","?title"],
    prefixes:[{prefix:"otc",iri:OTC},{prefix:"mui",iri:MUI},{prefix:"dcterms",iri:DCT}],
    where:[`GRAPH <${rulesGraph}> { ?transcoder a otc:Transcoder ; otc:hasRule ?rule . OPTIONAL { ?transcoder dcterms:title ?title } }`],limit:100});
  const rows=await selectPersonal(query,ctx,signal,"client-otc-discovery:clientListTranscoders","view",{tab:"personal",ribbon:"session"});
  return rows.map(row => ({uri: row.transcoder?.value ?? "", title: row.title?.value || row.transcoder?.value || ""}));
}

/** The chat survey picker never needs the transcoding service: it is an RDF discovery SELECT. */
export async function clientListChatSurveys(signal?: AbortSignal) {
  const ctx = await personalContext();
  // Mirrors graph/manifest.json's otc-transcoders.rdf mapping.
  const rulesGraph = `${resolveGraph(GRAPH.OTC_TRANSCODERS, ctx.base)}`;
  const query=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?transcoder","?title","?description"],
    prefixes:[{prefix:"otc",iri:OTC},{prefix:"mui",iri:MUI},{prefix:"dcterms",iri:DCT}],
    where:[`GRAPH <${rulesGraph}> {
      ?transcoder a otc:Transcoder, mui:Provider ; otc:hasRule ?rule ; mui:accepts ?shape ; mui:widget ?widget .
      ?widget a mui:RdfTranscoderWidget .
      OPTIONAL { ?transcoder dcterms:title ?title }
      OPTIONAL { ?transcoder dcterms:description ?description }
    }`],orderBy:["?title"],limit:50});
  const rows=await selectPersonal(query,ctx,signal,"client-otc-discovery:clientListChatSurveys","view",{tab:"personal",ribbon:"session"});
  return { rulesGraph, surveys: rows.flatMap(row => {
    const uri = row.transcoder?.value;
    return uri ? [{ uri, title: row.title?.value || uri.split("#").pop() || uri,
      description: row.description?.value || "" }] : [];
  }) };
}

/** The OTC import verifier is a simple read of the selected personal graph. */
export async function clientVerifyOtcGraph(graph: string, signal?: AbortSignal): Promise<{exists: boolean}> {
  if (!safeIri(graph)) throw new Error("Invalid OTC graph IRI.");
  const ctx = await personalContext();
  const query=createSparqlBuilder().buildQuery({kind:"ask",where:[`GRAPH <${graph}> { ?s ?p ?o }`]});
  return {exists:await personalExists(query,ctx,signal,"client-otc-discovery:clientVerifyOtcGraph",{tab:"personal",ribbon:"session"})};
}
