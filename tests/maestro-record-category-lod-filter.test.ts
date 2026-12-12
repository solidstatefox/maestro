import test from "node:test";
import assert from "node:assert/strict";
import { discoverLinkedDataCategoryProperties, type LinkedDataDescription, type LinkedDataTerm } from "../src/lib/linked-data-description";

const iri = (value: string): LinkedDataTerm => ({ termType: "NamedNode", value });
const blank = (value: string): DereferencedTerm => ({ termType: "BlankNode", value });
const triple = (subject: DereferencedTerm, predicate: string, object: DereferencedTerm) => ({
  subject, predicate: iri(predicate), object,
});
const category = "https://example.test/vocab/Person";
const description = (triples: LinkedDataDescription["triples"]): DereferencedData => ({
  status: "complete", requestedUrl: category, finalUrl: category, triples,
});

test("Category SHACL paths and OWL restrictions discover outgoing properties through blank-node shapes", () => {
  const result = discoverLinkedDataCategoryProperties(description([
    triple(iri(category), "http://www.w3.org/ns/shacl#property", blank("shape")),
    triple(blank("shape"), "http://www.w3.org/ns/shacl#path", iri("https://example.test/name")),
    triple(iri(category), "http://www.w3.org/2000/01/rdf-schema#subClassOf", blank("restriction")),
    triple(blank("restriction"), "http://www.w3.org/2002/07/owl#onProperty", iri("https://example.test/age")),
  ]), category);
  assert.deepEqual(result, {
    outgoing: ["https://example.test/age", "https://example.test/name"],
    incoming: [],
  });
});

test("Category domainIncludes and rangeIncludes declarations discover forward and reverse properties", () => {
  const result = discoverDereferencedCategoryProperties(description([
    triple(iri("https://example.test/worksFor"), "https://schema.org/domainIncludes", iri(category)),
    triple(iri("https://example.test/memberOf"), "http://www.w3.org/2000/01/rdf-schema#range", iri(category)),
  ]), category);
  assert.deepEqual(result, {
    outgoing: ["https://example.test/worksFor"],
    incoming: ["https://example.test/memberOf"],
  });
});

test("Category superclass declarations admit inherited domain/range properties", () => {
  const parent = "https://example.test/vocab/Agent";
  const result = discoverDereferencedCategoryProperties(description([
    triple(iri(category), "http://www.w3.org/2000/01/rdf-schema#subClassOf", iri(parent)),
    triple(iri("https://example.test/identifier"), "http://www.w3.org/2000/01/rdf-schema#domain", iri(parent)),
  ]), category);
  assert.deepEqual(result.outgoing, ["https://example.test/identifier"]);
});

test("failed or empty Category dereferencing never creates a property filter", () => {
  assert.deepEqual(discoverDereferencedCategoryProperties({
    status: "failed", requestedUrl: category, triples: [], error: "offline",
  }, category), { outgoing: [], incoming: [] });
  assert.deepEqual(discoverDereferencedCategoryProperties(description([]), category), {
    outgoing: [], incoming: [],
  });
});
