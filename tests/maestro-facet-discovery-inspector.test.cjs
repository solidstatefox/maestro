const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const read = file => fs.readFileSync(file, 'utf8');
const addr = 'urn:personal/query@https://example.org/sparql-auth';
function fixture(failNumeric = false) {
  const reads = [], observed = [], failures = [];
  const imports = {
    '@/lib/constants/graphs': { GRAPH: {SHACL_POLICIES:'policies', ONTOLOGY_CACHE:'ontology'}, resolveGraph:(g,b)=>`${b}/${g}` },
    '@/lib/client-personal-sparql': {personalContext:async()=>({base:'urn:personal/query',addr}), selectPersonal:async(query,ctx,signal,source,authority,scope)=>{
      reads.push({query,addr:ctx.addr,scope});
      if(failNumeric && query.includes('NumericRangeFacetWidget')) throw Error('Numeric catalog unavailable');
      return [];
    }},
    '@/lib/maestro-client-logging':{browserLog:{warn(){}}},
    '@/lib/client-policy-approvals':{readClientPolicyApprovals:async()=>[]},
    '@/lib/client-provider-provenance':{writeClientProviderDiscovery:async()=>{throw Error('no discovery matches expected');}},
    '@/lib/client-record-shacl':{readClientShaclShapeTriples:async()=>[],validateClientShaclRows:async()=>({conforms:false})},
    '@/lib/maestro-ui-component-ids':{UI_COMPONENT:{personalPane:'urn:pane'}},
    '@/lib/virtuoso-numeric-coercion':{COERCIBLE_NUMERIC_MODE:'numeric',NUMERIC_LEXICAL_PATTERN:'pattern',NUMERIC_FACET_PROJECTION:'?facetNumber'},
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(read('src/lib/client-facet-providers.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>{if(!(id in imports))throw Error(id);return imports[id];},AbortController,console});
  const controller = new AbortController();
  const session = exports.createFacetProviderReadSession(controller.signal);
  const discover = (properties=['urn:property']) => exports.discoverClientFacetProviders({properties,queryXml:'<query/>',datatypeEvidence:{}},controller.signal,undefined,session,undefined,undefined,message=>failures.push(message),entry=>observed.push(entry));
  return {reads,observed,failures,controller,discover};
}
for (const failure of [false,true]) test(`catalog diagnostics retain exact personal queries on ${failure?'failed':'empty'} discovery`,async()=>{
  const f=fixture(failure), result=await f.discover();
  assert.equal(result.numeric.length+result.temporal.length+result.tags.length,0);
  assert.equal(f.reads.length,4);assert.equal(f.observed.length,4);
  assert.deepEqual(f.observed.map(x=>x.id).sort(),['calendar-datatype','calendar-path','numeric','tag-cloud']);
  for(const entry of f.observed){assert.equal(entry.addr,addr);assert.ok(f.reads.some(x=>x.query===entry.query&&x.addr===entry.addr&&x.scope.tab==='shared'&&x.scope.ribbon==='query'));}
  assert.equal(f.failures.length,failure?1:0);
  await f.discover();assert.equal(f.reads.length,4,'diagnostics must not replay cached reads');assert.equal(f.observed.length,8);
  f.controller.abort();await assert.rejects(f.discover(),/abort/i);assert.equal(f.observed.length,8);
});
test('no catalog observation for an inapplicable property list',async()=>{const f=fixture();await f.discover([]);assert.equal(f.reads.length,0);assert.equal(f.observed.length,0);});
test('inspector separates evidence and discovery from positive provider execution',()=>{
  const cards=read('src/canvas/left/personal-widget-cards.tsx'), hook=read('src/canvas/left/personal-date-facet.tsx'), inspector=read('src/canvas/utils/query-inspector.tsx');
  assert.match(cards,/return compileFctXmlToSparql\(inspectorXml\)\.datatypeEvidenceQuery/);
  assert.match(cards,/numericDomain = numericProvider \?/);
  assert.match(cards,/temporal\?\.participating\?\.has\(widget.uri\) \? temporal.discoveryQueries/);
  assert.match(cards,/discoveryQueries\.map\(item=>\(\{[^\n]+addr:item.addr,personalRead:true/);
  assert.match(hook,/scope && snapshot\.context\.requestKey === scope \? snapshot\.context\.discoveryQueries : \[\]/);
  assert.match(inspector,/executionScope\.tab === "shared" \? ctx\.addr/);
  assert.match(inspector,/selectPersonal\(displayedCode,ctx,operation.signal,source,"view",executionScope\)/);
});
