import type { FctQueryNode, FctQueryTree } from "./fct-query";
import {populationSourceAttributes} from "./population-source";
import { ensureFctQueryIds } from "./fct-node-identity";

/** Execution-only clone: keep every ordinary FCT constraint, focus, grouping,
 * transported facet and relationship ID. Axis authoring allocations must not
 * change the serialized execution request. Never commit this clone to History. */
export function ordinaryFctExecutionTree(tree:FctQueryTree):FctQueryTree {
  const attributes={...tree.attributes};delete attributes.classTree;delete attributes.ctr;
  for(const attribute of populationSourceAttributes())delete attributes[attribute];
  const walk=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.filter(n=>n.name!=="axis").map(n=>({...n,children:walk(n.children)}));
  return ensureFctQueryIds({...tree,attributes,children:walk(tree.children)});
}

