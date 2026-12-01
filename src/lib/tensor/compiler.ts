/** Pure root-scoped tensor authoring compiler. No application state or network. */
import type { FctQueryNode, FctQueryTree } from "../fct-query";
import { isValidFctNodeId } from "../fct-node-identity";
import { requireFctExecutionAddress } from "../fct-execution-address";
import { serializeFctQuery } from "../fct-query-serialize";
import { inspectFctValueReferences } from "../fct-value-references";
import { sankeyBranchesAtFocus, type SankeyQueryBranch } from "../sankey-query-tree";
import type { SankeyTerm } from "../sankey-coverage";
import {compulsoryValues,isPrototypeWeight,scoredAxisMetadata} from "./axis-authoring";
import {groupedImportance} from "./importance";
import type { TensorCatalog } from "./catalog";
import { axisChild, compileAxis, polygonSpecification, type AxisSpecification, type PolygonSpecification } from "./axis-specification";
export type ComparisonProvenance = "query-tree" | "metric";
type PrototypeTerm = {id:string;term:SankeyTerm;unionId?:string;provenance?:ComparisonProvenance;exactAlternative?:boolean};
export type PrototypeFeature = Readonly<PrototypeTerm & {weight:number;children:readonly PrototypeAxis[]}>;
export type PrototypeAxis = Readonly<{ branch: SankeyQueryBranch; features: readonly PrototypeFeature[]; specification: AxisSpecification; hardRid?: string }>;
export type TensorEvidenceBranch = Readonly<{ id: string; iri: string; direction: "forward" | "reverse"; hardRid?: string; inference?: string; sameAs?: boolean; children: readonly TensorEvidenceBranch[] }>;
export type TensorAuthoringPlan = Readonly<{
  rootId: string; prototype: Readonly<{ term: SankeyTerm; sourceTerms: readonly SankeyTerm[]; axes: readonly PrototypeAxis[]; polygon: PolygonSpecification }>;
  populationTree: FctQueryTree; populationXml: string; executionTree: FctQueryTree; executionXml: string; branches: readonly TensorEvidenceBranch[];
  configurationFocusId: string; presentationBranches: readonly SankeyQueryBranch[]; rankKey: string;
}>;
const XSD="http://www.w3.org/2001/XMLSchema#", RDF="http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const nativeTypes = new Set(["string","boolean","decimal","integer","int","long","short","byte","double","float","date","dateTime","time","gYear","gYearMonth","nonNegativeInteger","positiveInteger","unsignedLong","unsignedInt"]);
const relation = (n:FctQueryNode) => n.name === "property" || n.name === "property-of";
const truth = (v:string|undefined) => ["true","yes","1"].includes((v??"").toLowerCase());
const error = (s:string):never => {throw new Error(`Tensor compiler: ${s}`);};
const iri = (s:string) => /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^`\\\u0000-\u0020]*$/.test(s);
const bnode = (id:string,scope:string):SankeyTerm => ({type:"bnode",value:id,scope});
const copyNode = (n:FctQueryNode,children:FctQueryNode[]):FctQueryNode => ({id:n.id,name:n.name,attributes:Object.fromEntries(Object.entries(n.attributes).filter(([k])=>k!=="group")),...(n.text!==undefined?{text:n.text}:{}),children});
export function prototypeTerm(n:FctQueryNode):SankeyTerm {
  const a=n.attributes, value=n.text??"", dt=(a.datatype??"").trim(), lang=(a["xml:lang"]??a.lang??"").trim().toLowerCase();
  if (a.from!==undefined||a.fromView!==undefined||a.rangeStart!==undefined||a.rangeEnd!==undefined||a.coerce||!(["","=","eq","equal"].includes((a.op??"").toLowerCase()))) error(`non-constant value ${n.id} cannot be a prototype feature`);
  if (["uri","url"].includes(dt.toLowerCase())) {if(!iri(value.trim())||lang) error(`invalid prototype IRI ${n.id}`);return {type:"uri",value:value.trim()};}
  if (["bnode","blank-node","blank","blanknode"].includes(dt.toLowerCase())) error(`response-local blank node ${n.id} cannot be persisted as a prototype; use a structural prototype`);
  if(lang&&!/^[a-z]+(?:-[a-z0-9]+)*$/.test(lang)) error(`invalid language ${n.id}`);
  const datatype=lang?RDF+"langString":!dt||["string","literal","plainstring","http://www.openlinksw.com/schemas/facets/dtp/plainstring"].includes(dt.toLowerCase())?XSD+"string":nativeTypes.has(dt)?XSD+dt:dt;
  if(!iri(datatype)) error(`invalid prototype datatype ${n.id}`);
  return {type:"literal",value,datatype,...(lang?{lang}:{})};
}
export function compileTensorAuthoring(tree:FctQueryTree, registry:TensorCatalog):TensorAuthoringPlan {
  const rootId=tree.attributes.id;
  requireFctExecutionAddress(tree.attributes.addr??"");
  if(!isValidFctNodeId(rootId)) error("canonical root ID required");
  const ids=new Set([rootId]),rids=new Set<string>();let view:FctQueryNode|undefined,focus=rootId;
  const scan=(nodes:readonly FctQueryNode[],parent:string,metadata=false,parentName="query")=>{for(const n of nodes){
    if(!isValidFctNodeId(n.id)||ids.has(n.id)) error(`invalid or duplicate canonical ID ${n.id}`);ids.add(n.id);
    if(!metadata&&relation(n)&&n.attributes.rid){if(!isValidFctNodeId(n.attributes.rid)||rids.has(n.attributes.rid))error(`invalid or duplicate relationship ID ${n.attributes.rid}`);rids.add(n.attributes.rid);}
    if(n.name==="axis"&&!metadata&&!(["query","property","property-of"].includes(parentName))) error(`invalid axis placement at ${n.id}`);
    if(n.name==="view"){if(metadata||view||!(parentName==="query"||parentName==="property"||parentName==="property-of")) error("exactly one live view required");view=n;focus=parent;}
    scan(n.children,n.id,metadata||n.name==="axis",n.name);
  }};scan(tree.children,rootId);if(!view) return error("missing live view");
  const rootAxis=axisChild(tree);const polygon=polygonSpecification(registry,rootAxis,true);
  // Root prototype identity is a synthetic bnode, never the active view carrier.
  const scope="prototype:"+rootId;
  const sources:SankeyTerm[]=[];
  const allBranches=sankeyBranchesAtFocus(tree.children,(p)=>p);
  const branchById=new Map<string,SankeyQueryBranch>();const add=(bs:readonly SankeyQueryBranch[])=>bs.forEach(b=>{branchById.set(b.id,b);add(b.children);});add(allBranches);
  // The candidate is an authoring artifact, not a root-list execution projection.
  // Preserve every non-prototype node and attribute, including the live view.
  const candidateNodes=(nodes:readonly FctQueryNode[],soft:ReadonlySet<string>=new Set()):FctQueryNode[]=>nodes.flatMap(n=>{
    if(n.name==="axis" || n.name==="value"&&n.attributes.enabled!=="false"&&soft.has(n.id))return [];
    const own=relation(n)?new Set(axisChild(n)?.children.filter(isPrototypeWeight).map(w=>w.attributes.feature)):new Set<string>();
    return [{...n,attributes:{...n.attributes},children:candidateNodes(n.children,own)}];
  });
  const populationTree:FctQueryTree={...tree,attributes:{...tree.attributes},children:candidateNodes(tree.children)};
  const candidateById=new Map<string,FctQueryNode>();
  const indexCandidate=(nodes:readonly FctQueryNode[])=>nodes.forEach(n=>{candidateById.set(n.id,n);indexCandidate(n.children);});
  indexCandidate(populationTree.children);
  const hardCopy=(n:FctQueryNode,children:FctQueryNode[])=>{const retained=candidateById.get(n.id);if(!retained)return error(`execution constraint ${n.id} is not in the candidate query`);return copyNode(retained,children);};
  const references=inspectFctValueReferences({name:"query",id:rootId,attributes:populationTree.attributes,children:populationTree.children});
  const requiredIds=new Set(references.references.filter(ref=>references.byId.get(ref.valueId)?.attributes.enabled!=="false").map(ref=>ref.targetId));
  const requiredRids=new Set<string>();
  const dependencies=(nodes:readonly FctQueryNode[])=>nodes.forEach(n=>{if(n.attributes.pid)requiredRids.add(n.attributes.pid);dependencies(n.children);});
  dependencies(populationTree.children);
  function visit(nodes:readonly FctQueryNode[],parentIsRoot:boolean, prototypeIds:ReadonlySet<string>=new Set()):{hard:FctQueryNode[];axes:PrototypeAxis[];evidence:TensorEvidenceBranch[];terms:PrototypeTerm[]} {
    const hard:FctQueryNode[]=[],axes:PrototypeAxis[]=[],evidence:TensorEvidenceBranch[]=[],terms:PrototypeTerm[]=[];
    for(const n of nodes){
      if(n.name==="axis"||n.name==="view"||n.name==="a") continue;
      if(n.name==="value"){
        if(n.children.length) error(`unexpected value children ${n.id}`);
        if(n.attributes.enabled==="false"||!prototypeIds.has(n.id)){hard.push(hardCopy(n,[]));continue;}
        const term=prototypeTerm(n);terms.push({id:n.id,term,provenance:"metric",...(n.attributes.uid?{unionId:n.attributes.uid}:{})});continue;
      }
      if(relation(n)){
        const axis=axisChild(n);
        const prototypeIds=new Set(axis?.children.filter(c=>isPrototypeWeight(c)).map(c=>c.attributes.feature));
        const child=visit(n.children,false,prototypeIds);
        const scoring=child.terms.length>0||child.axes.length>0;
        // Retained hard bindings constrain eligibility but never add perfect
        // similarity to a polygon. Validate stored references even if unscored.
        const seenWeights=new Set<string>();
        for(const w of axis?.children.filter(c=>c.name==="weight")??[]){
          const feature=w.attributes.feature;
          if(w.attributes.prototypical!==undefined&&(!feature||!["true","false"].includes(w.attributes.prototypical)))error(`invalid prototype membership at ${w.id}`);
          if(feature&&(seenWeights.has(feature)||!n.children.some(v=>v.name==="value"&&v.id===feature)&&feature!==n.id))error(`unknown or duplicate feature ${feature}`);
          if(feature)seenWeights.add(feature);
        }
        const scoringAxis=scoredAxisMetadata(n);
        if(!scoring){hard.push(hardCopy(n,child.hard));
          // Retain observed outgoing structural evidence below a scored carrier.
          // Only exact mandatory bindings are projected; exclusions, derived or
          // union branches cannot be treated as ordinary bound resources.
          if((!parentIsRoot||compulsoryValues(n).length>0)&&n.attributes.rid&&!n.attributes.uid&&!truth(n.attributes.exclude)&&!n.attributes.derive&&!n.attributes.pid){
            const b=branchById.get(n.id);
            if(b)evidence.push(Object.freeze({id:n.id,iri:b.iri,direction:b.direction,hardRid:n.attributes.rid,children:child.evidence}));
          }
          continue;}
        const branch=branchById.get(n.id);if(!branch||!iri(branch.iri)) return error(`invalid relationship ${n.id}`);
        if(n.attributes.uid||truth(n.attributes.exclude)||n.attributes.derive||n.attributes.pid) error(`scoring relationship ${n.id} cannot use OR, exclusion or derived binding`);
        // A remaining hard filter in the same relationship requires its original
        // correlated variable. Otherwise the relationship must be OPTIONAL.
        const nestedHard=child.hard.some(c=>c.name!=="value");
        const dependency=requiredIds.has(n.id)||requiredRids.has(n.attributes.rid);
        const required=dependency||nestedHard||child.hard.some(c=>c.name==="value"&&c.attributes.enabled!=="false");
        // A direct hard value qualifies the root, but must not restrict a
        // terminal prototype comparison to that single value. Nested hard
        // constraints still require the correlated carrier.
        const correlated=required&&(nestedHard||dependency);
        if(required){if(!isValidFctNodeId(n.attributes.rid)) error(`missing canonical relationship identity ${n.id}`);hard.push(hardCopy(n,child.hard));}
        if(child.axes.length&&child.terms.some(x=>x.term.type==="literal")) error(`literal feature ${n.id} cannot own a child resource polygon`);
        const allTerms=child.terms;
        const featureTerms=allTerms.length?allTerms:[{id:n.id,term:bnode(n.id,scope),unionId:undefined}];
        const spec=compileAxis(registry,scoringAxis,featureTerms.map(f=>f.id),child.axes.length>0,child.terms.length>0);
        const features=featureTerms.map(f=>Object.freeze({...f,weight:spec.weights[f.id],children:child.axes}));
        const scoringBranch={...branch,children:child.axes.map(a=>a.branch)};
        axes.push(Object.freeze({branch:scoringBranch,features,specification:spec,...(correlated?{hardRid:n.attributes.rid}:{})}));
        evidence.push(Object.freeze({id:n.id,iri:branch.iri,direction:branch.direction,...(correlated?{hardRid:n.attributes.rid}:{}),...(n.attributes.inference?{inference:n.attributes.inference}:{}),...(truth(n.attributes.same_as)?{sameAs:true}:{}),children:child.evidence}));
        continue;
      }
      if(n.name==="status") error("Status federation needs explicit authorized evidence execution; not supported in Stage 3");
      if(n.name==="text"&&!parentIsRoot&&(n.text??"").trim()) error(`nested text constraint ${n.id} is unsupported`);
      if(!["text","class"].includes(n.name)) error(`unsupported constraint ${n.name}`);
      if(n.children.length) error(`nested ${n.name} constraint ${n.id} requires explicit compiler support`);
      hard.push(hardCopy(n,[]));
    }
    if(axes.length&&!axes.some(a=>a.features.some(f=>f.weight>0))) error("polygon has no positive feature weight");
    const compiled=groupedImportance(registry,axes.map(a=>({weight:a.specification.propertyWeight,features:a.features,unionAggregations:a.specification.unionAggregations})));
    return {hard,axes:axes.map((a,i)=>Object.freeze({...a,features:a.features.map((f,j)=>Object.freeze({...f,weight:compiled[i].features[j].effective}))})),evidence,terms};
  }
  const result=visit(tree.children,true);sources.push(...result.terms.map(x=>x.term));
  if(!result.axes.length) error("root prototype has no relationship features");
  // Validate every retained reference against the actual population. Never
  // silently drop dependencies on a prototype-only relationship.
  const attributes=Object.fromEntries(Object.entries(tree.attributes).filter(([k])=>!(["group","order","order-results","badges"].includes(k))));
  const originalView=view as FctQueryNode;
  const executionTree:FctQueryTree={name:"query",attributes,children:[...result.hard,{id:originalView.id,name:"view",attributes:{type:"list",limit:"30",offset:"0",...(originalView.attributes.timeout?{timeout:originalView.attributes.timeout}:{})},children:[]}]};
  inspectFctValueReferences({name:"query",id:rootId,attributes,children:executionTree.children});
  const keptRids=new Set<string>();const collect=(ns:FctQueryNode[])=>ns.forEach(n=>{if(n.attributes.rid)keptRids.add(n.attributes.rid);collect(n.children);});collect(executionTree.children);
  const verify=(ns:FctQueryNode[])=>ns.forEach(n=>{if(n.attributes.pid&&!keptRids.has(n.attributes.pid))error(`derived dependency ${n.attributes.pid} was removed`);verify(n.children);});verify(executionTree.children);
  const populationXml=serializeFctQuery(populationTree),executionXml=serializeFctQuery(executionTree);
  // Ranking identity excludes view position, paging and allocation counters.
  const keyTree=(ns:FctQueryNode[]):unknown=>ns.filter(n=>n.name!=="view"&&n.name!=="a").map(n=>[n.id,n.name,Object.entries(n.attributes).filter(([k])=>k!=="group").sort(),n.text??"",keyTree(n.children)]);
  const resolved:unknown[]=[];const visitSpecs=(axes:readonly PrototypeAxis[])=>axes.forEach(a=>{resolved.push([a.branch.id,a.specification]);visitSpecs(a.features[0]?.children??[]);});visitSpecs(result.axes);
  const rankKey=JSON.stringify([Object.entries(attributes).filter(([k])=>!["ctr","uctr","rctr"].includes(k)).sort(),keyTree(tree.children),polygon,resolved]);
  return Object.freeze({rootId,prototype:Object.freeze({term:bnode(rootId,scope),sourceTerms:sources,axes:result.axes,polygon}),populationTree,populationXml,executionTree,executionXml,branches:result.evidence,configurationFocusId:focus,presentationBranches:allBranches,rankKey});
}
