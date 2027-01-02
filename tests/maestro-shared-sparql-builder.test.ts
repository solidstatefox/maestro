import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSparqlBuilder } from "../src/lib/sparql-builder";
import { compileFctXmlToSparql } from "../src/lib/fct-sparql-translator";
import { buildFctCountSparql } from "../src/lib/fct-count-sparql";
import { rememberGraphServerCompilerProfile, forgetGraphServerCompilerProfile } from "../src/lib/graph-server-compiler-profile-cache";
import type { FctQueryTree } from "../src/lib/fct-query";
import { buildRecordServiceDiscoveryQueries } from "../src/lib/record-service-discovery-query";
import { bootstrapMarkerUpdate, catalogDrop, catalogSelect, graphCountSelect } from "../src/lib/personal-graph-index";
import { SYNSET_VERSION_QUERY } from "../src/lib/predicate-synset";
import { clientRdfInsert } from "../src/lib/client-rdf-ingest";
import { makeNodeAnalyticsQuery } from "../src/lib/overview-node-metrics";
import { buildShapeBatchQuery } from "../src/lib/shacl-shape-batch";
import { listValuesProjectionSparql } from "../src/lib/list-values-inspector";
import { buildGraphComparisonQuery } from "../src/lib/tensor/remote-graph";
import { personalServerAsk, publishedGraphIdentitiesSelect, publicGraphStatisticsSelect, boundedPublicDiscoverySelect } from "../src/lib/client-graph-server-inventory";
import { buildRecordKindsInspectorSparql } from "../src/lib/record-kinds-inspector";
import { statusMachineSelect } from "../src/lib/status-machine-runtime";
import { indexedPredicateQuery } from "../src/lib/tensor/predicate-batch";
import { buildBlankNodeRecordSparql } from "../src/lib/bnode";
import { makeOverviewConnectionQuery, makeOverviewBoundedConnectionQuery, makeOverviewConnectionEdgesQuery } from "../src/lib/overview-connection-path";

const endpoint="https://example.test/sparql";
const compilerProfile={
  endpoint,software:{product:"Virtuoso",version:"7.2.11",buildDate:""},
  capabilities:{iriRank:false,bifContains:true,bifVector:false,bifSearchExcerpt:false,
    inferenceRuleSets:[],sameAsValues:[],ifpValues:[],spongerModes:[],spongerOnModes:[],
    customInferenceRuleSets:false,wikibaseLabelService:false},
};

test("shared query builder owns SELECT, ASK, DESCRIBE, compiler prologues and update forms",()=>{
  const builder=createSparqlBuilder();
  const select=builder.buildQuery({kind:"select",distinct:true,projections:["?s"],prologue:[
    "DEFINE sql:signal-void-variables 0","DEFINE input:grab-seealso <http://example.test/seeAlso>","PREFIX ex: <https://example.test/ns#>",
  ],where:["?s ex:p ?o ."],limit:10});
  assert.match(select,/^DEFINE sql:signal-void-variables 0\nDEFINE input:grab-seealso <http:\/\/example\.test\/seeAlso>\nPREFIX ex: <https:\/\/example\.test\/ns#>\nSELECT DISTINCT/);
  assert.equal(builder.buildQuery({kind:"ask",where:["?s ?p ?o ."]}),"ASK\nWHERE {\n  ?s ?p ?o .\n}");
  assert.equal(builder.buildQuery({kind:"describe",describe:"?s",where:["?s ?p ?o ."]}),"DESCRIBE ?s WHERE {\n  ?s ?p ?o .\n}");
  const datasetQuery=builder.buildQuery({kind:"select",projections:["?s"],from:["<https://example.test/g>"],where:["?s ?p ?o ."]});
  assert.ok(datasetQuery.includes("FROM <https://example.test/g>"));
  assert.match(builder.buildQuery({kind:"update",insertData:'GRAPH <https://example.test/g> { <https://example.test/s> <https://example.test/p> "v" }',where:[]}),/^INSERT DATA/);
  assert.equal(builder.buildQuery({kind:"update",clearGraph:"<https://example.test/g>",where:[]}),"CLEAR GRAPH <https://example.test/g>");
  assert.throws(()=>builder.buildQuery({kind:"select",projections:["?s"],prologue:["SELECT * WHERE {}"],where:[]}),/Invalid SPARQL compiler prologue/);
  const extensionQuery=builder.buildQuery({kind:"select",projections:["?s"],where:["?s ?p ?o ."],extensions:["OPTION (TRANSITIVE, t_min(1))","FILTER(?s=?o)"],having:"(COUNT(*)>0)"});
  assert.ok(extensionQuery.includes("OPTION (TRANSITIVE, t_min(1))"));
  assert.ok(extensionQuery.includes("HAVING (COUNT(*)>0)"));
  assert.match(builder.buildQuery({kind:"select",projections:["?s"],prologue:["BASE <http://example.test/>"],where:["?s ?p ?o ."]}),/^BASE/);
  assert.throws(()=>builder.buildQuery({kind:"update",insertData:"<https://example.test/s> <https://example.test/p> <https://example.test/o> .",where:[],extensions:["OPTION (TRANSITIVE)"]}),/cannot contain SELECT clauses/);

});

test("shared builder places FILTER extensions inside WHERE and enforces vendor ordering",()=>{
  const portable=createSparqlBuilder();
  const filtered=portable.buildQuery({kind:"select",projections:["?s"],where:["?s ?p ?o ."],extensions:["FILTER(?s=?o)"]});
  assert.match(filtered,/WHERE \\{[\\s\\S]*FILTER\\(\\?s=\\?o\\)[\\s\\S]*\\}/);
  assert.doesNotMatch(filtered,/\\}\\nFILTER/);
  assert.throws(()=>portable.buildQuery({kind:"select",projections:["?s"],where:["?s ?p ?o ."],orderBy:["DESC(<LONG::IRI_RANK>(?s))"]}),/IRI_RANK sorting requires a verified Virtuoso capability/);
  const graphdb=createSparqlBuilder({endpoint,software:{product:"GraphDB",version:"11.5.2",buildDate:""},capabilities:{iriRank:false,bifContains:false,bifVector:false,bifSearchExcerpt:false,inferenceRuleSets:[],sameAsValues:[],ifpValues:[],spongerModes:[],spongerOnModes:[],customInferenceRuleSets:false,wikibaseLabelService:false}});
  const ordered=graphdb.buildQuery({kind:"select",projections:["?s"],where:["?s ?p ?o ."],orderBy:["ASC(STR(?s))","DESC(STR(?s))"]});
  assert.match(ordered,/ORDER BY ASC\\(STR\\(\\?s\\)\\)$/);
  const virtuoso=createSparqlBuilder(compilerProfile);
  assert.equal(virtuoso.buildTextSearchPattern({kind:"virtuoso-full-text",value:"?label",searchText:'"SAND"'}),'?label bif:contains "\\"SAND\\"" .');
  assert.equal(portable.buildTextSearchPattern({kind:"portable-contains",value:"?label",searchText:"sand"}),'FILTER (CONTAINS(LCASE(STR(?label)), LCASE("sand")))');
});

test("FCT text compilation selects Virtuoso BIF from the Graph Server compiler profile",()=>{
  const xml='<query xmlns="http://openlinksw.com/services/facets/1.0" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" id="a" addr="@'+endpoint+'"><text id="t" property="rdfs:label">mars</text><view type="text" id="v"/></query>';
  const query=compileFctXmlToSparql(xml,undefined,false,false,false,false,undefined,"en",undefined,undefined,undefined,false,false,undefined,false,compilerProfile).query;
  assert.match(query, /\?a_text_value bif:contains/);
  assert.doesNotMatch(query, /FILTER CONTAINS\(/);
});

test("Categories LIST-count compilation resolves the cached Graph Server profile",()=>{
  const tree:FctQueryTree={name:"query",attributes:{id:"a",addr:"@"+endpoint},children:[
    {name:"property",id:"p",attributes:{iri:"http://www.w3.org/2000/01/rdf-schema#label"},children:[
      {name:"value",id:"v",attributes:{datatype:"literal",op:"contains"},text:"mars",children:[]},
    ]},
    {name:"view",id:"c",attributes:{type:"list"},children:[]},
  ]};
  rememberGraphServerCompilerProfile(compilerProfile);
  try {
    const query=buildFctCountSparql(tree,undefined,undefined,"en");
    assert.ok(query);
    assert.match(query, /\?p bif:contains/);
    assert.doesNotMatch(query, /FILTER \(CONTAINS\(/);
  } finally { forgetGraphServerCompilerProfile(endpoint); }
});

test("Virtuoso predicate-synset version probe uses the shared builder",()=>{
  assert.match(SYNSET_VERSION_QUERY,/^PREFIX bif: <http:\/\/www\.openlinksw\.com\/schemas\/bif#>\nSELECT/);
});

test("remaining generated query families compose through the shared builder",()=>{
  const service=buildRecordServiceDiscoveryQueries("https://example.test/policies",["https://example.test/Record"]);
  assert.equal(service.length,1);
  assert.match(service[0],/^PREFIX svc:/);
  assert.match(service[0],/SELECT DISTINCT \?service/);
  const base="https://user.example/ods/home/acme/query";
  const target=base+"/graph";
  assert.match(catalogSelect(base),/^SELECT/);
  assert.match(bootstrapMarkerUpdate(base),/^INSERT DATA/);
  const inserted=clientRdfInsert(target,[{subject:{termType:"NamedNode",value:target+"/s"},predicate:{termType:"NamedNode",value:"https://example.test/p"},object:{termType:"Literal",value:"x",datatype:{value:"http://www.w3.org/2001/XMLSchema#string"}}}]);
  assert.match(inserted,/^INSERT DATA/);
  assert.match(catalogDrop(base,target),/^DELETE \{/);
  assert.match(graphCountSelect(base,target),/^SELECT/);
  assert.match(buildShapeBatchQuery(target,[target+"/shape"],10),/^PREFIX sh:/);
  assert.match(listValuesProjectionSparql([{value:target+"/s",type:"uri"}],[{property:"https://example.test/p",direction:"forward"}],target),/^SELECT/);
  const native=makeNodeAnalyticsQuery({uris:[target+"/s"],predicate:"https://example.test/p",metric:"pagerank",graph:target,direction:"property",nativeEnabled:true});
  assert.ok(native);
  assert.ok(native?.includes("FROM <"+target+">"));
  const addr=target+"@"+endpoint;
  const comparisonMetadata={predicate:"https://example.test/p",maxDepth:3,upWeight:1,downWeight:1} as never;
  const shortest=buildGraphComparisonQuery("graph.shortestPath",addr,[[target+"/s",target+"/o"]],comparisonMetadata);
  assert.ok(shortest.includes("FROM <"+target+">"));
  assert.ok(shortest.includes("OPTION (TRANSITIVE"));
  const taxonomy=buildGraphComparisonQuery("graph.taxonomy",addr,[[target+"/s",target+"/o"]],comparisonMetadata);
  assert.ok(taxonomy.includes("MIN("));
  assert.match(personalServerAsk(base,endpoint),/^ASK\nWHERE/);
  assert.match(publishedGraphIdentitiesSelect(endpoint),/^PREFIX sd:/);
  assert.match(publicGraphStatisticsSelect(target),/^SELECT/);
  assert.match(boundedPublicDiscoverySelect(),/^SELECT DISTINCT/);
  assert.match(buildRecordKindsInspectorSparql(target+"/record","uri",addr,target,""),/SELECT DISTINCT/);
  assert.match(statusMachineSelect(target),/^PREFIX mui:/);
  assert.match(indexedPredicateQuery(['DEFINE input:inference "urn:test"\nSELECT ?s WHERE { ?s ?p ?o }']),/^DEFINE input:inference/);
  const blankNodeQuery=buildBlankNodeRecordSparql({compiledSelect:"SELECT ?c1 WHERE { VALUES ?c1 { _:b0 } }",candidateNodeId:"a",graphs:[],windowLimit:10,preferredLanguage:"all",limit:100});
  assert.match(blankNodeQuery,/SELECT \?node/);
  assert.match(blankNodeQuery,/OPTIONAL/);
  const connectionInput={source:target+"/s",target:target+"/o",endpoint,graph:target,maxHops:2};
  assert.match(makeOverviewConnectionQuery(connectionInput)??"",/OPTION \(TRANSITIVE/);
  assert.match(makeOverviewBoundedConnectionQuery(connectionInput)??"",/SELECT DISTINCT/);
  assert.match(makeOverviewConnectionEdgesQuery([{id:"p",nodes:[{uri:target+"/s",label:"s"},{uri:target+"/o",label:"o"}],edges:[]}],target)??"",/SELECT DISTINCT/);



});

test("application-generated query modules no longer serialize whole SPARQL documents independently",()=>{
  const modules=[
    "src/lib/fct-sparql-translator.ts",
    "src/lib/fct-count-sparql.ts",
    "src/lib/uri-autocomplete-query.ts",
    "src/lib/client-kinds.ts",
    "src/lib/record-service-discovery-query.ts",
    "src/lib/status-machine-sparql.ts",
    "src/lib/overview-population.ts",
    "src/lib/provider-population-probe.ts",
    "src/lib/client-status-reads.ts",
    "src/lib/paged-rdf-archive.ts",
    "src/lib/personal-graph-index.ts",
    "src/lib/approval-update.ts",
    "src/lib/server-metadata.ts",
    "src/lib/predicate-synset.ts",
    "src/lib/client-otc-runner.ts",
    "src/lib/client-rdf-ingest.ts",
    "src/lib/provider-shape.ts",
    "src/lib/shacl-shape-batch.ts",
    "src/lib/client-otc-discovery.ts",
    "src/lib/client-query-shacl.ts",
    "src/lib/client-personal-sparql.ts",
    "src/lib/overview-node-metrics.ts",
    "src/lib/list-values-inspector.ts",
    "src/lib/tensor/remote-graph.ts",
    "src/lib/sparql-health-probe.ts",
    "src/lib/personal-sparql-reads.ts",
    "src/lib/client-auth-bootstrap.ts",
    "src/lib/client-provider-diagnostics.ts",
    "src/lib/client-record-shacl.ts",
    "src/lib/client-personal-graph-manager.ts",
    "src/lib/client-personal-perspectives.ts",
    "src/lib/client-graph-server-inventory.ts",
    "src/lib/client-personal-graph-servers.ts",
    "src/lib/client-history-transfer.ts",
    "src/lib/overview-void-metrics.ts",
    "src/lib/client-policy-template.ts",
    "src/lib/record-kinds-inspector.ts",
    "src/lib/client-policy-approvals.ts",
    "src/lib/client-facet-providers.ts",
    "src/lib/client-ontology-metadata.ts",
    "src/lib/overview-common-properties.ts",
    "src/lib/bnode/index.ts",
    "src/lib/fct-client.ts",
    "src/lib/status-machine-runtime.ts",
    "src/lib/tensor/client-registry.ts",
    "src/lib/tensor/predicate-batch.ts",
    "src/lib/overview-connection-path.ts",
    "src/lib/bnode/index.ts",
    "src/lib/fct-client.ts",
    "src/lib/status-machine-runtime.ts",
    "src/lib/tensor/client-registry.ts",
    "src/lib/tensor/predicate-batch.ts",
    "src/lib/overview-connection-path.ts",
  ];
  for(const path of modules){
    const source=readFileSync(path,"utf8");
    assert.match(source,/createSparqlBuilder|\.buildQuery\(/,path);
  }
});
