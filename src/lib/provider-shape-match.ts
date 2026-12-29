/** Predicate/datatype evidence matching over input shapes, evaluated locally.
 * Virtuoso silently misses, or fails to compile, SPARQL that walks RDF lists
 * through nested or repeated property paths, so SPARQL only returns flat triples. */
export type ShapeTriple = { s: string; p: string; o: string };

const SH = "http://www.w3.org/ns/shacl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";

export const SHAPE_PREDICATES = [MUI+"accepts", SH+"property", SH+"or", SH+"and", SH+"xone",
  RDF+"first", RDF+"rest", SH+"path", SH+"datatype", MUI+"datatype"];

/** Returns (provider, shape) pairs with a matching path or datatype anywhere in the
 * shape. sh:and and sh:xone are evidence containers; their semantics are not evaluated. */
export function matchProviderShapes(triples: ShapeTriple[], property: string, datatypes: readonly string[]) {
  const index = new Map<string, Map<string, string[]>>();
  for (const { s, p, o } of triples) {
    const predicates = index.get(s) ?? new Map<string, string[]>();
    predicates.set(p, [...(predicates.get(p) ?? []), o]);
    index.set(s, predicates);
  }
  const objects = (subject: string, predicate: string) => index.get(subject)?.get(predicate) ?? [];
  const members = (head: string) => {
    const result: string[] = [], seen = new Set<string>(), pending = [head];
    while (pending.length) {
      const cell = pending.pop()!;
      if (seen.has(cell)) continue;
      seen.add(cell);
      result.push(...objects(cell, RDF+"first"));
      pending.push(...objects(cell, RDF+"rest"));
    }
    return result;
  };
  const evidence = new Set(datatypes);
  const matches = (shape: string) => {
    const seen = new Set<string>(), pending = [shape];
    while (pending.length) {
      const node = pending.pop()!;
      if (seen.has(node)) continue;
      seen.add(node);
      if (objects(node, SH+"path").includes(property) ||
          [SH+"datatype", MUI+"datatype"].some(predicate => objects(node, predicate).some(value => evidence.has(value)))) return true;
      pending.push(...objects(node, SH+"property"));
      for (const operator of [SH+"or", SH+"and", SH+"xone"])
        for (const head of objects(node, operator)) pending.push(...members(head));
    }
    return false;
  };
  return triples.filter(triple => triple.p === MUI+"accepts" && matches(triple.o))
    .map(triple => ({ provider: triple.s, shape: triple.o }));
}
