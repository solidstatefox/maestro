const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=path=>fs.readFileSync(path,'utf8');
function load(path){const m={exports:{}};new Function('module','exports','require',ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m,m.exports,()=>{throw Error('unexpected dependency')});return m.exports;}

test('SPARQL fragment factories require verified capabilities for every vendor extension',()=>{
 const f=load('src/lib/sparql-fragment-factories.ts');
 const virtuoso={endpoint:'https://v.example/sparql',software:{product:'Virtuoso',version:'07.20.3230'},capabilities:{iriRank:true,bifContains:true,bifVector:true,bifSearchExcerpt:true}};
 const virtuosoWithoutRank={...virtuoso,capabilities:{...virtuoso.capabilities,iriRank:false}};
 const graphdb={endpoint:'https://g.example/sparql',software:{product:'GraphDB Enterprise',version:'8.8.0'},capabilities:{iriRank:false,bifContains:false,bifVector:false,bifSearchExcerpt:false}};
 assert.equal(f.createTextMatchFactory(virtuoso),'virtuoso-bif');
 assert.equal(f.createTextExcerptFactory(virtuoso),'virtuoso-excerpt');
 assert.equal(f.createIriRankFactory(virtuoso),'virtuoso-iri-rank');
 assert.equal(f.createIriRankFactory(virtuosoWithoutRank),'lexical');
 assert.equal(f.createTextMatchFactory(graphdb),'portable-substring');
 assert.equal(f.createTextExcerptFactory(graphdb),'plain-string');
 assert.equal(f.createTextMatchFactory(undefined),'portable-substring');
 assert.equal(f.createIriRankExpressionFactory('DESC (<LONG::IRI_RANK>(?a))',virtuosoWithoutRank),'DESC (STR(?a))');
 assert.equal(f.createBifNamespaceFactory(virtuoso),'http://www.openlinksw.com/schemas/bif#');
 assert.equal(f.createBifNamespaceFactory(graphdb),null);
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
 assert.match(route,/serverProfile\);/);
});

test('Sheet metadata probes and persists the canonical Virtuoso BIF namespace and verified rank capability',()=>{
 const metadata=read('src/lib/server-metadata.ts');
 assert.match(metadata,/PREFIX bif: <http:\/\/www\.openlinksw\.com\/schemas\/bif#>/);
 assert.match(metadata,/discoverGraphServerCompilerCapabilities/);
 assert.match(metadata,/compilerCapabilities/);
 assert.match(metadata,/iriRank/);
 assert.doesNotMatch(metadata,/PREFIX bif: <bif:>/);
});
