import {allocateLetterLeadingFctId,pureLetterRange} from "./fct-node-identity";
import type {FctQueryTree,FctQueryNode} from "./fct-query";
export function prospectiveFctUnion(tree:FctQueryTree) {
  const ids=new Set<string>();const visit=(ns:FctQueryNode[])=>ns.forEach(n=>{if(n.attributes.uid)ids.add(n.attributes.uid);visit(n.children);});visit(tree.children);
  return allocateLetterLeadingFctId(tree.attributes.uctr,"base36",ids,pureLetterRange);
}
export function unionMembershipAttributes(attributes:Record<string,string>, uid:string|null|undefined) {
  const next={...attributes};if(uid)next.uid=uid;else delete next.uid;return next;
}
export function committedUnionCounter(tree:FctQueryTree, proposed:{id:string;counter:string}, memberships:readonly (string|null|undefined)[]) {
  return memberships.includes(proposed.id)?proposed.counter:tree.attributes.uctr??proposed.id;
}
