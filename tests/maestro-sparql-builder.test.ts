import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GRAPH, GRAPH_IRI, resolveGraph } from "../src/constants";
import { createSparqlBuilder } from "../src/lib/sparql-builder";
import { buildFctSparql, compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";
import { rememberGraphServerCompilerProfile } from "../src/lib/graph-server-compiler-profile-cache";
import { buildFctCountSparql } from "../src/lib/fct-count-sparql";
import type { FctQueryTree } from "../src/lib/fct-query";
import { parseSparqlBuilderBoolean, setActiveSparqlBuilderCatalogue, type SparqlBuilderCatalogue } from "../src/lib/sparql-builder-catalogue-store";

const root=process.cwd();
const ns="https://w3id.org/maestro/sparql-builder#";
const ids=(values:string[])=>values.map(value=>ns+value);
const catalogue:SparqlBuilderCatalogue={
 version:"6",digest:"test",defaultProfile:ns+"Sparql11",sortMetadata:[
  {kind:"text",label:"Text",ascendingLabel:"Text ascending",descendingLabel:"Text descending",ascendingIcon:"arrow-down-a-z",descendingIcon:"arrow-down-z-a",order:1},
  {kind:"numeric",label:"Numeric",ascendingLabel:"Numeric ascending",descendingLabel:"Numeric descending",ascendingIcon:"arrow-down-0-1",descendingIcon:"arrow-down-1-0",order:2},
  {kind:"time",label:"Time",ascendingLabel:"Time ascending",descendingLabel:"Time descending",ascendingIcon:"clock-arrow-up",descendingIcon:"clock-arrow-down",order:3},
  {kind:"date",label:"Date",ascendingLabel:"Date ascending",descendingLabel:"Date descending",ascendingIcon:"calendar-arrow-up",descendingIcon:"calendar-arrow-down",order:4},
 ],
 profiles:[
  {id:ns+"Sparql11",brand:"unknown",versionMajor:[],templates:ids(["TextSearchPortable","TextExcerptPortable","IriRankLexical","OrderByPortable","NoVendorTripleOptions","NoVendorDirectives","GenericUriLabelPattern","WikibaseLabelServicePattern","LanguageFilterIf"])},
  {id:ns+"Virtuoso",brand:"virtuoso",versionMajor:[7,8,9],templates:ids(["TextSearchPortable","TextSearchBif","TextExcerptPortable","TextExcerptBif","IriRankLexical","IriRankLong","OrderByPortable","OrderByVirtuoso","NoVendorTripleOptions","VirtuosoTripleOptions","NoVendorDirectives","VirtuosoDirectives","GenericUriLabelPattern","WikibaseLabelServicePattern","LanguageFilterIf","LanguageFilterCoalesce"])},
  {id:ns+"GraphDB",brand:"graphdb",versionMajor:[8,9,10,11],templates:ids(["TextSearchPortable","TextExcerptPortable","IriRankLexical","OrderByPortable","OrderByGraphDB","NoVendorTripleOptions","NoVendorDirectives","GenericUriLabelPattern","WikibaseLabelServicePattern","LanguageFilterIf"])},
 ],
 templates:[
  ["TextSearchPortable","buildTextSearch","PortableTextSearch",[],undefined,true],
  ["TextSearchBif","buildTextSearch","VirtuosoTextSearch",["BifContains"],"TextSearchPortable",false],
  ["TextExcerptPortable","buildTextExcerpt","PlainStringExcerpt",[],undefined,true],
  ["TextExcerptBif","buildTextExcerpt","VirtuosoSearchExcerpt",["BifVector","BifSearchExcerpt"],"TextExcerptPortable",false],
  ["IriRankLexical","buildResourceRank","StringIriRank",[],undefined,true],
  ["IriRankLong","buildResourceRank","VirtuosoLongIriRank",["IriRank"],"IriRankLexical",false],
  ["OrderByPortable","buildOrderByClause","PortableOrderBy",[],undefined,true],
  ["OrderByVirtuoso","buildOrderByClause","VirtuosoOrderBy",["IriRank"],"OrderByPortable",false],
  ["OrderByGraphDB","buildOrderByClause","GraphDBOrderBy",[],undefined,false],
  ["NoVendorTripleOptions","buildTripleOptions","NoVendorTripleOptions",[],undefined,true],
  ["VirtuosoTripleOptions","buildTripleOptions","VirtuosoInputOptions",[],"NoVendorTripleOptions",false],
  ["NoVendorDirectives","buildPrologue","NoVendorDirectives",[],undefined,true],
  ["VirtuosoDirectives","buildPrologue","VirtuosoDefinePragmas",[],"NoVendorDirectives",false],
  ["GenericUriLabelPattern","buildUriLabelPattern","GenericUriLabelPattern",[],undefined,true],
  ["WikibaseLabelServicePattern","buildUriLabelPattern","WikibaseLabelServicePattern",["WikibaseLabelService"],"GenericUriLabelPattern",false],
  ["LanguageFilterIf","buildLanguageFilter","LanguageFilterIf",[],undefined,true],
  ["LanguageFilterCoalesce","buildLanguageFilter","LanguageFilterCoalesce",[],"LanguageFilterIf",false],
 ].map(([id,method,operation,requiresCapability,fallback,isDefault])=>({
  id:ns+id,method:method as SparqlBuilderCatalogue["templates"][number]["method"],
  operation:operation as string,requiresCapability:requiresCapability as string[],
  ...(fallback?{fallback:ns+fallback}:{}),isDefault:isDefault as boolean,
 })),
};
const profile=(product:string,version:string|null,caps:Partial<{
 iriRank:boolean;bifContains:boolean;bifVector:boolean;bifSearchExcerpt:boolean;
 inferenceRuleSets:string[];sameAsValues:string[];ifpValues:string[];spongerModes:string[];spongerOnModes:string[];customInferenceRuleSets:boolean;wikibaseLabelService?:boolean;
}>={})=>({endpoint:"https://example.test/sparql",software:{product,version},capabilities:{
 iriRank:false,bifContains:false,bifVector:false,bifSearchExcerpt:false,inferenceRuleSets:[],sameAsValues:[],ifpValues:[],spongerModes:[],spongerOnModes:[],customInferenceRuleSets:false,wikibaseLabelService:false,...caps,
}});

test("graph registry and builder seed remain connected",()=>{
 const base="https://user.example/query";
 assert.deepEqual(Object.keys(GRAPH_IRI).sort(),Object.values(GRAPH).slice().sort());
 for(const template of Object.values(GRAPH_IRI))assert.match(template,/^\{base\}(?:\/|#)/);
 assert.equal(resolveGraph(GRAPH.BUILDER,base),base+"/builder");
 const manifest=JSON.parse(readFileSync(resolve(root,"graph/manifest.json"),"utf8")) as Record<string,string>;
 assert.equal(manifest["builder/sparql/builders.ttl"],"builder");
});

test("builder selects vendor operations from inherited GSProfiles",()=>{
 setActiveSparqlBuilderCatalogue(catalogue);
 try{
  const virtuosoProfile=profile("Virtuoso","7.2.11",{bifContains:true,bifVector:true,bifSearchExcerpt:true,iriRank:true,inferenceRuleSets:["RDFS"],sameAsValues:["SAME_AS_S_O"],ifpValues:["IFP"],spongerModes:["soft"],spongerOnModes:["describe"]});
  const virtuoso=createSparqlBuilder(virtuosoProfile);
  assert.deepEqual(virtuoso.buildPrologue({"disable-void-variable-checking":"yes"}),[
   {name:"sql:signal-void-variables",value:"0",raw:true},
  ]);
  assert.deepEqual(virtuoso.buildPrologue({}),[]);
  assert.deepEqual(createSparqlBuilder(profile("QLever","0.6.0")).buildPrologue({"disable-void-variable-checking":"yes"}),[]);
  assert.equal(virtuoso.buildTextSearch("Oxford University","?value").kind,"virtuoso");
  const unknownVersionWithBif= createSparqlBuilder(profile("Virtuoso",null,{bifContains:true}));
  assert.equal(unknownVersionWithBif.buildTextSearch("Oxford University","?value").kind,"virtuoso");
  assert.equal(unknownVersionWithBif.buildTextExcerpt("?value",["OXFORD"]).kind,"plain-string");
  assert.deepEqual(unknownVersionWithBif.buildPrologue({}),[]);
  assert.deepEqual(unknownVersionWithBif.buildTripleOptions({inference:"RDFS"}),[]);
  const unknownVersionWithoutBif=createSparqlBuilder(profile("Virtuoso",null));
  assert.equal(unknownVersionWithoutBif.buildTextSearch("Oxford University","?value").kind,"portable");
  assert.deepEqual(virtuoso.buildLanguageFilter("en",{includeIri:true,includeBlankNode:true,includeLanguageNeutralLiteral:true}),{kind:"coalesce",language:"en"});
  assert.deepEqual(virtuoso.buildLanguageFilter("en",{includeIri:false,includeBlankNode:false,includeLanguageNeutralLiteral:false}),{kind:"if",language:"en",options:{includeIri:false,includeBlankNode:false,includeLanguageNeutralLiteral:false}});
  assert.deepEqual(createSparqlBuilder(profile("QLever","0.6.0")).buildLanguageFilter("fr",{includeIri:true,includeBlankNode:true,includeLanguageNeutralLiteral:true}),{kind:"if",language:"fr",options:{includeIri:true,includeBlankNode:true,includeLanguageNeutralLiteral:true}});
  const containsXml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><property iri="http://www.w3.org/2000/01/rdf-schema#label" id="l"><value datatype="literal" op="contains">math</value></property><view type="list" id="v"/></query>`;
  const voidCheckingXml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql" disable-void-variable-checking="yes"><property iri="http://www.w3.org/2000/01/rdf-schema#label" id="l"/><view type="list" id="v"/></query>`;
  const voidCheckingQuery=compileFctXmlToSparql(voidCheckingXml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,virtuosoProfile).query;
  assert.match(voidCheckingQuery,/DEFINE sql:signal-void-variables 0/);
  const defaultVoidCheckingQuery=compileFctXmlToSparql(containsXml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,virtuosoProfile).query;
  assert.doesNotMatch(defaultVoidCheckingQuery,/signal-void-variables/);
  const voidCheckingCountTree:FctQueryTree={name:"query",attributes:{id:"a",addr:"@https://example.test/sparql","disable-void-variable-checking":"yes"},children:[
   {name:"property",id:"l",attributes:{iri:"http://www.w3.org/2000/01/rdf-schema#label"},children:[]},
   {name:"view",id:"v",attributes:{type:"list"},children:[]},
  ]};
  assert.match(buildFctCountSparql(voidCheckingCountTree,undefined,undefined,"en",virtuosoProfile)??"",/DEFINE sql:signal-void-variables 0/);
  const bifOnlyProfile=profile("Virtuoso","7.2.11",{bifContains:true});
  const virtuosoContains=compileFctXmlToSparql(containsXml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,bifOnlyProfile).query;
  assert.match(virtuosoContains, /\?l bif:contains/);
  assert.doesNotMatch(virtuosoContains, /FILTER CONTAINS\(/);
  const portableProfile=profile("QLever","0.6.0");
  const portableContains=compileFctXmlToSparql(containsXml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,portableProfile).query;
  assert.match(portableContains, /FILTER CONTAINS\(/);
  const countTree:FctQueryTree={name:"query",attributes:{id:"a",addr:"@https://example.test/sparql"},children:[
   {name:"property",id:"l",attributes:{iri:"http://www.w3.org/2000/01/rdf-schema#label"},children:[
    {name:"value",id:"v",attributes:{datatype:"literal",op:"contains"},text:"math",children:[]},
   ]},
   {name:"view",id:"c",attributes:{type:"list"},children:[]},
  ]};
  const virtuosoCount=buildFctCountSparql(countTree,undefined,undefined,"en",bifOnlyProfile);
  assert.ok(virtuosoCount);
  assert.match(virtuosoCount, /\?l bif:contains/);
  assert.doesNotMatch(virtuosoCount, /FILTER \(CONTAINS\(/);
  const portableCount=buildFctCountSparql(countTree,undefined,undefined,"en",portableProfile);
  assert.ok(portableCount);
  assert.match(portableCount, /FILTER \(CONTAINS\(/);
  const inclusiveXml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><view type="count-distinct" id="c"/></query>`;
  const inclusiveQuery=compileFctXmlToSparql(inclusiveXml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,virtuosoProfile).query;
  assert.ok(inclusiveQuery.includes('COALESCE(LANG(?a_language_anchor), "")'));
  assert.ok(inclusiveQuery.includes('IN ("", "en")'));
  const fallbackLabelXml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><property iri="http://schema.org/description" rid="d" id="i"></property><view type="list" id="c"/></query>`;
  const fallbackLabelQuery=compileFctXmlToSparql(fallbackLabelXml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,virtuosoProfile).query;
  assert.ok(fallbackLabelQuery.includes('COALESCE(LANG(?a_language_anchor), "")'));
  const restrictedXml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><text id="d" property="http://www.w3.org/2000/01/rdf-schema#label">mars</text><view type="text" id="c"/></query>`;
  const restrictedQuery=compileFctXmlToSparql(restrictedXml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,virtuosoProfile).query;
  assert.ok(restrictedQuery.includes("IF(isLiteral(?a_text_value),"));
  assert.doesNotMatch(restrictedQuery,/COALESCE/);
  assert.equal(virtuoso.buildTextSearch("Oxford University","?value").excerpt.kind,"virtuoso-search-excerpt");
  assert.equal(virtuoso.buildTextExcerpt("?value",["OXFORD"]).kind,"virtuoso-search-excerpt");
  assert.equal(virtuoso.buildResourceRank("?resource").kind,"virtuoso-long-iri-rank");
  assert.deepEqual(virtuoso.buildTripleOptions({inference:"RDFS",same_as:"SAME_AS_S_O"}),[
   {name:"input:inference",value:"RDFS"},{name:"input:same-as",value:"SAME_AS_S_O"},
  ]);
  assert.equal(virtuoso.allowsExtensionFunction("bif:log"),true);
  assert.equal(virtuoso.buildSortExpression("<LONG::IRI_RANK>(?resource)"),"<LONG::IRI_RANK>(?resource)");
  assert.deepEqual(virtuoso.buildOrderByClause([{expression:"?resource",direction:"DESC",resourceRank:true}]),[{expression:"<LONG::IRI_RANK>(?resource)",direction:"DESC"}]);
  assert.equal(virtuoso.buildSortMetadata().length,4);
  assert.deepEqual(createSparqlBuilder(profile("Ontotext GraphDB","11.5.2")).buildOrderByClause([{expression:"STR(?value)",direction:"ASC"},{expression:"STR(?other)",direction:"DESC"}]),[{expression:"STR(?value)",direction:"ASC"}]);
  const genericLabelBuilder=createSparqlBuilder(profile("QLever","0.6.0"));
  const genericLabelPattern=genericLabelBuilder.buildUriLabelPattern({predicates:["http://www.w3.org/2000/01/rdf-schema#label"],preferredLanguage:"en"});
  assert.ok(genericLabelPattern.includes("VALUES ?p"));
  assert.ok(genericLabelPattern.includes("?s ?p ?label"));
  assert.ok(!genericLabelPattern.includes("SERVICE <http://wikiba.se/ontology#label>"));
  const wikibaseLabelBuilder=createSparqlBuilder(profile("QLever","0.6.0",{wikibaseLabelService:true}));
  const wikibaseLabelPattern=wikibaseLabelBuilder.buildUriLabelPattern({predicates:["http://www.w3.org/2000/01/rdf-schema#label"],preferredLanguage:"fr"});
  assert.ok(wikibaseLabelPattern.includes("SERVICE <http://wikiba.se/ontology#label>"));
  assert.ok(wikibaseLabelPattern.includes(String.fromCharCode(34)+"fr,mul,en"+String.fromCharCode(34)));
  assert.ok(wikibaseLabelPattern.includes('BIND(IRI(REPLACE(STR(?s), "^http://www[.]wikidata[.]org/prop/(direct/|direct-normalized/)?", "http://www.wikidata.org/entity/")) AS ?labelSubject)'));
  assert.ok(wikibaseLabelPattern.includes("?labelSubject <http://www.w3.org/2000/01/rdf-schema#label> ?label"));
  assert.ok(!wikibaseLabelPattern.includes("?s <http://www.w3.org/2000/01/rdf-schema#label> ?label"));
  assert.ok(wikibaseLabelPattern.includes("BIND(<http://www.w3.org/2000/01/rdf-schema#label> AS ?p)"));
  assert.ok(wikibaseLabelPattern.includes('FILTER(STR(?label) != REPLACE(STR(?labelSubject), "^.*[/#]", ""))'));
  assert.ok(!wikibaseLabelPattern.includes("SELECT"));
  assert.ok(!wikibaseLabelPattern.includes("VALUES ?s"));
  const missing=createSparqlBuilder(profile("Virtuoso","7.2.11"));
  assert.equal(missing.buildTextSearch("Oxford","?value").kind,"portable");
  assert.equal(missing.buildTextSearch("Oxford","?value").excerpt.kind,"plain-string");
  const containsOnly=createSparqlBuilder(profile("Virtuoso","7.2.11",{bifContains:true}));
  const excerptOnly=createSparqlBuilder(profile("Virtuoso","7.2.11",{bifVector:true,bifSearchExcerpt:true}));
  assert.equal(containsOnly.buildTextSearch("Oxford","?value").kind,"virtuoso");
  assert.equal(containsOnly.buildTextExcerpt("?value",["OXFORD"]).kind,"plain-string");
  assert.equal(containsOnly.buildTextSearch("Oxford","?value").excerpt.kind,"plain-string");
  assert.equal(excerptOnly.buildTextSearch("Oxford","?value").kind,"portable");
  assert.equal(excerptOnly.buildTextExcerpt("?value",["OXFORD"]).kind,"plain-string");
  assert.equal(missing.buildResourceRank("?resource").kind,"lexical-string");
  const graphdb=createSparqlBuilder(profile("Ontotext GraphDB","11.5.2",{bifContains:true,iriRank:true}));
  assert.equal(graphdb.buildTextSearch("Oxford","?value").kind,"portable");
  assert.equal(graphdb.buildResourceRank("?resource").kind,"lexical-string");
  assert.equal(graphdb.allowsExtensionFunction("bif:log"),false);
  const unknown=createSparqlBuilder(profile("Unknown Server",null,{bifContains:true,iriRank:true}));
  assert.equal(unknown.buildTextSearch("Oxford","?value").kind,"portable");
  assert.equal(unknown.buildResourceRank("?resource").kind,"lexical-string");
 }finally{setActiveSparqlBuilderCatalogue(null);}
});

test("GSProfile declarations are RDFS classes with explicit subclass inheritance",()=>{
 const ttl=readFileSync(resolve(root,"graph/builder/sparql/builders.ttl"),"utf8");
 assert.match(ttl,/builder:GSProfile\s+a rdfs:Class/);
 assert.match(ttl,/builder:template builder:TextSearchPortable,\s*builder:TextExcerptPortable/);
 assert.match(ttl,/builder:Virtuoso\s+a builder:GSProfile, rdfs:Class\s*;\s*rdfs:subClassOf builder:Sparql11/);
 assert.match(ttl,/builder:GraphDB\s+a builder:GSProfile, rdfs:Class\s*;\s*rdfs:subClassOf builder:Sparql11/);
 assert.doesNotMatch(ttl,/builder:inherits/);
});
test("language-filter builder templates are declared in the portable and Virtuoso RDF profiles",()=>{
 const ttl=readFileSync(resolve(root,"graph/builder/sparql/builders.ttl"),"utf8");
 assert.match(ttl,/builder:LanguageFilterIf a builder:Template[\s\S]*?builder:method "buildLanguageFilter"[\s\S]*?builder:default true/);
 assert.match(ttl,/builder:LanguageFilterCoalesce a builder:Template[\s\S]*?builder:operation builder:LanguageFilterCoalesce[\s\S]*?builder:fallback builder:LanguageFilterIf/);
 assert.match(ttl,/builder:Virtuoso[\s\S]*?builder:LanguageFilterCoalesce/);
});
test("RDF xsd:boolean default flags accept all legal lexical forms",()=>{
 assert.equal(parseSparqlBuilderBoolean("true"),true);
 assert.equal(parseSparqlBuilderBoolean("1"),true);
 assert.equal(parseSparqlBuilderBoolean("false"),false);
 assert.equal(parseSparqlBuilderBoolean("0"),false);
 assert.equal(parseSparqlBuilderBoolean("yes"),null);
});

test("TEXT language filtering targets the matched label literal and keeps untagged and matching-language text",()=>{
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><text id="d" property="http://www.w3.org/2000/01/rdf-schema#label">mars</text><view type="text" id="c"/></query>`;
 const english=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"en").query;
 const french=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"fr").query;
 for(const query of [english,french]){
  assert.match(query,/LANG\(\?a_text_value\) = ""\), true, LANGMATCHES\(/);
  assert.doesNotMatch(query,/DATATYPE\(\?a\)/);
  assert.doesNotMatch(query,/LANG\(\?a\)/);
  assert.doesNotMatch(query,/langString/);
 }
 assert.ok(english.includes("isLiteral(?a_text_value) && IF("));
 assert.match(english,/LANG\(\?a_text_value\) = ""\), true, LANGMATCHES\(LANG\(\?a_text_value\), "en"\)/);
 assert.match(french,/LANG\(\?a_text_value\) = ""\), true, LANGMATCHES\(LANG\(\?a_text_value\), "fr"\)/);
});

test("TEXT search is the single language anchor even when the query also declares rdfs:label",()=>{
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" id="a" addr="@https://example.test/sparql"><text id="l">mars</text><property iri="rdfs:label" rid="e" id="i"></property><view type="text" limit="10" offset="0" id="h"/></query>`;
 const english=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"en").query;
 assert.match(english,/\?a rdfs:label \?i/);
 assert.match(english,/LANG\(\?a_text_value\) = ""\), true, LANGMATCHES\(LANG\(\?a_text_value\), "en"\)/);
 assert.doesNotMatch(english,/LANG\(\?i\) =/);
});
 
 
test("without a text search, an existing rdfs:label facet is the one language anchor",()=>{
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" id="a" addr="@https://example.test/sparql"><property iri="rdfs:label" rid="e" id="i"></property><property iri="rdfs:comment" rid="c" id="j"></property><view type="list" id="h"/></query>`;
 const query=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"en").query;
 assert.match(query,/\?a rdfs:label \?i/);
 assert.match(query,/LANG\(\?i\) = ""\), true, LANGMATCHES\(LANG\(\?i\), "en"\)/);
 assert.doesNotMatch(query,/LANG\(\?j\) =/);
});

test("without text or an rdfs:label facet, the compiler adds only an OPTIONAL label anchor",()=>{
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><property iri="http://schema.org/description" rid="d" id="i"></property><view type="list" id="h"/></query>`;
 const query=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"en").query;
 assert.match(query,/OPTIONAL \{[\s\S]*?\\?a rdfs:label \?a_language_anchor/);
 assert.match(query,/LANG\(\?a_language_anchor\) = ""\), true, LANGMATCHES\(LANG\(\?a_language_anchor\), "en"\)/);
 assert.match(query,/\?a ns1:description \?i/);
});

test("All languages bypasses the entire query-level language-anchor pass",()=>{
 const withText=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><text id="t">mars</text><view type="text" id="v"/></query>`;
 const withoutText=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><property iri="http://schema.org/description" rid="d" id="i"></property><view type="list" id="v"/></query>`;
 for(const xml of [withText,withoutText]){
  const query=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"all").query;
  assert.doesNotMatch(query,/LANG\(|COALESCE|language_anchor|OPTIONAL \{[^}]*rdfs:label/);
 }
});

test("an IRI/property attribute without a non-empty text search does not select the text anchor",()=>{
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@https://example.test/sparql"><property iri="http://schema.org/description" rid="d" id="i"></property><view type="list" id="v"/></query>`;
 const query=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"en").query;
 assert.match(query,/OPTIONAL \{[\s\S]*?rdfs:label/);
 assert.doesNotMatch(query,/LANG\(\?a_text_value\)/);
});

test("FCT compiler rejects missing root IDs instead of inventing a root variable",()=>{
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" addr="https://example.test/sparql"><view type="text" id="c"/></query>`;
 assert.throws(()=>compileFctXmlToSparql(xml),/root Query Tree ID is missing or invalid/);
});

test("verified Virtuoso bif:contains works without a server-side catalogue or version",()=>{
 setActiveSparqlBuilderCatalogue(null);
 try{
  const profileWithoutVersion=profile("Virtuoso",null,{bifContains:true});
  const builder=createSparqlBuilder(profileWithoutVersion);
  assert.equal(builder.buildTextSearch("euler","?value").kind,"virtuoso");
  const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" id="a" addr="@https://linkeddata.uriburner.com/sparql"><text property="rdfs:label" id="g">euler</text><view type="list" limit="25" offset="0" id="d"/></query>`;
  const query=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,profileWithoutVersion).query;
  assert.match(query,/\?a_text_value bif:contains/);
  assert.doesNotMatch(query,/FILTER CONTAINS\(/);
 }finally{setActiveSparqlBuilderCatalogue(null);}
});
test("shared SPARQL builder composes complete SELECT and ASK query documents",()=>{
 const builder=createSparqlBuilder();
 const select=builder.buildQuery({
  kind:"select",distinct:true,projections:["(?s AS ?subject)"],where:["?s <http://example.test/p> ?o .","FILTER(isIRI(?s))"],
  prefixes:[{prefix:"ex",iri:"https://example.test/ns#"}],limit:25,offset:5,
 });
 assert.match(select,/^PREFIX ex: <https:\/\/example\.test\/ns#>\nSELECT DISTINCT/);
 assert.match(select,/SELECT DISTINCT \(\?s AS \?subject\) WHERE/);
 assert.match(select,/LIMIT 25\nOFFSET 5$/);
 const ask=builder.buildQuery({kind:"ask",where:["?s ?p ?o ."]});
 assert.equal(ask,"ASK WHERE {\n  ?s ?p ?o .\n}");
 assert.throws(()=>builder.buildQuery({kind:"select",where:["?s ?p ?o ."]}),/requires at least one projection/);
 assert.throws(()=>builder.buildQuery({kind:"ask",where:[],limit:1}),/does not accept SELECT modifiers/);
});
test("shared SPARQL builder composes conditional DELETE/INSERT updates",()=>{
 const builder=createSparqlBuilder();
 const update=builder.buildQuery({
  kind:"update",
  delete:"GRAPH <https://example.test/g> { <https://example.test/s> <https://example.test/p> ?old }",
  insert:"GRAPH <https://example.test/g> { <https://example.test/s> <https://example.test/p> <https://example.test/new> }",
  where:["OPTIONAL { GRAPH <https://example.test/g> { <https://example.test/s> <https://example.test/p> ?old } }","FILTER(!BOUND(?old))"],
 });
 assert.match(update,/^DELETE \{/);
 assert.match(update,/INSERT \{/);
 assert.match(update,/WHERE \{/);
 assert.throws(()=>builder.buildQuery({kind:"update",where:[]}),/requires DELETE or INSERT/);
});
test("shared builder validates and preserves FCT compiler prologues and DESCRIBE documents",()=>{
 const builder=createSparqlBuilder();
 const query=builder.buildQuery({kind:"select",projections:["?s"],prologue:[
  "DEFINE sql:signal-void-variables 0",
  "PREFIX ex: <https://example.test/ns#>",
 ],where:["?s ex:p ?o ."]});
 assert.match(query,/^DEFINE sql:signal-void-variables 0\nPREFIX ex: <https:\/\/example.test\/ns#>\nSELECT/);
 assert.throws(()=>builder.buildQuery({kind:"select",projections:["?s"],prologue:["SELECT * WHERE {}"],where:[]}),/Invalid SPARQL compiler prologue/);
 assert.equal(builder.buildQuery({kind:"describe",describe:"?s",where:["?s ?p ?o ."]}),"DESCRIBE ?s WHERE {\n  ?s ?p ?o .\n}");
});

test("shared builder composes SPARQL DATA and CLEAR update forms",()=>{
 const builder=createSparqlBuilder();
 const insert=builder.buildQuery({kind:"update",insertData:'GRAPH <https://example.test/g> { <https://example.test/s> <https://example.test/p> "v" }',where:[]});
 assert.equal(insert,'INSERT DATA {\n  GRAPH <https://example.test/g> { <https://example.test/s> <https://example.test/p> "v" }\n}');
 const clear=builder.buildQuery({kind:"update",clearGraph:"<https://example.test/g>",where:[]});
 assert.equal(clear,"CLEAR GRAPH <https://example.test/g>");
 const drop=builder.buildQuery({kind:"update",dropGraph:"<https://example.test/g>",dropSilent:true,where:[]});
 assert.equal(drop,"DROP SILENT GRAPH <https://example.test/g>");
 assert.throws(()=>builder.buildQuery({kind:"update",insertData:"?s ?p ?o .",where:["?s ?p ?o ."]}),/one valid DELETE\/INSERT WHERE, DATA, or CLEAR/);
});

test("FCT builder resolves the cached endpoint-specific vendor profile",()=>{
 const endpoint="https://example.test/sparql";
 const cached=profile("Virtuoso","7.2.11",{bifContains:true});
 rememberGraphServerCompilerProfile({...cached,endpoint});
 const xml=`<query xmlns="http://openlinksw.com/services/facets/1.0" id="a" addr="@${endpoint}"><property iri="http://www.w3.org/2000/01/rdf-schema#label" id="l"><value datatype="literal" op="contains">math</value></property><view type="list" id="v"/></query>`;
 const query=buildFctSparql(xml).query;
 assert.match(query, /\\?l bif:contains/);
 assert.doesNotMatch(query, /FILTER CONTAINS\\(/);
});
