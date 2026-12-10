/** Pure root-scoped tensor authoring compiler. No application state or network. */
import type { FctQueryNode, FctQueryTree } from "../fct-query";
import { isValidFctNodeId } from "../fct-node-identity";
import { requireFctExecutionAddress } from "../fct-execution-address";
import { serializeFctQuery } from "../fct-query-serialize";
import { inspectFctValueReferences } from "../fct-value-references";
import { sankeyBranchesAtFocus, type SankeyQueryBranch } from "../sankey-query-tree";
import type { SankeyTerm } from "../sankey-coverage";
import {compulsoryValues,constantEquality,isPrototypeWeight,scoredAxisMetadata} from "./axis-authoring";
import {groupedImportance} from "./importance";
import type { TensorCatalog } from "./catalog";
import { axisChild, compileAxis, polygonSpecification, type AxisSpecification, type PolygonSpecification } from "./axis-specification";
export type ComparisonProvenance = "query-tree" | "metric";
type PrototypeTerm = {id:string;term:SankeyTerm;unionId?:string;provenance?:ComparisonProvenance;exactAlternative?:boolean};
export type PrototypeFeature = Readonly<PrototypeTerm & {weight:number;children:readonly PrototypeAxis[]}>;
export type PrototypeAxis = Readonly<{ branch: SankeyQueryBranch; features: readonly PrototypeFeature[]; specification: AxisSpecification; hardRid?: string }>;
export type TensorEvidenceBranch = Readonly<{ id: string; iri: string; direction: "forward" | "reverse"; hardRid?: string; derived?: boolean; inference?: string; sameAs?: boolean; children: readonly TensorEvidenceBranch[] }>;
export type TensorAuthoringPlan = Readonly<{
  rootId: string; prototype: Readonly<{ term: SankeyTerm; sourceTerms: readonly SankeyTerm[]; axes: readonly PrototypeAxis[]; polygon: PolygonSpecification }>;
  populationTree: FctQueryTree; populationXml: string; branches: readonly TensorEvidenceBranch[];
  configurationFocusId: string; presentationBranches: readonly SankeyQueryBranch[]; rankKey: string;
}>;
const XSD="http://www.w3.org/2001/XMLSchema#", RDF="http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const nativeTypes = new Set(["string","boolean","decimal","integer","int","long","short","byte","double","float","date","dateTime","time","gYear","gYearMonth","nonNegativeInteger","positiveInteger","unsignedLong","unsignedInt"]);
const relation = (n:FctQueryNode) => n.name === "property" || n.name === "property-of";
const truth = (v:string|undefined) => ["true","yes","1"].includes((v??"").toLowerCase());
const error = (s:string):never => {throw new Error(`Tensor compiler: ${s}`);};
const iri = (s:string) => /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^`\\\u0000-\u0020]*$/.test(s);
const bnode = (id:string,scope:string):SankeyTerm => ({type:"bnode",value:id,scope});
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
// Derived facets are first-class scoring relationships: their canonical node ID
// owns the BIND result, while pid identifies the source relationship. OR and
// exclusion remain unsupported as scoring alternatives.
const eligibleRelationship=(n:FctQueryNode)=>relation(n)&&!n.attributes.uid&&!truth(n.attributes.exclude)&&((!n.attributes.derive&&!n.attributes.pid)||(["inline","function","regex","split"].includes(n.attributes.derive??"")&&Boolean(n.attributes.pid)));
export const hasScoredChildAxisMetadata=(nodes:readonly FctQueryNode[]):boolean=>nodes.some(n=>eligibleRelationship(n)&&Boolean(axisChild(n)?.children.some(child=>["weight","metric","normalization"].includes(child.name))));
/** An authored Axis owns its existing explicit feature declarations. Only
 * unconfigured relationships infer prototype features from constant bindings.
 * Nonconstant constraints and mixed nonconstant OR groups remain filters. */
function relaxedValueIds(n:FctQueryNode):ReadonlySet<string> {
  const axis=axisChild(n);
  if(axis){
    const explicit=axis.children.filter(isPrototypeWeight).map(w=>w.attributes.feature);
    if(explicit.length)return new Set(explicit);
    // A derived facet's single constant output is its prototype operand unless
    // the author explicitly identifies feature-level weights.
    if(["inline","function","regex","split"].includes(n.attributes.derive??"")&&n.attributes.pid)
      return new Set(n.children.filter(v=>constantEquality(v)).map(v=>v.id));
    return new Set();
  }
  if(!eligibleRelationship(n))return new Set();
  const values=n.children.filter(v=>v.name==="value"&&v.attributes.enabled!=="false");
  const fixedGroups=new Set(values.filter(v=>v.attributes.uid&&!constantEquality(v)).map(v=>v.attributes.uid));
  return new Set(values.filter(v=>constantEquality(v)&&!fixedGroups.has(v.attributes.uid)).map(v=>v.id));
}
export function deriveTensorCandidateTree(tree:FctQueryTree):FctQueryTree {
  // The candidate is the actual FCT input to evidence compilation.
  // Preserve every non-prototype node and attribute, including the live view.
  const candidateNodes=(nodes:readonly FctQueryNode[],soft:ReadonlySet<string>=new Set()):FctQueryNode[]=>nodes.flatMap(n=>{
    if(n.name==="axis" || n.name==="value"&&n.attributes.enabled!=="false"&&soft.has(n.id))return [];
    const own=relation(n)?relaxedValueIds(n):new Set<string>();
    return [{...n,attributes:{...n.attributes},children:candidateNodes(n.children,own)}];
  });
  return {...tree,attributes:{...tree.attributes},children:candidateNodes(tree.children)};
}
function resolveTensorFunctionReferences(tree: FctQueryTree): FctQueryTree {
  const namespaces: Record<string,string> = {};
  for (const [name, value] of Object.entries(tree.attributes)) {
    const match = /^xmlns:([A-Za-z_][A-Za-z0-9_.-]*)$/.exec(name);
    if (match && value) namespaces[match[1]] = value;
  }
  const functionNodes = new Set(["metric","normalization","aggregation","specification","union-aggregation","missing"]);
  const visit = (nodes: readonly FctQueryNode[]): FctQueryNode[] => nodes.map(node => {
    const iri = node.attributes.iri;
    const colon = iri?.indexOf(":") ?? -1;
    const namespace = colon > 0 ? namespaces[iri!.slice(0, colon)] : undefined;
    return {
      ...node,
      attributes: functionNodes.has(node.name) && iri && namespace
        ? { ...node.attributes, iri: namespace + iri.slice(colon + 1) }
        : { ...node.attributes },
      children: visit(node.children),
    };
  });
  return { ...tree, attributes: { ...tree.attributes }, children: visit(tree.children) };
}
export function compileTensorAuthoring(tree:FctQueryTree, registry:TensorCatalog):TensorAuthoringPlan {
  tree = resolveTensorFunctionReferences(tree);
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
  const populationTree=deriveTensorCandidateTree(tree);
  const references=inspectFctValueReferences({name:"query",id:rootId,attributes:populationTree.attributes,children:populationTree.children});
  const requiredIds=new Set(references.references.filter(ref=>references.byId.get(ref.valueId)?.attributes.enabled!=="false").map(ref=>ref.targetId));
  const requiredRids=new Set<string>();
  const dependencies=(nodes:readonly FctQueryNode[])=>nodes.forEach(n=>{if(n.attributes.pid)requiredRids.add(n.attributes.pid);dependencies(n.children);});
  dependencies(populationTree.children);
  function visit(nodes:readonly FctQueryNode[],parentIsRoot:boolean, prototypeIds:ReadonlySet<string>=new Set()):{axes:PrototypeAxis[];evidence:TensorEvidenceBranch[];terms:PrototypeTerm[]} {
    const axes:PrototypeAxis[]=[],evidence:TensorEvidenceBranch[]=[],terms:PrototypeTerm[]=[];
    for(const n of nodes){
      if(n.name==="axis"||n.name==="view"||n.name==="a") continue;
      if(n.name==="value"){
        if(n.children.length) error(`unexpected value children ${n.id}`);
        if(n.attributes.enabled==="false"||!prototypeIds.has(n.id)){continue;}
        const term=prototypeTerm(n);terms.push({id:n.id,term,provenance:"metric",...(n.attributes.uid?{unionId:n.attributes.uid}:{})});continue;
      }
      if(relation(n)){
        const axis=axisChild(n);
        const prototypeIds=relaxedValueIds(n);
        const child=visit(n.children,false,prototypeIds);
        const compulsory=eligibleRelationship(n)?compulsoryValues(n).filter(v=>!prototypeIds.has(v.id)):[];
        const hardTerms=compulsory.map(v=>({id:v.id,term:prototypeTerm(v),unionId:v.attributes.uid,provenance:"query-tree" as const,...(compulsory.length>1||child.terms.length>0?{exactAlternative:true}:{})}));
        const scoring=child.terms.length>0||child.axes.length>0||hardTerms.length>0;
        // Compulsory evidence is an ordinary Tensor feature; only its provenance differs.
        const seenWeights=new Set<string>();
        for(const w of axis?.children.filter(c=>c.name==="weight")??[]){
          const feature=w.attributes.feature;
          if(feature&&(seenWeights.has(feature)||!n.children.some(v=>v.name==="value"&&v.id===feature)&&feature!==n.id))error(`unknown or duplicate feature ${feature}`);
          if(feature)seenWeights.add(feature);
        }
        const scoringAxis=scoredAxisMetadata(n);
        if(!scoring){
          // A derived relationship is a candidate-side BIND even when it has
          // no prototype axis. Preserve that exact binding in focused evidence.
          const derivedRelationship=["inline","function","regex","split"].includes(n.attributes.derive??"");
          if(derivedRelationship){
            const b=branchById.get(n.id);
            if(!b){error(`invalid derived evidence relationship ${n.id}`);continue;}
            if(!iri(b.iri)||!isValidFctNodeId(n.attributes.rid)){error(`invalid derived evidence relationship ${n.id}`);continue;}
            evidence.push(Object.freeze({id:n.id,iri:b.iri,direction:b.direction,hardRid:n.attributes.rid,derived:true,...(n.attributes.inference?{inference:n.attributes.inference}:{}),...(truth(n.attributes.same_as)?{sameAs:true}:{}),children:child.evidence}));
          }else if((!parentIsRoot||compulsoryValues(n).length>0)&&n.attributes.rid&&!n.attributes.uid&&!truth(n.attributes.exclude)&&!n.attributes.derive&&!n.attributes.pid){
            // Retain exact mandatory structural evidence below a scored carrier.
            const b=branchById.get(n.id);
            if(b)evidence.push(Object.freeze({id:n.id,iri:b.iri,direction:b.direction,hardRid:n.attributes.rid,children:child.evidence}));
          }
          continue;}
        const branch=branchById.get(n.id);if(!branch||!iri(branch.iri)) return error(`invalid relationship ${n.id}`);
if(n.attributes.uid||truth(n.attributes.exclude)) error(`scoring relationship ${n.id} cannot use OR or exclusion`);
        // Every candidate relationship remains obligatory. Project the bound
        // variable from that exact path. A mixed terminal hard/soft binding
        // also needs independent same-predicate operands for comparison.
        const dependency=requiredIds.has(n.id)||requiredRids.has(n.attributes.rid);
        const hasHardValue=n.children.some(v=>v.name==="value"&&v.attributes.enabled!=="false"&&!prototypeIds.has(v.id));
        const nested=n.children.some(v=>relation(v)||v.name==="class"||v.name==="text");
        const correlated=!(hasHardValue&&!nested&&!dependency&&child.terms.length>0);
        if(!isValidFctNodeId(n.attributes.rid)) error(`missing canonical relationship identity ${n.id}`);
        const allTerms=[...child.terms,...hardTerms];
        const featureTerms=allTerms.length?allTerms:[{id:n.id,term:bnode(n.id,scope),unionId:undefined}];
        const spec=compileAxis(registry,scoringAxis,featureTerms.map(f=>f.id),child.axes.length>0,child.terms.length>0||child.axes.length===0,hasScoredChildAxisMetadata(n.children.filter(child=>child.name!=="axis")));
        const features=featureTerms.map(f=>Object.freeze({...f,weight:spec.weights[f.id],children:child.axes}));
        const scoringBranch={...branch,children:child.axes.map(a=>a.branch)};
        axes.push(Object.freeze({branch:scoringBranch,features,specification:spec,...(correlated?{hardRid:n.attributes.rid}:{})}));
        const derived=["inline","function","regex","split"].includes(n.attributes.derive??"");
        // Derived facets are BINDs, not RDF predicate edges. Their rid always
        // resolves to the compiled BIND variable, even when no hard value
        // dependency would otherwise make this relationship correlated.
        evidence.push(Object.freeze({id:n.id,iri:branch.iri,direction:branch.direction,...(correlated||derived?{hardRid:n.attributes.rid}:{}),...(derived?{derived:true}:{}),...(n.attributes.inference?{inference:n.attributes.inference}:{}),...(truth(n.attributes.same_as)?{sameAs:true}:{}),children:child.evidence}));
        continue;
      }
      if(n.name==="status") error("Status federation needs explicit authorized evidence execution; not supported in Stage 3");
      if(n.name==="text"&&!parentIsRoot&&(n.text??"").trim()) error(`nested text constraint ${n.id} is unsupported`);
      if(!["text","class"].includes(n.name)) error(`unsupported constraint ${n.name}`);
      if(n.children.length) error(`nested ${n.name} constraint ${n.id} requires explicit compiler support`);
    }
    if(axes.length&&!axes.some(a=>a.features.some(f=>f.weight>0))) error("polygon has no positive feature weight");
    const compiled=groupedImportance(registry,axes.map(a=>({weight:a.specification.propertyWeight,features:a.features,unionAggregations:a.specification.unionAggregations})));
    return {axes:axes.map((a,i)=>Object.freeze({...a,features:a.features.map((f,j)=>Object.freeze({...f,weight:compiled[i].features[j].effective}))})),evidence,terms};
  }
  const result=visit(tree.children,true);sources.push(...result.terms.map(x=>x.term));
  if(!result.axes.length) error("root prototype has no relationship features");
  // The only candidate XML is the exact compiler input. Presentation metadata
  // is excluded from the rank key, never by pruning the query's constraints.
  const attributes=Object.fromEntries(Object.entries(tree.attributes).filter(([k])=>!(["group","order","order-results","badges"].includes(k))));
  const populationXml=serializeFctQuery(populationTree);
  // Ranking identity excludes view position, paging and allocation counters.
  const keyTree=(ns:FctQueryNode[]):unknown=>ns.filter(n=>n.name!=="view"&&n.name!=="a").map(n=>[n.id,n.name,Object.entries(n.attributes).filter(([k])=>k!=="group").sort(),n.text??"",keyTree(n.children)]);
  const resolved:unknown[]=[];const visitSpecs=(axes:readonly PrototypeAxis[])=>axes.forEach(a=>{resolved.push([a.branch.id,a.specification]);visitSpecs(a.features[0]?.children??[]);});visitSpecs(result.axes);
  const rankKey=JSON.stringify([Object.entries(attributes).filter(([k])=>!["ctr","uctr","rctr"].includes(k)).sort(),keyTree(tree.children),polygon,resolved]);
  return Object.freeze({rootId,prototype:Object.freeze({term:bnode(rootId,scope),sourceTerms:sources,axes:result.axes,polygon}),populationTree,populationXml,branches:result.evidence,configurationFocusId:focus,presentationBranches:allBranches,rankKey});
}
