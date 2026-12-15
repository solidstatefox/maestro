"use client";
import { runActorQuery } from "./actor-query-authority";
import { assign, createActor, fromPromise, setup } from "xstate";
import { validateCurrentHistoryQuery, type ValidatedHistoryQuery } from "@/lib/client-query-shacl";
import { createMaestroOperationClock, type MaestroOperationClock } from "../maestro-query-execution-clock";

type Context = { key:string; output:ValidatedHistoryQuery|null; error:string; historyId:string; queryXml:string; operationClockId:string; approvalRevision:number };
type Event = {type:"VALIDATE";key:string;historyId:string;queryXml:string;operationClockId:string;approvalRevision:number} | {type:"CLEAR"} | {type:"RETRY";operationClockId:string};
const empty=():Context=>({key:"",output:null,error:"",historyId:"",queryXml:"",operationClockId:"",approvalRevision:0});
/** Full Query conformance validation is independent of View provider discovery.
 * Abort remains owned by this invoked XState actor. */
export const maestroQueryContextMachine=setup({
  types:{context:{} as Context,events:{} as Event},
  actors:{check:fromPromise(async ({input,signal}:{input:{historyId:string;queryXml:string;operationClockId:string;approvalRevision:number};signal:AbortSignal})=>
    runActorQuery("query-context",signal,owned=>validateCurrentHistoryQuery(input.historyId,input.queryXml,owned,input.operationClockId,input.approvalRevision)))},
}).createMachine({
  id:"maestro-query-context",initial:"idle",context:empty,
  on:{CLEAR:{target:".idle",actions:assign(empty)},VALIDATE:{guard:({context,event})=>context.key!==event.key,target:".validating",reenter:true,actions:assign(({event})=>
    ({...empty(),key:event.key,historyId:event.historyId,queryXml:event.queryXml,operationClockId:event.operationClockId,approvalRevision:event.approvalRevision}))}},
  states:{
    idle:{},validating:{invoke:{src:"check",input:({context})=>({historyId:context.historyId,queryXml:context.queryXml,operationClockId:context.operationClockId,approvalRevision:context.approvalRevision}),
      onDone:[{guard:({event})=>event.output.report.conforms,target:"ready",actions:assign(({event})=>({output:event.output,error:""}))},
        {target:"blocked",actions:assign(({event})=>({output:event.output,error:""}))}],
      onError:{target:"failed",actions:assign(({event})=>({output:null,error:event.error instanceof Error?event.error.message:String(event.error)}))},
    }},ready:{on:{RETRY:{target:"validating",actions:assign(({event})=>({error:"",output:null,operationClockId:event.operationClockId}))}}},blocked:{},timedOut:{on:{RETRY:{target:"validating",actions:assign(({event})=>({error:"",output:null,operationClockId:event.operationClockId}))}}},failed:{on:{RETRY:{target:"validating",actions:assign(({event})=>({error:"",output:null,operationClockId:event.operationClockId}))}}},
  },
});
const fresh=()=>createActor(maestroQueryContextMachine);
export function createMaestroQueryContextController(){
  let actor:ReturnType<typeof fresh>|null=null;let snapshot=fresh().getSnapshot();
  let sub:{unsubscribe():void}|null=null;const listeners=new Set<()=>void>();
  let operationClock:MaestroOperationClock|null=null;
  const publish=()=>{for(const cb of listeners)cb();};
  return {
    start(){if(actor)return;actor=fresh();sub=actor.subscribe(s=>{snapshot=s;if(String(s.value)!=="validating"){operationClock?.dispose();operationClock=null;}publish();});actor.start();},
    stop(){operationClock?.dispose();operationClock=null;sub?.unsubscribe();sub=null;actor?.stop();actor=null;snapshot=fresh().getSnapshot();publish();},
    validate(key:string,historyId:string,queryXml:string,approvalRevision=0){if(!actor||snapshot.context.key===key)return;operationClock?.dispose();operationClock=createMaestroOperationClock();actor?.send({type:"VALIDATE",key,historyId,queryXml,operationClockId:operationClock.id,approvalRevision});},
    clear(){operationClock?.dispose();operationClock=null;actor?.send({type:"CLEAR"});},
    retry(){if(!actor)return;operationClock?.dispose();operationClock=createMaestroOperationClock();actor.send({type:"RETRY",operationClockId:operationClock.id});},
    getClock:()=>operationClock,
    getSnapshot:()=>snapshot,
    subscribe(cb:()=>void){listeners.add(cb);return()=>{listeners.delete(cb);};},
  };
}
export function selectQueryContext(s:ReturnType<ReturnType<typeof createMaestroQueryContextController>["getSnapshot"]>,key:string){
  const matching=Boolean(key)&&s.context.key===key;
  const phase=matching?String(s.value):key?"waiting":"idle";
  return {phase,loading:phase==="waiting"||phase==="validating",ready:phase==="ready",
    report:matching?s.context.output?.report??null:null,
    matchedProviders:matching&&phase==="ready"?s.context.output?.queryProviders??[]:[],
    error:matching&&(phase==="failed"||phase==="timedOut")?s.context.error:"",
    providerErrors:matching&&phase==="ready"?s.context.output?.providerErrors??[]:[]};
}
