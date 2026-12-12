import test from "node:test";
import assert from "node:assert/strict";
import { buildLinkedDataImportUpdates, linkedDataRecordGraphIri, uriBurnerStylePrefix, type LinkedDataImportTriple } from "../src/lib/linked-data-import";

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

test("URI-Burner import rejects non-HTTP identifiers and invalid RDF IRIs", () => {
  assert.throws(() => uriBurnerStylePrefix("urn:example:record"), /HTTP\(S\)/);
  assert.throws(() => linkedDataRecordGraphIri("not an IRI", record), /base IRI is invalid/);
  assert.throws(() => buildLinkedDataImportUpdates("https://pgs.example.test/dref/x", record, [{
    ...triple, predicate: { termType: "NamedNode", value: "not an IRI" },
  }]), /invalid IRI/);
});
