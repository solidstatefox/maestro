import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GRAPH, graphRegistry, resolveGraph } from "../src/constants";
import { createBrowseSortToggleDefinitions, createSparqlBuilder } from "../src/lib/sparql-builder";
import { parseSparqlBuilderBoolean, setActiveSparqlBuilderCatalogue, type SparqlBuilderCatalogue } from "../src/lib/sparql-builder-catalogue-store";

const root=process.cwd();
const ns="https://w3id.org/maestro/sparql-builder#";
const ids=(values:string[])=>values.map(value=>ns+value);
const catalogue:SparqlBuilderCatalogue={
 version:"2",digest:"test",defaultProfile:ns+"Sparql11",
 profiles:[
  {id:ns+"Sparql11",brand:"unknown",versionMajor:[],templates:ids(["TextMatchPortable","TextExcerptPortable","IriRankLexical","NoVendorTripleOptions","NoVendorDirectives"]),sortToggles:[]},
  {id:ns+"Virtuoso",brand:"virtuoso",versionMajor:[7,8,9],templates:ids(["TextMatchPortable","TextMatchBif","TextExcerptPortable","TextExcerptBif","IriRankLexical","IriRankLong","NoVendorTripleOptions","VirtuosoTripleOptions","NoVendorDirectives","VirtuosoDirectives"]),sortToggles:[]},
  {id:ns+"GraphDB",brand:"graphdb",versionMajor:[8,9,10,11],templates:ids(["TextMatchPortable","TextExcerptPortable","IriRankLexical","NoVendorTripleOptions","NoVendorDirectives"]),sortToggles:[]},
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
  id:ns+id,method:method as SparqlBuilderCatalogue["templates"][number]["method"],
  operation:operation as string,requiresCapability:requiresCapability as string[],
  ...(fallback?{fallback:ns+fallback}:{}),isDefault:isDefault as boolean,
 })),
 sortToggles:[],
 sortProviders:[{id:"urn:maestro:provider:virtuoso-iri-rank",profile:ns+"Virtuoso",sortButtons:[
  {id:"iri-rank-asc",provider:"urn:maestro:provider:virtuoso-iri-rank",type:"iri-rank",label:"IRI rank ascending",icon:"arrow-down-0-1",direction:"ASC",sparql:"<LONG::IRI_RANK>(?{nodeId})",requiresCapability:["IriRank"]},
  {id:"iri-rank-desc",provider:"urn:maestro:provider:virtuoso-iri-rank",type:"iri-rank",label:"IRI rank descending",icon:"arrow-down-1-0",direction:"DESC",sparql:"<LONG::IRI_RANK>(?{nodeId})",requiresCapability:["IriRank"]},
 ]}],
};
const profile=(product:string,version:string|null,caps:Partial<{
 iriRank:boolean;bifContains:boolean;bifVector:boolean;bifSearchExcerpt:boolean;
 inferenceRuleSets:string[];sameAsValues:string[];ifpValues:string[];spongerModes:string[];spongerOnModes:string[];customInferenceRuleSets:boolean;
}>={})=>({endpoint:"https://example.test/sparql",software:{product,version},capabilities:{
 iriRank:false,bifContains:false,bifVector:false,bifSearchExcerpt:false,inferenceRuleSets:[],sameAsValues:[],ifpValues:[],spongerModes:[],spongerOnModes:[],customInferenceRuleSets:false,...caps,
}});

test("graph registry and builder seed remain connected",()=>{
 const registry=JSON.parse(readFileSync(resolve(root,"graph/graph-registry.json"),"utf8")) as Record<string,string>;
 assert.deepEqual([...graphRegistry().keys()].sort(),Object.values(GRAPH).slice().sort());
 for(const key of Object.values(GRAPH))assert.ok(registry[key]);
 const base="https://user.example/query";
 assert.equal(resolveGraph(GRAPH.BUILDER,base),base+"/builder");
 const manifest=JSON.parse(readFileSync(resolve(root,"graph/manifest.json"),"utf8")) as Record<string,string>;
 assert.equal(manifest["sparql/builders.ttl"],"builder");
});

test("builder selects vendor operations and sort actions from inherited GSProfiles",()=>{
 setActiveSparqlBuilderCatalogue(catalogue);
 try{
  const virtuosoProfile=profile("Virtuoso","7.2.11",{bifContains:true,bifVector:true,bifSearchExcerpt:true,iriRank:true,inferenceRuleSets:["RDFS"],sameAsValues:["SAME_AS_S_O"],ifpValues:["IFP"],spongerModes:["soft"],spongerOnModes:["describe"]});
  const virtuoso=createSparqlBuilder(virtuosoProfile);
  assert.equal(virtuoso.buildTextMatch("Oxford University").kind,"virtuoso-bif-contains");
  assert.equal(virtuoso.buildTextExcerpt("?value").kind,"virtuoso-search-excerpt");
  assert.equal(virtuoso.buildResourceRank("?resource").kind,"virtuoso-long-iri-rank");
  assert.deepEqual(virtuoso.buildTripleOptions({inference:"RDFS",same_as:"yes"}),[
   {name:"input:inference",value:"RDFS"},{name:"input:same-as",value:"SAME_AS_S_O"},
  ]);
  assert.equal(virtuoso.allowsExtensionFunction("bif:log"),true);
  const actions=createBrowseSortToggleDefinitions(virtuosoProfile,"a",(sparql,direction)=>{
   assert.equal(sparql,"<LONG::IRI_RANK>(?a)");
   assert.ok(direction==="ASC"||direction==="DESC");
  });
  assert.deepEqual(actions.map(action=>action.direction),["ASC","DESC"]);
  assert.deepEqual(actions.map(action=>action.icon),["arrow-down-0-1","arrow-down-1-0"]);
  assert.equal(createBrowseSortToggleDefinitions(profile("Ontotext GraphDB","11.5.2",{iriRank:true}),"a",()=>{}).length,0);
  assert.equal(createBrowseSortToggleDefinitions(virtuosoProfile,"bad-node!",()=>{}).length,0);
  assert.equal(virtuoso.buildSortExpression("<LONG::IRI_RANK>(?resource)"),"<LONG::IRI_RANK>(?resource)");
  const missing=createSparqlBuilder(profile("Virtuoso","7.2.11"));
  assert.equal(missing.buildTextMatch("Oxford").kind,"portable-substring");
  assert.equal(missing.buildTextExcerpt("?value").kind,"plain-string");
  assert.equal(missing.buildResourceRank("?resource").kind,"lexical-string");
  assert.throws(()=>missing.buildSortExpression("<LONG::IRI_RANK>(?resource)"),/requires a verified Virtuoso capability/);
  const graphdb=createSparqlBuilder(profile("Ontotext GraphDB","11.5.2",{bifContains:true,iriRank:true}));
  assert.equal(graphdb.buildTextMatch("Oxford").kind,"portable-substring");
  assert.equal(graphdb.buildResourceRank("?resource").kind,"lexical-string");
  assert.throws(()=>graphdb.buildSortExpression("<LONG::IRI_RANK>(?resource)"),/requires a verified Virtuoso capability/);
  assert.equal(graphdb.allowsExtensionFunction("bif:log"),false);
  const unknown=createSparqlBuilder(profile("Unknown Server",null,{bifContains:true,iriRank:true}));
  assert.equal(unknown.buildTextMatch("Oxford").kind,"portable-substring");
  assert.equal(unknown.buildResourceRank("?resource").kind,"lexical-string");
 }finally{setActiveSparqlBuilderCatalogue(null);}
});

test("GSProfile declarations are RDFS classes with explicit subclass inheritance",()=>{
 const ttl=readFileSync(resolve(root,"graph/sparql/builders.ttl"),"utf8");
 assert.match(ttl,/builder:GSProfile\s+a rdfs:Class/);
 assert.match(ttl,/builder:Virtuoso\s+a builder:GSProfile, rdfs:Class;\s*rdfs:subClassOf builder:Sparql11/);
 assert.match(ttl,/builder:GraphDB\s+a builder:GSProfile, rdfs:Class;\s*rdfs:subClassOf builder:Sparql11/);
 assert.doesNotMatch(ttl,/builder:inherits/);
});
test("RDF xsd:boolean default flags accept all legal lexical forms",()=>{
 assert.equal(parseSparqlBuilderBoolean("true"),true);
 assert.equal(parseSparqlBuilderBoolean("1"),true);
 assert.equal(parseSparqlBuilderBoolean("false"),false);
 assert.equal(parseSparqlBuilderBoolean("0"),false);
 assert.equal(parseSparqlBuilderBoolean("yes"),null);
});
