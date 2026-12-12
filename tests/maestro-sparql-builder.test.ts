import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GRAPH, graphRegistry, resolveGraph } from "../src/constants";
import { createBrowseSortToggleDefinitions, createSparqlBuilder } from "../src/lib/sparql-builder";
import { parseSparqlBuilderBoolean, setActiveSparqlBuilderCatalogue, type SparqlBuilderCatalogue } from "../src/lib/sparql-builder-catalogue-store";

const root=process.cwd();
const catalogue:SparqlBuilderCatalogue={
 version:"1",digest:"test",
 defaultDialect:"https://w3id.org/maestro/sparql-builder#Sparql11",
 dialects:[
  {id:"https://w3id.org/maestro/sparql-builder#Sparql11",brand:"unknown",versionMajor:[],templates:[
   "TextMatchPortable","TextExcerptPortable","IriRankLexical","NoVendorTripleOptions","NoVendorDirectives"].map(x=>"https://w3id.org/maestro/sparql-builder#"+x),sortToggles:[]},
  {id:"https://w3id.org/maestro/sparql-builder#Virtuoso",brand:"virtuoso",versionMajor:[7,8,9],templates:[
   "TextMatchBif","TextExcerptBif","IriRankLong","VirtuosoTripleOptions","VirtuosoDirectives"].map(x=>"https://w3id.org/maestro/sparql-builder#"+x),sortToggles:[\n    {id:"iri-rank-asc",type:"iri-rank",label:"Sort resources by Virtuoso IRI rank, ascending",icon:"arrow-down-0-1",direction:"ASC",sparql:"<LONG::IRI_RANK>(?{nodeId})",requiresCapability:["IriRank"]},\n    {id:"iri-rank-desc",type:"iri-rank",label:"Sort resources by Virtuoso IRI rank, descending",icon:"arrow-down-1-0",direction:"DESC",sparql:"<LONG::IRI_RANK>(?{nodeId})",requiresCapability:["IriRank"]},\n   ]},
  {id:"https://w3id.org/maestro/sparql-builder#GraphDB",brand:"graphdb",versionMajor:[8,9,10,11],templates:[
   "TextMatchPortable","TextExcerptPortable","IriRankLexical","NoVendorTripleOptions","NoVendorDirectives"].map(x=>"https://w3id.org/maestro/sparql-builder#"+x),sortToggles:[]},
 ],
 templates:[
  ["TextMatchPortable","buildTextMatch","PortableSubstringMatch",[],undefined,true],
  ["TextMatchBif","buildTextMatch","VirtuosoBifContains",["BifContains"],"TextMatchPortable",false],
  ["TextExcerptPortable","buildTextExcerpt","PlainStringExcerpt",[],undefined,true],
  ["TextExcerptBif","buildTextExcerpt","VirtuosoSearchExcerpt",["BifVector","BifSearchExcerpt"],"TextExcerptPortable",false],
  ["IriRankLexical","buildResourceRank","StringIriRank",[],undefined,true],
  ["IriRankLong","buildResourceRank","VirtuosoLongIriRank",["IriRank"],"IriRankLexical",false],
  ["NoVendorTripleOptions","buildTripleOptions","NoVendorTripleOptions",[],undefined,true],
  ["VirtuosoTripleOptions","buildTripleOptions","VirtuosoInputOptions",[],"NoVendorTripleOptions",false],
  ["NoVendorDirectives","buildPrologue","NoVendorDirectives",[],undefined,true],
  ["VirtuosoDirectives","buildPrologue","VirtuosoDefinePragmas",[],"NoVendorDirectives",false],
 ].map(([id,method,operation,requiresCapability,fallback,isDefault])=>({
  id:"https://w3id.org/maestro/sparql-builder#"+id,
  method:method as SparqlBuilderCatalogue["templates"][number]["method"],
  operation:operation as string,requiresCapability:requiresCapability as string[],
  ...(fallback?{fallback:"https://w3id.org/maestro/sparql-builder#"+fallback}:{}),isDefault:isDefault as boolean,
 })),
};
const profile=(product:string,version:string|null,caps:Partial<{
 iriRank:boolean;bifContains:boolean;bifVector:boolean;bifSearchExcerpt:boolean;
 inferenceRuleSets:string[];sameAsValues:string[];ifpValues:string[];spongerModes:string[];spongerOnModes:string[];customInferenceRuleSets:boolean;
}>={})=>({endpoint:"https://example.test/sparql",software:{product,version},capabilities:{
 iriRank:false,bifContains:false,bifVector:false,bifSearchExcerpt:false,inferenceRuleSets:[],sameAsValues:[],ifpValues:[],spongerModes:[],spongerOnModes:[],customInferenceRuleSets:false,...caps,
}});

test("graph registry is the complete shared graph-key source",()=>{
 const registry=JSON.parse(readFileSync(resolve(root,"graph/graph-registry.json"),"utf8")) as Record<string,string>;
 assert.deepEqual([...graphRegistry().keys()].sort(),Object.values(GRAPH).slice().sort());
 for(const key of Object.values(GRAPH))assert.ok(registry[key]);
 const base="https://user.example/query";
 assert.equal(resolveGraph(GRAPH.BUILDER,base),base+"/builder");
 assert.equal(resolveGraph(GRAPH.VOID,base),base+"/void");
 assert.equal(resolveGraph(GRAPH.OBSERVATIONS,base),base+"/observations");
 assert.equal(resolveGraph(GRAPH.SERVER_STATUS,base),base+"/graph/server-status");
 const manifest=JSON.parse(readFileSync(resolve(root,"graph/manifest.json"),"utf8")) as Record<string,string>;
 assert.equal(manifest["sparql/builders.ttl"],"builder");
 assert.match(readFileSync(resolve(root,"src/constants.ts"),"utf8"),/export const GRAPH =/);
});

test("builder selects vendor operations only for matching version and positive capabilities",()=>{
 setActiveSparqlBuilderCatalogue(catalogue);
 try{
  const virtuosoProfile=profile("Virtuoso","7.2.11",{bifContains:true,bifVector:true,bifSearchExcerpt:true,iriRank:true,inferenceRuleSets:["RDFS"],sameAsValues:["SAME_AS_S_O"],ifpValues:["IFP"],spongerModes:["soft"],spongerOnModes:["describe"]}));
  assert.equal(virtuoso.buildTextMatch("Oxford University").kind,"virtuoso-bif-contains");
  assert.equal(virtuoso.buildTextExcerpt("?value").kind,"virtuoso-search-excerpt");
  assert.equal(virtuoso.buildResourceRank("?resource").kind,"virtuoso-long-iri-rank");\n  const sortActions=createBrowseSortToggleDefinitions(virtuosoProfile,"a",(sparql,direction)=>{assert.equal(sparql,"<LONG::IRI_RANK>(?a)");assert.ok(direction==="ASC"||direction==="DESC");});\n  assert.deepEqual(sortActions.map(action=>action.direction),["ASC","DESC"]);\n  assert.deepEqual(sortActions.map(action=>action.icon),["arrow-down-0-1","arrow-down-1-0"]);\n  const graphDbSorts=createBrowseSortToggleDefinitions(profile("Ontotext GraphDB","11.5.2",{iriRank:true}),"a",()=>{});\n  assert.equal(graphDbSorts.length,0);
  assert.equal(virtuoso.allowsExtensionFunction("bif:log"),true);
  assert.equal(virtuoso.buildSortExpression("<LONG::IRI_RANK>(?resource)"),"<LONG::IRI_RANK>(?resource)");
  assert.deepEqual(virtuoso.buildTripleOptions({inference:"RDFS",same_as:"yes"}),[
   {name:"input:inference",value:"RDFS"},{name:"input:same-as",value:"SAME_AS_S_O"},
  ]);
  assert.deepEqual(virtuoso.buildPrologue({inference:"RDFS","same-as":"yes",ifp:"yes",sponger:"soft","sponger-on":"describe"},true),[
   {name:"input:inference",value:"RDFS"},{name:"input:same-as",value:"SAME_AS_S_O"},
   {name:"input:ifp",value:"IFP"},{name:"get:soft",value:"soft"},
  ]);
  const missing=createSparqlBuilder(profile("Virtuoso","7.2.11"));
  assert.equal(missing.buildTextMatch("Oxford").kind,"portable-substring");
  assert.equal(missing.buildTextExcerpt("?value").kind,"plain-string");
  assert.equal(missing.buildResourceRank("?resource").kind,"lexical-string");
  assert.equal(missing.buildSortExpression("<LONG::IRI_RANK>(?resource)"),"STR(?resource)");
  assert.deepEqual(missing.buildTripleOptions({inference:"RDFS",same_as:"yes"}),[]);
  assert.deepEqual(missing.buildPrologue({inference:"RDFS",sponger:"soft"},true),[]);
  const graphdb=createSparqlBuilder(profile("Ontotext GraphDB","11.5.2",{bifContains:true,iriRank:true}));
  assert.equal(graphdb.buildTextMatch("Oxford").kind,"portable-substring");
  assert.equal(graphdb.buildResourceRank("?resource").kind,"lexical-string");
  assert.equal(graphdb.allowsExtensionFunction("bif:log"),false);
  const unknown=createSparqlBuilder(profile("Unknown Server",null,{bifContains:true,iriRank:true}));
  assert.equal(unknown.buildTextMatch("Oxford").kind,"portable-substring");
  assert.equal(unknown.buildResourceRank("?resource").kind,"lexical-string");
  assert.equal(unknown.allowsExtensionFunction("bif:log"),false);
 }finally{setActiveSparqlBuilderCatalogue(null);}
});


test("RDF xsd:boolean default flags accept all legal lexical forms",()=>{
 assert.equal(parseSparqlBuilderBoolean("true"),true);
 assert.equal(parseSparqlBuilderBoolean("1"),true);
 assert.equal(parseSparqlBuilderBoolean("false"),false);
 assert.equal(parseSparqlBuilderBoolean("0"),false);
 assert.equal(parseSparqlBuilderBoolean("yes"),null);
});
