const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const source=fs.readFileSync('src/lib/sparql-endpoint-timeout.ts','utf8');
const module={exports:{}};
new Function('module','exports',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module,module.exports);
const {sparqlEndpointTimeoutValue}=module.exports;

test('Wikidata Query Service v2 receives a unit-qualified timeout',()=>{
  assert.equal(sparqlEndpointTimeoutValue('https://query-next.wikidata.org/sparql',15000),'15000ms');
  assert.equal(sparqlEndpointTimeoutValue('https://query-scholarly-next.wikidata.org/sparql',15000),'15000ms');
});

test('legacy Wikidata and non-Wikidata endpoints retain millisecond integer timeout syntax',()=>{
  assert.equal(sparqlEndpointTimeoutValue('https://query.wikidata.org/sparql',15000),'15000');
  assert.equal(sparqlEndpointTimeoutValue('https://example.org/sparql',15000),'15000');
});

test('FCT, SPARQL, diagnostics and predicate analytics share endpoint-aware timeout serialization',()=>{
  const fct=fs.readFileSync('src/app/proxy/api/fct/route.ts','utf8');
  const sparql=fs.readFileSync('src/app/proxy/api/sparql/route.ts','utf8');
  const analytics=fs.readFileSync('src/lib/predicate-analytics-upstream.ts','utf8');
  assert.match(fct,/sparqlEndpointTimeoutValue\(endpoint, timeoutMs\)/);
  assert.match(sparql,/sparqlEndpointTimeoutValue\(sparqlUrl\.toString\(\), timeoutMs\)/);
  assert.match(sparql,/sparqlEndpointTimeoutValue\(sparqlUrl\.toString\(\),timeout\)/);
  assert.match(analytics,/sparqlEndpointTimeoutValue\(endpoint, timeoutMs\)/);
});
