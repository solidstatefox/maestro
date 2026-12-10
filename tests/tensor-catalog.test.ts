import assert from "node:assert/strict";
import test from "node:test";
import { MUI, TensorCatalog, decodeRegistry } from "../src/lib/tensor/catalog";
import type { SeedTerm, SeedTriple } from "../src/lib/seed-rdf-types";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const iri = (value: string): SeedTerm => ({ termType: "NamedNode", value });
const literal = (value: string, datatype?: string): SeedTerm => ({
  termType: "Literal",
  value,
  ...(datatype ? { datatype: { value: datatype } } : {}),
});
const add = (triples: SeedTriple[], subject: string, predicate: string, object: SeedTerm) => {
  triples.push({ subject: iri(subject), predicate: iri(predicate), object });
};

function addDefinition(triples: SeedTriple[], options: {
  iri: string;
  kind: "DistanceFunction" | "SimilarityFunction" | "NormalizationFunction";
  entryPoint: string;
  input: string;
  output: string;
  normalization?: string;
  accepts?: string;
}) {
  const implementation = options.iri + "Implementation";
  add(triples, options.iri, RDF + "type", iri(MUI + options.kind));
  add(triples, options.iri, RDFS + "label", literal(options.iri.split("#").pop() ?? options.iri, "en"));
  add(triples, options.iri, MUI + "tensorFamily", iri(MUI + "TensorTest"));
  add(triples, options.iri, MUI + "tensorInputKind", iri(MUI + options.input));
  add(triples, options.iri, MUI + "tensorOutputKind", iri(MUI + options.output));
  add(triples, options.iri, MUI + "tensorVersion", literal("1.0.0", XSD + "string"));
  add(triples, options.iri, MUI + "tensorFormula", literal("test formula"));
  add(triples, options.iri, MUI + "tensorDomain", literal("test domain"));
  add(triples, options.iri, MUI + "tensorImplementation", iri(implementation));
  if (options.normalization) add(triples, options.iri, MUI + "tensorDefaultNormalization", iri(options.normalization));
  if (options.accepts) add(triples, options.iri, MUI + "tensorAcceptsOutput", iri(options.accepts));

  add(triples, implementation, RDF + "type", iri(MUI + "TensorFunctionImplementation"));
  add(triples, implementation, MUI + "tensorBackend", iri(MUI + "TensorLocal"));
  add(triples, implementation, MUI + "tensorEntryPoint", literal(options.entryPoint));
  add(triples, implementation, MUI + "tensorVersion", literal("1.0.0", XSD + "string"));
  add(triples, implementation, MUI + "tensorImplementationStatus", iri(MUI + "TensorProposed"));
}

test("conflicting optional tensorLatex annotations do not disable the Tensor catalog", () => {
  const triples: SeedTriple[] = [];
  const definition = MUI + "DamerauLevenshteinDistance";
  addDefinition(triples, {
    iri: definition,
    kind: "DistanceFunction",
    entryPoint: "lexical.damerauLevenshtein",
    input: "TensorStringPair",
    output: "TensorNonNegativeDistance",
  });
  add(triples, definition, MUI + "tensorLatex", literal("d(a,b)=formula-one"));
  add(triples, definition, MUI + "tensorLatex", literal("d(a,b)=formula-two"));

  const decoded = decodeRegistry(triples);
  assert.equal(decoded.definitions.length, 1);
  assert.equal(decoded.definitions[0].iri, definition);
  assert.equal(decoded.definitions[0].latex, undefined);
});

test("RDF term identity and its identity normalization remain eligible Axis options", () => {
  const triples: SeedTriple[] = [];
  const identity = MUI + "RDFTermIdentity";
  const normalization = MUI + "IdentityNormalization";
  addDefinition(triples, {
    iri: identity,
    kind: "SimilarityFunction",
    entryPoint: "identity.rdfTerm",
    input: "TensorRDFTermPair",
    output: "TensorUnitCloseness",
    normalization,
  });
  addDefinition(triples, {
    iri: normalization,
    kind: "NormalizationFunction",
    entryPoint: "normalization.identity",
    input: "TensorScalar",
    output: "TensorUnitCloseness",
    accepts: MUI + "TensorUnitCloseness",
  });

  const catalog = new TensorCatalog(triples);
  assert.equal(catalog.isEligible(catalog.get(identity)), true);
  assert.equal(catalog.isEligible(catalog.get(normalization)), true);
});
