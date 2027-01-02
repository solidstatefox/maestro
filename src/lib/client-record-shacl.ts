"use client";
import { GRAPH, resolveGraph } from "@/constants";
/**
 * Standards-based SHACL Core validation for a specifically identified focus node.
 *
 * This intentionally uses a SHACL processor, rather than treating an ad-hoc
 * SPARQL ASK or a hand-written set of tests as SHACL conformance.
 *
 * The same SHACL Core algorithm executes in the browser using @zazuko/env.
 * The host does not inspect shapes or validation reports.
 * SHACL-SPARQL extensions are not supported by rdf-validate-shacl; shapes using
 * those constraints fail explicitly instead of silently reporting conformance.
 */
import rdf from "@zazuko/env";
import { Writer } from "n3";
import type { MaestroQueryScope } from "@/lib/app-lifecycle/query-view-ownership";
import { personalContext, selectPersonal, type PersonalContext } from "@/lib/client-personal-sparql";
import { validateWithPreparedShaclValidator, personalShaclCacheScope } from "@/lib/shacl-prepared-cache";
import { createBlankNodeLabelAllocator } from "@/lib/bnode";
import { createSparqlBuilder } from "@/lib/sparql-builder";
import { isValidRdfIri as goodIri } from "@/lib/rdf-iri";
import { getOrLoadPolicyRegistry } from "@/lib/policy-registry";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const SH = "http://www.w3.org/ns/shacl#";
const XSD = "http://www.w3.org/2001/XMLSchema#";

/** A compact RDF triple from a Record DESCRIBE. */
export type ShaclDataTriple = {
  subject: string;
  subjectType?: "uri" | "bnode";
  predicate: string;
  object: string;
  objectType?: string;
  datatype?: string;
  lang?: string;
};
export type StandardShaclViolation = {
  path: string;
  message: string;
  value?: string;
  focusNode: string;
  sourceShape: string;
  sourceConstraintComponent: string;
  severity: string;
};
export type StandardShaclResult = {
  conforms: boolean;
  complete: true;
  message: string;
  violations: StandardShaclViolation[];
  optionalMissing: [];
  unsupportedConstraints: [];
  /** The actual standard RDF report graph, serialized as N-Triples. */
  reportNTriples: string;
  /** XML rendering of the SHACL report for use as an XSLT input document. */
  reportXml: string;
  standard: "SHACL Core";
};

type Binding = { type?: string; value?: string; datatype?: string; "xml:lang"?: string };
type BindingRow = Record<string, Binding>;
const xmlEscape = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

function term(binding: Binding | undefined, bnodeId: (label: string) => string) {
  if (!binding || typeof binding.value !== "string") throw new Error("Incomplete RDF binding in shapes graph.");
  if (binding.type === "uri") {
    if (!goodIri(binding.value)) throw new Error("Invalid shape IRI in RDF binding.");
    return rdf.namedNode(binding.value);
  }
  if (binding.type === "bnode") {
    return rdf.blankNode(bnodeId(binding.value));
  }
  if (binding["xml:lang"]) return rdf.literal(binding.value, binding["xml:lang"]);
  return rdf.literal(binding.value, datatypeTerm(binding.datatype));
}

function datatypeTerm(datatype?: string) {
  const iri = datatype ?? `${XSD}string`;
  if (!goodIri(iri)) throw new Error(`Invalid RDF datatype IRI: ${JSON.stringify(iri)}.`);
  return rdf.namedNode(iri);
}

function dataTerm(iriOrBlank: string, bnodeId: (label: string) => string) {
  if (iriOrBlank.startsWith("_:")) {
    return rdf.blankNode(bnodeId(iriOrBlank));
  }
  if (!goodIri(iriOrBlank)) throw new Error(`Invalid RDF subject or object IRI: ${JSON.stringify(iriOrBlank)}.`);
  return rdf.namedNode(iriOrBlank);
}

/** Retrieve the selected shape and its reachable SHACL subshapes, lists, and paths.
 * Importantly, this does not query or download all policies in the personal graph.
 * A bounded result which reaches the limit is an error, never an apparent pass.
 */
export async function readClientShaclShapeTriples(shapeUri: string, signal: AbortSignal | undefined, scope: MaestroQueryScope,
  context?:PersonalContext, operationClockId?: string, cacheRevision = "", cacheTtlMs = 60_000,
  onQuery?: (query: string) => void): Promise<BindingRow[]> {
  if (!goodIri(shapeUri)) throw new Error("Invalid SHACL shape IRI.");
  const ctx = context ?? await personalContext();
  const identity = JSON.stringify([personalShaclCacheScope(ctx),ctx.base,shapeUri]);
  const key = cacheRevision || "shape-closure";
  return getOrLoadPolicyRegistry("policy",identity,key,async sharedSignal=>{
    const shapesGraph = `${resolveGraph(GRAPH.SHACL_POLICIES, ctx.base)}`;
    if (!goodIri(shapesGraph)) throw new Error("Invalid personal SHACL graph IRI.");
    const max = 5000;
    const sparql=createSparqlBuilder().buildQuery({kind:"select",distinct:true,projections:["?s","?p","?o"],
      prefixes:[{prefix:"sh",iri:SH},{prefix:"rdf",iri:RDF}],
      where:[`GRAPH <${shapesGraph}> {
        <${shapeUri}> (sh:property|sh:in|sh:or|sh:and|sh:xone|sh:not|sh:node|sh:qualifiedValueShape|sh:path|sh:alternativePath|sh:inversePath|sh:zeroOrMorePath|sh:oneOrMorePath|sh:zeroOrOnePath|rdf:first|rdf:rest)* ?s .
        ?s ?p ?o .
      }`],limit:max+1});
    onQuery?.(sparql);
    const rows = await selectPersonal(sparql, ctx, sharedSignal,"client-record-shacl:readClientShaclShapeTriples","view",scope,undefined,undefined,operationClockId) as BindingRow[];
    if (!rows.length) throw new Error(`SHACL shape ${shapeUri} is missing or inaccessible in ${shapesGraph}.`);
    if (rows.length > max) throw new Error("SHACL shape exceeds the 5000-triple validation limit.");
    return rows;
  },signal,"values",cacheTtlMs);
}

/** Validate a single focus node. This explicit target is ephemeral: no data or
 * shape triples are written to the user's personal named graphs.
 */
export async function validateClientShaclRecord(
  shapeUri: string, focusUri: string, triples: ShaclDataTriple[], signal?: AbortSignal, operationClockId?: string,
): Promise<StandardShaclResult> {
  if (!goodIri(shapeUri) || !(goodIri(focusUri) || /^_:[^\s<>]+$/.test(focusUri))) throw new Error("A valid shape and RDF focus node are required.");
  if (!Array.isArray(triples) || triples.length > 10000) throw new Error("A bounded DESCRIBE triple list is required.");
  const context=await personalContext();
  const rows = await readClientShaclShapeTriples(shapeUri, signal, {tab:"record",ribbon:"session"},context,operationClockId);
  if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
  const cacheScope=personalShaclCacheScope(context);
  return validateClientShaclRows(shapeUri, focusUri, rows, triples,[focusUri],cacheScope);
}

/** Pure validation step; also used by tests without a personal SPARQL server. */
export async function validateClientShaclRows(
  shapeUri: string, focusUri: string, rows: BindingRow[], triples: ShaclDataTriple[],
  focusUris: readonly string[] = [focusUri], cacheScope = "",
): Promise<StandardShaclResult> {
  const validFocus = (value: string) => goodIri(value) || /^_:[^\s<>]+$/.test(value);
  if (!goodIri(shapeUri) || !validFocus(focusUri)) throw new Error("A valid shape and RDF focus node are required.");
  if (!Array.isArray(triples) || triples.length > 10000) throw new Error("A bounded RDF triple list is required.");
  if (!focusUris.length || focusUris.length > 5000 || focusUris.some(uri => !validFocus(uri))) throw new Error("A bounded list of valid SHACL focus nodes is required.");
  const cacheKey=JSON.stringify([cacheScope,shapeUri,[...focusUris].sort(),rows]);
  const dataBlankNodes = createBlankNodeLabelAllocator("data");
  // Keep target blank-node labels stable across prepared-validator cache hits,
  // even if the surrounding RDF triple order or neighborhood changes.
  for (const focus of [...focusUris].filter(value => value.startsWith("_:")).sort()) dataBlankNodes(focus);
  const focusTerm = (value: string) => value.startsWith("_:")
    ? rdf.blankNode(dataBlankNodes(value))
    : rdf.namedNode(value);
  const buildShapes = () => {
    const shapes = rdf.dataset();
    const shapeBlankNodes = createBlankNodeLabelAllocator("sh");
    for (const row of rows) {
      if (!row.s || !row.p || !row.o) continue;
      const subject = term(row.s, shapeBlankNodes);
      const predicate = term(row.p, shapeBlankNodes);
      if (predicate.termType !== "NamedNode" || subject.termType === "Literal") throw new Error("Malformed RDF in SHACL shape.");
      shapes.add(rdf.quad(subject, predicate, term(row.o, shapeBlankNodes)));
    }
    const shapeNode = rdf.namedNode(shapeUri);
    shapes.add(rdf.quad(shapeNode, rdf.namedNode(`${RDF}type`), rdf.namedNode(`${SH}NodeShape`)));
    for (const uri of focusUris) shapes.add(rdf.quad(shapeNode, rdf.namedNode(`${SH}targetNode`), focusTerm(uri)));
    if ([...shapes].some(q => q.predicate.value === `${SH}sparql`)) {
      throw new Error(`Shape ${shapeUri} uses sh:sparql; the SHACL Core validator cannot evaluate SHACL-SPARQL constraints.`);
    }
    return shapes;
  };
  const data = rdf.dataset();
  for (const [index, triple] of triples.entries()) {
    try {
      if (!triple || !goodIri(triple.predicate) || !triple.subject || typeof triple.object !== "string" || triple.object.length > 100000) {
        throw new Error("Invalid DESCRIBE triple for SHACL validation.");
      }
      const subjectValue = triple.subjectType === "bnode" && !triple.subject.startsWith("_:") ? `_:${triple.subject}` : triple.subject;
      if (triple.subjectType === "uri" && !goodIri(subjectValue)) throw new Error(`Invalid RDF subject IRI: ${JSON.stringify(subjectValue)}.`);
      const subject = dataTerm(subjectValue, dataBlankNodes);
      const predicate = rdf.namedNode(triple.predicate);
      if (triple.objectType === "uri" && !goodIri(triple.object)) throw new Error(`Invalid RDF object IRI: ${JSON.stringify(triple.object)}.`);
      const object = triple.objectType === "uri"
        ? dataTerm(triple.object, dataBlankNodes)
        : triple.objectType === "bnode"
          ? dataTerm(triple.object.startsWith("_:") ? triple.object : `_:${triple.object}`, dataBlankNodes)
          : triple.lang
          ? rdf.literal(triple.object, triple.lang)
          : rdf.literal(triple.object, datatypeTerm(triple.datatype));
      data.add(rdf.quad(subject, predicate, object));
    } catch (error) {
      throw new Error(`Record RDF triple ${index + 1}: ${error instanceof Error ? error.message : String(error)}\n${JSON.stringify(triple)}`);
    }
  }
  const report = await validateWithPreparedShaclValidator(cacheKey, buildShapes, validator => validator.validate(data));
  const violations: StandardShaclViolation[] = report.results.map(result => ({
    path: result.path?.value ?? "",
    message: Array.isArray(result.message) ? result.message.map(msg => typeof msg === "string" ? msg : msg.value).join("; ") : String(result.message ?? "SHACL constraint violation"),
    ...(result.value ? { value: result.value.value } : {}),
    focusNode: result.focusNode?.value ?? focusUri,
    sourceShape: result.sourceShape?.value ?? shapeUri,
    sourceConstraintComponent: result.sourceConstraintComponent?.value ?? "",
    severity: result.severity?.value ?? `${SH}Violation`,
  }));
  const reportGraph = [...report.dataset];
  const reportNTriples = await new Promise<string>((resolve, reject) => {
    const writer = new Writer({ format: "N-Triples" });
    writer.addQuads(reportGraph);
    writer.end((error, text) => error ? reject(error) : resolve(text ?? ""));
  });
  const reportXml = `<sh:ValidationReport xmlns:sh="${SH}" conforms="${report.conforms ? "true" : "false"}" focusNode="${xmlEscape(focusUri)}" shape="${xmlEscape(shapeUri)}">${violations.map(v =>
    `<sh:result><sh:ValidationResult focusNode="${xmlEscape(v.focusNode)}" sourceShape="${xmlEscape(v.sourceShape)}" resultPath="${xmlEscape(v.path)}" severity="${xmlEscape(v.severity)}" sourceConstraintComponent="${xmlEscape(v.sourceConstraintComponent)}"${v.value === undefined ? "" : ` value="${xmlEscape(v.value)}"`}><sh:resultMessage>${xmlEscape(v.message)}</sh:resultMessage></sh:ValidationResult></sh:result>`).join("")}</sh:ValidationReport>`;
  return {
    conforms: report.conforms, complete: true,
    message: report.conforms ? "SHACL Core validation passed." : `${violations.length} SHACL Core violation(s).`,
    violations, optionalMissing: [], unsupportedConstraints: [], reportNTriples, reportXml, standard: "SHACL Core",
  };
}
