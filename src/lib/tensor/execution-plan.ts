/** Stage 3 boundary: compile source authoring and exact evidence, no scores. */
import type { FctQueryTree } from "../fct-query";
import { parseFctAuthoringTree } from "../fct-query-clone";
import { compileFctXmlToSparql } from "../fct-sparql-translator";
import type { TensorCatalog } from "./catalog";
import { compileTensorAuthoring } from "./compiler";
import { decodeTensorEvidence, expandFeatureTree, type EvidenceResponse } from "./evidence";
import { DEFAULT_TENSOR_EVIDENCE_LIMIT, validateTensorEvidenceLimit } from "./evidence-limits";
export function compileTensorExecutionPlan(tree:FctQueryTree, registry:TensorCatalog, evidenceLimit=DEFAULT_TENSOR_EVIDENCE_LIMIT) {
  const maxRows=validateTensorEvidenceLimit(evidenceLimit);
  const authoring=compileTensorAuthoring(tree,registry);
  const compiled=compileFctXmlToSparql(authoring.populationXml,"list",false,false,false,false,undefined,undefined,undefined,undefined,{branches:authoring.branches,maxRows});
  if(!compiled.tensorEvidence)throw new Error("Tensor evidence projection was not compiled.");
  const projection=compiled.tensorEvidence;
  return Object.freeze({authoring,projection,sparql:compiled.query,timeoutMs:compiled.timeoutMs});
}
export function compileTensorExecutionPlanFromXml(xml:string,registry:TensorCatalog,evidenceLimit=DEFAULT_TENSOR_EVIDENCE_LIMIT) {
  return compileTensorExecutionPlan(parseFctAuthoringTree(xml),registry,evidenceLimit);
}
export type TensorExecutionPlan=ReturnType<typeof compileTensorExecutionPlan>;
/** The existing authorized consumer owns actual HTTP dispatch and supplies
 * the status, partial-response evidence and unique response identity. */
export function materializeTensorExecutionPlan(plan:TensorExecutionPlan,response:EvidenceResponse,signal?:AbortSignal) {
  const evidence=decodeTensorEvidence(plan.authoring,plan.projection,response,signal);
  const candidates=expandFeatureTree(plan.authoring,evidence,signal);
  return Object.freeze({plan,evidence,candidates,complete:true as const});
}

/** A relationship without scored features was not part of the ranking evidence.
 * Project just its original hard-constrained path for a local, unscored pivot.
 * This read is independent of (and never replaces) the complete root ranking. */
export function compileTensorFocusedEvidencePlan(plan:TensorExecutionPlan,path:readonly import("../sankey-query-tree").SankeyQueryBranch[]) {
  if(!path.length)throw new Error("A relationship focus is required.");
  const build=(i:number,branches:readonly import("./compiler").TensorEvidenceBranch[],nodes:readonly import("../fct-query").FctQueryNode[]):import("./compiler").TensorEvidenceBranch[]=>{
    if(i>=path.length)return [];
    const b=path[i],scored=branches.find(x=>x.id===b.id),hard=nodes.find(x=>x.id===b.id);
    const direct=(node:import("../fct-query").FctQueryNode|undefined):import("./compiler").TensorEvidenceBranch[]=> (node?.children??[]).flatMap(c=>{
      if(!["property","property-of"].includes(c.name)||!c.attributes.iri||!c.attributes.rid||c.attributes.uid||["true","yes","1"].includes((c.attributes.exclude??"").toLowerCase()))return [];
      const derived=["inline","function","regex","split","sparql-block"].includes(c.attributes.derive??"")&&Boolean(c.attributes.pid);
      if((c.attributes.derive||c.attributes.pid)&&!derived)return [];
      return [{id:c.id,iri:c.attributes.iri,direction:c.name==="property-of"?"reverse" as const:"forward" as const,hardRid:c.attributes.rid,...(["inline","function","regex","split","sparql-block"].includes(c.attributes.derive??"")?{derived:true}:{}),children:[]}];
    });
    if(scored)return [{...scored,children:i===path.length-1?scored.children:build(i+1,scored.children,hard?.children??[])}];
    // A derived branch is projected through its exact compiled BIND/rid,
    // never approximated as a new RDF predicate edge.
    const derived=Boolean(hard&&["inline","function","regex","split","sparql-block"].includes(hard.attributes.derive??"")&&hard.attributes.pid);
    if(!hard||!hard.attributes.rid||hard.attributes.uid||["true","yes","1"].includes((hard.attributes.exclude??"").toLowerCase())||((hard.attributes.derive||hard.attributes.pid)&&!derived))throw new Error(`Focused relationship ${b.id} has no supported exact resource projection.`);
    return [{id:b.id,iri:b.iri,direction:b.direction,hardRid:hard.attributes.rid,...(derived?{derived:true}:{}),children:i===path.length-1?direct(hard):build(i+1,[],hard.children)}];
  };
  const branches=build(0,plan.authoring.branches,plan.authoring.populationTree.children);
  const authoring={...plan.authoring,branches};
  const compiled=compileFctXmlToSparql(authoring.populationXml,"list",false,false,false,false,undefined,undefined,undefined,undefined,{branches,maxRows:plan.projection.maxRows});
  if(!compiled.tensorEvidence)throw new Error("Focused resource evidence projection was not compiled.");
  return {authoring,projection:compiled.tensorEvidence,sparql:compiled.query,timeoutMs:compiled.timeoutMs};
}
