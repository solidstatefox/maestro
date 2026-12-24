"use client";
import { transformWithMaestroSaxon } from "@/lib/maestro-browser-xslt";
import { sparqlBindingsToXml } from "@/lib/sparql-results-xml";
import { providerFctContextXml } from "@/lib/provider-fct-context";
import { readProviderShapeXml } from "@/lib/provider-shape";

/** Run a provider-owned XSLT to derive SPARQL from the live query and
 * the provider's declared SHACL shape. No geographic predicates in Maestro. */
export async function compileProviderXsltQuery(queryXml: string, shapeUri: string, stylesheet: string, signal?: AbortSignal, expectedEvidence?: { nodeId: string; property: string }): Promise<{ sparql: string; timeoutMs: number; prefix: string; where: string; target: string }> {
  if (!shapeUri || !stylesheet) throw new Error("The provider has no SHACL shape or query stylesheet.");
  const shapeXml = await readProviderShapeXml(shapeUri, signal);
  const compiled = providerFctContextXml(queryXml, shapeXml, shapeUri, expectedEvidence);
  // Provider query compilation consumes the same approved template used for rendering.
  // Its literal <script> result is carried through this pass but is not mounted or
  // executed here; activation remains gated by the independent mui:allowScript grant.
  const output = await transformWithMaestroSaxon(stylesheet, compiled.xml, { signal, providerExecutableMarkup: true });
  const doc = new DOMParser().parseFromString(output, "application/xml");
  const parserError = doc.getElementsByTagName("parsererror")[0];
  if (parserError) {
    throw new Error(`Provider query XSLT returned malformed XML: ${(parserError.textContent ?? "").trim().slice(0, 500)}`);
  }
  if (doc.documentElement.localName !== "query-request") {
    const rootName = doc.documentElement.nodeName || "(no document element)";
    throw new Error(`Provider query XSLT returned <${rootName}> instead of <query-request>. Output: ${output.slice(0, 500)}`);
  }
  if (doc.documentElement.getAttribute("valid") === "false") throw new Error("Provider input shape has no usable query alternatives.");
  const sparql = doc.documentElement.getElementsByTagName("sparql")[0]?.textContent?.trim() ?? "";
  if (!sparql || !/\bSELECT\b/i.test(sparql) || !/\bWHERE\b/i.test(sparql))
    throw new Error("Provider XSLT did not return an valid derived SPARQL query.");
  // Optional structured pieces let a provider's follow-up XSLT construct
  // related projections without parsing or rewriting SPARQL in JavaScript.
  const prefix = doc.documentElement.getElementsByTagName("prefix")[0]?.textContent ?? "";
  const where = doc.documentElement.getElementsByTagName("where")[0]?.textContent ?? "";
  const target = doc.documentElement.getAttribute("target") ?? "";
  return { sparql, timeoutMs: compiled.timeoutMs, prefix, where, target };
}

/** Apply any provider-owned result stylesheet. The returned XML is deliberately
 * not interpreted as a map object in the generic host. */
export async function transformProviderQueryResults(payload: Parameters<typeof sparqlBindingsToXml>[0], stylesheet: string, signal?: AbortSignal): Promise<Document> {
  const resultsXml = sparqlBindingsToXml(payload);
  // Provider result processing receives a stable, provider-neutral envelope.
  // The stylesheet decides how the SPARQL bindings establish applicability.
  const xml = `<mctx:provider-results xmlns:mctx="gttp://ggg.maestro.ui/context"><mctx:sparql-results>${resultsXml}</mctx:sparql-results></mctx:provider-results>`;
  const output = await transformWithMaestroSaxon(stylesheet, xml, { signal });
  const doc = new DOMParser().parseFromString(output, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("Provider result stylesheet returned invalid XML.");
  return doc;
}
