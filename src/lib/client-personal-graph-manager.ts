"use client";
import {personalContext,selectPersonal,updatePersonal,type PersonalContext,type PersonalRows} from './client-personal-sparql';
import type {MaestroQueryScope} from './app-lifecycle/query-view-ownership';
import {isPersonalGraph,personalGraphTree,tensorGraphCounts,graphStatisticKeys,type PersonalGraphCount,type GraphStatistics,type GraphStatisticKey} from './personal-graph-tree';
import {graphServerStatusGraph} from './graph-context';
import {GRAPH_IRI,resolveGraph,type GraphKey} from './constants/graphs';
import {indexGraph,catalogSelect,catalogWitnessSelect,catalogUpsert,bootstrapSelect,bootstrapMarkerUpdate,graphCountSelect,graphStatisticsSelect,subgraphIri} from './personal-graph-index';
import {createSparqlBuilder} from './sparql-builder';
const source='GraphManager';
function countValue(term:PersonalRows[number][string]|undefined):number|undefined{
  if(!term||!['literal','typed-literal'].includes(term.type??'')||typeof term.value!=='string'||!/^\+?\d+$/.test(term.value)||term['xml:lang'])return undefined;
  const n=Number(term.value);return Number.isSafeInteger(n)&&n>=0?n:undefined;
}
function validResource(term:PersonalRows[number][string]|undefined){return !!term?.value&&(term.type==='uri'||term.type==='bnode');}
async function readCatalog(ctx:PersonalContext,signal:AbortSignal,scope:MaestroQueryScope,onIncomplete?:(message:string)=>void){
  let complete=true;const report=onIncomplete?(message:string)=>{complete=false;onIncomplete(message);}:undefined;
  // Each aggregate has exactly one result, independent of entry bindings.
  // Keep all three requests restricted to the index graph and the same lease.
  const witness=async(kind:'members'|'triples')=>{
    let result:number|null=null;let partial=false;
    await selectPersonal(catalogWitnessSelect(ctx.base,kind),ctx,signal,source,'view',scope,rows=>{
      const n=countValue(rows[0]?.n);
      if(rows.length!==1||n===undefined){if(partial)return;throw new Error(`Invalid personal graph index ${kind} witness.`);}
      result=n;
    },report?message=>{partial=true;report(message);}:undefined);
    signal.throwIfAborted();return result;
  };
  const total=await witness('members'),indexCount=await witness('triples');
  let graphs:PersonalGraphCount[]=[],bootstrapped=false;
  await selectPersonal(catalogSelect(ctx.base),ctx,signal,source,'view',scope,rows=>{
    const seen=new Set<string>(),entries=new Set<string>(),descriptions=new Set<string>();
    for(const row of rows){
      if(row.boot!==undefined){
        if(bootstrapped||countValue(row.boot)!==1||row.entry||row.g||row.description||row.n||row.ns||row.np||row.no)throw new Error('Invalid graph index bootstrap marker.');
        bootstrapped=true;continue;
      }
      const target=row.g?.value??'',n=countValue(row.n),entry=`${row.entry?.type}:${row.entry?.value}`,desc=`${row.description?.type}:${row.description?.value}`;
      if(row.g?.type!=='uri'||!isPersonalGraph(ctx.base,target)||seen.has(target)||!validResource(row.entry)||!validResource(row.description)||entries.has(entry)||descriptions.has(desc)||(row.n!==undefined&&n===undefined))throw new Error('Invalid or duplicate personal graph index entry.');
      const stats:Partial<GraphStatistics>={};
      for(const [key,v] of [['subjects','ns'],['predicates','np'],['objects','no']] as const){if(row[v]!==undefined){const value=countValue(row[v]);if(value===undefined)throw new Error('Invalid VoID graph statistic.');stats[key]=value;}}
      seen.add(target);entries.add(entry);descriptions.add(desc);graphs.push({iri:target,...(!complete?{incomplete:true}:{}),count:target===indexGraph(ctx.base)?indexCount:n??null,...(target===indexGraph(ctx.base)?{}:stats)});
    }
    if(complete&&graphs.length!==total)throw new Error(`Incomplete or inconsistent personal graph index witness: expected ${total} entries, received ${graphs.length}.`);
    personalGraphTree(ctx.base,graphs);
  },report);
  signal.throwIfAborted();return {graphs,bootstrapped,complete};
}
async function write(ctx:PersonalContext,statement:string|undefined,signal:AbortSignal,scope:MaestroQueryScope){if(statement)await updatePersonal(statement,signal,undefined,source,ctx.session,'view',scope,true);}
/** Reading the catalog is read-only. Index bootstrap and VoID measurement are
 * intentionally user-invoked through the Graph Manager's Refresh VoID action. */
export async function readPersonalGraphs(ctx:PersonalContext,signal:AbortSignal,scope:MaestroQueryScope,onIncomplete?:(message:string)=>void):Promise<PersonalGraphCount[]>{
  return (await readCatalog(ctx,signal,scope,onIncomplete)).graphs;
}
/** Re-discover known Maestro graph destinations on every explicit refresh.
 * Graph writes no longer register/invalidate metadata automatically, so this
 * check must also find seed graphs added after the initial bootstrap. */
export async function bootstrapPersonalGraphIndex(ctx:PersonalContext,signal:AbortSignal,scope:MaestroQueryScope,onIncomplete?:(message:string)=>void,additionalTargets:readonly string[]=[]):Promise<PersonalGraphCount[]>{
  for(const target of additionalTargets)if(!isPersonalGraph(ctx.base,target)||target===indexGraph(ctx.base))throw new Error('Invalid additional personal graph target.');
  const initial=await readCatalog(ctx,signal,scope,onIncomplete);
  if(!initial.complete)return initial.graphs;
  const candidates=[...new Set([...additionalTargets,ctx.base,graphServerStatusGraph(ctx.base),...(Object.keys(GRAPH_IRI) as GraphKey[]).map(key=>resolveGraph(key,ctx.base))])].filter(g=>g!==indexGraph(ctx.base));
  const found:string[]=[];
  await selectPersonal(bootstrapSelect(ctx.base,candidates),ctx,signal,source,'view',scope,rows=>{
    for(const row of rows){const g=row.g?.value??'';if(row.g?.type!=='uri'||!candidates.includes(g)||found.includes(g))throw new Error('Invalid known graph bootstrap response.');found.push(g);}
  });
  await write(ctx,await catalogUpsert(ctx.base,[indexGraph(ctx.base),...found],'register'),signal,scope);
  if(!initial.bootstrapped)await write(ctx,bootstrapMarkerUpdate(ctx.base),signal,scope);
  return (await readCatalog(ctx,signal,scope,onIncomplete)).graphs;
}
export async function countPersonalGraph(ctx:PersonalContext,target:string,signal:AbortSignal,scope:MaestroQueryScope){
  let count=0;
  await selectPersonal(graphCountSelect(ctx.base,target),ctx,signal,source,'view',scope,rows=>{const n=countValue(rows[0]?.n);if(rows.length!==1||n===undefined)throw new Error('Invalid graph triple count.');count=n;});
  // Counting is read-only; registration is deferred to explicit Refresh VoID.
  return count;
}
export function parseGraphStatistics(rows:PersonalRows):Required<GraphStatistics>{
 const [n,ns,np,no]=['n','ns','np','no'].map(key=>countValue(rows[0]?.[key]));
 if(rows.length!==1||n===undefined||ns===undefined||np===undefined||no===undefined||ns>n||np>n||no>n)throw new Error('Invalid graph statistics.');
 return {count:n,subjects:ns,predicates:np,objects:no};
}
export async function measurePersonalGraph(ctx:PersonalContext,target:string,signal:AbortSignal,scope:MaestroQueryScope,persistIndex=false):Promise<Required<GraphStatistics>>{
 let stats:Required<GraphStatistics>|undefined;
 await selectPersonal(graphStatisticsSelect(ctx.base,target),ctx,signal,source,'view',scope,rows=>{stats=parseGraphStatistics(rows);});
 if(!stats)throw new Error('Missing graph statistics.');
 if(persistIndex&&target!==indexGraph(ctx.base))await write(ctx,await catalogUpsert(ctx.base,[target],stats),signal,scope);
 return stats;
}
export type GraphMeasurement={statistics:Required<GraphStatistics>;errors:string[];measured:GraphStatisticKey[];provisional?:GraphStatisticKey[];incomplete?:boolean};
const statisticAggregates=[['count','n','COUNT(*)'],['subjects','ns','COUNT(DISTINCT ?s)'],['predicates','np','COUNT(DISTINCT ?p)'],['objects','no','COUNT(DISTINCT ?o)']] as const;
/** Each independent read is attempted once, only when the combined aggregate
 * is explicitly incomplete. Cached values remain available on failure. */
export async function measureStatisticsWithFallback(select:(q:string,onIncomplete?:(message:string)=>void)=>Promise<PersonalRows>,pattern:string,previous:GraphStatistics,signal:AbortSignal):Promise<GraphMeasurement>{
 const statistics:Required<GraphStatistics>={count:previous.count,subjects:previous.subjects??null,predicates:previous.predicates??null,objects:previous.objects??null};
 const builder=createSparqlBuilder();
 const errors:string[]=[],measured:GraphStatisticKey[]=[],provisional:GraphStatisticKey[]=[];let incomplete=false;
 const message=(e:unknown)=>e instanceof Error?e.message:String(e);
 signal.throwIfAborted();
 try{
  let partialMessage="";
  const rows=await select(builder.buildQuery({kind:"select",projections:statisticAggregates.map(([,v,expr])=>"("+expr+" AS ?"+v+")"),where:[pattern]}))(${expr} AS ?${v})`).join(' ')} WHERE { ${pattern} }`,message=>{partialMessage=message;});
  signal.throwIfAborted();if(!partialMessage)return {statistics:parseGraphStatistics(rows),errors,measured:[...graphStatisticKeys]};
  incomplete=true;errors.push(`Combined statistics: ${partialMessage}`);
  if(rows.length===1)for(const [key,v] of statisticAggregates){const n=countValue(rows[0]?.[v]);if(n!==undefined){statistics[key]=n;provisional.push(key);}}
 }catch(e){signal.throwIfAborted();if(!/^(?:Personal SPARQL query returned an incomplete result\.|Graph Manager public SPARQL HTTP \d+: incomplete response\.)/.test(message(e)))throw e;incomplete=true;errors.push(`Combined statistics: ${message(e)}`);}
 for(const [key,v,expr] of statisticAggregates){
  signal.throwIfAborted();
  try{let partialMessage="";const rows=await select(builder.buildQuery({kind:"select",projections:["("+expr+" AS ?"+v+")"],where:[pattern]})),message=>{partialMessage=message;});signal.throwIfAborted();const value=countValue(rows[0]?.[v]);if(partialMessage){incomplete=true;errors.push(`${key}: ${partialMessage}`);if(rows.length===1&&value!==undefined){statistics[key]=value;if(!provisional.includes(key))provisional.push(key);}continue;}if(rows.length!==1||value===undefined)throw new Error('Invalid graph statistic.');statistics[key]=value;measured.push(key);const i=provisional.indexOf(key);if(i>=0)provisional.splice(i,1);}
  catch(e){signal.throwIfAborted();errors.push(`${key}: ${message(e)}`);}
 }
 // Independent reads need not be a transaction. Do not present a logically
 // impossible mix of cached and fresh counts, or contradictory observations.
 if(!incomplete||measured.length===4)for(const key of ['subjects','predicates','objects'] as const){
  const n=statistics[key];if(n!==null&&statistics.count!==null&&n>statistics.count){
   if(measured.includes(key)&&!measured.includes('count'))statistics.count=null;
   else {statistics[key]=null;const i=measured.indexOf(key);if(i>=0)measured.splice(i,1);}
   errors.push(`${key}: distinct count conflicts with the triple count; refresh again.`);
  }
 }
 if(measured.length===4){errors.length=0;incomplete=false;}
 return {statistics,errors,measured,...(incomplete?{incomplete,provisional}: {})};
}
export async function refreshPersonalGraphStatistics(ctx:PersonalContext,target:string,previous:GraphStatistics,signal:AbortSignal,scope:MaestroQueryScope,persistIndex=false):Promise<GraphMeasurement>{
 if(!isPersonalGraph(ctx.base,target))throw new Error('Graph outside personal namespace.');
 const result=await measureStatisticsWithFallback((q,onIncomplete)=>selectPersonal(q,ctx,signal,source,'view',scope,()=>{},onIncomplete),`GRAPH <${target}> { ?s ?p ?o . }`,previous,signal);
 if(persistIndex&&result.measured.length&&!result.incomplete&&target!==indexGraph(ctx.base)){
  try{const persisted={...result.statistics};for(const key of result.provisional??[])persisted[key]=previous[key]??null;await write(ctx,await catalogUpsert(ctx.base,[target],persisted),signal,scope);}
  catch(e){signal.throwIfAborted();result.errors.push(`Index statistics write: ${e instanceof Error?e.message:String(e)}`);}
 }
 return result;
}
export async function addPersonalSubgraph(ctx:PersonalContext,parent:string,suffix:string,signal:AbortSignal,scope:MaestroQueryScope){
  const target=subgraphIri(ctx.base,parent,suffix);
  const indexed=await readPersonalGraphs(ctx,signal,scope);
  if(indexed.some(g=>g.iri===target))throw new Error('That graph is already registered.');
  // Register an identity, even if it has no physical triples yet. Probe the
  // exact graph so an existing external graph is not falsely declared empty.
  await countPersonalGraph(ctx,target,signal,scope);return target;
}
export async function mutatePersonalGraph(ctx:PersonalContext,iri:string,operation:'clear'|'delete',signal:AbortSignal,scope:MaestroQueryScope){
  if(!isPersonalGraph(ctx.base,iri))throw new Error('Graph outside personal namespace.');
  if(iri===indexGraph(ctx.base))throw new Error('The personal graph index is protected.');
  signal.throwIfAborted();await write(ctx,`${operation==='clear'?'CLEAR':'DROP'} SILENT GRAPH <${iri}>`,signal,scope);
}
export async function deleteTensorGraphs(ctx:PersonalContext,signal:AbortSignal,scope:MaestroQueryScope){
  const graphs=tensorGraphCounts(ctx.base,await readPersonalGraphs(ctx,signal,scope));let done=0;
  for(const graph of graphs){try{await mutatePersonalGraph(ctx,graph.iri,'delete',signal,scope);done++;}catch(e){throw new Error(`Deleted ${done} of ${graphs.length} indexed Tensor result graphs. ${e instanceof Error?e.message:String(e)}`,{cause:e});}}
  return done;
}
export {personalContext};
