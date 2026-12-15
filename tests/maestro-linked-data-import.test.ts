import test from "node:test";
import assert from "node:assert/strict";
import { buildLinkedDataImportUpdates, linkedDataRecordGraphIri, uriBurnerStylePrefix, type LinkedDataImportTriple } from "../src/lib/linked-data-import";
import { rdfTripleSetDifference, type SparqlRdfTriple } from "../src/lib/rdf-term-identity";

const record = "https://data.example.test/id/person/42?view=full#me";
const triple: LinkedDataImportTriple = {
  subject: { termType: "NamedNode", value: record },
  predicate: { termType: "NamedNode", value: "https://schema.org/name" },
  object: { termType: "Literal", value: "Ada \"Lovelace\"", language: "en" },
};

test("URI-Burner graph suffix preserves the original HTTP URI in slash form", () => {
  assert.equal(uriBurnerStylePrefix(record), "https/data.example.test/id/person/42?view=full#me");
  assert.equal(linkedDataRecordGraphIri("https://pgs.example.test/user/query", record),
    "https://pgs.example.test/user/query/dref/https/data.example.test/id/person/42?view=full#me");
});

test("Linked Data import stores triples and per-triple provenance in separate deterministic graphs", () => {
  const graph = linkedDataRecordGraphIri("https://pgs.example.test/user/query", record);
  const updates = buildLinkedDataImportUpdates(graph, record, [triple]);
  assert.equal(updates.length, 3);
  assert.match(updates[0], /^DROP SILENT GRAPH </);
  assert.match(updates[1], /\/provenance\?view=full#me>$/);
  assert.match(updates[2], /GRAPH <https:\/\/pgs\.example\.test\/user\/query\/dref\/https\/data\.example\.test\/id\/person\/42\?view=full#me>/);
  assert.match(updates[2], /"Ada \\"Lovelace\\""@en/);
  assert.match(updates[2], /prov#wasDerivedFrom/);
  assert.match(updates[2], /rdf-syntax-ns#Statement/);
});

test("Linked Data set difference uses RDF term identity, including language, datatype and blank nodes", () => {
  const subject = { type: "uri", value: "https://example.test/subject" };
  const predicate = { type: "uri", value: "https://example.test/p" };
  const described: SparqlRdfTriple[] = [
    { subject, predicate, object: { type: "literal", value: "same", datatype: "http://www.w3.org/2001/XMLSchema#string" } },
    { subject, predicate, object: { type: "uri", value: "https://example.test/value" } },
    { subject, predicate, object: { type: "bnode", value: "_:shared" } },
    { subject, predicate, object: { type: "literal", value: "bonjour", datatype: "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString", "xml:lang": "en" } },
  ];
  const linked: SparqlRdfTriple[] = [
    { subject, predicate, object: { type: "literal", value: "same" } },
    { subject, predicate, object: { type: "literal", value: "same", "xml:lang": "en" } },
    { subject, predicate, object: { type: "uri", value: "https://example.test/value" } },
    { subject, predicate, object: { type: "bnode", value: "_:shared" } },
    { subject, predicate, object: { type: "bnode", value: "_:lod_shared" } },
    { subject, predicate, object: { type: "typed-literal", value: "bonjour", datatype: "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString", "xml:lang": "EN" } },
  ];
  const difference = rdfTripleSetDifference(linked, described);
  assert.deepEqual(difference.map(item => item.object.value), ["same", "_:lod_shared"]);
  assert.equal(difference[0].object["xml:lang"], "en");
});

test("URI-Burner import rejects non-HTTP identifiers and invalid RDF IRIs", () => {
  assert.throws(() => uriBurnerStylePrefix("urn:example:record"), /HTTP\(S\)/);
  assert.throws(() => linkedDataRecordGraphIri("not an IRI", record), /base IRI is invalid/);
  assert.throws(() => buildLinkedDataImportUpdates("https://pgs.example.test/dref/x", record, [{
    ...triple, predicate: { termType: "NamedNode", value: "not an IRI" },
  }]), /invalid IRI/);
});
