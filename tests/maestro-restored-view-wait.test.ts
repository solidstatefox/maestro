import test from "node:test";
import assert from "node:assert/strict";
import { createActor, SimulatedClock } from "xstate";
import { restoredViewWaitMachine, RESTORED_VIEW_WAIT_SECONDS, RESTORED_VIEW_WAIT_TICK_MS, createRestoredViewWaitController } from "../src/lib/app-lifecycle/restored-view-wait";
import { decideRestoredViewEntry, decideRestoredViewStartup, type RestoredViewEntryInput } from "../src/lib/app-lifecycle/restored-view-entry";
import type { ShareableUiState } from "../src/canvas/utils/query-controller";
const target: ShareableUiState = { workspaceTab: "view", viewPanel: "perspectives", selectedViewUri: "urn:perspective", centralTab: "view-query" };
const analysis: ShareableUiState = { workspaceTab: "analyze", selectedAnalysisUri: "urn:analysis", analyzeHistogram: true };
const start = () => { const clock = new SimulatedClock(); const actor = createActor(restoredViewWaitMachine, { clock }); actor.start(); return { clock, actor }; };
const tick = (clock: SimulatedClock, n: number) => { for (let i = 0; i < n; i++) clock.increment(RESTORED_VIEW_WAIT_TICK_MS); };
test("first blocked entry automatically counts 10 seconds; Browse and Wait cannot interrupt", () => {
  const {clock, actor} = start();
  try {
    actor.send({type:"BEGIN", target, reason:"Initializing",mode:"wait"});
    assert.equal(RESTORED_VIEW_WAIT_SECONDS, 10);
    assert.equal(actor.getSnapshot().context.remaining, 10);
    actor.send({type:"DISMISS"}); actor.send({type:"WAIT"});
    tick(clock, 9); assert.ok(actor.getSnapshot().matches("counting")); assert.equal(actor.getSnapshot().context.remaining,1);
    clock.increment(999); assert.ok(actor.getSnapshot().matches("counting"));
    clock.increment(1); assert.ok(actor.getSnapshot().matches("checking"));
    const pending = actor.getSnapshot().context.target!;
    assert.deepEqual(pending,target);
    actor.send({type:"CHECKED",target:pending,decision:{status:"admit",reason:""}});
    assert.ok(actor.getSnapshot().matches("idle")); assert.equal(actor.getSnapshot().context.target,null);
    tick(clock,20); assert.ok(actor.getSnapshot().matches("idle"));
  } finally { actor.stop(); }
});
test("not ready offers explicit Wait or Browse, no automatic second cycle",()=>{
  const {clock, actor}=start();
  try {
    actor.send({type:"BEGIN",target,reason:"Starting",mode:"wait"}); tick(clock,10);
    const pending=actor.getSnapshot().context.target!;
    actor.send({type:"CHECKED",target:pending,decision:{status:"browse",mode:"wait",reason:"Still seeding"}});
    assert.ok(actor.getSnapshot().matches("offer")); assert.equal(actor.getSnapshot().context.reason,"Still seeding");
    tick(clock,30); assert.ok(actor.getSnapshot().matches("offer"));
    actor.send({type:"WAIT"}); assert.equal(actor.getSnapshot().context.remaining,10); tick(clock,10);
    actor.send({type:"CHECKED",target:pending,decision:{status:"browse",mode:"wait",reason:"Still seeding"}});
    actor.send({type:"DISMISS"}); assert.ok(actor.getSnapshot().matches("idle")); assert.equal(actor.getSnapshot().context.target,null);
    actor.send({type:"WAIT"}); tick(clock,30); assert.ok(actor.getSnapshot().matches("idle"));
  } finally {actor.stop();}
});
test("a second Wait admits only after its own full countdown",()=>{
  const {clock,actor}=start();
  try {
    actor.send({type:"BEGIN",target,reason:"Starting",mode:"wait"});tick(clock,10);
    const pending=actor.getSnapshot().context.target!;
    actor.send({type:"CHECKED",target:pending,decision:{status:"browse",mode:"wait",reason:"Still initializing"}});
    actor.send({type:"WAIT"});tick(clock,9);
    actor.send({type:"CHECKED",target:pending,decision:{status:"admit",reason:""}});
    assert.ok(actor.getSnapshot().matches("counting"));
    tick(clock,1);actor.send({type:"CHECKED",target:pending,decision:{status:"admit",reason:""}});
    assert.ok(actor.getSnapshot().matches("idle"));assert.equal(actor.getSnapshot().context.target,null);
  }finally{actor.stop();}
});
test("new URL supersedes old intent; stale checks and reset cannot activate it",()=>{
  const {clock,actor}=start();
  try {
    actor.send({type:"BEGIN",target,reason:"Starting",mode:"wait"});tick(clock,10);
    const obsolete=actor.getSnapshot().context.target!;
    actor.send({type:"BEGIN",target:analysis,reason:"Starting",mode:"wait"});tick(clock,10);
    actor.send({type:"CHECKED",target:obsolete,decision:{status:"admit",reason:""}});
    assert.ok(actor.getSnapshot().matches("checking")); assert.deepEqual(actor.getSnapshot().context.target,analysis);
    actor.send({type:"RESET"});tick(clock,20);assert.ok(actor.getSnapshot().matches("idle"));
  }finally{actor.stop();}
});
test("Strict Mode restart retains pending intent and starts only one fresh countdown",()=>{
  const controller=createRestoredViewWaitController();controller.start();
  try {
    controller.send({type:"BEGIN",target,reason:"Starting",mode:"wait"});controller.stop();controller.start();
    assert.ok(controller.getSnapshot().matches("counting"));assert.deepEqual(controller.getSnapshot().context.target,target);
    controller.send({type:"RESET"});controller.stop();controller.start();assert.ok(controller.getSnapshot().matches("idle"));
  }finally{controller.stop();}
});
test("startup and provider eligibility are distinct, both remain fail closed",()=>{
  const input: RestoredViewEntryInput={tab:"analyze",authRestored:true,accessRestoring:false,personalSessionPresent:true,personalInitializing:false,personalReady:true,personalPolicyStage:"ready",queryReady:true,queryFailed:false,cancelled:false,selectedAnalysisUri:"urn:analysis",analysisBuiltIn:false,analysisEligible:false};
  assert.equal(decideRestoredViewStartup(input).status,"admit");assert.equal(decideRestoredViewEntry(input).status,"browse");
  for(const override of [{queryReady:false},{personalReady:false},{cancelled:true},{authRestored:false},{personalSessionPresent:false}])assert.equal(decideRestoredViewStartup({...input,...override}).status,"browse");
  assert.equal(decideRestoredViewEntry({...input,analysisEligible:true}).status,"admit");
});

const blocked = (mode: "wait" | "connect" | "blocked", reason: string) => ({status:"browse" as const,mode,reason});
test("definitively signed out offers Connect and Browse immediately; Wait is inert",()=>{
  const {clock,actor}=start();
  try {
    actor.send({type:"BEGIN",target,reason:"No session",mode:"connect"});
    const saved=actor.getSnapshot().context.target!;
    assert.ok(actor.getSnapshot().matches("offer")); assert.equal(actor.getSnapshot().context.remaining,0);
    actor.send({type:"WAIT"});tick(clock,30);
    assert.equal(actor.getSnapshot().context.mode,"connect"); assert.equal(actor.getSnapshot().context.target,saved);
    actor.send({type:"DISMISS"}); assert.ok(actor.getSnapshot().matches("idle"));
  }finally{actor.stop();}
});
test("logout or failed initialization interrupts a running countdown without discarding destination",()=>{
  for(const mode of ["connect","blocked"] as const){
    const {clock,actor}=start();
    try{
      actor.send({type:"BEGIN",target,reason:"Restoring",mode:"wait"});tick(clock,3);
      const saved=actor.getSnapshot().context.target!;
      actor.send({type:"OBSERVED",target:saved,decision:blocked(mode,"Stopped")});
      assert.ok(actor.getSnapshot().matches("offer"));assert.equal(actor.getSnapshot().context.remaining,0);
      actor.send({type:"WAIT"});tick(clock,20);assert.equal(actor.getSnapshot().context.mode,mode);
      assert.equal(actor.getSnapshot().context.target,saved);
    }finally{actor.stop();}
  }
});
test("actual Connect activity re-arms countdown; successful login retains exact ribbon",()=>{
  const {clock,actor}=start();
  try{
    actor.send({type:"BEGIN",target:analysis,reason:"No session",mode:"connect"});
    const saved=actor.getSnapshot().context.target!;
    actor.send({type:"OBSERVED",target:saved,decision:blocked("wait","Connecting")});
    assert.ok(actor.getSnapshot().matches("counting")); assert.equal(actor.getSnapshot().context.remaining,10);
    tick(clock,10);actor.send({type:"CHECKED",target:saved,decision:{status:"admit",reason:""}});
    assert.ok(actor.getSnapshot().matches("idle"));assert.deepEqual(saved,analysis);
  }finally{actor.stop();}
});
test("completed Connect may admit immediately; stale observations cannot reopen dismissed intent",()=>{
  const {clock,actor}=start();
  try{
    actor.send({type:"BEGIN",target,reason:"No session",mode:"connect"});
    const saved=actor.getSnapshot().context.target!;
    actor.send({type:"OBSERVED",target:saved,decision:{status:"admit",reason:""}});
    assert.ok(actor.getSnapshot().matches("checking"));
    actor.send({type:"CHECKED",target:saved,decision:{status:"admit",reason:""}});
    actor.send({type:"OBSERVED",target:saved,decision:blocked("wait","Stale")});tick(clock,20);
    assert.ok(actor.getSnapshot().matches("idle"));
  }finally{actor.stop();}
});
test("Strict Mode restart of a logged-out offer never starts a timer",()=>{
  const controller=createRestoredViewWaitController();controller.start();
  try{
    controller.send({type:"BEGIN",target,reason:"No session",mode:"connect"});controller.stop();controller.start();
    assert.ok(controller.getSnapshot().matches("offer"));assert.equal(controller.getSnapshot().context.mode,"connect");assert.equal(controller.getSnapshot().context.remaining,0);
  }finally{controller.stop();}
});
