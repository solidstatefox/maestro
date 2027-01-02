/** Batch the existing exact-pair FCT compiler's three phases. No approximate
 * synset lookup, per-pair FCT request, labels, or discarded budget evidence. */
import {compileFctXmlToSparql, type CompiledFctQuery} from "../fct-sparql-translator";
import {createSparqlBuilder} from "../sparql-builder";
import {readSynsetPair,synsetCount,type SynsetRead} from "../predicate-synset";
import type {FctQueryTree} from "../fct-query";
import type {PredicateSynsetAlgorithm} from "../fct-view-types";
import type {SynsetSettings} from "../property-synset-query";
import {predicateComparisonXml} from "./predicate-adapter";
import type {OperandPair} from "./remote-graph";
import type {Metadata} from "./value-domain";
const MAX_QUERY=95_000, MAX_PAIRS=8;
/** The compiler emits DEFINE directives followed by a SELECT, with no dataset
 * clauses: the exact graph is in its GRAPH patterns. Hoist only identical
 * generated directives. The SELECT remains an isolated subquery. */
export function indexedPredicateQuery(queries:readonly string[]):string {
  if(!queries.length||queries.length>MAX_PAIRS)throw new Error("Invalid predicate batch size");
  let header:string|undefined;
  const branches=queries.map((query,i)=>{
    const m=/^((?:DEFINE input:(?:inference|same-as) "(?:\\.|[^"\\])*"\n)*)(SELECT\s[\s\S]*)$/.exec(query);
    if(!m)throw new Error("Unsupported predicate batch query envelope");
    if(header!==undefined&&header!==m[1])throw new Error("Predicate batch query directives differ");
    header=m[1];
    return `{ { ${m[2]} } BIND(${i} AS ?maestroPairIndex) }`;
  });
  const result=createSparqlBuilder().buildQuery({kind:"select",projections:["*"],prologue:header?.trim().split(/\r?\n/).filter(Boolean)??[],where:[branches.join(" UNION ")]});
  if(result.length>MAX_QUERY)throw new Error("Predicate batch exceeds query byte ceiling");
  return result;
}
function phaseQueries(plans:readonly CompiledFctQuery[]){
  return [plans.map(p=>p.predicateSynset!.budgetQuery),...(plans[0].predicateSynset!.ruleBudgetQuery?[plans.map(p=>p.predicateSynset!.ruleBudgetQuery!)]:[]),plans.map(p=>p.query)];
}
export async function comparePredicateBatch(scope:FctQueryTree,settings:SynsetSettings,algorithm:PredicateSynsetAlgorithm,pairs:readonly OperandPair[],metadata:Metadata,read:SynsetRead,signal:AbortSignal):Promise<number[]> {
  const values:number[]=[];
  let batch:CompiledFctQuery[]=[];
  const flush=async()=>{
    if(!batch.length)return;
    const plans=batch;batch=[];
    const phases=phaseQueries(plans);
    for(let phase=0;phase<phases.length;phase++){
      signal.throwIfAborted();const rows=(await read(indexedPredicateQuery(phases[phase]))).results?.bindings;signal.throwIfAborted();
      if(rows?.length!==plans.length)throw new Error("Incomplete predicate batch evidence");
      const indexed=new Map<number,typeof rows[number]>();
      for(const row of rows){const i=synsetCount(row.maestroPairIndex,"pair index");if(i>=plans.length||indexed.has(i))throw new Error("Invalid predicate batch index");indexed.set(i,row);}
      for(let i=0;i<plans.length;i++){
        const row=indexed.get(i)!,plan=plans[i];
        if(phase===0){if(synsetCount(row.candidates,"candidate count")!==1||synsetCount(row.pairs,"pair count")>plan.maxPredicateIncidenceRows!)throw new Error("Predicate comparison exceeds complete incidence budget");}
        else if(phase<phases.length-1){if(synsetCount(row.rules,"rule groups")>plan.maxPredicateIncidenceRows!)throw new Error("RuleAlign exceeds complete rule budget");}
        else {const p=plan.predicateSynset!,score=readSynsetPair([row],p.pairCandidate!,p.algorithm,p.confidenceN).similarity;values.push(Number(score.value));}
      }
    }
  };
  for(const [a,b] of pairs){
    signal.throwIfAborted();const compiled=compileFctXmlToSparql(predicateComparisonXml(scope,settings,algorithm,a,b,metadata));
    if(!compiled.predicateSynset?.pairCandidate||compiled.statusBindings.length)throw new Error("Unsupported predicate comparison scope");
    if(batch.length){
      if(batch.length===MAX_PAIRS)await flush();
      else {try{phaseQueries([...batch,compiled]).forEach(indexedPredicateQuery);}catch{await flush();}}
    }
    // Validate a single plan before dispatch; no fallback to an unbounded query.
    phaseQueries([compiled]).forEach(indexedPredicateQuery);batch.push(compiled);
  }
  await flush();return values;
}
