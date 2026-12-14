import test from "node:test";
import assert from "node:assert/strict";
import { createActor, SimulatedClock } from "xstate";
import { facetProviderQueueMachine, facetProviderProgressMachine, FACET_PROVIDER_FRAME_MS, FACET_PROVIDER_FRAMES, createFacetProviderProgressController, type FacetProviderProgressInput } from "../src/lib/app-lifecycle/facet-provider-progress";
import { createMaestroProviderDiscoveryController } from "../src/lib/app-lifecycle/providers";

const input = (overrides: Partial<FacetProviderProgressInput> = {}): FacetProviderProgressInput => ({
  attempt:"1", queued:true, discovering:true, enabled:true, renderer:"", waitingForData:false, ...overrides,
});
test("queue observation is invocation-scoped and cannot be rearmed by an old request", () => {
  const actor=createActor(facetProviderQueueMachine); actor.start();
  try {
    actor.send({type:"BEGIN",key:"query-a"}); assert.ok(actor.getSnapshot().matches("waiting"));
    const first=actor.getSnapshot().context.run;
    actor.send({type:"ADMITTED",run:first}); assert.ok(actor.getSnapshot().matches("queued"));
    actor.send({type:"BEGIN",key:"query-b"}); const second=actor.getSnapshot().context.run;
    actor.send({type:"ADMITTED",run:first}); actor.send({type:"END",run:first});
    assert.ok(actor.getSnapshot().matches("waiting"));
    actor.send({type:"ADMITTED",run:second}); assert.ok(actor.getSnapshot().matches("queued"));
    actor.send({type:"END",run:second}); actor.send({type:"ADMITTED",run:second}); assert.ok(actor.getSnapshot().matches("idle"));
  } finally {actor.stop();}
});
test("nine exact frames cycle every 150ms only once an eligible renderer is selected", () => {
  const clock=new SimulatedClock();const actor=createActor(facetProviderProgressMachine,{clock});actor.start();
  try {
    actor.send({type:"SYNC",input:input({queued:false})});clock.increment(2000);assert.ok(actor.getSnapshot().matches("idle"));
    actor.send({type:"SYNC",input:input()});assert.ok(actor.getSnapshot().matches("idle"));
    clock.increment(300);assert.equal(actor.getSnapshot().context.frame,0);
    actor.send({type:"SYNC",input:input({renderer:"approved/provider",discovering:false,queued:false})});assert.ok(actor.getSnapshot().matches("animating"));
    assert.equal(actor.getSnapshot().context.frame,0);
    clock.increment(FACET_PROVIDER_FRAME_MS-1);assert.equal(actor.getSnapshot().context.frame,0);
    clock.increment(1);assert.equal(actor.getSnapshot().context.frame,1);
    for(let i=2;i<=9;i++){clock.increment(FACET_PROVIDER_FRAME_MS);assert.equal(actor.getSnapshot().context.frame,i%9);}
    assert.equal(FACET_PROVIDER_FRAME_MS,150);assert.equal(FACET_PROVIDER_FRAMES.length,9);
    assert.deepEqual(FACET_PROVIDER_FRAMES.map(f=>f.layers.map(layer=>layer.icon).join("+")),["sparkle","sparkles","sparkles","sparkle","sparkles","sparkles","sparkle","sparkles+sparkles","sparkles+sparkles"]);
    assert.equal(FACET_PROVIDER_FRAMES[2].layers[0].transform,"matrix(0,1,1,0,0,0)");
    assert.equal(FACET_PROVIDER_FRAMES[4].layers[0].transform,"scaleX(-1)");
    assert.equal(FACET_PROVIDER_FRAMES[5].layers[0].transform,"matrix(0,-1,-1,0,0,0)");
    assert.equal(FACET_PROVIDER_FRAMES[6].layers[0].transform,"none");
    assert.deepEqual(FACET_PROVIDER_FRAMES[7].layers.map(layer=>layer.transform),["none","scaleX(-1)"]);
    assert.deepEqual(FACET_PROVIDER_FRAMES[8].layers.map(layer=>layer.transform),["matrix(0,1,1,0,0,0)","matrix(0,-1,1,0,0,0)"]);
  } finally {actor.stop();}
});
test("lookup is hidden; approved renderer -> commit is continuous; old renders and skeletons cannot complete it",()=>{
  const clock=new SimulatedClock();const actor=createActor(facetProviderProgressMachine,{clock});actor.start();
  try {
    actor.send({type:"SYNC",input:input()});clock.increment(300);assert.ok(actor.getSnapshot().matches("idle"));
    actor.send({type:"SYNC",input:input({discovering:false,renderer:"a/provider",waitingForData:true})});
    assert.ok(actor.getSnapshot().matches("animating"));
    actor.send({type:"RENDER",identity:"old/provider",ready:true});assert.ok(actor.getSnapshot().matches("animating"));
    actor.send({type:"RENDER",identity:"a/provider",ready:true});assert.ok(actor.getSnapshot().matches("animating"));
    actor.send({type:"SYNC",input:input({discovering:false,renderer:"a/provider"})});assert.ok(actor.getSnapshot().matches("idle"));
    clock.increment(3000);assert.equal(actor.getSnapshot().context.frame,0);
    // Changing presentation locally or observing the same completed attempt does not resurrect a query animation.
    actor.send({type:"SYNC",input:input({discovering:false,renderer:"other/provider"})});assert.ok(actor.getSnapshot().matches("idle"));
    actor.send({type:"SYNC",input:input({attempt:"2",renderer:"b/provider"})});assert.ok(actor.getSnapshot().matches("animating"));
    actor.send({type:"RENDER",identity:"b/provider",ready:true});assert.ok(actor.getSnapshot().matches("idle"),"actual renderer commit ends animation even while unrelated discovery continues");
    actor.send({type:"SYNC",input:input({attempt:"2",discovering:false,renderer:"b/provider"})});assert.ok(actor.getSnapshot().matches("idle"));
  } finally {actor.stop();}
});
test("batched Personal facets settle independently, including an early generic provider, no match and cancellation",()=>{
  const tag=createActor(facetProviderProgressMachine),ordinary=createActor(facetProviderProgressMachine);tag.start();ordinary.start();
  try {
    for(const actor of [tag,ordinary]){actor.send({type:"SYNC",input:input()});assert.ok(actor.getSnapshot().matches("idle"));}
    tag.send({type:"RENDER",identity:"tag",ready:true}); // child commit may precede parent layout observation
    tag.send({type:"SYNC",input:input({discovering:false,renderer:"tag"})});
    assert.ok(tag.getSnapshot().matches("idle"));assert.ok(ordinary.getSnapshot().matches("idle"));
    ordinary.send({type:"SYNC",input:input({discovering:false})});assert.ok(ordinary.getSnapshot().matches("idle"));
    ordinary.send({type:"SYNC",input:input({attempt:"2",renderer:"facet-widget"})});assert.ok(ordinary.getSnapshot().matches("animating"));
    ordinary.send({type:"SYNC",input:input({attempt:"2",enabled:false})});assert.ok(ordinary.getSnapshot().matches("idle"));
    ordinary.send({type:"SYNC",input:input({attempt:"2",renderer:"facet-widget"})});assert.ok(ordinary.getSnapshot().matches("idle"));
  }finally{tag.stop();ordinary.stop();}
});
test("Strict Mode stop/start creates a fresh frame actor; provider resolution belongs to the exact discovery",()=>{
  const progress=createFacetProviderProgressController();progress.start();
  progress.send({type:"SYNC",input:input({renderer:"approved/provider"})});assert.ok(progress.getSnapshot().matches("animating"));
  progress.stop();assert.ok(progress.getSnapshot().matches("idle"));progress.start();assert.ok(progress.getSnapshot().matches("idle"));progress.stop();
  const discovery=createMaestroProviderDiscoveryController();discovery.start();
  try {
    discovery.send({type:"DISCOVERY_STARTED",requestKey:"a",applicabilityKey:"p",evidenceKey:"{}"});
    discovery.send({type:"DISCOVERY_PROVIDERS_RESOLVED",requestKey:"a",providers:[]});assert.equal(discovery.getSnapshot().context.providersResolved,true);
    discovery.send({type:"DISCOVERY_STARTED",requestKey:"b",applicabilityKey:"p",evidenceKey:"{}"});
    discovery.send({type:"DISCOVERY_PROVIDERS_RESOLVED",requestKey:"a",providers:[]});assert.equal(discovery.getSnapshot().context.providersResolved,false);
  } finally{discovery.stop();}
});
test("positive preflight starts sparkle before facet data or provider selection and stays active through renderer commit",()=>{
  const clock=new SimulatedClock(), actor=createActor(facetProviderProgressMachine,{clock});actor.start();
  try {
    actor.send({type:"SYNC",input:input({potential:true,waitingForData:true,dataPhase:"queued"})});assert.ok(actor.getSnapshot().matches("animating"));
    clock.increment(FACET_PROVIDER_FRAME_MS);assert.equal(actor.getSnapshot().context.frame,1);
    actor.send({type:"SYNC",input:input({potential:true,waitingForData:false,dataPhase:"ready"})});assert.ok(actor.getSnapshot().matches("animating"));
    actor.send({type:"SYNC",input:input({potential:true,renderer:"approved",discovering:false,dataPhase:"ready"})});assert.equal(actor.getSnapshot().context.frame,1);
    actor.send({type:"RENDER",identity:"old",ready:true});assert.ok(actor.getSnapshot().matches("animating"));
    actor.send({type:"RENDER",identity:"approved",ready:true});assert.ok(actor.getSnapshot().matches("idle"));
    actor.send({type:"SYNC",input:input({attempt:"2",potential:true,waitingForData:true,dataPhase:"running"})});assert.ok(actor.getSnapshot().matches("animating"));
    actor.send({type:"SYNC",input:input({attempt:"2",potential:true,dataPhase:"cancelled"})});assert.ok(actor.getSnapshot().matches("idle"));
  } finally {actor.stop();}
});
test("Personal sparkle requires a positive preflight even if an approved renderer is selected",()=>{
 const actor=createActor(facetProviderProgressMachine);actor.start();
 try{
   const strict=(overrides:Partial<FacetProviderProgressInput>={})=>input({requirePreflight:true,renderer:"approved",waitingForData:true,...overrides});
   actor.send({type:"SYNC",input:strict()});assert.ok(actor.getSnapshot().matches("idle"));
   actor.send({type:"SYNC",input:strict({potential:false})});assert.ok(actor.getSnapshot().matches("idle"));
   actor.send({type:"SYNC",input:strict({potential:true})});assert.ok(actor.getSnapshot().matches("animating"));
   actor.send({type:"SYNC",input:strict({potential:false})});assert.ok(actor.getSnapshot().matches("idle"));
   actor.send({type:"SYNC",input:strict({attempt:"next",potential:undefined})});assert.ok(actor.getSnapshot().matches("idle"));
 }finally{actor.stop();}
});
