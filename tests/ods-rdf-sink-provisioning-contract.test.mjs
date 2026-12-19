import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const client=fs.readFileSync("src/lib/ods-briefcase-client.ts","utf8");
const route=fs.readFileSync("src/app/proxy/api/service/route.ts","utf8");

test("RDF Sink provisioning writes the four properties used by the Briefcase UI",()=>{
  for(const property of [
    "virt:rdf_graph",
    "virt:rdf_sponger",
    "virt:rdf_cartridges",
    "virt:rdf_metaCartridges",
  ]){
    assert.ok(client.includes(property),`client writes/verifies ${property}`);
    assert.ok(route.includes(property),`proxy allowlists ${property}`);
  }
  assert.match(client,/\["virt:rdf_cartridges",""\]/);
  assert.match(client,/\["virt:rdf_metaCartridges",""\]/);
  assert.match(client,/for\(const \[name,value\] of rdfSinkProperties\)/);
});

test("RDF Sink setup does not try to set a generic detType folder property",()=>{
  const setup=client.slice(client.indexOf("const rdfSinkProperties"),client.indexOf("const changedGraphs"));
  assert.doesNotMatch(setup,/detType/);
});
