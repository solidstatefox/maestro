import assert from "node:assert/strict";
import test from "node:test";
import {createActor} from "xstate";
import {maestroQueryViewMachine,SKOS_TREE_PERSPECTIVE_URI,selectForegroundCapabilities} from "../src/lib/app-lifecycle/query-view-ownership";

test("SKOS Tree receives an authenticated foreground lease without waiting for Results completion",()=>{
 const actor=createActor(maestroQueryViewMachine,{input:{generation:1}});
 actor.start();
 try {
  actor.send({type:"NAVIGATE",selection:{tab:"view",viewPanel:"perspectives",viewProvider:null,selectedViewUri:SKOS_TREE_PERSPECTIVE_URI,selectedViewLabel:"SKOS Tree",selectedAnalysisUri:"",selectedAnalysisLabel:"",histogram:false}});
  actor.send({type:"ACCESS_OBSERVED",access:{state:"signedIn",sessionKey:"session-1",policyStage:"ready"}});
  const owner=actor.getSnapshot().context.owner;
  const generation=actor.getSnapshot().context.generation;
  actor.send({type:"EVIDENCE_OBSERVED",ownerKey:owner.key,generation,evidence:{
   hydrated:true,restoreError:false,queryAvailable:true,sessionKey:"session-1",policiesReady:true,
   queryIdentity:"query-current",loadedIdentity:"query-old",queryOperation:"operation-current",committedOperation:"operation-old",
   searching:true,queryPhase:"loading",perspectiveScope:"scope-current",discoveryKey:"",expectedDiscoveryKey:"",discoveryPhase:"loading",
   discoveryItems:[],discoveryError:"",categoryEvidenceReady:false,explicitClassCount:0,contextLoading:false,
   historyId:"history-current",contextPhase:"ready",analysisUris:[],providerRevision:"provider-rev",computationRevision:"compute-rev"
  }});
  assert.equal(actor.getSnapshot().matches({foreground:"perspective"}),true);
  assert.equal(selectForegroundCapabilities(actor.getSnapshot()).perspective,true);
 } finally {actor.stop();}
});

test("ordinary discovered perspectives still wait for current Results page completion",()=>{
 const actor=createActor(maestroQueryViewMachine,{input:{generation:1}});
 actor.start();
 try {
  actor.send({type:"NAVIGATE",selection:{tab:"view",viewPanel:"perspectives",viewProvider:null,selectedViewUri:"urn:provider:ordinary",selectedViewLabel:"Ordinary",selectedAnalysisUri:"",selectedAnalysisLabel:"",histogram:false}});
  actor.send({type:"ACCESS_OBSERVED",access:{state:"signedIn",sessionKey:"session-1",policyStage:"ready"}});
  const {owner,generation}=actor.getSnapshot().context;
  actor.send({type:"EVIDENCE_OBSERVED",ownerKey:owner.key,generation,evidence:{
   hydrated:true,restoreError:false,queryAvailable:true,sessionKey:"session-1",policiesReady:true,
   queryIdentity:"query-current",loadedIdentity:"query-old",queryOperation:"operation-current",committedOperation:"operation-old",
   searching:true,queryPhase:"loading",perspectiveScope:"scope-current",discoveryKey:"",expectedDiscoveryKey:"",discoveryPhase:"loading",
   discoveryItems:[{uri:"urn:provider:ordinary",label:"Ordinary",template:"urn:template",matchedClass:"urn:class",stylesheet:"urn:stylesheet"}],discoveryError:"",categoryEvidenceReady:true,explicitClassCount:1,contextLoading:false,
   historyId:"history-current",contextPhase:"ready",analysisUris:[],providerRevision:"provider-rev",computationRevision:"compute-rev"
  }});
  assert.equal(selectForegroundCapabilities(actor.getSnapshot()).perspective,false);
 } finally {actor.stop();}
});
