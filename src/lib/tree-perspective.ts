import {createSparqlBuilder, type SparqlBuilder, type SparqlQueryPlan} from "./sparql-builder";
import {bind, fctBinary as binary, call, filter, fctIri as iri, fctIn as isIn, literal, optional, triple, union, values, fctVariable as variable, serializeFctPatterns, type SparqlExpr, type SparqlGroupPattern} from "./fct-sparql-translator";
import {getCachedGraphServerCompilerProfile} from "./graph-server-compiler-profile-cache";
import {compileFctScopeToSparql} from "./fct-sparql-translator";
import {splitCompiledSelect} from "./provider-fct-context";
import {parseFctExecutionAddress} from "./fct-execution-address";

export const SKOS="http://www.w3.org/2004/02/skos/core#";
const RDFS="http://www.w3.org/2000/01/rdf-schema#";
const RDF="http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const validIri=(value:string)=>/^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>"{}|^\\]+$/.test(value);

export type HierarchyRelationDefinition=Readonly<{iri:string;subjectIsParent:boolean;transitive?:boolean}>;
/** Common hierarchy predicates from widely used Linked Open Data vocabularies. */
export const TREE_HIERARCHY_RELATIONS:readonly HierarchyRelationDefinition[]=Object.freeze([
 {iri:RDFS+"subClassOf",subjectIsParent:false},{iri:RDFS+"subPropertyOf",subjectIsParent:false},
 {iri:SKOS+"broader",subjectIsParent:false},{iri:SKOS+"narrower",subjectIsParent:true},
 {iri:SKOS+"broaderTransitive",subjectIsParent:false,transitive:true},{iri:SKOS+"narrowerTransitive",subjectIsParent:true,transitive:true},
 {iri:SKOS+"broaderMatch",subjectIsParent:false},{iri:SKOS+"narrowerMatch",subjectIsParent:true},
 {iri:"http://purl.org/dc/terms/isPartOf",subjectIsParent:false},{iri:"http://purl.org/dc/terms/hasPart",subjectIsParent:true},
 {iri:"http://purl.org/dc/elements/1.1/isPartOf",subjectIsParent:false},{iri:"http://purl.org/dc/elements/1.1/hasPart",subjectIsParent:true},
 {iri:"https://schema.org/isPartOf",subjectIsParent:false},{iri:"https://schema.org/hasPart",subjectIsParent:true},
 {iri:"https://schema.org/parent",subjectIsParent:false},{iri:"https://schema.org/child",subjectIsParent:true},
 {iri:"https://schema.org/parentOrganization",subjectIsParent:false},{iri:"https://schema.org/subOrganization",subjectIsParent:true},
 {iri:"https://schema.org/containedInPlace",subjectIsParent:false},{iri:"https://schema.org/containsPlace",subjectIsParent:true},{iri:"https://schema.org/department",subjectIsParent:true},
 {iri:"http://www.w3.org/ns/org#subOrganizationOf",subjectIsParent:false},{iri:"http://www.w3.org/ns/org#hasSubOrganization",subjectIsParent:true},
 {iri:"http://www.w3.org/ns/org#memberOf",subjectIsParent:false},{iri:"http://www.w3.org/ns/org#hasMember",subjectIsParent:true},
 {iri:"http://www.w3.org/ns/org#reportsTo",subjectIsParent:false},{iri:"http://www.w3.org/ns/org#unitOf",subjectIsParent:false},{iri:"http://www.w3.org/ns/org#hasUnit",subjectIsParent:true},
 {iri:"http://www.w3.org/ns/org#transitiveOrganizationalUnitOf",subjectIsParent:false,transitive:true},
 {iri:"http://www.geonames.org/ontology#parentFeature",subjectIsParent:false},
 {iri:"http://www.geonames.org/ontology#parentADM1",subjectIsParent:false},
 {iri:"http://www.geonames.org/ontology#parentADM2",subjectIsParent:false},
 {iri:"http://www.geonames.org/ontology#parentADM3",subjectIsParent:false},
 {iri:"http://www.geonames.org/ontology#parentADM4",subjectIsParent:false},
 {iri:"http://www.geonames.org/ontology#parentCountry",subjectIsParent:false},
 {iri:"http://dbpedia.org/ontology/wikiPageParent",subjectIsParent:false},{iri:"http://dbpedia.org/ontology/parent",subjectIsParent:false},
 {iri:"http://dbpedia.org/ontology/child",subjectIsParent:true},{iri:"http://dbpedia.org/ontology/subdivision",subjectIsParent:true},
 {iri:"http://dbpedia.org/ontology/country",subjectIsParent:false},{iri:"http://dbpedia.org/ontology/region",subjectIsParent:false},{iri:"http://dbpedia.org/ontology/state",subjectIsParent:false},{iri:"http://dbpedia.org/ontology/city",subjectIsParent:false},
 {iri:"http://dbpedia.org/ontology/parentCompany",subjectIsParent:false},{iri:"http://dbpedia.org/ontology/parentOrganisation",subjectIsParent:false},{iri:"http://dbpedia.org/ontology/subsidiary",subjectIsParent:true},{iri:"http://dbpedia.org/ontology/childOrganisation",subjectIsParent:true},
 {iri:"http://www.wikidata.org/prop/direct/P279",subjectIsParent:false},{iri:"http://www.wikidata.org/prop/direct/P361",subjectIsParent:false},
 {iri:"http://www.wikidata.org/prop/direct/P527",subjectIsParent:true},{iri:"http://www.wikidata.org/prop/direct/P131",subjectIsParent:false},
 {iri:"http://www.wikidata.org/prop/direct/P749",subjectIsParent:false},{iri:"http://www.wikidata.org/prop/direct/P355",subjectIsParent:true},
 {iri:"http://www.wikidata.org/prop/direct/P150",subjectIsParent:true},{iri:"http://www.wikidata.org/prop/direct/P463",subjectIsParent:false},
 {iri:"http://www.cidoc-crm.org/cidoc-crm/P89_falls_within",subjectIsParent:false},
 {iri:"http://www.cidoc-crm.org/cidoc-crm/P46_is_composed_of",subjectIsParent:true},
 {iri:"http://www.cidoc-crm.org/cidoc-crm/P45_consists_of",subjectIsParent:true},
 {iri:"http://purl.obolibrary.org/obo/BFO_0000050",subjectIsParent:false},
 {iri:"http://purl.obolibrary.org/obo/BFO_0000051",subjectIsParent:true},
 {iri:"http://www.w3.org/ns/ldp#contains",subjectIsParent:true},
 {iri:"http://purl.org/vocab/frbr/core#partOf",subjectIsParent:false},
 {iri:"http://purl.org/vocab/frbr/core#hasPart",subjectIsParent:true},
 {iri:"http://xmlns.com/foaf/0.1/member",subjectIsParent:true},
]);
const relationByIri=new Map<string,HierarchyRelationDefinition>(TREE_HIERARCHY_RELATIONS.map(item=>[item.iri,item] as const));
const metadataRelations=[SKOS+"inScheme",SKOS+"hasTopConcept",SKOS+"topConceptOf",RDF+"type"];
const labelPredicates=[SKOS+"prefLabel",RDFS+"label","https://schema.org/name","http://schema.org/name","http://xmlns.com/foaf/0.1/name","http://purl.org/dc/terms/title","http://purl.org/dc/elements/1.1/title","http://www.geonames.org/ontology#name"];
const labelPriority=new Map<string,number>(labelPredicates.map((iri,index)=>[iri,index] as const));
const freezeMap=<K,V>(map:Map<K,V>)=>map as ReadonlyMap<K,V>;
const iris=(list:readonly string[])=>list.map(iri);
const RDFS_LABEL=iri(RDFS+"label"),SUB_PROPERTY_OF=iri(RDFS+"subPropertyOf");
type TreeQueryPlan = Omit<SparqlQueryPlan,"where"> & {where:readonly SparqlGroupPattern[]};
function buildTreeQuery(builder:SparqlBuilder,plan:TreeQueryPlan):string {
 return buildTreeQuery(builder,{...plan,where:[serializeFctPatterns(plan.where as import("./fct-sparql-translator").SparqlPattern[])]});
}
const HIERARCHY_IRIS=iris(TREE_HIERARCHY_RELATIONS.map(item=>item.iri));
const hierarchyPathFor=(relations:readonly HierarchyRelationDefinition[])=>({kind:"any-path" as const,iris:iris([...relations.map(item=>item.iri),...metadataRelations.filter(item=>item!==RDF+"type")])});
const HIERARCHY_LABEL_WORDS="(broader|narrower|parent|child|part of|has part|subclass|subproperty|member of|has member|contains|contained in|suborganization|organizational unit|falls within|consists of|composed of)";
const subPropertyBranch=(predicate:string,root:string):SparqlGroupPattern[]=>[triple(variable(predicate),{kind:"one-or-more",iri:SUB_PROPERTY_OF},variable(root)),values(variable(root),HIERARCHY_IRIS)];
const hierarchyLabelBranch=(predicate:string,label:string):SparqlGroupPattern[]=>[triple(variable(predicate),RDFS_LABEL,variable(label)),filter(call("REGEX",call("LCASE",call("STR",variable(label))),literal(HIERARCHY_LABEL_WORDS)))];
const englishOrUntagged=(name:string)=>filter(binary("||",binary("=",call("LANG",variable(name)),literal("")),call("LANGMATCHES",call("LANG",variable(name)),literal("en"))));
/** Both directions of an edge, recording which way it was read. */
const eitherDirection=(node:string)=>union(
 [triple(variable(node),variable("relation"),variable("related")),bind(literal(true),variable("outgoing"))],
 [triple(variable("related"),variable("relation"),variable(node)),bind(literal(false),variable("outgoing"))]);

export type TreeNode=Readonly<{iri:string;label:string;schemes:readonly string[];explicitTop:boolean}>;
export type TreeHierarchy=Readonly<{concepts:ReadonlyMap<string,TreeNode>;schemeLabels:ReadonlyMap<string,string>;parents:ReadonlyMap<string,readonly string[]>;children:ReadonlyMap<string,readonly string[]>;roots:readonly string[];cycleEdges:readonly Readonly<{parent:string;child:string}>[]}>;
export type TreeNumericValue=Readonly<{sampleId:string;value:number}>;
export type TreeNumericCell=Readonly<{count:number;sum:number;min:number|null;max:number|null;values:readonly TreeNumericValue[]}>;
export type TreeNumericRollups=ReadonlyMap<string,ReadonlyMap<string,TreeNumericCell>>;
export type TreeAggregateCard=Readonly<{id:string;label:string;expression:string}>;
type HierarchyRow={subject:string;predicate:string;object:string;label?:string};
type Binding=Readonly<{value?:string;type?:string;datatype?:string;["xml:lang"]?:string}>;
type SparqlJson=Readonly<{results?:{bindings?:ReadonlyArray<Record<string,Binding>>};boolean?:boolean;error?:string;message?:string}>;
type Transport=(input:RequestInfo|URL,init:RequestInit)=>Promise<Response>;

export function buildHierarchy(input:ReadonlyArray<HierarchyRow>,additionalConcepts:readonly string[]=[],additionalRelations:readonly HierarchyRelationDefinition[]=[]):TreeHierarchy{
 const schemeNodes=new Set<string>(),schemeLabels=new Map<string,string>();
 for(const row of input){
  if(row.predicate===SKOS+"hasTopConcept"&&validIri(row.subject))schemeNodes.add(row.subject);
  if(row.predicate===SKOS+"topConceptOf"&&validIri(row.object))schemeNodes.add(row.object);
  if(row.predicate===RDF+"type"&&row.object===SKOS+"ConceptScheme"&&validIri(row.subject))schemeNodes.add(row.subject);
  if(row.predicate===SKOS+"inScheme"&&validIri(row.object))schemeNodes.add(row.object);
 }
 const labels=new Map<string,string>(),labelRanks=new Map<string,number>(),schemes=new Map<string,Set<string>>(),top=new Set<string>();
 const direct=new Map<string,Set<string>>(),transitive=new Map<string,Set<string>>(),concepts=new Set<string>();
 const relationDefinitions=new Map<string,HierarchyRelationDefinition>([...TREE_HIERARCHY_RELATIONS,...additionalRelations].map(item=>[item.iri,item] as const));
 const add=(map:Map<string,Set<string>>,parent:string,child:string)=>{const values=map.get(parent)??new Set<string>();values.add(child);map.set(parent,values);};
 for(const row of input){
  if(!validIri(row.subject))continue;
  if(row.label!==undefined&&labelPriority.has(row.predicate)){
   const rank=labelPriority.get(row.predicate)!;
   if(schemeNodes.has(row.subject)){if(!schemeLabels.has(row.subject)||rank===0)schemeLabels.set(row.subject,row.label);}
   else if(!labels.has(row.subject)||(rank<(labelRanks.get(row.subject)??Number.MAX_SAFE_INTEGER))){labels.set(row.subject,row.label);labelRanks.set(row.subject,rank);}
   continue;
  }
  if(row.predicate===RDF+"type"&&row.object===SKOS+"ConceptScheme")continue;
  if(!validIri(row.object))continue;
  if(row.predicate===SKOS+"inScheme"){concepts.add(row.subject);const set=schemes.get(row.subject)??new Set<string>();set.add(row.object);schemes.set(row.subject,set);continue;}
  if(row.predicate===SKOS+"hasTopConcept"){top.add(row.object);concepts.add(row.object);const set=schemes.get(row.object)??new Set<string>();set.add(row.subject);schemes.set(row.object,set);continue;}
  if(row.predicate===SKOS+"topConceptOf"){top.add(row.subject);concepts.add(row.subject);const set=schemes.get(row.subject)??new Set<string>();set.add(row.object);schemes.set(row.subject,set);continue;}
  const definition=relationDefinitions.get(row.predicate);if(!definition)continue;
  concepts.add(row.subject);concepts.add(row.object);
  const parent=definition.subjectIsParent?row.subject:row.object,child=definition.subjectIsParent?row.object:row.subject;
  add(definition.transitive?transitive:direct,parent,child);
 }
 for(const iri of additionalConcepts)if(validIri(iri)&&!schemeNodes.has(iri))concepts.add(iri);
 const parents=new Map<string,Set<string>>(),children=new Map<string,Set<string>>();
 for(const [parent,values] of direct)for(const child of values){add(children,parent,child);add(parents,child,parent);}
 const directReachable=(start:string,target:string)=>{const seen=new Set<string>(),stack=[start];while(stack.length){const current=stack.pop()!;if(current===target)return true;if(seen.has(current))continue;seen.add(current);for(const child of children.get(current)??[])stack.push(child);}return false;};
 for(const [parent,values] of transitive)for(const child of values){if(directReachable(parent,child)||directReachable(child,parent))continue;add(children,parent,child);add(parents,child,parent);}
 const schemesByConcept=new Map<string,readonly string[]>([...schemes].map(([iri,values])=>[iri,[...values].sort()] as const));
 const nodes=new Map<string,TreeNode>();
 for(const iri of concepts)nodes.set(iri,Object.freeze({iri,label:labels.get(iri)||iri,schemes:schemesByConcept.get(iri)??[],explicitTop:top.has(iri)}));
 const roots=[...concepts].filter(iri=>top.has(iri)||!(parents.get(iri)?.size)).sort();
 const reachable=new Set<string>(),mark=(iri:string)=>{if(reachable.has(iri))return;reachable.add(iri);for(const child of children.get(iri)??[])mark(child);};
 roots.forEach(mark);for(const iri of [...concepts].sort())if(!reachable.has(iri)){roots.push(iri);mark(iri);}roots.sort();
 const cycleEdges:{parent:string;child:string}[]=[],visitState=new Map<string,0|1|2>();
 const visit=(iri:string)=>{visitState.set(iri,1);for(const child of children.get(iri)??[]){const state=visitState.get(child)??0;if(state===1)cycleEdges.push({parent:iri,child});else if(state===0)visit(child);}visitState.set(iri,2);};
 for(const iri of concepts)if(!visitState.has(iri))visit(iri);
 return Object.freeze({concepts:freezeMap(nodes),schemeLabels:freezeMap(schemeLabels),parents:freezeMap(new Map<string,readonly string[]>([...parents].map(([k,v])=>[k,Object.freeze([...v].sort())] as const))),children:freezeMap(new Map<string,readonly string[]>([...children].map(([k,v])=>[k,Object.freeze([...v].sort())] as const))),roots:Object.freeze(roots),cycleEdges:Object.freeze(cycleEdges)});
}

export function rollupNumericValues(hierarchy:TreeHierarchy,own:ReadonlyMap<string,ReadonlyMap<string,readonly TreeNumericValue[]>>):TreeNumericRollups{
 const output=new Map<string,ReadonlyMap<string,TreeNumericCell>>();
 for(const iri of hierarchy.concepts.keys()){
  const descendants=new Set<string>(),stack=[iri];
  while(stack.length){const current=stack.pop()!;if(descendants.has(current))continue;descendants.add(current);for(const child of hierarchy.children.get(current)??[])stack.push(child);}
  const facets=new Set<string>();for(const node of descendants)for(const facet of own.get(node)?.keys()??[])facets.add(facet);
  const cells=new Map<string,TreeNumericCell>();
  for(const facet of facets){
   const samples=new Map<string,TreeNumericValue>();
   for(const node of descendants)for(const sample of own.get(node)?.get(facet)??[]){if(!sample.sampleId||!Number.isFinite(sample.value))continue;const prior=samples.get(sample.sampleId);if(prior&&prior.value!==sample.value)throw new Error("Conflicting numeric values for sample "+sample.sampleId+" in facet "+facet+".");if(!prior)samples.set(sample.sampleId,Object.freeze({sampleId:sample.sampleId,value:sample.value}));}
   const values=[...samples.values()],numbers=values.map(v=>v.value),sum=numbers.reduce((a,b)=>a+b,0);
   cells.set(facet,Object.freeze({count:values.length,sum,min:numbers.length?Math.min(...numbers):null,max:numbers.length?Math.max(...numbers):null,values:Object.freeze(values)}));
  }
  output.set(iri,freezeMap(cells));
 }
 return freezeMap(output);
}
export function validateAggregateExpression(expression:string):string{
 const value=expression.trim();
 if(!value||value.length>512||/[{}<>]/.test(value)||/\b(SELECT|WHERE|SERVICE|GRAPH|FROM|PREFIX|BASE|INSERT|DELETE|LOAD|CLEAR|DROP|BIND|VALUES|OPTIONAL|UNION)\b/i.test(value))throw new Error("Enter one aggregate expression, such as COUNT(DISTINCT ?focus) or AVG(?value).");
 const allowed=/^(?:(?:COUNT|SUM|AVG|MIN|MAX|SAMPLE|GROUP_CONCAT)\s*\(\s*(?:DISTINCT\s+)?(?:\?[A-Za-z_][A-Za-z0-9_]*|\*|\?[A-Za-z_][A-Za-z0-9_]*\s*;\s*SEPARATOR\s*=\s*["'][^"']{0,40}["'])\s*\))(?:\s*[+*/-]\s*(?:\d+(?:\.\d+)?|(?:COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(?:DISTINCT\s+)?\?[A-Za-z_][A-Za-z0-9_]*\s*\)))*$/i;
 if(!allowed.test(value))throw new Error("Only a single COUNT, SUM, AVG, MIN, MAX, SAMPLE, or GROUP_CONCAT aggregate expression is supported.");
 return value;
}

export type TreePerspectiveData=Readonly<{hierarchy:TreeHierarchy;numericFacets:readonly string[];numericOwn:ReadonlyMap<string,ReadonlyMap<string,readonly TreeNumericValue[]>>;numericRollups:TreeNumericRollups;aggregates:ReadonlyMap<string,string|null>;incomplete:boolean;incompleteMessage:string}>;
export type TreeAggregateColumn=Readonly<{id:string;column:string}>;
export type TreePerspectiveQueries=Readonly<{addr:string;hierarchyQuery:string;numericQuery:string;aggregateQuery:string|null;aggregateColumns:readonly TreeAggregateColumn[];aggregateErrors:Map<string,string>}>;
function queryScope(queryXml:string){
 const addr=new DOMParser().parseFromString(queryXml,"application/xml").documentElement.getAttribute("addr")??"";
 const address=parseFctExecutionAddress(addr);
 if(!address)throw new Error("The active FCT query has no valid graph-server execution address.");
 const profile=getCachedGraphServerCompilerProfile(address.endpoint)??undefined;
 const compiled=compileFctScopeToSparql(queryXml,profile);
 if(!/^\?[A-Za-z][A-Za-z0-9_]*$/.test(compiled.target))throw new Error("The active FCT view must focus resources.");
 const {prefix,where}=splitCompiledSelect(compiled.query);
 const prologue=prefix.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const scope:SparqlGroupPattern={kind:"raw-pattern",value:"{ SELECT DISTINCT ("+`?${compiled.target.slice(1)}`+" AS ?focus) WHERE { "+where+" } }"};
 return {prologue,scope,addr,builder:createSparqlBuilder(profile)};
}
export type TreeHierarchyDiscoveryQuery=Readonly<{addr:string;query:string}>;
export function buildTreeHierarchyDiscoveryQuery(queryXml:string):TreeHierarchyDiscoveryQuery{
 const {prologue,addr,builder}=queryScope(queryXml);
 const pattern=union(subPropertyBranch("hierarchyPredicate","hierarchyRoot"),hierarchyLabelBranch("hierarchyPredicate","hierarchyLabel"));
 const query=buildTreeQuery(builder,{kind:"select",distinct:true,projections:["?hierarchyPredicate","?hierarchyRoot","?hierarchyLabel"],prologue,where:[pattern],limit:2000});
 return {addr,query};
}
function inferSubjectIsParent(iri:string,label:string):boolean{
 const token=(iri+" "+label).toLowerCase();
 return /(narrower|has.?part|(^|[\/:#_-])child|contains|has.?member|has.?sub.?organization|subdivision|subsidiary|consists.?of|composed.?of|has.?unit|(^|[\/:#_-])member$)/i.test(token);
}
function discoveredRelationDefinitions(bindings:ReadonlyArray<Record<string,Binding>>):HierarchyRelationDefinition[]{
 const output=new Map<string,HierarchyRelationDefinition>();
 for(const row of bindings){
  const iri=row.hierarchyPredicate?.value??"",root=row.hierarchyRoot?.value??"",label=row.hierarchyLabel?.value??"";
  if(!validIri(iri)||relationByIri.has(iri))continue;
  const rootDefinition=relationByIri.get(root);
  if(output.has(iri)&&!rootDefinition)continue;
  output.set(iri,Object.freeze({iri,subjectIsParent:rootDefinition?.subjectIsParent??inferSubjectIsParent(iri,label),...(rootDefinition?.transitive?{transitive:true}:{})}));
 }
 return [...output.values()];
}

export function buildTreePerspectiveQueries(queryXml:string,aggregateCards:readonly TreeAggregateCard[]=[],additionalRelations:readonly HierarchyRelationDefinition[]=[]):TreePerspectiveQueries{
 const {prologue,scope,addr,builder}=queryScope(queryXml);
 const relations=[...TREE_HIERARCHY_RELATIONS,...additionalRelations];
 const relationIris=iris([...relations.map(item=>item.iri),...metadataRelations]),path=hierarchyPathFor(relations);
 const reachable=triple(variable("focus"),path,variable("concept"));
 const hierarchyQuery=buildTreeQuery(builder,{kind:"select",distinct:true,projections:["?concept","?relation","?related","?outgoing","?labelPredicate","?label"],prologue,where:[scope,reachable,
  optional(eitherDirection("concept"),filter(isIn(variable("relation"),relationIris))),
  optional(triple(variable("concept"),variable("labelPredicate"),variable("label")),values(variable("labelPredicate"),iris(labelPredicates)),englishOrUntagged("label"))]});
 const numericQuery=buildTreeQuery(builder,{kind:"select",distinct:true,projections:["?concept","?numericPredicate","?numericValue"],prologue,where:[scope,reachable,
  triple(variable("concept"),variable("numericPredicate"),variable("numericValue")),filter(call("isNumeric",variable("numericValue")))]});
 let aggregateQuery:string|null=null;const aggregateColumns:TreeAggregateColumn[]=[],aggregateErrors=new Map<string,string>();
 if(aggregateCards.length>4)throw new Error("At most four custom aggregate cards are supported.");
 const projections=aggregateCards.flatMap(card=>{try{const column="aggregate"+(aggregateColumns.length+1);aggregateColumns.push({id:card.id,column});return ["("+validateAggregateExpression(card.expression)+" AS ?"+column+")"];}catch(error){aggregateErrors.set(card.id,error instanceof Error?error.message:String(error));return [];}});
 if(projections.length)aggregateQuery=buildTreeQuery(builder,{kind:"select",projections,prologue,where:[scope]});
 return {addr,hierarchyQuery,numericQuery,aggregateQuery,aggregateColumns:Object.freeze(aggregateColumns),aggregateErrors};
}
export type TreeFeatureAskQueries=Readonly<{addr:string;hierarchyAsk:string;hierarchyKnownAsk:string;webDavAsk:string}>;
export function buildTreeFeatureAskQueries(queryXml:string):TreeFeatureAskQueries{
 const {prologue,scope,addr,builder}=queryScope(queryXml);
 const connected=(predicate:string,subjectEnd:string,objectEnd:string)=>union(
  [triple(variable("focus"),variable(predicate),variable(objectEnd))],
  [triple(variable(subjectEnd),variable(predicate),variable("focus"))]);
 const ask=(...patterns:SparqlGroupPattern[])=>buildTreeQuery(builder,{kind:"ask",prologue,where:[scope,...patterns]});
 const hierarchyEdge=connected("hierarchyPredicate","hierarchyRelated","hierarchyRelated");
 const hierarchyAsk=ask(hierarchyEdge,union(
  [values(variable("hierarchyPredicate"),HIERARCHY_IRIS)],
  subPropertyBranch("hierarchyPredicate","hierarchyRoot"),
  hierarchyLabelBranch("hierarchyPredicate","hierarchyLabel")));
 const hierarchyKnownAsk=ask(hierarchyEdge,filter(isIn(variable("hierarchyPredicate"),HIERARCHY_IRIS)));
 const lowered=(name:string):SparqlExpr=>call("LCASE",call("STR",variable(name)));
 const webDavAsk=ask(connected("davPredicate","davSubject","davObject"),filter(binary("||",
  call("REGEX",lowered("davPredicate"),literal("(^dav:|webdav|/ns/dav#|/ns/ldp#|davcollection|davresource)")),
  binary("&&",call("isIRI",variable("davObject")),call("REGEX",lowered("davObject"),literal("(^dav:|webdav|/ns/dav#|/ns/ldp#)"))))));
 return {addr,hierarchyAsk,hierarchyKnownAsk,webDavAsk};
}
async function askTreeQuery(addr:string,query:string,signal:AbortSignal,transport:Transport,label:string):Promise<boolean>{
 const response=await transport("/proxy/api/sparql",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/sparql-results+json","x-maestro-debug-source":"urn:maestro:component:Tree","x-maestro-debug-component":label},body:JSON.stringify({addr,query}),signal});
 if(!response.ok)throw new Error("Tree "+label+" ASK failed (HTTP "+response.status+").");
 const data=await response.json() as SparqlJson;if(data.error)throw new Error(data.error);
 if(typeof data.boolean!=="boolean")throw new Error("Tree "+label+" ASK returned no boolean result.");
 return data.boolean;
}
export async function readHierarchyAvailability(queryXml:string,signal:AbortSignal,transport:Transport):Promise<boolean>{const q=buildTreeFeatureAskQueries(queryXml);try{return await askTreeQuery(q.addr,q.hierarchyAsk,signal,transport,"hierarchy availability");}catch(error){signal.throwIfAborted();return askTreeQuery(q.addr,q.hierarchyKnownAsk,signal,transport,"known hierarchy availability");}}
export async function readWebDavAvailability(queryXml:string,signal:AbortSignal,transport:Transport):Promise<boolean>{const q=buildTreeFeatureAskQueries(queryXml);return askTreeQuery(q.addr,q.webDavAsk,signal,transport,"WebDAV availability");}
export async function readTreeFeatureAvailability(queryXml:string,signal:AbortSignal,transport:Transport):Promise<{hierarchy:boolean;webDav:boolean}>{const [hierarchy,webDav]=await Promise.all([readHierarchyAvailability(queryXml,signal,transport),readWebDavAvailability(queryXml,signal,transport)]);return {hierarchy,webDav};}
async function selectTreeQuery(addr:string,query:string,signal:AbortSignal,transport:Transport,label:string):Promise<{bindings:ReadonlyArray<Record<string,Binding>>;incomplete:boolean;message:string}>{
 const response=await transport("/proxy/api/sparql",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/sparql-results+json","x-maestro-debug-source":"urn:maestro:component:Tree","x-maestro-debug-component":label},body:JSON.stringify({addr,query}),signal});
 if(!response.ok)throw new Error("Tree "+label+" query failed (HTTP "+response.status+").");
 const data=await response.json() as SparqlJson & {incomplete?:boolean};
 if(data.error||!Array.isArray(data.results?.bindings))throw new Error(data.error||data.message||"Tree "+label+" query returned no bindings.");
 if(data.results.bindings.length>50000)throw new Error("Tree "+label+" query exceeded the 50,000-row safety limit.");
 const incomplete=response.status===206||data.incomplete===true||response.headers.get("X-Maestro-Incomplete")==="true";
 const message=response.headers.get("X-Maestro-Upstream-SQL-Message")||data.message||(incomplete?"Virtuoso Anytime returned an incomplete result.":"");
 return {bindings:data.results.bindings,incomplete,message};
}
export async function readTreePerspectiveData(queryXml:string,aggregateCards:readonly TreeAggregateCard[],signal:AbortSignal,transport:Transport):Promise<TreePerspectiveData>{
 let discoveryBindings:ReadonlyArray<Record<string,Binding>>=[],discoveryIncomplete=false,discoveryMessage="";
 try{
  const discovery=buildTreeHierarchyDiscoveryQuery(queryXml);
  const discoveryResult=await selectTreeQuery(discovery.addr,discovery.query,signal,transport,"hierarchy property discovery");
  discoveryBindings=discoveryResult.bindings;discoveryIncomplete=discoveryResult.incomplete;discoveryMessage=discoveryResult.message;
 }catch(error){
  signal.throwIfAborted();discoveryIncomplete=true;
  discoveryMessage="Hierarchy property discovery unavailable; using the built-in LOD relation catalog. "+(error instanceof Error?error.message:String(error));
 }
 const additionalRelations=discoveredRelationDefinitions(discoveryBindings);
 const relationDefinitions=[...TREE_HIERARCHY_RELATIONS,...additionalRelations];
 const relationIris=iris(relationDefinitions.map(item=>item.iri));
 const {prologue,scope,addr,builder}=queryScope(queryXml);
 const focusQuery=buildTreeQuery(builder,{kind:"select",distinct:true,projections:["?focus"],prologue,where:[scope]});
 const focusResult=await selectTreeQuery(addr,focusQuery,signal,transport,"focus resources");
 const focusNodes=new Set<string>();
 for(const row of focusResult.bindings){const iri=row.focus?.value??"";if(validIri(iri))focusNodes.add(iri);}
 const conceptNodes=new Set<string>(focusNodes);
 const edgeRows:HierarchyRow[]=[];
 const MAX_DEPTH=10,MAX_NODES=10000,BATCH_SIZE=200;
 let frontier=[...focusNodes],depth=0,incomplete=discoveryIncomplete||focusResult.incomplete;
 const incompleteMessages=[discoveryMessage,focusResult.message].filter(Boolean);
 while(frontier.length&&depth<MAX_DEPTH&&conceptNodes.size<MAX_NODES){
  const nextFrontier=new Set<string>();
  for(let offset=0;offset<frontier.length;offset+=BATCH_SIZE){
   signal.throwIfAborted();
   const batch=frontier.slice(offset,offset+BATCH_SIZE);
   const edgeQuery=buildTreeQuery(builder,{kind:"select",distinct:true,projections:["?focus","?relation","?related","?outgoing"],prologue,where:[values(variable("focus"),iris(batch)),eitherDirection("focus"),filter(isIn(variable("relation"),relationIris))],limit:50000});
   const edgeResult=await selectTreeQuery(addr,edgeQuery,signal,transport,"hierarchy edges");
   if(edgeResult.incomplete){incomplete=true;if(edgeResult.message)incompleteMessages.push(edgeResult.message);}
   for(const row of edgeResult.bindings){
    const focus=row.focus?.value??"",related=row.related?.value??"",predicate=row.relation?.value??"";
    if(!validIri(focus)||!validIri(related)||!relationDefinitions.some(item=>item.iri===predicate))continue;
    const outgoing=row.outgoing?.value!=="false";
    edgeRows.push({subject:outgoing?focus:related,predicate,object:outgoing?related:focus});
    conceptNodes.add(focus);
    if(!conceptNodes.has(related)){conceptNodes.add(related);nextFrontier.add(related);}
   }
   if(conceptNodes.size>=MAX_NODES)break;
  }
  frontier=[...nextFrontier];depth++;
 }
 if(frontier.length){incomplete=true;incompleteMessages.push(conceptNodes.size>=MAX_NODES
  ?"Hierarchy traversal stopped at the 10,000-resource safety limit."
  :"Hierarchy traversal stopped at the 10-level depth limit.");}
 const conceptList=[...conceptNodes];
 const hierarchyInput:HierarchyRow[]=[...edgeRows];
 for(let offset=0;offset<conceptList.length;offset+=BATCH_SIZE){
  signal.throwIfAborted();
  const batch=conceptList.slice(offset,offset+BATCH_SIZE);
  const labelQuery=buildTreeQuery(builder,{kind:"select",distinct:true,projections:["?concept","?labelPredicate","?label"],prologue,where:[values(variable("concept"),iris(batch)),triple(variable("concept"),variable("labelPredicate"),variable("label")),values(variable("labelPredicate"),iris(labelPredicates)),englishOrUntagged("label")]});
  const labels=await selectTreeQuery(addr,labelQuery,signal,transport,"hierarchy labels");
  if(labels.incomplete){incomplete=true;if(labels.message)incompleteMessages.push(labels.message);}
  for(const row of labels.bindings){
   if(row.concept?.value&&row.labelPredicate?.value&&row.label?.value!==undefined)
    hierarchyInput.push({subject:row.concept.value,predicate:row.labelPredicate.value,object:"",label:row.label.value});
  }
 }
 const hierarchy=buildHierarchy(hierarchyInput,conceptList,additionalRelations);
 const mutable=new Map<string,Map<string,TreeNumericValue[]>>(),numericFacets=new Set<string>();
 for(let offset=0;offset<conceptList.length;offset+=BATCH_SIZE){
  signal.throwIfAborted();
  const batch=conceptList.slice(offset,offset+BATCH_SIZE);
  const numericQuery=buildTreeQuery(builder,{kind:"select",distinct:true,projections:["?concept","?numericPredicate","?numericValue"],prologue,where:[values(variable("concept"),iris(batch)),triple(variable("concept"),variable("numericPredicate"),variable("numericValue")),filter(call("isNumeric",variable("numericValue")))]});
const numericResult=await selectTreeQuery(addr,numericQuery,signal,transport,"numeric facets");
  if(numericResult.incomplete){incomplete=true;if(numericResult.message)incompleteMessages.push(numericResult.message);}
  for(const row of numericResult.bindings){
   const concept=row.concept?.value??"",predicate=row.numericPredicate?.value??"",lexical=row.numericValue?.value??"",value=Number(lexical);
   if(!hierarchy.concepts.has(concept)||!validIri(predicate)||!lexical||!Number.isFinite(value))continue;
   numericFacets.add(predicate);
   const facets=mutable.get(concept)??new Map<string,TreeNumericValue[]>(),values=facets.get(predicate)??[];
   values.push(Object.freeze({sampleId:concept+"\\u0000"+predicate+"\\u0000"+lexical+"\\u0000"+(row.numericValue?.datatype??"")+"\\u0000"+(row.numericValue?.["xml:lang"]??""),value}));
   facets.set(predicate,values);mutable.set(concept,facets);
  }
 }
 const numericOwn=new Map<string,ReadonlyMap<string,readonly TreeNumericValue[]>>();
 for(const [concept,facets] of mutable)numericOwn.set(concept,new Map<string,readonly TreeNumericValue[]>([...facets].map(([predicate,values])=>[predicate,Object.freeze(values)] as const)));
 const aggregateQueries=buildTreePerspectiveQueries(queryXml,aggregateCards,additionalRelations);
 const aggregates=new Map<string,string|null>();
 let aggregateRows:ReadonlyArray<Record<string,Binding>>=[];
 if(aggregateQueries.aggregateQuery){
  try{
   const aggregate=await selectTreeQuery(addr,aggregateQueries.aggregateQuery,signal,transport,"aggregate");
   if(aggregate.incomplete){incomplete=true;incompleteMessages.push(aggregate.message||"Aggregate query returned incomplete results.");for(const card of aggregateQueries.aggregateColumns)aggregateQueries.aggregateErrors.set(card.id,"Incomplete aggregate results; retry to obtain an exact value.");}
   else aggregateRows=aggregate.bindings;
  }catch(error){signal.throwIfAborted();for(const card of aggregateQueries.aggregateColumns)aggregateQueries.aggregateErrors.set(card.id,error instanceof Error?error.message:String(error));}
 }
 const first=aggregateRows[0];
 for(const card of aggregateCards){
  const error=aggregateQueries.aggregateErrors.get(card.id),column=aggregateQueries.aggregateColumns.find(item=>item.id===card.id)?.column;
  aggregates.set(card.id,error?"Error: "+error:column?first?.[column]?.value??null:null);
 }
 return Object.freeze({hierarchy,numericFacets:Object.freeze([...numericFacets].sort()),numericOwn,numericRollups:rollupNumericValues(hierarchy,numericOwn),aggregates,incomplete,incompleteMessage:[...new Set(incompleteMessages)].join(" ")});
}
export type WebDavResource=Readonly<{href:string;displayName:string;collection:boolean;contentLength?:number;lastModified?:string;contentType?:string}>;
export async function readWebDavChildren(collectionUri:string,signal:AbortSignal):Promise<WebDavResource[]>{
 let collection:URL;try{collection=new URL(collectionUri);}catch{throw new Error("Enter a valid WebDAV collection URI.");}
 if(!["http:","https:"].includes(collection.protocol))throw new Error("WebDAV requires an HTTP or HTTPS collection URI.");
 const body='<?xml version="1.0" encoding="utf-8"?>'+'<d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getcontenttype/></d:prop></d:propfind>';
 const response=await fetch(collection.toString(),{method:"PROPFIND",headers:{"Depth":"1","Content-Type":"application/xml; charset=utf-8","Accept":"application/xml, text/xml"},body,credentials:"include",signal});
 if(!response.ok)throw new Error("WebDAV PROPFIND failed (HTTP "+response.status+"). The server must allow authenticated browser WebDAV requests.");
 const source=await response.text(),document=new DOMParser().parseFromString(source,"application/xml");if(document.querySelector("parsererror"))throw new Error("WebDAV returned malformed multistatus XML.");
 const responses=Array.from(document.getElementsByTagNameNS("DAV:","response")),canonical=(url:URL)=>url.origin+url.pathname.replace(/\/+$/,""),parentKey=canonical(collection),entries:WebDavResource[]=[];
 for(const item of responses){
  const href=item.getElementsByTagNameNS("DAV:","href")[0]?.textContent?.trim();if(!href)continue;
  let resource:URL;try{resource=new URL(href,collection);}catch{continue;}if(resource.origin!==collection.origin||canonical(resource)===parentKey)continue;
  const prop=item.getElementsByTagNameNS("DAV:","prop")[0];if(!prop)continue;
  const text=(name:string)=>prop.getElementsByTagNameNS("DAV:",name)[0]?.textContent?.trim()??"",collectionNode=prop.getElementsByTagNameNS("DAV:","resourcetype")[0]?.getElementsByTagNameNS("DAV:","collection").length??0;
  const lengthText=text("getcontentlength"),length=lengthText?Number(lengthText):NaN;let displayName=text("displayname");
  if(!displayName){const parts=resource.pathname.split("/").filter(Boolean);try{displayName=decodeURIComponent(parts.at(-1)??resource.pathname);}catch{displayName=parts.at(-1)??resource.pathname;}}
  entries.push(Object.freeze({href:resource.toString(),displayName,collection:collectionNode>0,...(Number.isFinite(length)&&length>=0?{contentLength:length}:{}),...(text("getlastmodified")?{lastModified:text("getlastmodified")}:{}) ,...(text("getcontenttype")?{contentType:text("getcontenttype")}:{})}));
 }
 return entries.sort((a,b)=>Number(b.collection)-Number(a.collection)||a.displayName.localeCompare(b.displayName,undefined,{sensitivity:"base"}));
}
