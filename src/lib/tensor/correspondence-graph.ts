import type { AxisTrace, PolygonTrace } from "./executor";
import type { PrototypeAxis } from "./compiler";
import type { SankeyCoverageGraph, SankeyTerm } from "../sankey-coverage";
import { sankeyTermKey } from "../sankey-query-tree";

/** One property, all actual comparisons in the selected candidate's recursive
 * trace. Distinguish identical RDF objects reached under different parents.
 * Never infer a comparison from a Spider vertex or from an interpolated radius. */
export function projectTraceCorrespondence(_axes: readonly PrototypeAxis[], traces: readonly PolygonTrace[], branchId: string, label: (value: string) => string): SankeyCoverageGraph {
  const graph: SankeyCoverageGraph = {nodes:[],links:[],displayedResources:traces.length,totalResources:traces.length,displayedPredicates:1,totalPredicates:1,coverage:[]};
  const left = new Map<string,number>(), right = new Map<string,number>(), links = new Set<string>();
  const labelTerm = (term:Readonly<SankeyTerm>) => term.type === "uri" ? label(term.value) : term.value;
  const prototypeNode = (id:string,term:Readonly<SankeyTerm>) => {
    let i=left.get(id); if(i===undefined){i=graph.nodes.push({kind:"predicate",name:labelTerm(term),term:{...term},tooltip:id})-1;left.set(id,i);}return i;
  };
  const add=(a:AxisTrace,parent:Readonly<SankeyTerm>,context:string)=>{
    for(const f of a.features){for(const pair of f.pairs){
      // Only materialize a prototype node when there is an actual candidate
      // comparison to connect it to. Pre-seeding prototype axes made an
      // orphaned floating node when no completed correspondence existed.
      const source=prototypeNode(f.featureId,f.prototype);
      const key=JSON.stringify([context,sankeyTermKey(parent),pair.candidateKey]);let target=right.get(key);
      if(target===undefined){target=graph.nodes.push({kind:"value",name:labelTerm(pair.candidate),term:{...pair.candidate},tooltip:`Candidate under ${labelTerm(parent)}${pair.incompatibility?` · Incompatible: ${pair.incompatibility}`:""}`})-1;right.set(key,target);}
      const edge=JSON.stringify([source,target,pair.state,pair.closeness,f.winners.includes(pair.candidateKey)]);
      if(!links.has(edge)){links.add(edge);graph.links.push({source,target,value:1,winner:f.winners.includes(pair.candidateKey),similarity:pair.closeness,state:pair.state});}
    }}
  };
  const visit=(trace:PolygonTrace,context:string)=>{for(const a of trace.axes){if(a.branchId===branchId)add(a,trace.candidate,context);else for(const f of a.features)for(const p of f.pairs)if(p.child)visit(p.child,JSON.stringify([context,a.branchId,f.featureId,p.candidateKey]));}};
  for(const trace of traces)visit(trace,sankeyTermKey(trace.candidate));
  return graph;
}

/** Return every root context containing the selected focused candidate. A
 * nested pivot must not silently switch to another candidate's comparisons. */
export function rootContextsForFocus(traces:readonly PolygonTrace[], focusId:string, rootId:string, selected:Readonly<SankeyTerm>): PolygonTrace[] {
  const key=sankeyTermKey(selected);
  if(focusId===rootId)return traces.filter(t=>sankeyTermKey(t.candidate)===key);
  const contains=(t:PolygonTrace):boolean=>t.axes.some(a=>a.features.some(f=>f.pairs.some(p=>a.branchId===focusId&&p.candidateKey===key||Boolean(p.child&&contains(p.child)))));
  return traces.filter(contains);
}
