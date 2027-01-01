/** Generic, policy-driven computed facet support. No provider-specific URI
 * is required by the FCT query manipulator or the SPARQL compiler. */
import { ensureFctQueryIds } from "./fct-node-identity";
import { validateInlineFctExpression, allowedBifFunctionsFromChain } from "./fct-inline-expressions";
import { validateDerivedSparqlBlock } from "./fct-sparql-block";
import type { FctQueryNode, FctQueryTree } from "./fct-query";

/** Each approved provider creates a distinct authoritative FCT sibling.
 * Regex captures produce one binding; split produces one binding per token. */
export type DerivedRegexField = ({ iri: string; label: string; pattern: string; capture: string; sourceValuePredicate?: string; mode?: "regex" }
  | { iri: string; label: string; splitPattern: string; sourceValuePredicate?: string; mode: "split" }) & {
    providerUri?: string; providerLabel?: string; providerIcon?: string;
  };
const validIri = (value: string) => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(value);

/** Insert siblings at the same FCT scope; each child has its own rid and pid
 * equal to the spawning source's rid. Existing children are never relocated. */
export function spawnRegexDerivedFacets(tree: FctQueryTree, sourceId: string,
  fields: DerivedRegexField[]): FctQueryTree {
  if (!fields.length || fields.length > 12 || fields.some(f => !validIri(f.iri) || !f.label.trim() ||
    (f.mode === "split" ? !f.splitPattern || f.splitPattern.length > 2000 : !f.pattern || f.pattern.length > 2000 || !/^[1-9]$/.test(f.capture)) ||
    (f.sourceValuePredicate && !validIri(f.sourceValuePredicate))))
    throw new Error("Invalid provider-derived facet definition.");
  const normalized = ensureFctQueryIds(tree) as FctQueryTree;
  let found = false;
  function update(nodes: FctQueryNode[]): FctQueryNode[] {
    const result: FctQueryNode[] = [];
    const refresh = new Map<string, DerivedRegexField>();
    for (const node of nodes) {
      result.push({...node, attributes:{...node.attributes}, children:update(node.children)});
      if (node.id !== sourceId || (node.name !== "property" && node.name !== "property-of")) continue;
      found = true;
      if (!node.attributes.rid) throw new Error("Spawning facet has no relationship ID.");
      for (const field of fields) {
        const existing = nodes.find(candidate => (candidate.attributes.derive === "regex" || candidate.attributes.derive === "split") &&
          candidate.attributes.pid === node.attributes.rid && candidate.attributes.iri === field.iri);
        if (existing) {
          // Re-extract after a provider revision: keep the existing FCT node,
          // its selected values and rid, but refresh the policy-controlled
          // pattern, capture, label and optional lexical source predicate.
          refresh.set(existing.id, field);
          continue;
        }
        result.push({id:"derived-facet", name:node.name, attributes:{
          iri:field.iri, label:field.label, derive:field.mode === "split" ? "split" : "regex",
          ...(field.mode === "split" ? {splitPattern:field.splitPattern} : {pattern:field.pattern, capture:field.capture}),
          pid:node.attributes.rid,
          ...(field.sourceValuePredicate ? {sourceValuePredicate:field.sourceValuePredicate} : {}),
        }, children:[]});
      }
    }
    return result.map(node => {
      const field = refresh.get(node.id);
      if (!field) return node;
      const attributes: FctQueryNode["attributes"] = { ...node.attributes, label:field.label,
        derive:field.mode === "split" ? "split" : "regex" };
      delete attributes.pattern;
      delete attributes.capture;
      delete attributes.splitPattern;
      if (field.mode === "split") attributes.splitPattern = field.splitPattern;
      else { attributes.pattern = field.pattern; attributes.capture = field.capture; }
      delete attributes.sourceValuePredicate;
      if (field.sourceValuePredicate) attributes.sourceValuePredicate = field.sourceValuePredicate;
      return { ...node, attributes };
    });
  }
  const children=update(normalized.children);
  if (!found) throw new Error("Spawning facet no longer exists in the live query.");
  return ensureFctQueryIds({...normalized,children}) as FctQueryTree;
}

/** Add a user-authored scalar computation as a sibling of its source relationship.
 * No provider approval or synthetic RDF triple is required. */
export function spawnInlineDerivedFacet(tree:FctQueryTree, sourceId:string, label:string, expression:string, mode:"inline"|"function"|"sparql-block"="inline", functionChain?:string):FctQueryTree {
  const base=ensureFctQueryIds(tree) as FctQueryTree;
  const ids=new Set<string>([base.attributes.id]);
  const visit=(nodes:FctQueryNode[])=>{for(const n of nodes){ids.add(n.id);visit(n.children);}};
  visit(base.children);
  if(mode==="sparql-block")validateDerivedSparqlBlock(expression,ids);else validateInlineFctExpression(expression,ids,allowedBifFunctionsFromChain(functionChain));
  if(!label.trim()||label.length>120)throw new Error("Derived facet name must contain 1–120 characters.");
  let matched=false;
  const children=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.flatMap(node=>{
    const updated={...node,children:children(node.children)};
    if(node.id!==sourceId)return [updated];
    if(node.name!=="property"&&node.name!=="property-of")throw new Error("Derive requires a property or role.");
    if(!node.attributes.rid)throw new Error("The source relationship is missing its canonical rid.");
    matched=true;
    const derived:FctQueryNode={
      id:"new-inline-facet",
      name:node.name,
      attributes:{
        iri:"urn:maestro:derived:pending",
        label:label.trim(),
        derive:mode,
        expression:expression.trim(),
        ...(functionChain?{functionChain}:{}),
        pid:node.attributes.rid,
      },
      children:[],
    };
    return [updated,derived];
  });
  // Require source to be in scope; also permit references to source node siblings
  // that will be compiled before this appended derived relationship.
  const changed={...base,children:children(base.children)};
  if(!matched)throw new Error("Selected source relationship was not found.");
  const normalized=ensureFctQueryIds(changed) as FctQueryTree;
  const finalize=(nodes:FctQueryNode[]):FctQueryNode[]=>nodes.map(n=>({
    ...n,attributes:n.attributes.iri==="urn:maestro:derived:pending"?{...n.attributes,iri:`urn:maestro:derived:${n.id}`} :n.attributes,
    children:finalize(n.children),
  }));
  return {...normalized,children:finalize(normalized.children)};
}

/** Edit a user-authored derived node without replacing its identity or children. */
export function editInlineDerivedFacet(tree:FctQueryTree,id:string,label:string,expression:string,mode:"inline"|"function"|"sparql-block",functionChain?:string):FctQueryTree {
  if(!label.trim()||label.length>120)throw new Error("Derived facet name must contain 1–120 characters.");
  const ids=new Set<string>([tree.attributes.id]);
  function collect(nodes:FctQueryNode[]){for(const node of nodes){if(node.id!==id)ids.add(node.id);collect(node.children);}}
  collect(tree.children);if(mode==="sparql-block")validateDerivedSparqlBlock(expression,ids);else validateInlineFctExpression(expression,ids,allowedBifFunctionsFromChain(functionChain));
  let found=false;
  function update(nodes:FctQueryNode[]):FctQueryNode[]{return nodes.map(node=>{
    if(node.id!==id)return {...node,children:update(node.children)};
    if(!["inline","function","sparql-block"].includes(node.attributes.derive??""))throw new Error("Only user-authored derived facets can be edited here.");
    found=true;
    const attributes:FctQueryNode["attributes"]={...node.attributes,label:label.trim(),expression:expression.trim(),derive:mode};
    delete attributes.functionChain;
    if(functionChain)attributes.functionChain=functionChain;
    return {...node,attributes};
  });}
  const children=update(tree.children);
  if(!found)throw new Error("Derived facet no longer exists in the live Query Tree.");
  return {...tree,children};
}



/** Edit a provider-derived regex/split facet while preserving its FCT identity and selected children. */
export function editRegexDerivedFacet(
  tree:FctQueryTree,id:string,label:string,mode:"regex"|"split",
  pattern:string,capture:string,splitPattern:string,sourceValuePredicate:string,
):FctQueryTree {
  if(!label.trim()||label.length>120)throw new Error("Derived facet name must contain 1–120 characters.");
  if(mode==="regex"&&(!pattern.trim()||pattern.length>2000||! /^[1-9]$/.test(capture)))throw new Error("Enter a valid regex pattern and capture group (1–9).");
  if(mode==="split"&&(!splitPattern.trim()||splitPattern.length>2000))throw new Error("Enter a valid split pattern.");
  if(sourceValuePredicate&&!validIri(sourceValuePredicate))throw new Error("Source value predicate must be an absolute IRI.");
  let found=false;
  function update(nodes:FctQueryNode[]):FctQueryNode[]{return nodes.map(node=>{
    if(node.id!==id)return {...node,children:update(node.children)};
    if(!["regex","split"].includes(node.attributes.derive??""))throw new Error("Only regex-derived facets can be edited here.");
    found=true;
    const attributes:FctQueryNode["attributes"]={...node.attributes,label:label.trim(),derive:mode};
    delete attributes.pattern;delete attributes.capture;delete attributes.splitPattern;delete attributes.sourceValuePredicate;
    if(mode==="regex"){attributes.pattern=pattern;attributes.capture=capture;}
    else attributes.splitPattern=splitPattern;
    if(sourceValuePredicate)attributes.sourceValuePredicate=sourceValuePredicate;
    return {...node,attributes};
  });}
  const children=update(tree.children);
  if(!found)throw new Error("Derived facet no longer exists in the live Query Tree.");
  return {...tree,children};
}

/** Move the authoritative active <view> beneath its owning parent facet. */
export function moveDerivedFacetViewToParent(
  tree:FctQueryTree,
  parentId:string,
):FctQueryTree {
  let view:FctQueryNode|null=null;

  function removeView(nodes:FctQueryNode[]):FctQueryNode[] {
    return nodes.flatMap(node => {
      if(node.id==="query-view" || node.uiKey==="query-view") {
        view={...node,children:[]};
        return [];
      }
      return [{...node,children:removeView(node.children)}];
    });
  }

  const children=removeView(tree.children);
  if(!view)return tree;

  let found=false;

  function attach(nodes:FctQueryNode[]):FctQueryNode[] {
    return nodes.map(node => {
      if(node.id===parentId) {
        found=true;
        return {
          ...node,
          children:[
            ...node.children.filter(child =>
              child.id!=="query-view" && child.uiKey!=="query-view"
            ),
            view!,
          ],
        };
      }
      return {...node,children:attach(node.children)};
    });
  }

  const next=attach(children);
  return found ? {...tree,children:next} : tree;
}