"use client";
/** All remote reads are demand-driven by an actual operand batch from the
 * authorized worker. Opening the registry/editor performs no capability IO. */
import type {MaestroProviderBrowserApi} from "../maestro-provider-dom";
import type {FctQueryTree} from "../fct-query";
import type {SparqlJsonResults} from "../fct-sparql-translator";
import {probeRuleAlignCapability,SYNSET_BI_PROBE} from "../predicate-synset";
import {SYNSET_SETTINGS} from "../property-synset-query";
import {GRAPH_COMPARISONS,compareGraphBatch,type GraphComparison,type OperandPair} from "./remote-graph";
import {comparePredicateBatch} from "./predicate-batch";
import {graphCapabilityCache} from "../client-graph-capability-cache";
import {requireFctExecutionAddress} from "../fct-execution-address";
import {providerEvidenceSession} from "../provider-evidence-auth";
import {loadPersonalAuthSession,personalWriteEndpoint} from "../personal-auth";
import type {Metadata} from "./value-domain";
import {createSparqlBuilder} from "../sparql-builder";
const probeBuilder=createSparqlBuilder();
const probePairs=probeBuilder.buildQuery({kind:"select",projections:["?s","?o"],where:["VALUES (?s ?o) { (<urn:maestro:tensor:probe:a> <urn:maestro:tensor:probe:m>) (<urn:maestro:tensor:probe:m> <urn:maestro:tensor:probe:b>) }"]});
const pathOption='OPTION (TRANSITIVE, t_in(?s), t_out(?o), t_distinct, t_no_cycles, t_shortest_only, t_min(1), t_max(2), t_step("step_no") AS ?step)';
const pathFilter='FILTER(?s=<urn:maestro:tensor:probe:a> && ?o=<urn:maestro:tensor:probe:b>)';
const PATH_WITNESS=probeBuilder.buildQuery({kind:"select",projections:["(MAX(?step) AS ?distance)"],where:["{ "+probePairs+" }"],extensions:[pathOption,pathFilter]});
export function providerComparisonExecutor(api:MaestroProviderBrowserApi,signal:AbortSignal,scope:FctQueryTree,enabled:readonly string[],timeoutMs:number){
  const addr=scope.attributes.addr;
  let deadline:number|undefined;
  // A batch operation remains bounded by the existing provider timeout. No
  // probe starts until the worker has at least one actual uncached operand.
  const check=()=>{signal.throwIfAborted();api.getWorkspaceContext(signal);if(deadline!==undefined&&performance.now()>=deadline)throw new Error("Remote Tensor comparison deadline exceeded; narrow the population.");};
  const read=async(sparql:string):Promise<SparqlJsonResults>=>{
    check();const remaining=Math.max(1,Math.ceil(deadline!-performance.now()));
    const response=await api.executeEvidenceQuery({addr,sparql,timeoutMs:Math.min(timeoutMs,remaining),deliveryTimeoutMs:remaining},signal);
    check();const result=JSON.parse(new TextDecoder().decode(response.bytes)) as SparqlJsonResults & {incomplete?:boolean;error?:string};
    if(response.status!==200||response.partial||result.incomplete||result.error||!Array.isArray(result.results?.bindings))throw new Error("Incomplete remote comparison evidence");
    return result;
  };
  const memo=new Map<string,number>();
  const verify=async(entry:string)=>{
    check();const session=providerEvidenceSession(addr,await loadPersonalAuthSession());check();
    const endpoint=session?personalWriteEndpoint(session):requireFctExecutionAddress(addr).endpoint;
    const cache=graphCapabilityCache(endpoint,session);
    if(entry==="graph.shortestPath"||entry==="graph.taxonomy"){
      if(!cache.get("tensor-transitive-v1")){
        const rows=(await read(PATH_WITNESS)).results!.bindings!;
        if(rows.length!==1||Number(rows[0].distance?.value)!==2)throw new Error("Virtuoso transitive capability witness failed");
        cache.set("tensor-transitive-v1",true);
      }
    }else if(entry==="predicate.rulealign"){
      if(!cache.get("rulealign-v1")){
        const capability=await probeRuleAlignCapability(read,signal,{get:key=>cache.get(key),set:(key,value)=>cache.set(key,value)},true);
        if(!capability.rulealign)throw new Error(`RuleAlign unavailable: ${capability.reason}`);
        cache.set("rulealign-v1",true);cache.set("synset-bi-v1",true);
      }
    }else if(entry==="predicate.relationAgreement"&&!cache.get("synset-bi-v1")){
      const rows=(await read(SYNSET_BI_PROBE)).results!.bindings!;
      if(rows.length!==1||rows[0].n?.value!=="1")throw new Error("SPARQL-BI capability witness failed");
      cache.set("synset-bi-v1",true);
    }
  };
  const component=async(entry:string,pairs:readonly OperandPair[],metadata:Metadata):Promise<number[]>=>{
    const keys=pairs.map(p=>JSON.stringify([entry,p,metadata]));
    const unique=new Map<string,OperandPair>();pairs.forEach((p,i)=>{if(!memo.has(keys[i]))unique.set(keys[i],p);});
    if(unique.size){
      await verify(entry);check();
      const requested=[...unique.values()];
      const values=(GRAPH_COMPARISONS as readonly string[]).includes(entry)
        ? await compareGraphBatch(entry as GraphComparison,addr,requested,metadata,async q=>(await read(q)).results!.bindings!)
        : await comparePredicateBatch(scope,{...SYNSET_SETTINGS,timeoutMs:Math.max(1000,timeoutMs)},entry==="predicate.rulealign"?"rulealign":"relation-agreement",requested,metadata,read,signal);
      check();if(values.length!==requested.length)throw new Error("Incomplete remote comparison batch");
      const resolved=new Map([...unique.keys()].map((k,i)=>[k,values[i]]));
      for(const [k,value] of resolved){if(memo.size<100000)memo.set(k,value);}
      return keys.map(k=>resolved.get(k)??memo.get(k)!);
    }
    return keys.map(k=>memo.get(k)!);
  };
  return async(entry:string,pairs:readonly OperandPair[],metadata:Metadata):Promise<number[]>=>{
    check();if(!enabled.includes(entry)||pairs.length>4096)throw new Error("Unavailable or oversized remote comparison");
    if(!pairs.length)return [];
    deadline??=performance.now()+timeoutMs;
    check();
    if(entry!=="graph.synonym")return component(entry,pairs,metadata);
    const wE=Number(metadata.equaterWeight),wR=Number(metadata.rulealignWeight);
    if(!Number.isFinite(wE)||!Number.isFinite(wR)||wE<0||wR<0||wE+wR<=0)throw new Error("Invalid synonym component weights");
    const pending:OperandPair[]=[],indices:number[]=[];const result:number[]=pairs.map(([a,b],i)=>{
      if(typeof a!=="string"||typeof b!=="string"||! /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(a)||! /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(b))throw new Error("Expected predicate IRIs");
      if(a===b)return 1;pending.push([a,b]);indices.push(i);return 0;
    });
    if(!pending.length)return result;
    // RuleAlign verifies the same BI witness, so verify it first when needed.
    const r=wR?await component("predicate.rulealign",pending,metadata):pending.map(()=>1);
    const e=wE?await component("predicate.relationAgreement",pending,metadata):pending.map(()=>1);
    indices.forEach((i,j)=>{result[i]=1-Math.sqrt((wE*(1-e[j])**2+wR*(1-r[j])**2)/(wE+wR));});return result;
  };
}
