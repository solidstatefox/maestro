import type { SparqlTransport } from "./foreground-sparql";
import type { ForegroundTask } from "./foreground-task";


/** Optional Virtuoso node-scoring request lifecycle. The machine owns the
 * request and cancels it on query changes, rerun, and view unmount. */
import {assign,createActor,fromPromise,setup} from "xstate";
import {makeNodeAnalyticsQuery,readNodeAnalytics,type NodeMetric,type EdgeDirection} from "@/lib/overview-node-metrics";

export type OverviewMetricRequest = {endpoint:string;uris:string[];predicate:string;metric:NodeMetric;graph?:string;direction:EdgeDirection;nativeEnabled:boolean};
export type OverviewMetricResult=ReturnType<typeof readNodeAnalytics>;
type Context={request:OverviewMetricRequest|null;result:OverviewMetricResult;error:string;execute:ForegroundTask;transport:SparqlTransport};
type Event={type:"RUN";request:OverviewMetricRequest}|{type:"RESET"};
const empty={request:null,result:[] as OverviewMetricResult,error:""};
const metricActor=fromPromise(async ({input,signal}:{input:{request:OverviewMetricRequest;execute:ForegroundTask;transport:SparqlTransport};signal:AbortSignal})=>input.execute(async actorSignal=>{
  const request=input.request;
  const query=makeNodeAnalyticsQuery({uris:request.uris,predicate:request.predicate,metric:request.metric,graph:request.graph,direction:request.direction,nativeEnabled:request.nativeEnabled});
  if(!query || !/^https?:\/\//i.test(request.endpoint)) throw new Error("No valid node-analytics query is available for this scope.");
  const response=await input.transport("/proxy/api/sparql",{method:"POST",headers:{"x-maestro-debug-source":"urn:maestro:component:Overview:Metric","x-maestro-debug-component":"Overview:Metric","Content-Type":"application/json"},body:JSON.stringify({addr:`@${request.endpoint}`,query}),signal:actorSignal});
  if(!response.ok) throw new Error(`Node analytics returned HTTP ${response.status}.`);
  const json=await response.json();
  actorSignal.throwIfAborted();
  return readNodeAnalytics(json,request.metric==="wcc"||request.metric==="scc"||request.metric==="community"?120:30);
},signal));
export const overviewMetricMachine=setup({
  types:{} as {context:Context;events:Event;input:{execute:ForegroundTask;transport:SparqlTransport}},actors:{runMetric:metricActor},
}).createMachine({id:"maestro-overview-node-metrics",initial:"idle",context:({input})=>({...empty,execute:input.execute,transport:input.transport}),
  on:{RESET:{target:".idle",actions:assign(()=>empty)},RUN:{target:".running",reenter:true,actions:assign(({event})=>({request:event.request,result:[],error:""}))}},
  states:{idle:{},running:{invoke:{src:"runMetric",input:({context})=>({request:context.request!,execute:context.execute,transport:context.transport}),
    onDone:{target:"complete",actions:assign(({event})=>({result:event.output,error:""}))},
    onError:{target:"failed",actions:assign(({event})=>({result:[],error:event.error instanceof Error?event.error.message:"Node analytics request failed."}))}}},
    complete:{},failed:{},
  },
});
export type OverviewMetricSnapshot=Readonly<{phase:"idle"|"running"|"complete"|"failed";result:OverviewMetricResult;error:string}>;
const initial:OverviewMetricSnapshot=Object.freeze({phase:"idle",result:[],error:""});
export function createOverviewMetricController(execute:ForegroundTask,transport:SparqlTransport){
  type Actor=ReturnType<typeof createActor<typeof overviewMetricMachine>>;
  let actor:Actor|null=null;
  let subscription:{unsubscribe():void}|null=null;
  let snapshot:OverviewMetricSnapshot=initial;
  const listeners=new Set<()=>void>();
  const publish=()=>{
    if(!actor)return;
    const current=actor.getSnapshot();
    const next:OverviewMetricSnapshot={phase:current.value as OverviewMetricSnapshot["phase"],result:current.context.result,error:current.context.error};
    if(next.phase===snapshot.phase&&next.result===snapshot.result&&next.error===snapshot.error)return;
    snapshot=next;for(const listener of listeners)listener();
  };
  return {
    start(){if(actor)return;actor=createActor(overviewMetricMachine,{input:{execute,transport}});subscription=actor.subscribe(publish);actor.start();publish();},
    stop(){subscription?.unsubscribe();subscription=null;actor?.stop();actor=null;snapshot=initial;for(const listener of listeners)listener();},
    run(request:OverviewMetricRequest){actor?.send({type:"RUN",request});},
    reset(){actor?.send({type:"RESET"});},
    getSnapshot:()=>snapshot,
    subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
  };
}
