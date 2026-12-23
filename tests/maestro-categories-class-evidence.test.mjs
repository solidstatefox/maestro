import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Categories uses the shared accepted-evidence discovery with rdfs:Class", () => {
  const pipeline = read("src/lib/client-facet-providers.ts");
  for (const path of [
    "graph/shacl-policies/sunburst/provider.ttl",
    "graph/shacl-policies/sunburst-chartkit/provider.ttl",
  ]) {
    const provider = read(path);
    assert.match(provider, /mui:accepts <gttp:\/\/ggg\.maestro\.ui\/provider\/category-sunburst/);
    assert.match(provider, /sh:property \[ sh:path rdf:type ; sh:class rdfs:Class \]/);
    assert.doesNotMatch(provider, /mui:facetDirection/);
  }
  assert.match(pipeline, /function acceptedEvidenceDiscoveryQuery/);
  assert.match(pipeline, /function classEvidenceDiscoveryQuery/);
  assert.match(pipeline, /acceptedEvidenceDiscoveryQuery\(property, \[RDFS\+"Class"\], graph\)/);
  assert.match(pipeline, /mui:accepts \?accepted/);
  assert.match(pipeline, /sh:class \?acceptedType/);
  assert.match(pipeline, /requestsClassTree: row\.requestsClassTree\?\.value === "true"/);
});
