/** Graph comparison queries are built only from validated IRIs and bounded RDF
 * parameters. The caller owns the complete-read transport and mount signal. */
import type {Metadata} from "./value-domain";
import {requireFctExecutionAddress} from "../fct-execution-address";
import {unscopedGraph} from "../graph-address-mode";
import {createSparqlBuilder} from "../sparql-builder";
export const GRAPH_COMPARISONS = ["graph.equivalence","graph.sharedClass","graph.neighborhoodJaccard","graph.shortestPath","graph.taxonomy"] as const;
export type GraphComparison = typeof GRAPH_COMPARISONS[number];
export type OperandPair = readonly [unknown,unknown];
export type ComparisonRows = readonly Record<string,{type?:string;value?:string}>[];
export type CompleteGraphRead = (sparql:string)=>Promise<ComparisonRows>;
const iri=(v:unknown):string=>{if(typeof v!=="string"||!/^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\\x00-\x20]+$/i.test(v))throw new Error("Expected a named RDF IRI");return `<${v}>`;};
const bounded=(v:unknown,max=32):number=>{if(typeof v!=="number"||!Number.isSafeInteger(v)||v<1||v>max)throw new Error("Invalid graph traversal depth");return v;};
const weight=(v:unknown):number=>{if(typeof v!=="number"||!Number.isFinite(v)||v<=0||v>1000)throw new Error("Invalid taxonomy directional weight");return v;};
const RDF_TYPE="http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
function rowIndex(row:ComparisonRows[number],size:number){const raw=row.i?.value;if(!raw||!/^\d+$/.test(raw))throw new Error("Invalid comparison row index");const i=Number(raw);if(i>=size)throw new Error("Unexpected comparison row index");return i;}
function number(row:ComparisonRows[number],name:string):number{const t=row[name];if(!t||!['literal','typed-literal'].includes(t.type??'')||!t.value?.trim()||!Number.isFinite(Number(t.value)))throw new Error(`Missing or invalid comparison ${name}`);return Number(t.value);}
function count(row:ComparisonRows[number],name:string){const n=number(row,name);if(!Number.isSafeInteger(n)||n<0)throw new Error("Invalid complete set count");return n;}
function dataset(addr:string){const graph=unscopedGraph(requireFctExecutionAddress(addr).graph);return graph?[iri(graph)]:[];}
export function buildGraphComparisonQuery(entry:GraphComparison,addr:string,pairs:readonly OperandPair[],m:Metadata):string {
  if(!pairs.length||pairs.length>32)throw new Error("Expected a bounded graph comparison batch");
  const builder=createSparqlBuilder(),from=dataset(addr);
  const branches=pairs.map(([av,bv],i)=>{
    const a=iri(av),b=iri(bv);
    if(entry==="graph.equivalence"){
      const p=iri(m.predicate);return `{ BIND(${i} AS ?i) BIND(IF(${a} = ${b} || EXISTS { ${a} (${p})+ ${b} }, 1, 0) AS ?score) }`;
    }
    if(entry==="graph.sharedClass"||entry==="graph.neighborhoodJaccard"){
      const p=entry==="graph.sharedClass"?iri(RDF_TYPE):iri(m.predicate);
      const depth=entry==="graph.sharedClass"?1:bounded(m.maxDepth,8);
      const path=depth===1?p:`(${Array.from({length:depth},(_,j)=>Array(j+1).fill(p).join("/")).join("|")})`;
      const total=`{ ${a} ${path} ?n } UNION { ${b} ${path} ?n }`;
      const common=`${a} ${path} ?n . ${b} ${path} ?n .`;
      const totalQuery=builder.buildQuery({kind:"select",projections:["(COUNT(DISTINCT ?n) AS ?total)"],where:[total]});
      const commonQuery=builder.buildQuery({kind:"select",projections:["(COUNT(DISTINCT ?n) AS ?common)"],where:[common]});
      return `{ { ${totalQuery} } { ${commonQuery} } BIND(${i} AS ?i) }`;
    }
    const p=iri(m.predicate),depth=bounded(m.maxDepth);
    if(entry==="graph.shortestPath"){
      if(a===b)return `{ BIND(${i} AS ?i) BIND(0 AS ?score) }`;
      const edgeQuery=builder.buildQuery({kind:"select",projections:["?s","?o"],where:[`?s ${p} ?o`]});
      const pathQuery=builder.buildQuery({kind:"select",projections:["(MAX(?step) AS ?score)"],
        where:[`{ ${edgeQuery} }`],
        extensions:[`OPTION (TRANSITIVE, t_in(?s), t_out(?o), t_distinct, t_no_cycles, t_shortest_only, t_min(1), t_max(${depth}), t_step('step_no') AS ?step)`,
          `FILTER(?s=${a} && ?o=${b})`],
        having:"(COUNT(?step)>0)"});
      return `{ { ${pathQuery} } BIND(${i} AS ?i) }`;
    }
    if(entry!=="graph.taxonomy")throw new Error("Unsupported graph comparison");
    const up=weight(m.upWeight),down=weight(m.downWeight);
    if(a===b)return `{ BIND(${i} AS ?i) BIND(0 AS ?score) }`;
    const ancestors=(start:string,suffix:string,steps:string)=>{
      const subject="?s"+suffix,path="?path"+suffix,step="?step"+suffix,length="?length"+suffix;
      const traversal=builder.buildQuery({kind:"select",projections:[subject,"?ancestor"],where:[`${subject} ${p} ?ancestor`],
        extensions:[`OPTION (TRANSITIVE, t_in(${subject}), t_out(?ancestor), t_distinct, t_no_cycles, t_min(1), t_max(${depth}), t_step('step_no') AS ${step}, t_step('path_id') AS ${path})`,
          `FILTER(${subject}=${start})`]});
      const pathLengths=builder.buildQuery({kind:"select",projections:["?ancestor",path,`(MAX(${step}) AS ${length})`],
        where:[`{ ${traversal} }`],groupBy:["?ancestor",path]});
      const minimum=builder.buildQuery({kind:"select",projections:["?ancestor",`(MIN(${length}) AS ${steps})`],
        where:[`{ ${pathLengths} }`],groupBy:["?ancestor"]});
      return `{ { BIND(${start} AS ?ancestor) BIND(0 AS ${steps}) } UNION { ${minimum} } }`;
    };
    const score=builder.buildQuery({kind:"select",projections:[`(MIN(${up}*?u + ${down}*?v) AS ?score)`],
      where:[ancestors(a,"A","?u"),ancestors(b,"B","?v"),`FILTER(?u + ?v <= ${depth})`],having:"(COUNT(*)>0)"});
    return `{ { ${score} } BIND(${i} AS ?i) }`;
  });
  return builder.buildQuery({kind:"select",
    projections:["?i",...(entry==="graph.sharedClass"||entry==="graph.neighborhoodJaccard"?["?total","?common"]:["?score"])],
    from,where:[branches.join(" UNION ")]});
}
export async function compareGraphBatch(entry:GraphComparison,addr:string,pairs:readonly OperandPair[],m:Metadata,read:CompleteGraphRead):Promise<number[]> {
  // Deduplicate only exact ordered pairs; directional traversal remains directional.
  const unique:OperandPair[]=[],lookup=new Map<string,number>(),indices=pairs.map(pair=>{iri(pair[0]);iri(pair[1]);const key=JSON.stringify(pair);let i=lookup.get(key);if(i===undefined){i=unique.length;lookup.set(key,i);unique.push(pair);}return i;});
  const scores:number[]=[];
  for(let offset=0;offset<unique.length;offset+=32){const chunk=unique.slice(offset,offset+32),rows=await read(buildGraphComparisonQuery(entry,addr,chunk,m)),seen=new Set<number>();
    for(const row of rows){const i=rowIndex(row,chunk.length);if(seen.has(i))throw new Error("Duplicate comparison row");seen.add(i);
      let score:number;
      if(entry==="graph.sharedClass"||entry==="graph.neighborhoodJaccard"){const total=count(row,"total"),common=count(row,"common");if(!total||common>total)throw new Error("Undefined or inconsistent set evidence");score=common/total;}
      else {score=number(row,"score");if(score<0||(entry==="graph.equivalence"&&score!==0&&score!==1)||(entry==="graph.shortestPath"&&(!Number.isInteger(score)||score>Number(m.maxDepth))))throw new Error("Invalid graph distance evidence");}
      scores[offset+i]=score;
    }
    if(seen.size!==chunk.length)throw new Error("No complete graph distance for one or more operands (unreachable is unknown)");
  }
  return indices.map(i=>scores[i]);
}
