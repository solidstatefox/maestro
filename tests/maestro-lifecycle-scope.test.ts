import assert from "node:assert/strict";
import test from "node:test";
import { createMaestroPerspectiveSelectionController } from "../src/lib/app-lifecycle/perspective-selection";
import { createMaestroQueryViewCoordinator, SHARED_QUERY_SCOPE, RECORD_QUERY_SCOPE, PERSONAL_QUERY_SCOPE, type MaestroQueryScope, type ForegroundEvidence, selectForegroundCapabilities } from "../src/lib/app-lifecycle/query-view-ownership";

type Coordinator = ReturnType<typeof createMaestroQueryViewCoordinator>;
const account = {state:"signedIn",sessionKey:"account1",policyStage:"ready"};
function evidence(c:Coordinator, overrides:Partial<ForegroundEvidence>={}):ForegroundEvidence {
 const selection=c.getSelection();
 return {hydrated:true,restoreError:false,queryAvailable:true,sessionKey:"account1",policiesReady:true,
 queryIdentity:"query",loadedIdentity:"query",queryOperation:"operation",committedOperation:"operation",searching:false,queryPhase:"ready",
 perspectiveScope:"scope",discoveryKey:JSON.stringify(["scope","exact"]),expectedDiscoveryKey:JSON.stringify(["scope","exact"]),discoveryPhase:"ready",discoveryItems:[{uri:selection.selectedViewUri,label:"Perspective",template:"urn:template",matchedClass:"urn:class",stylesheet:"<x/>",furniture:"results-and-provider",editorTab:"axis"}],discoveryError:"",
 categoryEvidenceReady:true,explicitClassCount:0,contextLoading:false,historyId:"visit",contextPhase:"ready",analysisUris:[selection.selectedAnalysisUri],providerRevision:"1",computationRevision:"1",...overrides};
}
function observe(c:Coordinator, overrides:Partial<ForegroundEvidence>={}) {c.observeEvidence(c.getActive().key,c.getGeneration(),evidence(c,overrides));}
function observeReady(c:Coordinator) {c.observeAccess(account);observe(c);}

// Uses the production XState v5 actors, not the queue VM's test double.
test("independent infrastructure survives navigation; presentation-owned Record work is revoked", async () => {
  const c = createMaestroQueryViewCoordinator();
  c.start();
  try {
    c.observeScope("shared", "q1", true);
    c.observeScope("record", "q1/r1", true);
    await assert.rejects(c.execute(RECORD_QUERY_SCOPE,async()=>1),{name:"AbortError"});
    const hideRecord=c.mountPresentation("record",c.getActive().key);
    c.observeScope("personal", "account1", true);
    observeReady(c);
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
    await assert.rejects(record.promise,{name:"AbortError"});record.finish();
    assert.equal(record.signal?.aborted,true);
    assert.equal(c.ownsPendingKey("record:session"),false);
    await assert.rejects(c.execute(RECORD_QUERY_SCOPE,async()=>1),{name:"AbortError"});
    for(const item of [shared,personal])assert.equal(item.signal?.aborted,false);
    hideRecord();
    assert.equal(c.ownsPendingKey("shared:query"),true);
    observeReady(c);
    let notifications=0;const unsubscribe=c.subscribe(()=>notifications++);
    c.observeScope("shared","q1",true);c.select(c.getSelection());observeReady(c);c.resume();
    assert.equal(notifications,0);unsubscribe();
    const analysis=held({tab:"analyze",ribbon:"urn:analysis:one"});await Promise.resolve();
    c.observeScope("shared","q2",true);c.observeScope("record","q2/r2",true);
    for(const item of [shared,analysis]){await assert.rejects(item.promise,{name:"AbortError"});item.finish();}
    assert.equal(personal.signal?.aborted,false);
    c.observeScope("personal","",false);await assert.rejects(personal.promise,{name:"AbortError"});personal.finish();
    await assert.rejects(c.execute(PERSONAL_QUERY_SCOPE,async()=>1),{name:"AbortError"});
    c.observeScope("personal","account2",true);
    c.select({...c.getSelection(),tab:"browse"});observe(c);c.mountPresentation("record",c.getActive().key);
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
    c.select({...c.getSelection(),tab:"view",viewPanel:"perspectives",selectedViewUri:"urn:resemblance"});observeReady(c);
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
   observeReady(c); const generation=c.getGeneration();
   let finish:()=>void=()=>{}; let signal:AbortSignal|undefined;
   const held=c.execute({tab:"view",ribbon:"perspectives:urn:view"},s=>{signal=s;return new Promise<void>(resolve=>{finish=resolve;});});
   await Promise.resolve(); assert.ok(signal);
   assert.equal(c.select({...c.getSelection(),selectedViewLabel:"New caption"}),false);
   assert.equal(c.getSelection().selectedViewLabel,"New caption");assert.equal(c.getGeneration(),generation);assert.ok(c.isReady());assert.equal(signal?.aborted,false);
   finish();await held;
 } finally { c.stop(); }
});

// A delayed UI intent cannot start in the same URI's later foreground lifetime.
test("generation-bound local work is rejected after ribbon exit and return",async()=>{
 const c=createMaestroQueryViewCoordinator();c.start();
 try {
  const scope={tab:"view",ribbon:"perspectives:urn:resemblance"} as const;
  c.select({...c.getSelection(),tab:"view",selectedViewUri:"urn:resemblance"});observeReady(c);
  const generation=c.getGeneration();let started=0;let signal:AbortSignal|undefined;let resolveLate:()=>void=()=>{};
  const work=c.execute(scope,lease=>{started++;signal=lease;return new Promise<void>(r=>resolveLate=r);},undefined,generation);
  void work.catch(()=>{});await Promise.resolve();assert.ok(signal);
  c.select({...c.getSelection(),tab:"analyze",selectedAnalysisUri:"urn:clusters"});observeReady(c);
  await assert.rejects(work,{name:"AbortError"});assert.equal(signal?.aborted,true);resolveLate();
  c.select({...c.getSelection(),tab:"view",selectedViewUri:"urn:resemblance"});observeReady(c);
  await assert.rejects(c.execute(scope,async()=>{started++;},undefined,generation),{name:"AbortError"});assert.equal(started,1);
  assert.equal(await c.execute(scope,async()=>++started,undefined,c.getGeneration()),2);
 } finally {c.stop();}
});

 test("foreground manager derives authorization, invokes only approved work, and revokes on prerequisite loss",async()=>{
 const c=createMaestroQueryViewCoordinator();c.start();
 try {
  c.select({...c.getSelection(),tab:"view",selectedViewUri:"urn:resemblance"});
  const scope={tab:"view",ribbon:"perspectives:urn:resemblance"} as const;
  let starts=0;const run=async()=>++starts;
  observe(c);assert.ok(c.getSnapshot().matches("waiting"));await assert.rejects(c.execute(scope,run),{name:"AbortError"});
  c.observeAccess({...account,policyStage:"seeding"});observe(c);assert.ok(c.getSnapshot().matches("waiting"));
  c.observeAccess(account);observe(c,{discoveryPhase:"loading"});assert.ok(c.getSnapshot().matches("discovery"));await assert.rejects(c.execute(scope,run),{name:"AbortError"});
  observe(c,{discoveryKey:"wrong"});assert.ok(c.getSnapshot().matches("discovery"));
  observe(c,{loadedIdentity:"other"});assert.ok(c.getSnapshot().matches("discovery"));
  observe(c,{discoveryItems:[]});assert.ok(c.getSnapshot().matches("discovery"));assert.equal(starts,0);
  observe(c);assert.ok(c.getSnapshot().matches({foreground:"axis"}));assert.equal(selectForegroundCapabilities(c.getSnapshot()).axis,true);
  const generation=c.getGeneration();let lease:AbortSignal|undefined;
  const job=c.execute(scope,signal=>{lease=signal;return new Promise<void>(()=>{});},undefined,generation);void job.catch(()=>{});await Promise.resolve();assert.ok(lease);
  c.observeDiscovery("new","loading");assert.equal(lease?.aborted,true);await assert.rejects(job,{name:"AbortError"});assert.equal(c.isAxisAuthorized(generation),false);
  c.observeEvidence(c.getActive().key,generation,evidence(c));assert.ok(c.getSnapshot().matches("waiting"));
  observe(c);assert.equal(await c.execute(scope,run),1);
  c.observeAccess({state:"signedOut",sessionKey:"",policyStage:"unavailable"});assert.ok(c.getSnapshot().matches("waiting"));await assert.rejects(c.execute(scope,run),{name:"AbortError"});
  observeReady(c);c.cancel();observe(c);assert.ok(c.getSnapshot().matches("cancelled"));c.resume();assert.ok(c.getSnapshot().matches("waiting"));observe(c);assert.ok(c.getSnapshot().matches({foreground:"axis"}));
  c.stop();c.start();assert.ok(c.getSnapshot().matches("waiting"));await assert.rejects(c.execute(scope,run),{name:"AbortError"});
 } finally {c.stop();}
 });
 test("public Analyze is independent of access, personal Analyze requires exact eligibility",async()=>{
 const c=createMaestroQueryViewCoordinator();c.start();try {
 c.select({...c.getSelection(),tab:"analyze",selectedAnalysisUri:"gttp://ggg.maestro.ecosys/analyze/table"});observe(c,{hydrated:false});assert.ok(c.getSnapshot().matches("waiting"));observe(c);assert.ok(c.getSnapshot().matches({foreground:"analysis"}));
 c.select({...c.getSelection(),selectedAnalysisUri:"urn:private"});observe(c);assert.ok(c.getSnapshot().matches("waiting"));c.observeAccess(account);observe(c,{analysisUris:[]});assert.ok(c.getSnapshot().matches("waiting"));observe(c);assert.ok(c.getSnapshot().matches({foreground:"analysis"}));
 }finally{c.stop();}
 });

import {bindForegroundTask} from '../src/lib/app-lifecycle/foreground-task';
test('secondary task binding cannot initiate or complete work in a replacement foreground lifetime',async()=>{
 const c=createMaestroQueryViewCoordinator();c.start();try{
  c.select({...c.getSelection(),tab:'view',selectedViewUri:'urn:secondary'});observeReady(c);
  const scope={tab:'view',ribbon:'perspectives:urn:secondary'} as const;
  const run=bindForegroundTask(c,scope,c.getGeneration());let started=0;let lease:AbortSignal|undefined;let finish:()=>void=()=>{};
  const job=run(signal=>{started++;lease=signal;return new Promise<void>(r=>finish=r);});void job.catch(()=>{});await Promise.resolve();assert.ok(lease);
  c.select({...c.getSelection(),tab:'browse'});observeReady(c);await assert.rejects(job,{name:'AbortError'});assert.ok(lease?.aborted);finish();
  c.select({...c.getSelection(),tab:'view',selectedViewUri:'urn:secondary'});observeReady(c);
  await assert.rejects(run(async()=>++started),{name:'AbortError'});assert.equal(started,1);
  assert.equal(await bindForegroundTask(c,scope,c.getGeneration())(async()=>++started),2);
 }finally{c.stop();}
});

test('personal foreground discovery is single-flight, cancellation is subscriber-scoped, and logout revokes only personal work',async()=>{
 const c=createMaestroQueryViewCoordinator();c.start();try{
  const scope={tab:'browse',ribbon:'browse'} as const;
  observe(c);const g=c.getGeneration();
  const opts={personalSessionKey:account.sessionKey,dedupeKey:'derived-facet:revision:predicate'};
  let starts=0;let lease:AbortSignal|undefined;let finish:(value:number)=>void=()=>{};
  const run=(signal:AbortSignal)=>{starts++;lease=signal;return new Promise<number>(r=>finish=r);};
  await assert.rejects(c.execute(scope,run,undefined,g,opts),{name:'AbortError'});assert.equal(starts,0);
  c.observeAccess(account);const generation=c.getGeneration();
  assert.ok(c.isPersonalForegroundScope(scope,generation,account.sessionKey));
  const first=new AbortController(),second=new AbortController();
  const a=c.execute(scope,run,first.signal,generation,opts);void a.catch(()=>{});
  const b=c.execute(scope,run,second.signal,generation,opts);void b.catch(()=>{});
  await Promise.resolve();assert.equal(starts,1);assert.ok(lease);
  first.abort();await assert.rejects(a,{name:'AbortError'});assert.equal(lease?.aborted,false);
  finish(7);assert.equal(await b,7);
  const p=c.execute(scope,run,undefined,generation,opts);void p.catch(()=>{});
  let publicLease:AbortSignal|undefined;let endPublic:()=>void=()=>{};
  const publicJob=c.execute(scope,signal=>{publicLease=signal;return new Promise<void>(r=>endPublic=r);});
  await Promise.resolve();assert.equal(starts,2);
  c.observeAccess({state:'signedOut',sessionKey:'',policyStage:'unavailable'});
  await assert.rejects(p,{name:'AbortError'});assert.ok(lease?.aborted);assert.equal(publicLease?.aborted,false);
  assert.equal(c.isPersonalForegroundScope(scope,generation,account.sessionKey),false);assert.ok(c.isReady());
  finish(9);endPublic();await publicJob;
  await assert.rejects(c.execute(scope,run,undefined,generation,opts),{name:'AbortError'});
 }finally{c.stop();}
});

test("approved local Axis authoring survives a failed Results page without granting provider execution",()=>{
 const c=createMaestroQueryViewCoordinator();c.start();
 try{
  c.select({...c.getSelection(),tab:"view",viewPanel:"perspectives",selectedViewUri:"urn:resemblance"});
  c.observeAccess(account);observe(c,{queryPhase:"failed",loadedIdentity:"other"});
  assert.equal(selectForegroundCapabilities(c.getSnapshot()).axis,false);
  assert.equal(c.isAxisAuthoringAuthorized(c.getGeneration()),true);
  assert.equal(c.isAxisAuthorized(c.getGeneration()),false);
  observe(c,{perspectiveScope:"other",discoveryKey:"stale"});assert.equal(c.isAxisAuthoringAuthorized(c.getGeneration()),false);
  observe(c,{queryPhase:"failed"});assert.equal(c.isAxisAuthoringAuthorized(c.getGeneration()),true);
  c.cancel();assert.equal(c.isAxisAuthoringAuthorized(c.getGeneration()),false);
 }finally{c.stop();}
});

test("completed provider memo survives navigation but not a computation scope revision",()=>{
 const c=createMaestroQueryViewCoordinator();c.start();
 try {
  c.select({...c.getSelection(),tab:"view",viewPanel:"perspectives",selectedViewUri:"urn:resemblance"});observeReady(c);
  const key=selectForegroundCapabilities(c.getSnapshot()).computationKey;
  const memo=c.providerComputationMemo(key);assert.ok(memo);let disposed=0;memo.dispose=()=>{disposed++;};
  c.select({...c.getSelection(),tab:"browse"});observe(c);assert.equal(c.providerComputationMemo(key),undefined);assert.equal(disposed,0);
  c.select({...c.getSelection(),tab:"view",viewPanel:"perspectives",selectedViewUri:"urn:resemblance"});observe(c);
  assert.equal(c.providerComputationMemo(key),memo);observe(c,{computationRevision:"2"});assert.equal(disposed,1);assert.equal(c.providerComputationMemo(key),undefined);
 }finally{c.stop();}
});

 test("presentation cleanup revokes the scope, rejects late requests, and cannot revoke a replacement mount",async()=>{
  const c=createMaestroQueryViewCoordinator();c.start();try{
    c.observeScope("record","record1",true);observe(c);
    const hide=c.mountPresentation("record",c.getActive().key);
    let lease:AbortSignal|undefined;
    const pending=c.execute(RECORD_QUERY_SCOPE,s=>{lease=s;return new Promise<void>(()=>{});});void pending.catch(()=>{});
    await Promise.resolve();assert.ok(lease);
    const hideReplacement=c.mountPresentation("record",c.getActive().key);
    await assert.rejects(pending,{name:"AbortError"});assert.ok(lease?.aborted);
    hide();assert.equal(c.isScopeReady("record"),true);
    hideReplacement();assert.equal(c.ownsPendingKey("record:session"),false);
    await assert.rejects(c.execute(RECORD_QUERY_SCOPE,async()=>1),{name:"AbortError"});
    c.cancel();c.resume();assert.equal(c.isScopeReady("record"),false);
  }finally{c.stop();}
 });


test("Results and Groups leases are independent and revoked on foreground change",async()=>{
 const c=createMaestroQueryViewCoordinator();c.start();try{
  const results={tab:"results",ribbon:"presentation"} as const,groups={tab:"groups",ribbon:"presentation"} as const;
  c.observeScope("results","q",true);c.observeScope("groups","q",true);observe(c);
  await assert.rejects(c.execute(results,async()=>1),{name:"AbortError"});
  const hide=c.mountPresentation("results",c.getActive().key);
  assert.equal(await c.execute(results,async()=>1),1);await assert.rejects(c.execute(groups,async()=>1),{name:"AbortError"});
  hide();await assert.rejects(c.execute(results,async()=>1),{name:"AbortError"});
  c.mountPresentation("groups",c.getActive().key);assert.equal(await c.execute(groups,async()=>2),2);
  c.select({...c.getSelection(),tab:"view"});await assert.rejects(c.execute(groups,async()=>1),{name:"AbortError"});
 }finally{c.stop();}
});

 test("same-scope Perspective revalidation preserves the lease; negative evidence revokes it",async()=>{
 const c=createMaestroQueryViewCoordinator();c.start();try{
 c.select({...c.getSelection(),tab:"view",selectedViewUri:"urn:resemblance"});observeReady(c);
 const initial=evidence(c),key=JSON.stringify(["scope","late-evidence"]),generation=c.getGeneration();
 const scope={tab:"view",ribbon:"perspectives:urn:resemblance"} as const;let lease:AbortSignal|undefined;
 const job=c.execute(scope,s=>{lease=s;return new Promise<void>(()=>{});});void job.catch(()=>{});await Promise.resolve();assert.ok(lease);
 c.observeDiscovery(key,"loading");observe(c,{discoveryKey:key,expectedDiscoveryKey:key,discoveryPhase:"loading",discoveryItems:[]});
 assert.equal(c.getGeneration(),generation);assert.equal(lease?.aborted,false);
 const changed=initial.discoveryItems.map(p=>({...p,label:"Updated label",matchedClass:"urn:new-class"}));
 c.observeDiscovery(key,"partial",changed);observe(c,{discoveryKey:key,expectedDiscoveryKey:key,discoveryPhase:"partial",discoveryItems:changed});
 assert.equal(c.getGeneration(),generation);assert.equal(lease?.aborted,false);
 c.observeDiscovery(key,"ready",[]);await assert.rejects(job,{name:"AbortError"});assert.equal(lease?.aborted,true);
 assert.equal(c.isReady(),false);
 }finally{c.stop();}
 });


test("stale presentation cleanup after coordinator restart cannot message a stopped actor",()=>{
 const c=createMaestroQueryViewCoordinator();c.start();
 try{
  c.observeScope("record","record1",true);observe(c);
  const hideOld=c.mountPresentation("record",c.getActive().key);
  assert.equal(c.isScopeReady("record"),true);
  c.stop();c.start();
  assert.equal(c.isScopeReady("record"),false);
  hideOld();
  assert.equal(c.isScopeReady("record"),false);
  const hideNew=c.mountPresentation("record",c.getActive().key);
  assert.equal(c.isScopeReady("record"),true);
  hideNew();assert.equal(c.isScopeReady("record"),false);
 }finally{c.stop();}
});


test("View Perspectives admission uses its own History-provider discovery, not Query-context inspector state",()=>{
 const c=createMaestroQueryViewCoordinator();c.start();
 try{
  c.select({...c.getSelection(),tab:"view",viewPanel:"perspectives",selectedViewUri:"urn:resemblance"});
  c.observeAccess(account);
  // The Query-context validator is intentionally inactive on the Perspectives
  // ribbon. Its idle state must not erase otherwise-positive provider evidence.
  observe(c,{contextPhase:"idle",contextLoading:false});
  assert.ok(c.getSnapshot().matches({foreground:"axis"}));
  assert.equal(selectForegroundCapabilities(c.getSnapshot()).axis,true);
  // Even if the inspector is independently validating, it does not own the
  // provider's eligibility or revoke the Perspective discovery lease.
  observe(c,{contextPhase:"loading",contextLoading:true});
  assert.ok(c.getSnapshot().matches({foreground:"axis"}));
  assert.equal(selectForegroundCapabilities(c.getSnapshot()).axis,true);
 }finally{c.stop();}
});
