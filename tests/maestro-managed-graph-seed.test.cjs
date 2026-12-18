const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const {webcrypto}=require('node:crypto');
const mui='gttp://ggg.maestro.ecosys/ns/ui#',rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#',sh='http://www.w3.org/ns/shacl#';
const prefix='https://example.test/home/user',base=prefix+'/query',graph=base+'/shacl/policies';
const provider='urn:seed:provider',shape='urn:seed:shape',template='urn:seed:template';
const named=value=>({termType:'NamedNode',value}),lit=value=>({termType:'Literal',value}),blank=value=>({termType:'BlankNode',value});
const triple=(s,p,o)=>({subject:named(s),predicate:named(p),object:o});
const stylesheet='<xsl:stylesheet version="3.0"/>';
const globalTriples=[triple(provider,rdf+'type',named(mui+'Provider')),triple(provider,mui+'accepts',named(shape)),triple(provider,mui+'widget',named(template)),triple(shape,sh+'class',named('http://www.w3.org/ns/dcat#DataService')),triple(template,rdf+'value',lit(stylesheet))];
const term=(value,type='uri')=>({value,type});
const row=(g,d)=>({graph:term(g),...(d?{digest:term(d,'literal')}:{})});
const binding=t=>({type:t.termType==='NamedNode'?'uri':t.termType==='BlankNode'?'bnode':'literal',value:t.value,...(t.datatype?{datatype:t.datatype.value}:{}),...(t.language?{'xml:lang':t.language}:{})});
const snapshot=triples=>[...triples.map(t=>({s:binding(t.subject),p:binding(t.predicate),o:binding(t.object)})),{total:term(String(triples.length),'literal')}];
const initSignal=new AbortController().signal;
const load=(file,imports={},globals={})=>{const mod={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;vm.runInNewContext(code,{module:mod,exports:mod.exports,require:id=>{if(id in imports)return imports[id];if(id==='../graph/graph-registry.json')return {default:{'state-machines':'{base}/state-machines','status':'{base}/status','shacl-policies':'{base}/shacl/policies','appbar':'{base}/appbar','bookmarks':'{base}#bookmarks','history':'{base}#history','ontology-cache':'{base}/ontology-cache','graphs':'{base}/graph','builder':'{base}/builder','void':'{base}/void','observations':'{base}/observations','server-status':'{base}/graph/server-status','kinds':'{base}/kinds','otc-transcoders':'{base}/otc/transcoders','policy-approvals':'{base}#policy-approvals','ontology':'{base}/ontology','graph-servers':'{base}/graph/servers','tensor':'{base}/tensor','index':'{base}/index'}};throw Error('Unexpected dependency '+id)},crypto:webcrypto,TextEncoder,AbortSignal,...globals},{filename:file});return mod.exports;};
function fixture({failRead=false,failWrite=false,failManagedDelete=false,wrongTemplate=false,tensor=false,builder=false,actual=[],incomplete=false,failAssetTimeoutOnce=false}={}) {
 const graph=tensor?base+'/tensor':builder?base+'/builder':base+'/shacl/policies';
 const triples=tensor?[triple('urn:seed:metric',rdf+'type',named(mui+'DistanceFunction')),triple('urn:seed:metric',mui+'tensorParameter',named('urn:seed:parameter')),triple('urn:seed:parameter',mui+'tensorParameterName',lit('scale'))]:builder?[]:globalTriples;
 const calls=[],writes=[],fetches=[];let marker='',desired='',invalidations=0,assetTimedOut=false;
 const session={username:'user',graphPrefix:prefix};
 const ctx={session,base,addr:base+'@https://example.test/sparql-auth'};
 const registry={SHACL_POLICIES:'shacl/policies',ONTOLOGY_CACHE:'ontology-cache',STATE_MACHINES:'state-machines',OTC_TRANSCODERS:'otc/transcoders',GRAPHS:'graphs',TENSOR:'tensor'};
 const doc={file:builder?'sparql/builders.ttl':'example.ttl',destination:tensor?'tensor':builder?'builder':'shacl-policies',digest:'sha256:'+'a'.repeat(64),triples};
 const guard=load('src/lib/personal-update-graph-guard.ts',{'../constants':load('src/constants.ts')});
 const readGuard=load('src/lib/sparql-read-guard.ts');
 const api=load('src/lib/client-graph-seed.ts',{
  '../constants':load('src/constants.ts'),
  '@/constants':load('src/constants.ts'),
  '@/lib/constants/graphs':{GRAPH:registry,resolveGraph:(k,b)=>b+'/'+k},
  '@/lib/client-personal-sparql':{personalContext:async()=>ctx,
   selectPersonal:async(query,context,signal,source,authority,scope)=>{assert.ok(["personal-initialization","view"].includes(authority));if(authority==="view")assert.deepEqual(scope,{tab:"view",ribbon:"perspectives:gttp://ggg.maestro.ui/provider/resemblance"});assert.equal(context,ctx);signal?.throwIfAborted();assert.ok(readGuard.isBoundedReadOnlySparql(query,100000));calls.push(source);if(failRead)throw Error('read failed');
    return [row(graph,marker)];},
   updatePersonal:async(update,signal,_bookmark,source,expectedSession,authority,scope)=>{assert.ok(["personal-initialization","view"].includes(authority));if(authority==="view")assert.deepEqual(scope,{tab:"view",ribbon:"perspectives:gttp://ggg.maestro.ui/provider/resemblance"});assert.equal(expectedSession,session);signal?.throwIfAborted();calls.push(source);writes.push(update);const inspected=guard.inspectPersonalUpdateGraphs(update);assert.ok(!inspected.hasImplicitGraph);assert.ok(inspected.graphs.every(g=>g===graph));assert.ok(guard.hasExplicitPersonalUpdateTemplates(inspected.structure));if(update.startsWith('CLEAR GRAPH'))assert.match(update,/^CLEAR GRAPH <.*>$/);if(failWrite)throw Error('write failed');if(failManagedDelete&&update.startsWith('DELETE')&&!update.includes(mui+'seedDigest'))throw Error('Personal SPARQL HTTP 401');if(update.startsWith('INSERT DATA')&&update.includes(mui+'seedDigest'))marker=desired;}
  },
  '@/lib/status-machine-client':{invalidateClientStatusMachines:()=>invalidations++},
  '@/lib/bnode':{createBlankNodeLabelAllocator:()=>{const labels=new Map();return x=>{if(!labels.has(x))labels.set(x,`m${labels.size}`);return labels.get(x);};}},
  '@/lib/personal-status-vocabulary':{MUI_NS:mui},
  '@/lib/personal-auth':{graphForPrefix:p=>p+'/query',loadPersonalAuthSession:async()=>session},
  '@/lib/graph-seed-content-digest':load('src/lib/graph-seed-content-digest.ts'),
 },{fetch:async url=>{fetches.push(url);if(failAssetTimeoutOnce&&!assetTimedOut&&url.endsWith('a'.repeat(64)+'.json')){assetTimedOut=true;const error=new Error('signal timed out');error.name='TimeoutError';throw error;}return {ok:true,json:async()=>url.endsWith('manifest.json')?[{file:doc.file,destination:doc.destination,asset:'a'.repeat(64)+'.json'}]:doc};}});
 return {api,calls,writes,fetches,async prepare(){const plan=await api.preparePersonalSeed(prefix);desired=plan.desired.get(graph);return plan;},async prepareTensor(){const plan=await api.preparePersonalTensorSeed(prefix);desired=plan.desired.get(graph);return plan;},setMarker:value=>marker=value,invalidations:()=>invalidations};
}

test('changed graph is cleared once, then fully reinserted in bounded batches and marked',async()=>{
 const f=fixture(),plan=await f.prepare();
 const result=await f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]);
 assert.deepEqual([...result.changedGraphs],[graph]);
 assert.equal(f.writes[0],`CLEAR GRAPH <${graph}>`);
 assert.ok(f.writes.slice(1,-1).every(q=>q.startsWith('INSERT DATA')));
 assert.ok(f.writes.at(-1).includes(mui+'seedDigest'));
 assert.equal(f.writes.filter(q=>q.startsWith('CLEAR GRAPH')).length,1);
 assert.ok(!f.calls.includes('GraphSeed:ReadDefinitions'));
 assert.ok(!f.calls.includes('GraphSeed:VerifyDefinitions'));
 assert.equal(f.calls.at(-1),'GraphSeed:VerifyDigests');
});
test('unchanged digest skips all graph writes',async()=>{
 const f=fixture(),plan=await f.prepare();f.setMarker(plan.desired.get(graph));
 const result=await f.api.seedPersonalGraphs(initSignal,plan,[row(graph,plan.desired.get(graph))]);
 assert.equal(result.changedGraphs.length,0);assert.equal(f.writes.length,0);
});
test('replacement planner preserves blank-node trees as atomic insert units',async()=>{
 const f=fixture(),plan=await f.prepare();
 plan.documents[0].triples=[triple(shape,sh+'property',blank('root')),
  {subject:blank('root'),predicate:named(sh+'path'),object:named('urn:seed:path')}];
 const result=f.api.managedSeedUpdates(plan,graph);
 assert.equal(result.clear,`CLEAR GRAPH <${graph}>`);
 assert.equal(result.inserts.length,1);
 assert.match(result.inserts[0],/_:m0/);
 assert.match(result.inserts[0],/urn:seed:path/);
});
test('replacement insert batching stays within 1500 physical lines',async()=>{
 const f=fixture(),plan=await f.prepare();
 plan.documents[0].triples=Array.from({length:3001},(_,i)=>triple(`urn:seed:item:${i}`,mui+'value',lit(String(i))));
 const updates=f.api.managedSeedUpdates(plan,graph).inserts;
 assert.equal(updates.length,3);
 const counts=updates.map(update=>update.split('\\n').filter(line=>line.trim().endsWith(' .')).length);
 assert.deepEqual(counts,[1498,1498,5]);
 assert.ok(updates.every(update=>update.split('\\n').length<=1500));
});
test('Tensor replacement is scoped to the approved View graph and skips unchanged digests',async()=>{
 const f=fixture({tensor:true}),scope={tab:'view',ribbon:'perspectives:gttp://ggg.maestro.ui/provider/resemblance'};
 const plan=await f.prepareTensor();const result=await f.api.ensurePersonalTensorSeed(initSignal,scope);
 assert.equal(result.changedGraphs[0],base+'/tensor');
 assert.ok(f.writes[0].includes(base+'/tensor'));
 assert.ok(f.writes[0].startsWith('CLEAR GRAPH'));
 assert.ok(!f.calls.includes('GraphSeed:ReadDefinitions'));
});
test('replacement refuses oversized atomic RDF units before any write',async()=>{
 const f=fixture(),plan=await f.prepare();
 plan.documents[0].triples=[triple(template,rdf+'value',lit('x'.repeat(2_000_001)))];
 await assert.rejects(f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]),/atomic SPARQL limit/);
 assert.equal(f.writes.length,0);
});
