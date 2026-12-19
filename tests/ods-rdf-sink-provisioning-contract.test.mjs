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

test("RDF Sink property writes use DAV_PROP_SET directly without remove",()=>{
  assert.ok(client.includes('async function setBriefcaseProperty'));
  assert.match(client,/await callOdsBriefcaseOperation\(session,"briefcase\.property\.set",\{path,name,value\},signal\)/);
  assert.doesNotMatch(client,/briefcase\.property\.remove/);
  assert.doesNotMatch(route,/briefcase\.property\.remove/);
  assert.doesNotMatch(registry,/briefcase\.property\.remove/);
  assert.ok(client.includes('await setBriefcaseProperty(session,collectionPath,name,value,signal)'));
});

test("ODS Briefcase reads use GET, while property.set uses form-encoded POST",()=>{
  for(const operation of [
    "briefcase.list","briefcase.resource.delete","briefcase.collection.info",
    "briefcase.collection.create","briefcase.property.get",
  ]){
    const entry=registry.slice(registry.indexOf('"/'+operation+'"'));
    assert.match(entry,/\{get:/,operation+" must be GET");
  }
  const setter=registry.slice(registry.indexOf('"/briefcase.property.set"'));
  assert.match(setter,/\{post:/,"property.set must use POST");
  assert.match(route,/application\/x-www-form-urlencoded/);
  assert.match(route,/operation\.operationId === "briefcase\.property\.set"/);
  const store=registry.slice(registry.indexOf('"/briefcase.resource.store"'));
  assert.match(store,/\{post:/,"resource.store retains its bounded content-body transport");
  assert.match(route,/method:"GET"/);
});

test("ODS authentication is established by the proxy and reuses the returned VSPX session",()=>{
  assert.match(route,/\/ods\/api\/user\.authenticate/);
  assert.match(route,/user_name:username,password_hash:passwordHash/);
  assert.match(route,/<sid>/);
  assert.match(route,/<realm>/);
  assert.match(route,/record\.odsSid&&record\.odsRealm/);
  assert.match(route,/isRejectedOdsSession\(upstream\.status,xml\)/);
  assert.match(route,/authenticateOdsSession\(graphEndpoint\.origin,record\.username,suppliedHash,request\.signal\)/);
  assert.match(route,/new URLSearchParams\(sessionFields\)/);
  assert.match(route,/x-maestro-ods-session/);
  assert.doesNotMatch(route,/form\.set\("sid"/);
});

test("ODS session state is persisted separately from the Digest identity and nonce",()=>{
  const record=fs.readFileSync("src/lib/digest-session-record.ts","utf8");
  const sessions=fs.readFileSync("src/lib/client-digest-session.ts","utf8");
  assert.match(record,/export type OdsSessionState = \{ odsSid\?: string; odsRealm\?: string \}/);
  assert.match(record,/ods\.odsSid !== undefined/);
  assert.match(record,/ods\.odsRealm !== undefined/);
  assert.match(sessions,/export async function rememberOdsSession/);
  assert.match(client,/rememberOdsSession\(session,\{sid:ods\.sid,realm:ods\.realm\}\)/);
  assert.match(client,/x-maestro-ods-session/);
});
