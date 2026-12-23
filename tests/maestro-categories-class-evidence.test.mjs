import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Categories providers are discovered through mui:accepts using rdfs:Class evidence", () => {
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
  assert.match(pipeline, /mui:accepts \?shape/);
  assert.match(pipeline, /VALUES \\?acceptedType \\{ <"\\+RDFS\\+"Class> \\}/);
  assert.match(pipeline, /\?propertyShape sh:path \?property ; sh:class \?acceptedType/);
  assert.match(pipeline, /Categories datatype evidence: rdfs:Class/);
  assert.match(pipeline, /requestsClassTree: row\.requestsClassTree\?\.value === "true"/);
});
