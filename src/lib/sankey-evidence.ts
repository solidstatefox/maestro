/** Shared observed RDF edge assembly. Acquisition policy is supplied by the
 * caller: Sankey uses bounded chart windows, Tensor uses exact correlated path rows. */
import type { SankeyTerm } from "./sankey-coverage";
import { allSankeyBranches, sankeyTermKey, type SankeyQueryBranch, type SankeyTreeEdge } from "./sankey-query-tree";
export function observedSankeyEdge(branch:{id:string;direction:"forward"|"reverse"},parent:SankeyTerm,child:SankeyTerm):SankeyTreeEdge {
  if(branch.direction==="forward"&&parent.type==="literal"||branch.direction==="reverse"&&child.type==="literal")
    throw new Error("Observed relationship has an invalid RDF edge direction.");
  return {branchId:branch.id,parent,child};
}
/** Independent maximal relationship paths share ancestors but never join siblings.
 * Exact consumers can project these paths in a single response, preserving
 * response-local blank-node identity and full root/ancestor correlation. */
export function sankeyEvidencePaths<B extends {children:readonly B[]}>(branches:readonly B[]):B[][] {
  return branches.length?branches.flatMap(branch=>sankeyEvidencePaths(branch.children).map(path=>[branch,...path])):[[]];
}
export type SankeyObservedValues = {property:string;direction:"forward"|"reverse";values:SankeyTerm[]};
export async function acquireSankeyDescendants(branches:readonly SankeyQueryBranch[],initial:ReadonlyMap<string,SankeyTerm[]>,
  budget:{termsPerBranch:number;maxRequests:number;batchSize:number;columnBatchSize:number},
  read:(columns:SankeyQueryBranch[],parents:SankeyTerm[],signal:AbortSignal)=>Promise<ReadonlyMap<string,SankeyObservedValues[]>>,
  signal:AbortSignal) {
  const edges:SankeyTreeEdge[]=[];let truncated=false,requests=0;
  const known=new Map(allSankeyBranches(branches).map(b=>[b.id,b]));
  let frontier=[...initial].flatMap(([id,terms])=>{const branch=known.get(id);return branch?[{branch,terms}]:[];});
  try {
    walk:while(frontier.length){
      signal.throwIfAborted();const next=new Map<string,Map<string,SankeyTerm>>();
      for(const {branch,terms} of frontier){
        if(!branch.children.length)continue;
        const unique=[...new Map(terms.map(t=>[sankeyTermKey(t),t])).values()];
        if(unique.length>budget.termsPerBranch)truncated=true;
        const selected=unique.slice(0,budget.termsPerBranch);
        for(let offset=0;offset<branch.children.length;offset+=budget.columnBatchSize){
          const columns=branch.children.slice(offset,offset+budget.columnBatchSize);
          for(let start=0;start<selected.length;start+=budget.batchSize){
            signal.throwIfAborted();if(requests>=budget.maxRequests){truncated=true;break walk;}
            const batch=selected.slice(start,start+budget.batchSize);requests++;
            const rows=await read(columns,batch,signal);signal.throwIfAborted();
            for(const parent of batch){
              const values=rows.get(parent.value)??[];
              for(const childBranch of columns){
                if(parent.type!=="uri"&&childBranch.direction==="forward")continue;
                const related=values.filter(row=>row.property===childBranch.iri&&row.direction===childBranch.direction)
                  .flatMap(row=>row.values).filter(t=>t.value!=="-"&&(t.type==="uri"||t.type==="literal")&&!(childBranch.direction==="reverse"&&t.type==="literal"));
                const seen=new Set<string>();for(const term of related){
                  const child:SankeyTerm={value:term.value,type:term.type,...(term.datatype?{datatype:term.datatype}:{}),...(term.lang?{lang:term.lang}:{})};
                  const id=sankeyTermKey(child);if(seen.has(id))continue;seen.add(id);
                  edges.push(observedSankeyEdge(childBranch,parent,child));
                  const children=next.get(childBranch.id)??new Map<string,SankeyTerm>();children.set(id,child);next.set(childBranch.id,children);
                }
              }
            }
          }
        }
      }
      frontier=[...next].flatMap(([id,terms])=>{const branch=known.get(id);return branch?[{branch,terms:[...terms.values()]}]:[];});
    }
    return {edges,truncated,error:""};
  } catch(error){signal.throwIfAborted();return {edges,truncated,error:error instanceof Error?error.message:"Could not load downstream relationships."};}
}
