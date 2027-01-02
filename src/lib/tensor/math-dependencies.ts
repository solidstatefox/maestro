"use client";
import { XMLParser } from "fast-xml-parser";
import type { FctQueryNode, FctQueryTree } from "../fct-query";
import { requireFctExecutionAddress } from "../fct-execution-address";
import { personalContext, selectPersonal, updatePersonal } from "../client-personal-sparql";
import { createSparqlBuilder } from "../sparql-builder";
import { GRAPH, resolveGraph } from "../constants/graphs";
import type { MaestroProviderBrowserApi } from "../maestro-provider-dom";
import type { MaestroQueryScope } from "../app-lifecycle/query-view-ownership";

import { MATH_NAMESPACE } from "./math-constants";
export { MATH_NAMESPACE };
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XSD = "http://www.w3.org/2001/XMLSchema#";
const M = {
  Formula: MATH_NAMESPACE + "FormulaDefinition",
  version: MATH_NAMESPACE + "formulaVersion",
  kind: MATH_NAMESPACE + "formulaKind",
  latex: MATH_NAMESPACE + "latex",
  parameter: MATH_NAMESPACE + "parameter",
  name: MATH_NAMESPACE + "parameterName",
  order: MATH_NAMESPACE + "parameterOrder",
  comment: MATH_NAMESPACE + "parameterComment",
} as const;
export type MathFormulaKind = "distance" | "aggregation";
export type MathFormalParameter = Readonly<{name:string;order:number;comment:string}>;
export type MathFormulaDefinition = Readonly<{iri:string;name:string;version:string;kind:MathFormulaKind;latex:string;parameters:readonly MathFormalParameter[]}>;
type Cell = {type?:string;value?:string;datatype?:string;"xml:lang"?:string};
type BindingRow = Record<string,Cell>;
type QueryRunner = (sparql:string)=>Promise<BindingRow[]>;
const xmlParser = new XMLParser({ignoreAttributes:false,attributeNamePrefix:"@",textNodeName:"#text",removeNSPrefix:true,parseTagValue:false,trimValues:false});
const arr=<T>(v:T|T[]|undefined):T[]=>v===undefined?[]:Array.isArray(v)?v:[v];
function xmlRows(xml:string):BindingRow[] {
  const parsed=xmlParser.parse(xml) as Record<string,unknown>;
  const root=(parsed.sparql??parsed) as Record<string,unknown>;
  const results=(root.results??{}) as Record<string,unknown>;
  return arr(results.result as Record<string,unknown>|Record<string,unknown>[]).map(row=>{
    const bindings=arr((row as Record<string,unknown>).binding as Record<string,unknown>|Record<string,unknown>[]);
    const output:BindingRow={};
    for(const binding of bindings){
      const b=binding as Record<string,unknown>,name=String(b["@name"]??"");
      if(!name)continue;
      const kind=["uri","literal","bnode"].find(k=>b[k]!==undefined);
      if(!kind)continue;
      const value=b[kind];
      const lexical=typeof value==="string"?value:String((value as Record<string,unknown>)?.["#text"]??"");
      output[name]={type:kind,value:lexical,...(typeof (value as Record<string,unknown>)?.["@datatype"]==="string"?{datatype:String((value as Record<string,unknown>)["@datatype"])}:{}),...(typeof (value as Record<string,unknown>)?.["@xml:lang"]==="string"?{"xml:lang":String((value as Record<string,unknown>)["@xml:lang"])}:{})};
    }
    return output;
  });
}
function localName(name:string):string {
  if(!/^[A-Za-z][A-Za-z0-9._-]{0,95}$/.test(name))throw new Error("Invalid math definition name.");
  return name;
}
function subjectIri(name:string,version:string):string {
  if(!/^[A-Za-z][A-Za-z0-9._-]{0,95}$/.test(name)||!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))throw new Error("Invalid immutable math definition identity.");
  return MATH_NAMESPACE+name+"/"+version;
}
function literal(cell:Cell|undefined,label:string):string {
  if(!cell||!["literal","typed-literal"].includes(cell.type??"")||typeof cell.value!=="string")throw new Error("Math registry: missing "+label);
  return cell.value;
}
function iriCell(cell:Cell|undefined,label:string):string {
  if(cell?.type!=="uri"||typeof cell.value!=="string")throw new Error("Math registry: invalid "+label);
  return cell.value;
}
function validateDefinition(def:MathFormulaDefinition):MathFormulaDefinition {
  localName(def.name);
  if(def.iri!==subjectIri(def.name,def.version))throw new Error("Math registry: definition identity does not match its version.");
  if(def.kind!=="distance"&&def.kind!=="aggregation")throw new Error("Math registry: unknown formula kind.");
  if(!def.latex.trim()||def.latex.length>4096)throw new Error("Math registry: formula must contain 1–4,096 characters.");
  const names=new Set<string>(),orders=new Set<number>();
  for(const p of def.parameters){
    const expected=def.kind==="distance"?/^v_[12]$/:/^x_[1-9][0-9]*$/;
    if(!expected.test(p.name)||names.has(p.name)||!Number.isSafeInteger(p.order)||p.order<1||orders.has(p.order)||p.comment.length>1000)throw new Error("Math registry: invalid or duplicate formal parameter.");
    names.add(p.name);orders.add(p.order);
  }
  if(def.parameters.length>16)throw new Error("Math registry: a formula may declare at most 16 formal parameters.");
  if(def.kind==="distance"&&(def.parameters.length!==2||!names.has("v_1")||!names.has("v_2")||def.parameters.find(p=>p.name==="v_1")?.order!==1||def.parameters.find(p=>p.name==="v_2")?.order!==2))throw new Error("A distance formula requires ordered v_1 and v_2 formal parameters.");
  if(def.kind==="aggregation"&&(!def.parameters.length||[...orders].sort((a,b)=>a-b).some((n,i)=>n!==i+1)))throw new Error("Aggregation formula parameters must be ordered x_1, x_2, … slots.");
  return Object.freeze({...def,parameters:Object.freeze([...def.parameters].sort((a,b)=>a.order-b.order).map(p=>Object.freeze({...p})))});
}
function queryFor(graph:string,subject:string):string {
  return createSparqlBuilder().buildQuery({kind:"select",projections:["?p","?o","?pp","?po"],where:[`GRAPH <${graph}> { <${subject}> ?p ?o . OPTIONAL { ?o ?pp ?po . } }`],limit:256});
}
function definitionFromRows(subject:string,rows:readonly BindingRow[]):MathFormulaDefinition {
  const direct=new Map<string,Cell[]>(),parameters=new Map<string,Map<string,Cell>>();
  const add=(map:Map<string,Cell[]>,key:string,cell:Cell)=>{const values=map.get(key)??[];if(!values.some(v=>JSON.stringify(v)===JSON.stringify(cell)))values.push(cell);map.set(key,values);};
  for(const row of rows){
    const p=iriCell(row.p,"predicate"),o=row.o;
    if(o)add(direct,p,o);
    if(row.pp&&row.po&&row.o?.type==="uri"){
      const parameter=parameters.get(row.o.value!)??new Map<string,Cell>();
      parameter.set(iriCell(row.pp,"parameter predicate"),row.po);parameters.set(row.o.value!,parameter);
    }
  }
  const one=(predicate:string,label:string)=>{const values=direct.get(predicate)??[];if(values.length!==1)throw new Error("Math registry: expected one "+label+".");return values[0];};
  const type=iriCell(one(RDF+"type","formula type"),"formula type");
  if(type!==M.Formula)throw new Error("Math registry: subject is not a formula definition.");
  const version=literal(one(M.version,"formula version"),"formula version");
  const kind=literal(one(M.kind,"formula kind"),"formula kind") as MathFormulaKind;
  const latex=literal(one(M.latex,"LaTeX expression"),"LaTeX expression");
  const parameterLinks=direct.get(M.parameter)??[];
  const formal:MathFormalParameter[]=parameterLinks.map(link=>{
    const iri=iriCell(link,"parameter resource"),props=parameters.get(iri);
    if(!props)throw new Error("Math registry: incomplete formal parameter.");
    const value=(predicate:string,label:string)=>{const cell=props.get(predicate);if(!cell)throw new Error("Math registry: missing "+label);return cell;};
    const order=Number(literal(value(M.order,"parameter order"),"parameter order"));
    return {name:literal(value(M.name,"parameter name"),"parameter name"),order,comment:literal(value(M.comment,"parameter comment"),"parameter comment")};
  });
  const name=subject.startsWith(MATH_NAMESPACE)?subject.slice(MATH_NAMESPACE.length).split("/")[0]:"";
  return validateDefinition({iri:subject,name,version,kind,latex,parameters:formal});
}
async function readDefinition(runner:QueryRunner,graph:string,subject:string):Promise<MathFormulaDefinition|undefined>{
  const rows=await runner(queryFor(graph,subject));
  if(!rows.length)return undefined;
  return definitionFromRows(subject,rows);
}
function sparqlLiteral(value:string):string {
  const escaped=value
    .replace(/\\/g,"\\\\")
    .replace(/"/g,'\\"')
    .replace(/\r\n?/g,"\n")
    .replace(/\n/g,"\\n")
    .replace(/\t/g,"\\t")
    .replace(/\u0008/g,"\\b")
    .replace(/\u000c/g,"\\f")
    .replace(/[\u0000-\u001f\u007f]/g,character=>"\\u"+character.charCodeAt(0).toString(16).padStart(4,"0"));
  return '"'+escaped+'"';
}
function insertDefinition(graph:string,definition:MathFormulaDefinition):string {
  const s="<"+definition.iri+">",triples=[`${s} <${RDF}type> <${M.Formula}>`,`${s} <${M.version}> ${sparqlLiteral(definition.version)}`,`${s} <${M.kind}> ${sparqlLiteral(definition.kind)}`,`${s} <${M.latex}> ${sparqlLiteral(definition.latex)}`];
  for(const p of definition.parameters){
    const parameter="<"+definition.iri+"/parameter/"+p.name+">";
    triples.push(`${s} <${M.parameter}> ${parameter}`,`${parameter} <${M.name}> ${sparqlLiteral(p.name)}`,`${parameter} <${M.order}> "${p.order}"^^<${XSD}integer>`,`${parameter} <${M.comment}> ${sparqlLiteral(p.comment)}`);
  }
  return createSparqlBuilder().buildQuery({kind:"update",insert:`GRAPH <${graph}> { ${triples.join(" . ")} . }`,where:[`FILTER NOT EXISTS { GRAPH <${graph}> { ${s} <${RDF}type> <${M.Formula}> } }`]});
}
function sameDefinition(a:MathFormulaDefinition,b:MathFormulaDefinition):boolean {
  return a.iri===b.iri&&a.version===b.version&&a.kind===b.kind&&a.latex===b.latex&&JSON.stringify(a.parameters)===JSON.stringify(b.parameters);
}
function rewrite(nodes:readonly FctQueryNode[],resolve:(node:FctQueryNode)=>string|undefined):FctQueryNode[] {
  return nodes.map(node=>{
    if(node.name==="latex"&&node.attributes.ref){
      const formula=resolve(node);
      if(formula===undefined)throw new Error("Unresolved math dependency.");
      const attributes={...node.attributes};delete attributes.ref;delete attributes.version;
      return {...node,attributes,text:formula,children:[]};
    }
    return {...node,attributes:{...node.attributes},children:rewrite(node.children,resolve)};
  });
}
export function inlineResolvedMathDefinitions(tree:FctQueryTree,definitions:ReadonlyMap<string,MathFormulaDefinition>):FctQueryTree {
  const resolve=(node:FctQueryNode)=>{
    const ref=node.attributes.ref??"",version=node.attributes.version??"";
    const match=/^([A-Za-z_][A-Za-z0-9._-]*):([A-Za-z][A-Za-z0-9._-]{0,95})$/.exec(ref);
    if(!match||!version)throw new Error("Math reference requires a declared QName and explicit version.");
    const namespace=tree.attributes["xmlns:"+match[1]];
    if(namespace!==MATH_NAMESPACE)throw new Error("Math reference must use the declared math namespace.");
    const iri=subjectIri(match[2],version),definition=definitions.get(iri);
    if(!definition)throw new Error("Math dependency not found: "+ref+"@"+version);
    return definition.latex;
  };
  return {...tree,children:rewrite(tree.children,resolve)};
}
export function collectReferencedMathDefinitions(source:FctQueryTree,resolved:FctQueryTree):readonly MathFormulaDefinition[]{
  const definitions=new Map<string,MathFormulaDefinition>();
  const visit=(sourceNodes:readonly FctQueryNode[],resolvedNodes:readonly FctQueryNode[])=>{
    sourceNodes.forEach((node,index)=>{
      const resolvedNode=resolvedNodes[index];
      if(!resolvedNode)throw new Error("Math dependency resolution changed the query tree shape.");
      if((node.name==="metric"||node.name==="aggregation")&&node.attributes.type==="custom"){
        const reference=node.children.find(child=>child.name==="latex");
        if(reference?.attributes.ref){
          const match=/^math:([A-Za-z][A-Za-z0-9._-]{0,95})$/.exec(reference.attributes.ref);
          const version=reference.attributes.version??"";
          if(!match)throw new Error("Invalid custom math reference.");
          const latex=resolvedNode.children.find(child=>child.name==="latex")?.text??"";
          const kind:MathFormulaKind=node.name==="metric"?"distance":"aggregation";
          const parameters=kind==="distance"
            ?[{name:"v_1",order:1,comment:"Prototype numeric value"},{name:"v_2",order:2,comment:"Candidate numeric value"}]
            :node.children.filter(child=>child.name==="argument").map((argument,parameterIndex)=>({name:argument.attributes.name??"x_"+(parameterIndex+1),order:parameterIndex+1,comment:argument.attributes.comment??""}));
          const definition=validateDefinition({iri:subjectIri(match[1],version),name:match[1],version,kind,latex,parameters});
          definitions.set(definition.iri,definition);
        }
      }
      visit(node.children,resolvedNode.children);
    });
  };
  visit(source.children,resolved.children);
  return Object.freeze([...definitions.values()]);
}
export async function personalMathAddress():Promise<string>{return (await personalContext()).addr;}
async function loadMathDefinitionsFromGraph(graph:string,runner:QueryRunner):Promise<readonly MathFormulaDefinition[]> {
  if(!/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^\x60\\]+$/.test(graph))throw new Error("Math registry: auxiliary graph must be an absolute RDF IRI.");
  const pattern=`GRAPH <${graph}> { ?s <${RDF}type> <${M.Formula}> ; ?p ?o . OPTIONAL { ?o ?pp ?po . } }`;
  const builder=createSparqlBuilder();
  const countRows=await runner(builder.buildQuery({kind:"select",projections:["(COUNT(*) AS ?count)"],where:[pattern]}));
  const count=Number(countRows[0]?.count?.value);
  if(!Number.isSafeInteger(count)||count<0||count>10000)throw new Error("Math registry: definition graph exceeds the complete 10,000-row loading limit.");
  const rows=await runner(builder.buildQuery({kind:"select",projections:["?s","?p","?o","?pp","?po"],where:[pattern],limit:10001}));
  if(rows.length!==count)throw new Error("Math registry: incomplete auxiliary graph read; refusing a partial catalog.");
  const grouped=new Map<string,BindingRow[]>();
  for(const row of rows){const subject=row.s?.type==="uri"?row.s.value:undefined;if(!subject)throw new Error("Math registry: malformed formula subject.");const list=grouped.get(subject)??[];list.push(row);grouped.set(subject,list);}
  const definitions=[...grouped].map(([subject,items])=>definitionFromRows(subject,items));
  return Object.freeze(definitions.sort((a,b)=>a.name.localeCompare(b.name)||a.version.localeCompare(b.version)));
}
export async function loadPersonalMathDefinitions(signal:AbortSignal,scope:MaestroQueryScope):Promise<readonly MathFormulaDefinition[]> {
  const ctx=await personalContext(),graph=resolveGraph(GRAPH.TENSOR,ctx.base);
  const runner:QueryRunner=async sparql=>(await selectPersonal(sparql,ctx,signal,"TensorMath:Catalog","view",scope)).map(row=>row as BindingRow);
  const definitions=await loadMathDefinitionsFromGraph(graph,runner);
  signal.throwIfAborted();
  if((await personalContext()).session!==ctx.session)throw new Error("Personal session changed while loading math catalog.");
  return definitions;
}
export async function savePersonalMathDefinition(definition:MathFormulaDefinition,signal:AbortSignal,scope:MaestroQueryScope):Promise<{definition:MathFormulaDefinition;auxAddress:string}> {
  const named={...definition,iri:subjectIri(definition.name,definition.version)};
  const validated=validateDefinition(named),ctx=await personalContext(),graph=resolveGraph(GRAPH.TENSOR,ctx.base);
  signal.throwIfAborted();
  const runner:QueryRunner=async sparql=>(await selectPersonal(sparql,ctx,signal,"TensorMath:Registry","view",scope)).map(row=>row as BindingRow);
  const existing=await readDefinition(runner,graph,validated.iri);
  if(existing&&!sameDefinition(existing,validated))throw new Error("This math definition version already exists and is immutable.");
  if(!existing){
    await updatePersonal(insertDefinition(graph,validated),signal,undefined,"TensorMath:Publish",ctx.session,"view",scope);
    signal.throwIfAborted();
    const saved=await readDefinition(runner,graph,validated.iri);
    if(!saved||!sameDefinition(saved,validated))throw new Error("Math definition write could not be verified; no query reference was emitted.");
  }
  return {definition:validated,auxAddress:`${graph}@${requireFctExecutionAddress(ctx.addr).endpoint}`};
}
export async function resolveTensorMathDependencies(tree:FctQueryTree,api:MaestroProviderBrowserApi,signal:AbortSignal,scope:MaestroQueryScope):Promise<FctQueryTree>{
  const references:FctQueryNode[]=[];
  const visit=(nodes:readonly FctQueryNode[])=>nodes.forEach(n=>{if(n.name==="latex"&&n.attributes.ref)references.push(n);visit(n.children);});
  visit(tree.children);
  if(!references.length)return tree;
  const address=tree.attributes["aux-addr"];
  if(!address)throw new Error("Query contains math references but has no @aux-addr.");
  const {graph,endpoint}=requireFctExecutionAddress(address);
  if(!/\/sparql\/?$/i.test(new URL(endpoint).pathname))throw new Error("Math dependencies must be readable through the public /sparql endpoint.");
  if(tree.attributes["xmlns:math"]!==MATH_NAMESPACE)throw new Error("Query math namespace does not match the Maestro math registry.");
  const local=await personalContext().catch(()=>undefined);
  const localGraph=local?resolveGraph(GRAPH.TENSOR,local.base):undefined;
  const localEndpoint=local?requireFctExecutionAddress(local.addr).endpoint:undefined;
  const localAddress=localGraph&&localEndpoint?`${localGraph}@${localEndpoint}`:undefined;
  const localRunner:QueryRunner|undefined=local&&localGraph?async sparql=>(await selectPersonal(sparql,local,signal,"TensorMath:LocalRegistry","view",scope)).map(row=>row as BindingRow):undefined;
  const sharedRunner:QueryRunner=async sparql=>xmlRows(await api.executeQuery({kind:"sparql",addr:address,sparql},signal));
  const registry=new Map<string,MathFormulaDefinition>();
  if(localRunner&&localGraph){
    for(const definition of await loadMathDefinitionsFromGraph(localGraph,localRunner))registry.set(definition.iri,definition);
  }
  const lookup=(iri:string)=>registry.get(iri);
  let sharedLoad:Promise<readonly MathFormulaDefinition[]>|undefined;
  const definitions=new Map<string,MathFormulaDefinition>();
  const requested=new Map<string,{iri:string;version:string}>();
  for(const node of references){
    const match=/^math:([A-Za-z][A-Za-z0-9._-]{0,95})$/.exec(node.attributes.ref??""),version=node.attributes.version??"";
    if(!match||!version)throw new Error("Math reference requires math:LocalName and an explicit version.");
    const iri=subjectIri(match[1],version);requested.set(iri,{iri,version});
  }
  for(const {iri} of requested.values()){
    signal.throwIfAborted();
    let definition=lookup(iri);
    if(!definition){
      sharedLoad??=loadMathDefinitionsFromGraph(graph,sharedRunner);
      for(const item of await sharedLoad)registry.set(item.iri,item);
      definition=lookup(iri);
      if(!definition)throw new Error("Math dependency not found in @aux-addr: "+iri);
      if(localRunner&&localGraph&&localAddress!==address){
        const {definition:saved}=await savePersonalMathDefinition(definition,signal,scope);
        if(!sameDefinition(saved,definition))throw new Error("Shared math import verification failed.");
        const refreshed=await loadMathDefinitionsFromGraph(localGraph,localRunner);
        const imported=refreshed.find(item=>item.iri===iri);
        if(!imported||!sameDefinition(imported,definition))throw new Error("Shared math import could not be verified in your personal registry.");
        registry.set(iri,imported);
        definition=lookup(iri);
      }
    }
    if(!definition)throw new Error("Math dependency lookup failed after registry loading.");
    definitions.set(iri,definition);
  }
  signal.throwIfAborted();api.getWorkspaceContext(signal);
  return inlineResolvedMathDefinitions(tree,definitions);
}
