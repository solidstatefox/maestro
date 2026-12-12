export type SparqlRdfBinding = {
  type: string;
  value: string;
  datatype?: string;
  "xml:lang"?: string;
};
export type SparqlRdfTriple<T extends SparqlRdfBinding = SparqlRdfBinding> = {
  subject: T;
  predicate: T;
  object: T;
};

/** Normalize RDF 1.1 simple and language literal encodings before identity checks. */
export function normalizeRdfBinding(term: SparqlRdfBinding): SparqlRdfBinding {
  const datatype = term.datatype === "http://www.w3.org/2001/XMLSchema#string" ||
    (Boolean(term["xml:lang"]) && term.datatype === "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString")
    ? undefined : term.datatype;
  return {
    ...term,
    type: term.type === "typed-literal" ? "literal" : term.type,
    ...(term["xml:lang"] ? { "xml:lang": term["xml:lang"].toLowerCase() } : {}),
    ...(datatype ? { datatype } : { datatype: undefined }),
  };
}

/** RDF-term identity includes term kind, lexical value, datatype and language. */
export function rdfBindingIdentity(term: SparqlRdfBinding): string {
  const normalized = normalizeRdfBinding(term);
  return JSON.stringify([normalized.type, normalized.value, normalized.datatype ?? "", normalized["xml:lang"] ?? ""]);
}
export function rdfTripleIdentity<T extends SparqlRdfBinding>(triple: SparqlRdfTriple<T>): string {
  return JSON.stringify([
    rdfBindingIdentity(triple.subject),
    rdfBindingIdentity(triple.predicate),
    rdfBindingIdentity(triple.object),
  ]);
}

/** Linked Data minus DESCRIBE, compared by RDF-term identity rather than lexical strings. */
export function rdfTripleSetDifference<T extends SparqlRdfBinding>(
  linkedData: readonly SparqlRdfTriple<T>[],
  describe: readonly SparqlRdfTriple<T>[],
): SparqlRdfTriple<T>[] {
  const existing = new Set(describe.map(rdfTripleIdentity));
  return linkedData.filter(triple => !existing.has(rdfTripleIdentity(triple))).map(triple => ({
    subject: normalizeRdfBinding(triple.subject) as T,
    predicate: normalizeRdfBinding(triple.predicate) as T,
    object: normalizeRdfBinding(triple.object) as T,
  }));
}
