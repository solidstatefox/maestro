/** Shared immutable authoring operations. Canonical IDs come from the existing
 * FCT allocator; no changes to ordinary Browse binding semantics. */
import type {FctQueryTree,FctQueryNode} from "../fct-query";
import {ensureFctQueryIds} from "../fct-node-identity";
export const axisNode=(name:string,attributes:Record<string,string>={},children:FctQueryNode[]=[]):FctQueryNode=>({name,id:"",attributes,children});
export const childNamed=(parent:{children:FctQueryNode[]}|undefined,name:string)=>parent?.children.find(c=>c.name===name);
export function findAuthoringNode(tree:FctQueryTree,id:string):FctQueryNode|undefined {
  const visit=(nodes:FctQueryNode[]):FctQueryNode|undefined=>{for(const n of nodes){if(n.id===id)return n;const found=visit(n.children);if(found)return found;}return undefined;};
  return visit(tree.children);
}
export function replaceNamedChild<T extends {children:FctQueryNode[]}>(parent:T,name:string,next?:FctQueryNode):T {
  const prior=childNamed(parent,name);
  const replacement=next?{...next,id:prior?.id||next.id}:undefined;
  return {...parent,children:prior?parent.children.flatMap(c=>c===prior?(replacement?[replacement]:[]):[c]):[...parent.children,...(replacement?[replacement]:[])]};
}
export function updateAuthoringNode(tree:FctQueryTree,id:string,edit:(node:FctQueryNode)=>FctQueryNode):FctQueryTree {
  if(id===tree.attributes.id){const next=edit({id,name:"query",attributes:tree.attributes,children:tree.children});return ensureFctQueryIds({...tree,children:next.children});}
  let found=false;
  const visit=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.map(n=>{if(n.id===id){found=true;return edit(n);}return {...n,children:visit(n.children)};});
  const children=visit(tree.children);if(!found)throw new Error("Query Tree node no longer exists.");
  return ensureFctQueryIds({...tree,children});
}
const relationship=(n:FctQueryNode)=>n.name==="property"||n.name==="property-of";
export function prototypeValues(node:{children:FctQueryNode[]}) {return node.children.filter(n=>n.name==="value"&&n.attributes.enabled!=="false"&&!childNamed(n,"axis"));}
export function hasPrototypeDescendants(node:{children:FctQueryNode[]}):boolean {return node.children.some(n=>relationship(n)&&(prototypeValues(n).length>0||hasPrototypeDescendants(n)));}
export function axisFeatureIds(node:FctQueryNode):string[] {const values=prototypeValues(node);return values.length?values.map(n=>n.id):hasPrototypeDescendants(node)?[node.id]:[];}
export function setHardValue(tree:FctQueryTree,parentId:string,valueId:string,hard:boolean):FctQueryTree {
  return updateAuthoringNode(tree,parentId,parent=>{
    const value=parent.children.find(n=>n.id===valueId&&n.name==="value");if(!value)throw new Error("Value no longer exists in this relationship.");
    let next={...parent,children:parent.children.map(n=>n===value?replaceNamedChild(n,"axis",hard?axisNode("axis"):undefined):n)};
    const axis=childNamed(next,"axis"),features=childNamed(axis,"features");
    if(axis&&features){const ids=axisFeatureIds(next);next=replaceNamedChild(next,"axis",replaceNamedChild(axis,"features",{...features,children:features.children.filter(f=>ids.includes(f.attributes.ref))}));}
    if(relationship(next)&&!axisFeatureIds(next).length)next=replaceNamedChild(next,"axis");
    return next;
  });
}
export function setNodeAxis(tree:FctQueryTree,id:string,axis?:FctQueryNode):FctQueryTree {
  return updateAuthoringNode(tree,id,node=>{if(node.name!=="query"&&!relationship(node))throw new Error("Axis configuration requires a relationship or root.");return replaceNamedChild(node,"axis",axis);});
}
