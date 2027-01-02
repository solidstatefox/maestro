import { createSparqlBuilder } from "./sparql-builder";

export type LinkedDataImportTerm = {
  value: string;
  termType: "NamedNode" | "BlankNode" | "Literal";
  datatype?: string;
  language?: string;
};
export type LinkedDataImportTriple = {
  subject: LinkedDataImportTerm;
  predicate: LinkedDataImportTerm;
  object: LinkedDataImportTerm;
};

/** Virtuoso/URIBurner slash form: https://host/path becomes https/host/path. */
export function uriBurnerStylePrefix(resourceUri: string): string {
  const url = new URL(resourceUri);
  const match = /^(https?):\/\/([^/?#]+)([\s\S]*)$/i.exec(resourceUri);
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || !match || match[2].includes("@"))
    throw new Error("Linked Data import requires an absolute HTTP(S) Record URI without embedded credentials.");
  // Preserve the original authority, path, query and fragment spelling. The
  // only transformation is URI-Burner’s scheme:// -> scheme/ path form.
  return `${match[1]}/${match[2]}${match[3]}`;
}

/** Keep the original resource URI visible and reversible in the graph path. */
export function linkedDataRecordGraphIri(personalGraphBase: string, resourceUri: string): string {
  const base = personalGraphBase.trim().replace(/\/+$/, "");
  if (!/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\x60\\]+$/i.test(base))
    throw new Error("The Personal Graph Server base IRI is invalid.");
  return `${base}/dref/${uriBurnerStylePrefix(resourceUri)}`;
}

function iri(value: string): string {
  if (!/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^\x60\\]+$/i.test(value))
    throw new Error("A Linked Data triple contains an invalid IRI.");
  return `<${value}>`;
}
function term(value: LinkedDataImportTerm): string {
  if (value.termType === "NamedNode") return iri(value.value);
  if (value.termType === "BlankNode") {
    const label = value.value.replace(/^_:/, "");
    if (!/^[A-Za-z_][A-Za-z0-9._-]*$/.test(label)) throw new Error("A Linked Data blank-node label is invalid.");
    return `_:${label}`;
  }
  const lexical = JSON.stringify(value.value);
  if (value.language) {
    if (!/^[A-Za-z]+(?:-[A-Za-z0-9]+)*$/.test(value.language)) throw new Error("A Linked Data language tag is invalid.");
    return `${lexical}@${value.language}`;
  }
  return value.datatype && value.datatype !== "http://www.w3.org/2001/XMLSchema#string"
    ? `${lexical}^^${iri(value.datatype)}` : lexical;
}
function graphChildIri(graphIri: string, child: string): string {
  const split = graphIri.search(/[?#]/);
  const path = split < 0 ? graphIri : graphIri.slice(0, split);
  const suffix = split < 0 ? "" : graphIri.slice(split);
  return `${path.replace(/\/+$/, "")}/${child}${suffix}`;
}
function tripleLine(triple: LinkedDataImportTriple): string {
  if (triple.predicate.termType !== "NamedNode") throw new Error("An RDF predicate must be an IRI.");
  return `${term(triple.subject)} ${term(triple.predicate)} ${term(triple.object)} .`;
}

/** Replaces both deterministic graphs, then stores RDF triples and reified provenance separately. */
export function buildLinkedDataImportUpdates(graphIri: string, resourceUri: string, triples: readonly LinkedDataImportTriple[]): string[] {
  const graph = iri(graphIri);
  const provenanceGraphIri = graphChildIri(graphIri, "provenance");
  const provenanceGraph = iri(provenanceGraphIri);
  const source = iri(resourceUri);
  const ordered = [...triples].sort((a, b) => tripleLine(a).localeCompare(tripleLine(b)));
  const statements = ordered.map((triple, index) => {
    const statement = iri(graphChildIri(graphIri, `statement/${index}`));
    return `${statement} <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <http://www.w3.org/1999/02/22-rdf-syntax-ns#Statement> ;
      <http://www.w3.org/1999/02/22-rdf-syntax-ns#subject> ${term(triple.subject)} ;
      <http://www.w3.org/1999/02/22-rdf-syntax-ns#predicate> ${term(triple.predicate)} ;
      <http://www.w3.org/1999/02/22-rdf-syntax-ns#object> ${term(triple.object)} ;
      <http://www.w3.org/ns/prov#wasDerivedFrom> ${source} .`;
  });
  const builder = createSparqlBuilder();
  const updates = [
    builder.buildQuery({ kind: "update", dropGraph: graph, dropSilent: true, where: [] }),
    builder.buildQuery({ kind: "update", dropGraph: provenanceGraph, dropSilent: true, where: [] }),
  ];
  if (ordered.length) updates.push(builder.buildQuery({ kind: "update", insertData: `GRAPH ${graph} {
      ${ordered.map(tripleLine).join("\n      ")}
    }
    GRAPH ${provenanceGraph} {
      ${statements.join("\n      ")}
    }`, where: [] }));
  return updates;
}

/** Persist only the caller-supplied Linked Data minus DESCRIBE set. */
export async function persistLinkedDataRecordImport(resourceUri: string,
  disjointTriples: readonly LinkedDataImportTriple[], signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const { personalContext, updatePersonal } = await import("@/lib/client-personal-sparql");
  const context = await personalContext();
  const graphIri = linkedDataRecordGraphIri(context.base, resourceUri);
  const updates = buildLinkedDataImportUpdates(graphIri, resourceUri, disjointTriples);
  for (const update of updates) {
    signal.throwIfAborted();
    await updatePersonal(update, signal, undefined, "RecordLinkedDataImport", context.session, "view", { tab: "shared", ribbon: "query" });
  }
  return graphIri;
}
