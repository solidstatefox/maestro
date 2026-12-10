import rdf from "@zazuko/env";
import SHACLValidator from "rdf-validate-shacl";
import type { SeedTerm, SeedTriple } from "../seed-rdf-types";
const XSD = "http://www.w3.org/2001/XMLSchema#";
function dataset(triples: readonly SeedTriple[]) { const data = rdf.dataset(); const toTerm = (t: SeedTerm) => t.termType === "NamedNode" ? rdf.namedNode(t.value) : t.termType === "BlankNode" ? rdf.blankNode(t.value) : t.language ? rdf.literal(t.value, t.language) : rdf.literal(t.value, rdf.namedNode(t.datatype?.value ?? XSD + "string")); for (const t of triples) {
    const s = toTerm(t.subject), p = toTerm(t.predicate);
    if (s.termType === "Literal" || p.termType !== "NamedNode")
        throw new Error("Invalid RDF triple");
    data.add(rdf.quad(s, p, toTerm(t.object)));
} return data; }
export async function validateTensorRegistryRdf(builtin: SeedTriple[], extensions: SeedTriple[]) { const shapes = dataset(builtin), data = dataset([...builtin, ...extensions]); const report = await new SHACLValidator(shapes, { factory: rdf }).validate(data); if (!report.conforms)
    throw new Error(`Tensor registry SHACL validation failed (${report.results.length} violations)`); }
