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
export function weightFor(axis:FctQueryNode|undefined,feature?:string):number {
  const n=axis?.children.find(c=>c.name==="weight"&&c.attributes.feature===feature);return n?Number(n.text):5;
}
export function setAxisWeight(axis:FctQueryNode,weight:number,feature?:string,prototypical?:boolean):FctQueryNode {
  const prior=axis.children.find(c=>c.name==="weight"&&c.attributes.feature===feature);
  const membership=prototypical===undefined?(prior?prior.attributes.prototypical:"false"):prototypical?"true":"false";
  const next={...axisNode("weight",feature?{feature,...(membership!==undefined?{prototypical:membership}:{})}:{}),id:prior?.id??"",text:String(weight)};
  return {...axis,children:prior?axis.children.map(c=>c===prior?next:c):[...axis.children,next]};
}
export const isPrototypeWeight=(n:FctQueryNode)=>n.name==="weight"&&Boolean(n.attributes.feature)&&n.attributes.prototypical==="true";
export function prototypeValues(node:{children:FctQueryNode[]}) {
  const axis=childNamed(node,"axis"),ids=new Set(axis?.children.filter(c=>isPrototypeWeight(c)).map(c=>c.attributes.feature));
  return node.children.filter(n=>n.name==="value"&&n.attributes.enabled!=="false"&&ids.has(n.id));
}
export function hasPrototypeDescendants(node:{children:FctQueryNode[]}):boolean {return node.children.some(n=>relationship(n)&&(prototypeValues(n).length>0||hasPrototypeDescendants(n)));}
/** The existing FCT relationship variable belongs to its first hard value
 * group. Other independent existential groups are population-only; do not
 * pretend their objects were projected. */
export function constantEquality(n:FctQueryNode):boolean {
  const a=n.attributes;return n.name==="value"&&Boolean(n.text?.trim())&&!["bnode","blank-node","blank","blanknode"].includes((a.datatype??"").toLowerCase())&&a.enabled!=="false"&&a.from===undefined&&a.fromView===undefined&&a.rangeStart===undefined&&a.rangeEnd===undefined&&!a.coerce&&["","=","eq","equal"].includes((a.op??"").toLowerCase());
}
export function compulsoryValues(node:{children:FctQueryNode[]}):FctQueryNode[] {
  const soft=new Set(prototypeValues(node).map(v=>v.id));
  const hard=node.children.filter(n=>n.name==="value"&&n.attributes.enabled!=="false"&&!soft.has(n.id));
  const first=hard[0];if(!first)return [];
  const group=first.attributes.uid?hard.filter(v=>v.attributes.uid===first.attributes.uid):[first];
  if(!group.every(constantEquality))return [];
  // Exact URI alternatives can be attributed from the already-bound RDF object.
  // Do not infer which numeric/value-equality alternative SPARQL satisfied.
  if(group.length>1&&!group.every(v=>["uri","url"].includes((v.attributes.datatype??"").toLowerCase())))return [];
  return group;
}
export function scoredValues(node:{children:FctQueryNode[]}):FctQueryNode[] {
  return prototypeValues(node);
}
/** Project only scoring metadata. Hard weights remain in authoring XML, but
 * are dormant until the user marks their value prototypical. */
export function scoredAxisMetadata(node:{children:FctQueryNode[]}):FctQueryNode|undefined {
  const axis=childNamed(node,"axis");if(!axis)return undefined;
  const soft=prototypeValues(node),ids=new Set(soft.map(v=>v.id));
  const hardIds=new Set(node.children.filter(v=>v.name==="value"&&!ids.has(v.id)).map(v=>v.id));
  const hardGroups=new Set(node.children.filter(v=>v.name==="value"&&hardIds.has(v.id)).map(v=>v.attributes.uid).filter(Boolean));
  const softGroups=new Set(soft.map(v=>v.attributes.uid).filter(Boolean));
  return {...axis,children:axis.children.filter(c=>!(c.name==="weight"&&hardIds.has(c.attributes.feature))&&!(c.name==="union-aggregation"&&hardGroups.has(c.attributes.uid)&&!softGroups.has(c.attributes.uid)))};
}
export function hasScoredDescendants(node:{children:FctQueryNode[]}):boolean {return node.children.some(n=>relationship(n)&&!n.attributes.uid&&!n.attributes.derive&&!n.attributes.pid&&!(["true","yes","1"].includes((n.attributes.exclude??"").toLowerCase()))&&(scoredValues(n).length>0||hasScoredDescendants(n)));}
export function axisFeatureIds(node:FctQueryNode):string[] {const values=scoredValues(node);return values.length?values.map(n=>n.id):hasScoredDescendants(node)?[node.id]:[];}
export function pruneUnusedAxes(tree:FctQueryTree):FctQueryTree {
  const visit=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.map(n=>{const next={...n,children:visit(n.children)};if(!relationship(next))return next;
    const stored=childNamed(next,"axis")?.children.some(w=>w.name==="weight"&&w.attributes.feature&&next.children.some(v=>v.name==="value"&&v.id===w.attributes.feature));
    if(!stored&&!hasScoredDescendants(next)&&!scoredValues(next).length)return replaceNamedChild(next,"axis");
    const axis=childNamed(next,"axis");if(!axis)return next;
    const groups=new Set(next.children.filter(v=>v.name==="value"&&v.attributes.enabled!=="false").map(v=>v.attributes.uid).filter(Boolean));
    const children=axis.children.filter(c=>c.name!=="union-aggregation"||groups.has(c.attributes.uid));
    // Preserve stored importance for later explicit prototype authoring, but
    // hard bindings never contribute a comparison. Drop truly empty axes.
    return replaceNamedChild(next,"axis",children.length||Object.keys(axis.attributes).some(k=>k!=="id")?{...axis,children}:undefined);});
  return {...tree,children:visit(tree.children)};
}
export function setPrototypicalValue(tree:FctQueryTree,parentId:string,valueId:string):FctQueryTree {
  return updateAuthoringNode(tree,parentId,parent=>{
    if(!parent.children.some(c=>c.id===valueId&&c.name==="value"))throw new Error("Value no longer exists.");
    const axis=childNamed(parent,"axis")??axisNode("axis");return replaceNamedChild(parent,"axis",setAxisWeight(axis,weightFor(axis,valueId),valueId,true));
  });
}
export function setCompulsoryValue(tree:FctQueryTree,parentId:string,valueId:string):FctQueryTree {
  return updateAuthoringNode(tree,parentId,parent=>{
    if(!parent.children.some(c=>c.id===valueId&&c.name==="value"))throw new Error("Value no longer exists.");
    const axis=childNamed(parent,"axis");if(!axis)return parent;
    return replaceNamedChild(parent,"axis",setAxisWeight(axis,weightFor(axis,valueId),valueId,false));
  });
}
export function setNodeAxis(tree:FctQueryTree,id:string,axis?:FctQueryNode):FctQueryTree {
  return updateAuthoringNode(tree,id,node=>{if(node.name!=="query"&&!relationship(node))throw new Error("Axis configuration requires a relationship or root.");return replaceNamedChild(node,"axis",axis);});
}
