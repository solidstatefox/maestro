import assert from "node:assert/strict";
import test from "node:test";
import { createMaestroPerspectiveSelectionController } from "../src/lib/app-lifecycle/perspective-selection";
import { createMaestroQueryViewCoordinator, SHARED_QUERY_SCOPE, RECORD_QUERY_SCOPE, PERSONAL_QUERY_SCOPE, type MaestroQueryScope } from "../src/lib/app-lifecycle/query-view-ownership";

// Uses the production XState v5 actors, not the queue VM's test double.
test("independent lifetimes preserve shared and Record work across tabs, cancel stale work and isolate accounts", async () => {
  const c = createMaestroQueryViewCoordinator();
  c.start();
  try {
    c.observeScope("shared", "q1", true);
    c.observeScope("record", "q1/r1", true);
    c.observeScope("personal", "account1", true);
    c.setReady(true);
    const held = (scope: MaestroQueryScope) => {
      let finish: (()=>void)|undefined;
      let signal: AbortSignal|undefined;
      const promise = c.execute(scope, s => {signal=s;return new Promise<void>(resolve => {finish=resolve;});});
      void promise.catch(()=>{});
      return {promise,finish:()=>finish?.(),get signal(){return signal;}};
    };
    const shared=held(SHARED_QUERY_SCOPE),record=held(RECORD_QUERY_SCOPE),personal=held(PERSONAL_QUERY_SCOPE),browse=held({tab:"browse",ribbon:"browse"});
    await Promise.resolve();
    assert.ok(shared.signal && record.signal && personal.signal && browse.signal);
    c.select({...c.getSelection(),tab:"analyze",selectedAnalysisUri:"urn:analysis:one"});
    await assert.rejects(browse.promise,{name:"AbortError"});browse.finish();
    for(const item of [shared,record,personal])assert.equal(item.signal?.aborted,false);
    assert.equal(c.ownsPendingKey("shared:query"),true);
    c.setReady(true);
    let notifications=0;const unsubscribe=c.subscribe(()=>notifications++);
    c.observeScope("shared","q1",true);c.select(c.getSelection());c.setReady(true);c.resume();
    assert.equal(notifications,0);unsubscribe();
    const analysis=held({tab:"analyze",ribbon:"urn:analysis:one"});await Promise.resolve();
    c.observeScope("shared","q2",true);c.observeScope("record","q2/r2",true);
    for(const item of [shared,record,analysis]){await assert.rejects(item.promise,{name:"AbortError"});item.finish();}
    assert.equal(personal.signal?.aborted,false);
    c.observeScope("personal","",false);await assert.rejects(personal.promise,{name:"AbortError"});personal.finish();
    await assert.rejects(c.execute(PERSONAL_QUERY_SCOPE,async()=>1),{name:"AbortError"});
    c.observeScope("personal","account2",true);
    const jobs=[held(SHARED_QUERY_SCOPE),held(RECORD_QUERY_SCOPE),held(PERSONAL_QUERY_SCOPE)];await Promise.resolve();
    c.cancel();for(const item of jobs){await assert.rejects(item.promise,{name:"AbortError"});item.finish();}
    await assert.rejects(c.execute(SHARED_QUERY_SCOPE,async()=>1),{name:"AbortError"});
    c.resume();assert.equal(await c.execute(SHARED_QUERY_SCOPE,async()=>42),42);
    assert.equal(await c.execute(PERSONAL_QUERY_SCOPE,async()=>43),43);
    c.stop();c.start();assert.equal(await c.execute(SHARED_QUERY_SCOPE,async()=>44),44);
  } finally { c.stop(); }
});

 test("Trail and Perspectives keep one foreground invocation, but Providers and changed selection still revoke it",async()=>{
  const c=createMaestroQueryViewCoordinator();c.start();
  try {
    c.select({...c.getSelection(),tab:"view",viewPanel:"perspectives",selectedViewUri:"urn:resemblance"});c.setReady(true);
    const generation=c.getGeneration(),scope={tab:"view",ribbon:"perspectives:urn:resemblance"} as const;
    let finish:(value:number)=>void=()=>{};let signal:AbortSignal|undefined;
    const work=c.execute(scope,s=>{signal=s;return new Promise<number>(resolve=>{finish=resolve;});});
    await Promise.resolve();assert.ok(signal);
    assert.equal(c.select({...c.getSelection(),viewPanel:"trail"}),false);assert.equal(c.getGeneration(),generation);assert.ok(c.isReady());assert.equal(signal?.aborted,false);
    assert.equal(await c.execute(scope,async()=>2),2);
    assert.equal(c.select({...c.getSelection(),viewPanel:"perspectives"}),false);assert.equal(c.getGeneration(),generation);assert.equal(signal?.aborted,false);
    finish(1);assert.equal(await work,1);
    const obsolete=c.execute(scope,s=>new Promise<void>((_,reject)=>s.addEventListener("abort",()=>reject(new DOMException("Aborted","AbortError")),{once:true})));void obsolete.catch(()=>{});await Promise.resolve();
    c.select({...c.getSelection(),viewPanel:"providers",viewProvider:"policies"});await assert.rejects(obsolete,{name:"AbortError"});
    await assert.rejects(c.execute(scope,async()=>3),{name:"AbortError"});
  } finally {c.stop();}
 });

test("initial provider selection can settle on Trail without switching ribbons", () => {
  const c=createMaestroPerspectiveSelectionController();c.start();
  try {
    const observed={type:"RIBBON_OBSERVED",loading:false,firstUri:"urn:resemblance",selectedUri:""} as const;
    c.send({...observed,panel:"providers"});assert.ok(c.getSnapshot().matches("waiting"));
    c.send({...observed,panel:"trail"});assert.ok(c.getSnapshot().matches("proposed"));
    c.send({...observed,panel:"perspectives"});assert.equal(c.getSnapshot().context.proposedUri,"urn:resemblance");
    c.send({type:"AUTO_APPLIED",uri:"urn:resemblance"});assert.ok(c.getSnapshot().matches("selected"));
  } finally {c.stop();}
});


test("ribbon caption changes are presentation-only and never revoke the URI owner", async () => {
 const c = createMaestroQueryViewCoordinator(); c.start();
 try {
   c.select({...c.getSelection(),tab:"view",viewPanel:"perspectives",selectedViewUri:"urn:view",selectedViewLabel:"Old caption"});
   c.setReady(true); const generation=c.getGeneration();
   let finish:()=>void=()=>{}; let signal:AbortSignal|undefined;
   const held=c.execute({tab:"view",ribbon:"perspectives:urn:view"},s=>{signal=s;return new Promise<void>(resolve=>{finish=resolve;});});
   await Promise.resolve(); assert.ok(signal);
   assert.equal(c.select({...c.getSelection(),selectedViewLabel:"New caption"}),false);
   assert.equal(c.getSelection().selectedViewLabel,"New caption");assert.equal(c.getGeneration(),generation);assert.ok(c.isReady());assert.equal(signal?.aborted,false);
   finish();await held;
 } finally { c.stop(); }
});
