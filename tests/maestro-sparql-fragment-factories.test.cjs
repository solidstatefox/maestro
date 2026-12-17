const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=path=>fs.readFileSync(path,'utf8');
function load(path,mocks={}){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,name=>{if(name in mocks)return mocks[name];throw Error('unexpected dependency: '+name)});return m.exports;}
function factories(){
 const builder=load('src/lib/sparql-builder.ts',{
  './sparql-builder-catalogue-store':{getActiveSparqlBuilderCatalogue:()=>null},
  './virtuoso-inference-candidates':{isKnownVirtuosoInferenceRuleSet:()=>false},
 });
 return load('src/lib/sparql-fragment-factories.ts',{'./sparql-builder':builder});
}

test('SPARQL fragment factories require verified capabilities for every vendor extension',()=>{
 const f=factories();
 const virtuoso={endpoint:'https://v.example/sparql',software:{product:'Virtuoso',version:'07.20.3230'},capabilities:{iriRank:true,bifContains:true,bifVector:true,bifSearchExcerpt:true}};
 const virtuosoWithoutRank={...virtuoso,capabilities:{...virtuoso.capabilities,iriRank:false}};
 const graphdb={endpoint:'https://g.example/sparql',software:{product:'GraphDB Enterprise',version:'8.8.0'},capabilities:{iriRank:false,bifContains:false,bifVector:false,bifSearchExcerpt:false}};
 assert.equal(f.createTextMatchFactory(virtuoso),'virtuoso-bif');
 const containsOnly={...virtuoso,capabilities:{...virtuoso.capabilities,bifVector:false,bifSearchExcerpt:false}};
 assert.equal(f.createTextMatchFactory(containsOnly),'virtuoso-bif',
   'bif:contains must not depend on vector or search_excerpt support');
 assert.equal(f.createTextExcerptFactory(containsOnly),'plain-string',
   'excerpt generation must independently fall back when its own capabilities are unavailable');
 assert.equal(f.createTextExcerptFactory(virtuoso),'virtuoso-excerpt');
 assert.equal(f.createIriRankFactory(virtuoso),'virtuoso-iri-rank');
 assert.equal(f.createIriRankFactory(virtuosoWithoutRank),'lexical');
 assert.equal(f.createTextMatchFactory(graphdb),'portable-substring');
 assert.equal(f.createTextExcerptFactory(graphdb),'plain-string');
 assert.equal(f.createTextMatchFactory(undefined),'portable-substring');
 assert.equal(f.createIriRankExpressionFactory('DESC (<LONG::IRI_RANK>(?a))',virtuosoWithoutRank),'DESC (STR(?a))');
 assert.equal(f.createBifNamespaceFactory(virtuoso),'http://www.openlinksw.com/schemas/bif#');
 assert.equal(f.createBifNamespaceFactory(graphdb),null);
 const registry=f.createSparqlFragmentFactories(graphdb);
 assert.deepEqual(registry,{textMatch:'portable-substring',textExcerpt:'plain-string',iriRank:'lexical',stringFunctions:'sparql-1.1',regex:'sparql-1.1',aggregates:'sparql-1.1',geospatial:'sparql-1.1',dateTime:'sparql-1.1',numericCoercion:'sparql-1.1'});
});

test('FCT compiler consumes the selected Sheet profile and has portable text/excerpt paths',()=>{
 const compiler=read('src/lib/fct-sparql-translator.ts');
 assert.match(compiler,/createTextMatchFactory\(serverProfile\)/);
 assert.match(compiler,/createTextExcerptFactory\(serverProfile\)/);
 assert.match(compiler,/createIriRankExpressionFactory\(rawExpression, serverProfile\)/);
 assert.match(compiler,/CONTAINS/);
 assert.match(compiler,/http:\/\/www\.openlinksw\.com\/schemas\/bif#/);
 const transport=read('src/lib/client-query-cache.ts');
 assert.match(transport,/getCachedGraphServerCompilerProfile/);
 assert.match(transport,/x-maestro-graph-server-profile/);
 const route=read('src/app/proxy/api/fct/route.ts');
 assert.match(route,/x-maestro-graph-server-profile/);
 assert.match(route,/serverProfile, classTreeOverride\);/);
 assert.match(route,/"X-Maestro-Compiler-Profile": serverProfileStatus/);
 assert.match(route,/serverProfileStatus = "endpoint-mismatch"/);
 assert.match(route,/serverProfileStatus = "invalid"/);
 assert.match(transport,/"maestro-compiler-profile-delivery"/);
 const sheet=read('src/canvas/sheet/settings-pane.tsx');
 assert.match(sheet,/Virtuoso SPARQL compiler readiness/);
 assert.match(sheet,/Compiler received profile/);
 assert.match(sheet,/bif:contains full-text matching/);
 assert.match(sheet,/Profile endpoint mismatch/);
 assert.match(sheet,/Compiler rejected malformed profile/);
 assert.match(sheet,/Missing excerpt capabilities do not disable bif:contains/);
});

test('Sheet metadata probes and persists the canonical Virtuoso BIF namespace and verified rank capability',()=>{
 const metadata=read('src/lib/server-metadata.ts');
 assert.match(metadata,/PREFIX bif: <http:\/\/www\.openlinksw\.com\/schemas\/bif#>/);
 assert.match(metadata,/discoverGraphServerCompilerCapabilities/);
 assert.match(metadata,/SELECT \\?value WHERE \\{ \\?s \\?p \\?value \\. \\?value bif:contains/);
 assert.doesNotMatch(metadata,/EXISTS \\{ VALUES \\?value/);
 assert.match(metadata,/compilerCapabilities/);
 assert.match(metadata,/iriRank/);
 assert.doesNotMatch(metadata,/PREFIX bif: <bif:>/);
});

test('Virtuoso pragmas are emitted only for positively verified Sheet capabilities',()=>{
 const f=load('src/lib/sparql-fragment-factories.ts');
 const m=load('src/lib/virtuoso-query-pragmas.ts',{'./sparql-fragment-factories':f});
 const attrs={inference:'urn:rules', 'same-as':'SAME_AS_S', ifp:'IFP_S', sponger:'soft', 'sponger-on':'describe'};
 assert.deepEqual(m.buildVirtuosoPragmas(attrs,true),[]);
 const graphdb={endpoint:'https://g.example/sparql',software:{product:'GraphDB',version:'8.8.0'},capabilities:{iriRank:false,bifContains:false,bifVector:false,bifSearchExcerpt:false,inferenceRuleSets:[],sameAsValues:[],ifpValues:[],spongerModes:[],spongerOnModes:[],customInferenceRuleSets:false}};
 assert.deepEqual(m.buildVirtuosoPragmas(attrs,true,graphdb),[]);
 const virtuoso={endpoint:'https://v.example/sparql',software:{product:'Virtuoso',version:'07.20.3230'},capabilities:{iriRank:true,bifContains:true,bifVector:true,bifSearchExcerpt:true,inferenceRuleSets:['urn:rules'],sameAsValues:['SAME_AS_S'],ifpValues:['IFP_S'],spongerModes:['soft'],spongerOnModes:['describe'],customInferenceRuleSets:false}};
 const pragmas=m.buildVirtuosoPragmas(attrs,true,virtuoso);
 assert.deepEqual(pragmas.map(x=>x.name),['input:inference','input:same-as','input:ifp','get:soft']);
});

test('GraphDB identification uses the documented Ontotext SYSINFO pseudo-graph and never enables Virtuoso extensions',()=>{
 const metadata=read('src/lib/server-metadata.ts');
 assert.match(metadata,/FROM <http:\/\/www\.ontotext\.com\/SYSINFO>/);
 assert.match(metadata,/product: "GraphDB"/);
 assert.match(metadata,/compilerCapabilities: EMPTY_COMPILER_CAPABILITIES/);
 assert.match(metadata,/graphDbSoftware\(endpoint/);
});

test('Personal Perspective provider discovery explicitly declares mui prefix',()=>{
 const source=read('src/lib/personal-sparql-reads.ts');
 const start=source.indexOf('export function buildAnalysisDiscoverySparql');
 const end=source.indexOf('export function buildViewDiscoverySparql',start);
 assert.ok(start>=0 && end>start);
 assert.match(source.slice(start,end),/PREFIX[^\n]*mui:/);
});

test('FCT count, URI autocomplete, and Record perspectives all consume the selected Sheet profile',()=>{
 const count=read('src/lib/fct-count-sparql.ts');
 assert.match(count,/getCachedGraphServerCompilerProfile/);
 assert.match(count,/createTextMatchFactory\(state\.serverProfile\)/);
 assert.match(count,/isNumeric\(/);
 assert.doesNotMatch(count,/bif:isfinitenumeric|bif:trim/);
 const autocomplete=read('src/lib/uri-autocomplete-query.ts');
 assert.match(autocomplete,/getCachedGraphServerCompilerProfile\(endpoint\)/);
 assert.match(autocomplete,/createTextMatchFactory\(profile\)/);
 assert.match(autocomplete,/createIriRankFactory\(profile\)/);
 const record=read('src/lib/bnode/client-record.ts');
 assert.match(record,/getCachedGraphServerCompilerProfile/);
 assert.match(record,/serverProfile \?\? undefined/);
});

test('proxy accepts portable SPARQL 1.1 autocomplete without weakening bounded query validation',()=>{
 const route=read('src/app/proxy/api/sparql/route.ts');
 assert.match(route,/const mergedPortableAutocomplete = mergedAutocompleteShape/);
 assert.match(route,/mergedRankedAutocomplete \|\| mergedPortableAutocomplete/);
 assert.match(route,/!\\/\\bbif:\\|LONG::IRI_RANK\\/i\.test\(query\)/);
 assert.match(route,/candidateLimits\.length !== 1/);
});

test('GraphDB SYSINFO parser identifies vendor and extracts only an explicit semantic version',()=>{
 const {parseGraphDbSysInfo}=load('src/lib/graph-server-identification.ts');
 const turtle='@prefix sys: <http://www.ontotext.com/owlim/system#> . <http://www.ontotext.com/SYSINFO> sys:version "8.8.0" ; sys:buildNumber "build-123" .';
 assert.deepEqual(parseGraphDbSysInfo(turtle),{product:'GraphDB',version:'8.8.0',buildDate:'',build:'build-123'});
 const xml='<rdf:RDF xmlns:sys="http://www.ontotext.com/owlim/system#"><rdf:Description><sys:version>8.8.0</sys:version></rdf:Description></rdf:RDF>';
 assert.equal(parseGraphDbSysInfo(xml).version,'8.8.0');
 assert.equal(parseGraphDbSysInfo('<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/>'),null);
});
