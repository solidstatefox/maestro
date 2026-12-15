const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const VFCT = 'https://vos.openlinksw.com/owiki/wiki/VOS/VirtFacetBrowserAPIs#';
const MUI = 'gttp://ggg.maestro.ecosys/ns/ui#';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const SH = 'http://www.w3.org/ns/shacl#';
const root = 'urn:test:visit/query', historyId = 'urn:test:visit';
const xml = '<query><text>Napoleon</text><view type="text"/></query>';
const policy = 'urn:test:policies', history = 'urn:test:history';
const uri = value => ({type:'uri',value});
const literal = value => ({type:'literal',value});
const row = (provider,shape,envelope) => ({provider:uri(provider),shape:uri(shape),envelope:literal(envelope)});
const kanban = 'gttp://ggg.maestro.ui/provider/kanban', resemblance = 'gttp://ggg.maestro.ui/provider/resemblance';
const candidates = [row(kanban,'urn:test:kanban-shape','0'),row(resemblance,'urn:test:resemblance-shape','0'),row('urn:test:enveloped','urn:test:envelope-shape','1')];
const source = readFileSync('src/lib/client-query-shacl.ts','utf8');
const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
// This isolates the real discovery orchestration. The SHACL validator double
// records its explicit focus; conformance is supplied by the test, not invented
// by the production candidate SELECT. Live Virtuoso is a separate smoke check.
function harness(providerRows=candidates,{rejectShapes=[],providerFailure,controller=new AbortController()}={}) {
  const calls=[], focuses=[];
  const context={base:'urn:test:base',session:'test'};
  const namedNode=value=>({termType:'NamedNode',value});
  const rdf={namedNode,blankNode:value=>({termType:'BlankNode',value}),literal:value=>({termType:'Literal',value}),dataset:()=>new Set(),quad:(subject,predicate,object)=>({subject,predicate,object})};
  class Validator {
    constructor(shapes){this.shapes=shapes;}
    async validate(data){
      const explicit=[...this.shapes].find(q=>q.predicate.value===SH+'targetNode');
      assert.ok(explicit); focuses.push({shape:explicit.subject.value,focus:explicit.object.value,data:[...data]});
      return {conforms:!rejectShapes.includes(explicit.subject.value),results:[],dataset:[]};
    }
  }
  class Writer {addQuads(){} end(cb){cb(null,'');}}
  const imports={
    '@/lib/constants/graphs':{GRAPH:{HISTORY:history,SHACL_POLICIES:policy},resolveGraph:g=>g},
    '@zazuko/env':rdf,'rdf-validate-shacl':Validator,n3:{Writer},
    '@/lib/shacl-prepared-cache':{
      validateWithPreparedShaclValidator:async(_key,build,validate)=>validate(new Validator(build())),
      personalShaclCacheScope:()=> 'test-session',
    },
    '@/lib/policy-registry':{getOrLoadPolicyRegistry:async(_kind,_identity,_key,loader,signal)=>loader(signal??new AbortController().signal)},
    '@/lib/bnode':{createBlankNodeLabelAllocator:()=>name=>name},
    '@/lib/history-query-rdf':{VFCT},
    '@/lib/shacl-shape-batch':{readShapeBatches:async(_graph,shapes)=>new Map(shapes.map(shape=>[shape,{rows:[]}]))},
    '@/lib/client-personal-sparql':{personalContext:async()=>context,selectPersonal:async(query,_ctx,signal,component)=>{
      signal.throwIfAborted(); calls.push({query,component});
      switch(component){
        case 'QueryContextValidation:History':return [{root:uri(root),xml:literal(xml)}];
        case 'QueryContextValidation:Data':return [
          {s:uri(root),p:uri(RDF+'type'),o:uri(VFCT+'query')},
          {s:uri(root),p:uri(VFCT+'child'),o:uri(root+'/view')},
          {s:uri(root+'/view'),p:uri(RDF+'type'),o:uri(VFCT+'view')},
        ];
        case 'QueryContextValidation:Targets':return [{shape:uri('urn:test:general')}];
        case 'QueryContextValidation:Providers':if(providerFailure)throw providerFailure;return providerRows;
        default:throw Error('Unexpected component: '+component);
      }
    }},
  };
  const module={exports:{}};
  vm.runInNewContext(js,{module,exports:module.exports,require:id=>{if(!(id in imports))throw Error('Unexpected import '+id);return imports[id];},AbortSignal,Set,Map,Promise});
  return {calls,focuses,run:()=>module.exports.validateCurrentHistoryQuery(historyId,xml,controller.signal),runProviders:()=>module.exports.discoverCurrentHistoryQueryProviders(historyId,xml,controller.signal)};
}
test('candidate discovery uses positive UNION branches in exact named graphs and one grouped row per shape',async()=>{
  const h=harness(); await h.run();
  const q=h.calls.find(c=>c.component==='QueryContextValidation:Providers').query;
  assert.match(q,/MAX\(\?envelopeFlag\) AS \?envelope/);
  assert.match(q,/GRAPH <urn:test:policies> \{ \?provider a mui:Provider ; mui:accepts \?shape/);
  assert.match(q,/\?shape a mui:InputShape ; sh:property\/sh:path \?contextPath/);
  assert.match(q,/VALUES \?contextPath \{ mui:query mui:focus \}/);
  assert.match(q,/VALUES \?envelopeFlag \{ 1 \}/);assert.match(q,/VALUES \?envelopeFlag \{ 0 \}/);
  for(const p of ['targetClass','class'])assert.match(q,new RegExp(`\\?shape sh:${p} vfct:query`));
  assert.match(q,/\?shape sh:targetNode <urn:test:visit\/query>/);
  assert.match(q,/GRAPH <urn:test:history> \{ <urn:test:visit\/query> \?p \?o/);
  assert.match(q,/GRAPH <urn:test:history> \{ \?s \?p <urn:test:visit\/query>/);
  assert.match(q,/GROUP BY \?provider \?shape ORDER BY \?provider \?shape LIMIT 101$/);
  assert.doesNotMatch(q,/EXISTS|\?envelope\s*\|\|/);
  assert.doesNotMatch(q,/kanban|resemblance/i);
});
test('direct query providers validate the persisted root; envelope providers validate the actual query and focus',async()=>{
  const h=harness();const result=await h.run();
  assert.deepEqual(Array.from(result.queryProviders),[kanban,resemblance,'urn:test:enveloped']);
  for(const name of ['urn:test:kanban-shape','urn:test:resemblance-shape'])assert.equal(h.focuses.find(x=>x.shape===name).focus,root);
  const e=h.focuses.find(x=>x.shape==='urn:test:envelope-shape');assert.equal(e.focus,root+'/provider-input');
  for(const p of ['query','focus'])assert.ok(e.data.some(q=>q.subject.value===e.focus&&q.predicate.value===MUI+p&&q.object.value===root));
});
test('all applicable input shapes must conform; an envelope cannot override a failed direct shape',async()=>{
  const extra=row(kanban,'urn:test:extra-shape','1');
  const h=harness([...candidates,extra],{rejectShapes:[extra.shape.value]});
  const result=await h.run();assert.deepEqual(Array.from(result.queryProviders),[resemblance,'urn:test:enveloped']);
});
test('candidate ceiling and transport errors fail closed instead of publishing a partial match set',async()=>{
  await assert.rejects(harness(Array.from({length:101},(_,i)=>row('urn:test:p'+i,'urn:test:s'+i,'0'))).run(),/discovery incomplete/);
  await assert.rejects(harness([],{providerFailure:Error('incomplete response')}).run(),/incomplete response/);
});

test('provider discovery prepares History RDF and checks provider inputs without waiting for Query conformance',async()=>{
  const h=harness();const result=await h.runProviders();
  assert.deepEqual(Array.from(result.queryProviders),[kanban,resemblance,'urn:test:enveloped']);
  assert.equal(h.calls.some(call=>call.component==='QueryContextValidation:Targets'),false);
  assert.equal(h.calls.some(call=>call.component==='QueryContextValidation:Providers'),true);
});
