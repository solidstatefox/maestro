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
   selectPersonal:async(query,context,signal,source,authority,scope)=>{assert.ok(["personal-initialization","view"].includes(authority));if(authority==="view")assert.deepEqual(scope,{tab:"view",ribbon:"perspectives:gttp://ggg.maestro.ui/provider/resemblance"});assert.equal(context,ctx);signal?.throwIfAborted();assert.ok(readGuard.isBoundedReadOnlySparql(query,100000));calls.push(source);if(source==='GraphSeed:ReadDefinitions'||source==='GraphSeed:VerifyDefinitions'){assert.match(query,/COUNT\(\*\)[\s\S]*UNION/);assert.doesNotMatch(query,/FILTER| IN \(/);assert.ok(query.length<512);}if(failRead)throw Error('read failed');
    if(source==='GraphSeed:ReadDefinitions')return incomplete?[{total:term('999','literal')}]:snapshot(actual);
    if(source==='GraphSeed:VerifyDefinitions')return snapshot([...triples,...(!tensor?[triple(provider,mui+'implementationDigest',lit(doc.digest))]:[])].map(t=>wrongTemplate&&t.predicate.value===rdf+'value'?{...t,object:lit('stale RecordProject')}:t));
    return [row(graph,marker)];},
   updatePersonal:async(update,signal,_bookmark,source,expectedSession,authority,scope)=>{assert.ok(["personal-initialization","view"].includes(authority));if(authority==="view")assert.deepEqual(scope,{tab:"view",ribbon:"perspectives:gttp://ggg.maestro.ui/provider/resemblance"});assert.equal(expectedSession,session);signal?.throwIfAborted();calls.push(source);writes.push(update);const inspected=guard.inspectPersonalUpdateGraphs(update);assert.ok(!inspected.hasImplicitGraph);assert.ok(inspected.graphs.every(g=>g===graph));assert.ok(guard.hasExplicitPersonalUpdateTemplates(inspected.structure));assert.doesNotMatch(update,/CLEAR\s/);if(failWrite)throw Error('write failed');if(failManagedDelete&&update.startsWith('DELETE')&&!update.includes(mui+'seedDigest'))throw Error('Personal SPARQL HTTP 401');if(update.startsWith('DELETE DATA')&&update.includes(mui+'seedDigest'))marker='';if(update.startsWith('INSERT DATA')&&update.includes(mui+'seedDigest'))marker=desired;}
  },
  '@/lib/status-machine-client':{invalidateClientStatusMachines:()=>invalidations++},
  '@/lib/bnode':{createBlankNodeLabelAllocator:()=>{const labels=new Map();return x=>{if(!labels.has(x))labels.set(x,`m${labels.size}`);return labels.get(x);};}},
  '@/lib/personal-status-vocabulary':{MUI_NS:mui},
  '@/lib/personal-auth':{graphForPrefix:p=>p+'/query',loadPersonalAuthSession:async()=>session},
  '@/lib/graph-seed-content-digest':load('src/lib/graph-seed-content-digest.ts'),
 },{fetch:async url=>{fetches.push(url);if(failAssetTimeoutOnce&&!assetTimedOut&&url.endsWith('a'.repeat(64)+'.json')){assetTimedOut=true;const error=new Error('signal timed out');error.name='TimeoutError';throw error;}return {ok:true,json:async()=>url.endsWith('manifest.json')?[{file:doc.file,destination:doc.destination,asset:'a'.repeat(64)+'.json'}]:doc};}});
 return {api,calls,writes,fetches,async prepare(){const plan=await api.preparePersonalSeed(prefix);desired=plan.desired.get(graph);return plan;},async prepareTensor(){const plan=await api.preparePersonalTensorSeed(prefix);desired=plan.desired.get(graph);return plan;},setMarker:value=>marker=value,invalidations:()=>invalidations};
}
test('graph seed refuses work without the personal-initialization XState signal',async()=>{
 const {api,prepare}=fixture();const plan=await prepare();
 await assert.rejects(api.seedPersonalGraphs(undefined,plan),/XState signal/);
});
test('resource-IRI migration advances the managed seed strategy digest',async()=>{
 const f=fixture(),plan=await f.prepare();
 const legacy=await load('src/lib/graph-seed-content-digest.ts').destinationSeedDigest([{file:'example.ttl',digest:'sha256:'+'a'.repeat(64)}],'managed-definition-slots-v1');
 assert.notEqual(plan.desired.get(graph),legacy,'existing blank-node seed markers must not skip the IRI migration');
});
test('seed digest SELECT distinguishes a missing marker from missing evidence',async()=>{
 const {api,prepare}=fixture();const plan=await prepare();assert.match(plan.query,/SELECT \?graph \?digest WHERE \{ VALUES \?graph/);assert.match(plan.query,/OPTIONAL/);
 assert.equal(api.parseSeedDigests([row(graph)],[graph]).get(graph),'');
 assert.throws(()=>api.parseSeedDigests([],[graph]),/Incomplete/);
 assert.throws(()=>api.parseSeedDigests([row(graph),row(graph)],[graph]),/conflicting/);
 assert.throws(()=>api.parseSeedDigests([row(graph,'not-a-digest')],[graph]),/Invalid/);
});
test('initial authenticated rows are reused; empty graph needs one data INSERT and a verified marker',async()=>{
 const f=fixture(),plan=await f.prepare();const result=await f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]);
 assert.equal(result.revision,plan.revision);assert.deepEqual([...result.changedGraphs],[graph]);assert.equal(f.invalidations(),1);
 assert.ok(!f.calls.includes('GraphSeed:CheckDigests'));assert.equal(f.writes.length,2);assert.ok(f.writes.every(q=>q.startsWith('INSERT DATA')));
 assert.match(f.writes[0],/implementationDigest/);assert.ok(!f.writes[0].includes('urn:user:provider'));
 assert.ok(f.calls.indexOf('GraphSeed:VerifyDefinitions')<f.calls.lastIndexOf('GraphSeed:Synchronize'));assert.equal(f.calls.at(-1),'GraphSeed:VerifyDigests');
 f.writes.length=0;f.calls.length=0;const unchanged=await f.api.seedPersonalGraphs(initSignal,plan);assert.equal(unchanged.changedGraphs.length,0);assert.equal(f.writes.length,0);assert.deepEqual(f.calls,['GraphSeed:CheckDigests']);
});
test('matching definitions with missing digest require marker only',async()=>{
 const actual=[...globalTriples,triple(provider,mui+'implementationDigest',lit('sha256:'+'a'.repeat(64)))];
 const f=fixture({actual}),plan=await f.prepare();await f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]);
 assert.equal(f.writes.length,1);assert.match(f.writes[0],/seedDigest/);assert.ok(!f.calls.includes('GraphSeed:VerifyDefinitions'));
});
test('legacy blank-node resources are replaced with stable IRIs while unmanaged predicates stay untouched',async()=>{
 const f=fixture(),plan=await f.prepare();
 const prop=sh+'property',path=sh+'path',icon=mui+'icon';
 const want=[triple(shape,prop,blank('local')), {subject:blank('local'),predicate:named(path),object:named('urn:seed:path')},triple(provider,icon,lit('diagram-sankey'))];
 plan.documents[0].triples=want;
 const actual=[triple(shape,prop,blank('remote')), {subject:blank('remote'),predicate:named(path),object:named('urn:seed:path')},triple(provider,icon,lit('old')),triple(provider,'urn:user:note',lit('preserve'))];
 const result=f.api.managedSeedUpdates(plan,graph,snapshot(actual));
 assert.equal(result.deletes.length,2);assert.ok(result.deletes.some(q=>q.startsWith('DELETE DATA')&&q.includes('"old"')));assert.ok(result.deletes.some(q=>q.includes('FILTER(isBlank(?o))')));
 assert.ok(result.inserts.length>=2);const inserts=result.inserts.join('\\n');assert.match(inserts,/gttp:\/\/ggg\.maestro\.ecosys\/ids\/graph-seed\/example\.ttl#local/);assert.match(inserts,/shacl#path/);assert.doesNotMatch(inserts,/_:|urn:user:note|UNION|VALUES/);
});
test('multiple source blank nodes receive distinct deterministic resource IRIs',async()=>{
 const f=fixture(),plan=await f.prepare();const prop=sh+'property',path=sh+'path';
 const b=(id,value)=>[triple(shape,prop,blank(id)),{subject:blank(id),predicate:named(path),object:named(value)}];
 plan.documents[0].triples=[...b('local1','urn:one'),...b('local2','urn:two')];
 const result=f.api.managedSeedUpdates(plan,graph,snapshot([]));
 assert.equal(result.deletes.length,0);assert.equal(result.inserts.length,4);const updates=result.inserts.join('\\n');
 assert.match(updates,/ids\/graph-seed\/example\.ttl#local1/);assert.match(updates,/ids\/graph-seed\/example\.ttl#local2/);
 assert.match(updates,/urn:one/);assert.match(updates,/urn:two/);assert.doesNotMatch(updates,/_:/);
 const again=f.api.managedSeedUpdates(plan,graph,snapshot([]));assert.deepEqual(again.inserts,result.inserts,'resource IDs are stable across seed runs');
});
test('stale blank link is detached only at its managed slot; no remote blank IDs are used',async()=>{
 const f=fixture(),plan=await f.prepare();const prop=sh+'property',path=sh+'path';
 plan.documents[0].triples=[triple(shape,prop,blank('local')),{subject:blank('local'),predicate:named(path),object:named('urn:expected')}];
 const result=f.api.managedSeedUpdates(plan,graph,snapshot([triple(shape,prop,blank('remote')),{subject:blank('remote'),predicate:named(path),object:named('urn:wrong')}]));
 assert.equal(result.deletes.length,1);assert.match(result.deletes[0],/FILTER\(isBlank\(\?o\)\)/);assert.doesNotMatch(result.deletes[0],/remote|UNION|VALUES/);assert.match(result.inserts.join('\\n'),/ids\/graph-seed\/example\.ttl#local/);assert.match(result.inserts.join('\\n'),/urn:expected/);assert.doesNotMatch(result.inserts.join('\\n'),/_:/);
});

test('GraphSeed skolemizes source nodes into stable resource IDs and never serializes blank nodes',async()=>{
 const f=fixture(),plan=await f.prepare(),hydra='http://www.w3.org/ns/hydra/core#';
 plan.documents[0].triples=[
  triple('urn:seed:server',hydra+'search',blank('m0')),
  {subject:blank('m0'),predicate:named(rdf+'type'),object:named(hydra+'IriTemplate')},
  {subject:blank('m0'),predicate:named(hydra+'mapping'),object:blank('m1')},
  {subject:blank('m1'),predicate:named(hydra+'variable'),object:lit('timeout')},
 ];
 const result=f.api.managedSeedUpdates(plan,graph,snapshot([]));
 const updates=result.inserts.join('\\n');
 assert.match(updates,/gttp:\/\/ggg\.maestro\.ecosys\/ids\/graph-seed\/example\.ttl#m0/);
 assert.match(updates,/gttp:\/\/ggg\.maestro\.ecosys\/ids\/graph-seed\/example\.ttl#m1/);
 assert.doesNotMatch(updates,/_:/);
 assert.equal((updates.match(/#m0/g)||[]).length,3,'the same source node ID is reused in every reference');
 const repeat=f.api.managedSeedUpdates(plan,graph,snapshot([]));assert.deepEqual(repeat.inserts,result.inserts);
});

test('401 stops immediately without reinsertion or completion marker',async()=>{
 const f=fixture({failManagedDelete:true,actual:[triple(template,rdf+'value',lit('obsolete'))]}),plan=await f.prepare();
 await assert.rejects(f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]),/HTTP 401/);
 assert.equal(f.writes.length,1);assert.match(f.writes[0],/^DELETE DATA/);
 assert.ok(!f.calls.includes('GraphSeed:VerifyDefinitions'));assert.ok(!f.calls.includes('GraphSeed:VerifyDigests'));assert.equal(f.invalidations(),0);
});
test('truncated definition snapshots cause no writes',async()=>{
 const f=fixture({incomplete:true}),plan=await f.prepare();await assert.rejects(f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]),/Incomplete managed definition/);assert.equal(f.writes.length,0);
});
test('failed, incomplete or cancelled reads never cause graph writes',async()=>{
 const f=fixture({failRead:true}),plan=await f.prepare();await assert.rejects(f.api.seedPersonalGraphs(initSignal,plan),/read failed/);assert.equal(f.writes.length,0);
 await assert.rejects(f.api.seedPersonalGraphs(initSignal,plan,[]),/Incomplete/);assert.equal(f.writes.length,0);
 const controller=new AbortController();controller.abort();await assert.rejects(f.api.seedPersonalGraphs(controller.signal,plan,[row(graph)]));assert.equal(f.writes.length,0);
});
test('failed updates and wrong remote template prevent completion marker',async()=>{
 for(const [options,pattern] of [[{failWrite:true},/write failed/],[{wrongTemplate:true},/verification failed/]]){
  const f=fixture(options),plan=await f.prepare();await assert.rejects(f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]),pattern);
  assert.ok(!f.writes.some(q=>q.startsWith('INSERT DATA')&&q.includes(mui+'seedDigest')));assert.equal(f.invalidations(),0);
 }
});

 
test('Tensor seed assets are not fetched by startup preparation and load only on Tensor registry demand',async()=>{
 const f=fixture({tensor:true});const startup=await f.prepare();
 assert.equal(startup.documents.length,0);assert.equal(f.fetches.filter(url=>!url.endsWith('manifest.json')).length,0);
 const loaded=await f.api.readBrowserSeedTriples('tensor',initSignal);assert.equal(loaded.length,3);
 assert.equal(f.fetches.filter(url=>!url.endsWith('manifest.json')).length,1);
});
test('Tensor seed synchronization uses the approved Resemblance View mount, not personal initialization',async()=>{
 const f=fixture({tensor:true}),scope={tab:'view',ribbon:'perspectives:gttp://ggg.maestro.ui/provider/resemblance'};
 await f.prepareTensor();
 const result=await f.api.ensurePersonalTensorSeed(initSignal,scope);
 assert.equal(result.changedGraphs.length,1);assert.equal(result.changedGraphs[0],base+'/tensor');assert.ok(f.calls.includes('GraphSeed:CheckDigests'));
 assert.ok(f.calls.includes('GraphSeed:ReadDefinitions'));assert.ok(f.calls.includes('GraphSeed:VerifyDefinitions'));
 assert.ok(f.writes.every(update=>update.includes(base+'/tensor')));assert.equal(f.invalidations(),0);
});

test('the distributed provider RDF includes DCAT and the independent EU Perspective literal',()=>{
  const rdf=fs.readFileSync('graph/maestro-widget-providers.ttl','utf8');
  assert.match(rdf,/mui:accepts <gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/entrypoint-input>,\s*<gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/dcat-service-input>,\s*<gttp:\/\/ggg\.maestro\.ecosys\/shacl\/provider\/dcat-distribution-input>/);
  const eu=fs.readFileSync('graph/eu-data/provider.ttl','utf8');
  const perspective=eu.match(/<gttp:\/\/ggg\.maestro\.ecosys\/eu-data\/widget#Perspective>\s+a[\s\S]*?(?:rdf:value|mui:templateContent)\s+"""([\s\S]*?)"""/);
  assert.ok(perspective,'Perspective has its own stylesheet');
  assert.match(perspective[1],/xsl:stylesheet/);assert.doesNotMatch(perspective[1],/RecordProject/);
});

test('Tensor uses the same cached assets, managed slots, actual verification and digest skip',async()=>{
 const f=fixture({tensor:true}),graph=base+'/tensor',plan=await f.prepareTensor();
 const loaded=await f.api.readBrowserSeedTriples('tensor',initSignal);assert.equal(loaded.length,3);
 const result=await f.api.seedPersonalGraphs(initSignal,plan,[row(graph)]);assert.deepEqual([...result.changedGraphs],[graph]);assert.ok(f.calls.includes('GraphSeed:VerifyDefinitions'));assert.ok(f.writes.every(q=>!q.includes('CLEAR GRAPH')));assert.ok(f.writes.some(q=>q.includes('urn:seed:parameter')));
 f.writes.length=0;f.calls.length=0;const unchanged=await f.api.seedPersonalGraphs(initSignal,plan);assert.equal(unchanged.changedGraphs.length,0);assert.equal(f.writes.length,0);
});

 test('graph-local snapshot includes unmanaged subjects but only reconciles managed slots',async()=>{
 const f=fixture(),plan=await f.prepare();
 const actual=[...globalTriples,triple(provider,mui+'implementationDigest',lit('sha256:'+'a'.repeat(64))),triple('urn:user:unmanaged',rdf+'value',lit('preserve'))];
 const rows=snapshot(actual);const result=f.api.managedSeedUpdates(plan,graph,rows);
 assert.equal(result.deletes.length,0);assert.equal(result.inserts.length,0);
 assert.throws(()=>f.api.managedSeedUpdates(plan,graph,rows.slice(0,-1)),/count/);
 assert.throws(()=>f.api.managedSeedUpdates(plan,graph,[...rows,rows.at(-1)]),/count/);
 assert.throws(()=>f.api.managedSeedUpdates(plan,graph,rows.slice(1)),/Incomplete/);
 });

 test('large RDF stylesheet supports insertion, replacement and deletion under the same UTF-8 limit',async()=>{
 const f=fixture(),plan=await f.prepare(),guard=load('src/lib/personal-update-graph-guard.ts',{'../constants':load('src/constants.ts')}),max=load('src/constants.ts').SPARQL_UPDATE_MAX_BYTES;
 const old=triple(template,rdf+'value',lit('<xsl:stylesheet>'+ 'é漢'.repeat(42000)+'</xsl:stylesheet>'));
 const next=triple(template,rdf+'value',lit(old.object.value.replace('stylesheet','stylesheet version="3.0"')));
 plan.documents[0].triples=[next];
 const inserted=f.api.managedSeedUpdates(plan,graph,snapshot([]));
 const replaced=f.api.managedSeedUpdates(plan,graph,snapshot([old]));
 assert.equal(replaced.deletes.length,1);assert.equal(replaced.inserts.length,1);
 assert.match(replaced.deletes[0],/^DELETE DATA/);assert.match(replaced.deletes[0],/é漢/);
 assert.equal(replaced.inserts[0],inserted.inserts[0]);
 for(const q of [...inserted.inserts,...replaced.deletes,...replaced.inserts]){
   const bytes=Buffer.byteLength(q);assert.ok(bytes>95000&&bytes<=max);
   assert.equal(guard.personalUpdateLengthLimit(q,base+'#bookmarks'),max);
   const checked=guard.inspectPersonalUpdateGraphs(q);assert.equal(checked.hasImplicitGraph,false);assert.ok(checked.graphs.every(g=>g===graph));assert.ok(guard.hasExplicitPersonalUpdateTemplates(checked.structure));
 }
 const huge=triple(template,rdf+'value',lit('漢'.repeat(Math.ceil(max/3))));
 plan.documents[0].triples=[huge];assert.throws(()=>f.api.managedSeedUpdates(plan,graph,snapshot([])),/atomic SPARQL limit/);
 plan.documents[0].triples=[next];assert.throws(()=>f.api.managedSeedUpdates(plan,graph,snapshot([huge])),/atomic SPARQL limit/);
 });

 test('managed batches include full syntax and split only between RDF units',async()=>{
 const f=fixture(),plan=await f.prepare(),max=load('src/constants.ts').SPARQL_UPDATE_MAX_BYTES;
 const a=triple(template,rdf+'value',lit('a'.repeat(1100000))),b=triple(template,rdf+'value',lit('b'.repeat(1100000)));
 plan.documents[0].triples=[a,b];
 const inserts=f.api.managedSeedUpdates(plan,graph,snapshot([])).inserts;
 assert.equal(inserts.length,2);assert.ok(inserts.every(q=>Buffer.byteLength(q)<=max));
 plan.documents[0].triples=[triple(template,rdf+'value',lit('new'))];
 const deletes=f.api.managedSeedUpdates(plan,graph,snapshot([a,b])).deletes;
 assert.equal(deletes.length,2);assert.ok(deletes.every(q=>Buffer.byteLength(q)<=max));
 });

test('builder seed removes renamed template resources but preserves external graph resources',async()=>{
 const f=fixture({builder:true}),plan=await f.prepare();
 const legacyDigest=await load('src/lib/graph-seed-content-digest.ts').destinationSeedDigest([{file:'sparql/builders.ttl',digest:'sha256:'+'a'.repeat(64)}],'managed-definition-slots-v1');
 assert.notEqual(plan.desired.get(base+'/builder'),legacyDigest,'builder seed version must force reconciliation of previously stale resources');
 const ns='https://w3id.org/maestro/sparql-builder#',profile=ns+'Sparql11',old=ns+'TextMatchPortable',fresh=ns+'TextSearchPortable';
 plan.documents[0].triples=[
  triple(profile,ns+'template',named(fresh)),
  triple(fresh,rdf+'type',named(ns+'Template')),
  triple(fresh,ns+'method',lit('buildTextSearch')),
  triple(fresh,ns+'operation',named(ns+'PortableTextSearch')),
  triple(fresh,ns+'default',lit('true')),
 ];
 const actual=[
  triple(profile,ns+'template',named(old)),
  triple(old,rdf+'type',named(ns+'Template')),
  triple(old,ns+'method',lit('buildTextMatch')),
  triple(old,ns+'operation',named(ns+'PortableSubstringMatch')),
  triple(old,ns+'default',lit('true')),
  triple('urn:user:custom',rdf+'type',named(ns+'Template')),
 ];
 const result=f.api.managedSeedUpdates(plan,base+'/builder',snapshot(actual));
 const deletes=result.deletes.join('\\n'),inserts=result.inserts.join('\\n');
 assert.match(deletes,/TextMatchPortable/);
 assert.match(deletes,/buildTextMatch/);
 assert.doesNotMatch(deletes,/urn:user:custom/);
 assert.match(inserts,/TextSearchPortable/);
 assert.doesNotMatch(inserts,/TextMatchPortable/);
});


test('static graph-seed asset fetch retries a transient timeout with a fresh deadline',async()=>{
 const f=fixture({failAssetTimeoutOnce:true});
 const plan=await f.prepare();
 assert.equal(plan.documents.length,1);
 assert.equal(f.fetches.filter(url=>url.endsWith('a'.repeat(64)+'.json')).length,2);
});
