import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const client=fs.readFileSync("src/lib/ods-briefcase-client.ts","utf8");
const route=fs.readFileSync("src/app/proxy/api/service/route.ts","utf8");
const registry=fs.readFileSync("src/lib/openapi-registry.ts","utf8");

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

test("RDF Sink property writes reproduce Briefcase's remove-before-set behavior",()=>{
  assert.ok(client.includes('async function setBriefcaseProperty'));
  const removeIndex=client.indexOf('await callOdsBriefcaseOperation(session,"briefcase.property.remove"');
  const setIndex=client.indexOf('await callOdsBriefcaseOperation(session,"briefcase.property.set"',removeIndex);
  assert.ok(removeIndex>=0 && setIndex>removeIndex,"remove must precede set");
  assert.ok(client.includes('!["-1","-11"].includes(error.davCode??"")'));
  assert.ok(client.includes('await setBriefcaseProperty(session,collectionPath,name,value,signal)'));
  assert.ok(route.includes('"briefcase.property.remove":["path","name"]'));
  assert.ok(registry.includes('"/briefcase.property.remove"'));
});

test("ODS Briefcase controllers use the documented GET transport except resource.store",()=>{
  for(const operation of [
    "briefcase.list","briefcase.resource.delete","briefcase.collection.info",
    "briefcase.collection.create","briefcase.property.remove","briefcase.property.set","briefcase.property.get",
  ]){
    const entry=registry.slice(registry.indexOf('"/'+operation+'"'));
    assert.match(entry,/\{get:/,operation+" must be GET");
  }
  const store=registry.slice(registry.indexOf('"/briefcase.resource.store"'));
  assert.match(store,/\{post:/,"resource.store retains its bounded content-body transport");
  assert.match(route,/method:"GET"/);
});
