import { test } from "node:test";
import assert from "node:assert/strict";
import { createGraphServerHealthController } from "../src/lib/app-lifecycle/graph-server-health-actor";

test("real health actor follows the newest HTTP outcome across different requests", () => {
  const actor = createGraphServerHealthController();
  actor.start();
  const id = "server", endpointUrl = "https://example.org/sparql";
  const observed: Array<number|null> = [];
  const unsubscribe = actor.subscribe(() => observed.push(actor.getSnapshot()[id].status));
  const report = (operation: string, sequence: number, status: number|null, scope = 1) => actor.send({type:"QUERY_REPORTED",id,endpointUrl,operation,sequence,status,scope});
  report("results",1,400);
  assert.equal(actor.getSnapshot()[id].state,"degraded");
  actor.reportProbe({id,testedUrl:endpointUrl,status:200,state:"ok"},Date.now());
  report("categories",2,200);
  assert.equal(actor.getSnapshot()[id].status,200);
  report("results",3,200);
  assert.equal(actor.getSnapshot()[id].state,"ok");
  assert.deepEqual(observed,[400,200]);
  unsubscribe();actor.stop();
});


test("cooldown is retained across later health reports and expires through the health actor", async () => {
  const actor = createGraphServerHealthController();
  actor.start();
  const id = "server", endpointUrl = "https://example.org/sparql";
  const until = Date.now() + 1200;
  actor.send({type:"QUERY_REPORTED",id,endpointUrl,operation:"results",sequence:1,scope:1,status:405,
    diagnostic:"Endpoint cooldown after upstream HTTP 405",cooldownUntil:until,cooldownOriginStatus:405});
  assert.equal(actor.getSnapshot()[id].cooldownUntil,until);
  assert.equal(actor.getSnapshot()[id].cooldownOriginStatus,405);
  assert.ok((actor.getSnapshot()[id].cooldownRemainingSeconds??0)>0);
  actor.send({type:"QUERY_REPORTED",id,endpointUrl,operation:"results",sequence:2,scope:1,status:200});
  assert.equal(actor.getSnapshot()[id].status,200);
  assert.equal(actor.getSnapshot()[id].cooldownUntil,until);
  await new Promise(resolve=>setTimeout(resolve,2500));
  assert.equal(actor.getSnapshot()[id].cooldownUntil,undefined);
  assert.equal(actor.getSnapshot()[id].cooldownRemainingSeconds,undefined);
  actor.stop();
});
