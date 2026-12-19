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

test("ODS Briefcase property.set uses the Postman-proven form-urlencoded POST contract",()=>{
  for(const operation of [
    "briefcase.list","briefcase.resource.delete","briefcase.collection.info",
    "briefcase.collection.create","briefcase.property.get",
  ]){
    const entry=registry.slice(registry.indexOf('"/'+operation+'"'));
    assert.match(entry,/\{get:/,operation+" must remain GET");
  }
  const setter=registry.slice(registry.indexOf('"/briefcase.property.set"'));
  assert.match(setter,/\{post:/,"property.set must be POST");
  assert.match(setter,/application\/x-www-form-urlencoded/,"property.set must declare form-urlencoded");
  assert.match(route,/operation\.operationId==="briefcase\.property\.set"/);
  assert.match(route,/method:"POST"/);
  assert.match(route,/Content-Type:"application\/x-www-form-urlencoded"/);
  assert.match(route,/body:form\.toString\(\)/);
  const store=registry.slice(registry.indexOf('"/briefcase.resource.store"'));
  assert.match(store,/\{post:/,"resource.store retains its bounded content-body transport");
});
test("ODS Briefcase client sends parameters using the service proxy request contract",()=>{
  assert.match(client,/operationId:operation,parameters\}\)/);
  assert.doesNotMatch(client,/operationId:operation,payload:parameters/);
  assert.match(route,/const params = body\.parameters \?\? \{\}/);
  assert.match(route,/const values = params as Record<string,unknown>/,
    "ODS validation and dispatch must consume the shared top-level parameters object");
  assert.doesNotMatch(route,/const payload = body\.payload;[\s\S]{0,220}Invalid ODS Briefcase request body/,
    "ODS Briefcase must not require a separate payload envelope");
});

test("ODS authentication is established by the proxy and reuses the returned VSPX session",()=>{
  assert.match(route,/\/ods\/api\/user\.authenticate/);
  assert.match(route,/user_name:username,password_hash:passwordHash/);
  assert.match(route,/<sid>/);
  assert.match(route,/<realm>/);
  assert.match(route,/readOdsSessionCookie\(request,record\.username,graphEndpoint\.origin\)/);
  assert.match(route,/isRejectedOdsSession\(upstream\.status,xml\)/);
  assert.match(route,/authenticateOdsSession\(graphEndpoint\.origin,record\.username,suppliedHash,request\.signal\)/);
  assert.match(route,/new URLSearchParams\(sessionFields\)/);
  assert.match(route,/HttpOnly; Secure; SameSite=Lax/);
  assert.match(route,/Set-Cookie/);
  assert.match(route,/class OdsAuthenticationError/);
  assert.match(route,/Max-Age=0/);
  assert.doesNotMatch(route,/form\.set\("sid"/);
});

test("ODS session state stays in an HttpOnly proxy cookie, separate from the Digest record",()=>{
  const record=fs.readFileSync("src/lib/digest-session-record.ts","utf8");
  assert.doesNotMatch(record,/odsSid|odsRealm/);
  assert.doesNotMatch(client,/rememberOdsSession|x-maestro-ods-session/);
  assert.match(route,/maestro_ods_session/);
  assert.match(route,/value\.origin!==origin/);
  assert.match(route,/Path=\/proxy\/api\/service; HttpOnly; Secure; SameSite=Lax/);
});
test("ODS Briefcase POST bodies bypass query-parameter validation and use operation-specific limits",()=>{
  assert.ok(route.includes('const isOdsBriefcase = operation.serviceKey === "odsBriefcase"'));
  assert.ok(route.includes("!isOdsBriefcase && !operation.parameters.includes(name)"));
  assert.ok(route.includes('name !== "content" && /[\\x00-\\x1f]/.test(value)'));
  assert.ok(route.includes('key === "content" ? 9000000 : 2048'));
  assert.ok(route.includes('Buffer.byteLength(content,"utf8")>6500000'));
  assert.ok(route.includes('"briefcase.property.set":["path","name","value"]'));
  assert.ok(route.includes('"briefcase.resource.store":["path","content","type","permissions"]'));
  assert.ok(route.includes("!isOdsBriefcase && (value.length > 250"));
});
