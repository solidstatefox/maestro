const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const {webcrypto}=require('node:crypto');
const plain=x=>JSON.parse(JSON.stringify(x));
function load(file,imports={},globals={}){
  const exports={};const out=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  vm.runInNewContext(out,{exports,require:id=>{assert.ok(id in imports,`${file}: ${id}`);return imports[id];},URL,AbortSignal,DOMException,TextEncoder,TextDecoder,performance,setTimeout,crypto:webcrypto,...globals},{filename:file});return exports;
}
const address=load('src/lib/fct-execution-address.ts');
const session={authType:'sparql-auth',graphStore:'https://example.test/sparql',graphPrefix:'https://example.test/home/alice'};
const base=session.graphPrefix+'/query',protectedEndpoint='https://example.test/sparql-auth';
const auth={graphForPrefix:p=>p+'/query',personalWriteEndpoint:s=>s.graphStore.replace(/\/sparql$/,'/sparql-auth')};
const selector=load('src/lib/provider-evidence-auth.ts',{'./fct-execution-address':address,'./personal-auth':auth});
const cache=load('src/lib/client-graph-capability-cache.ts');
const remoteGraph=load('src/lib/tensor/remote-graph.ts',{'../fct-execution-address':address,'../graph-address-mode':load('src/lib/graph-address-mode.ts')});
const synset=load('src/lib/predicate-synset.ts',{'./overview-node-metrics':load('src/lib/overview-node-metrics.ts')});
const term=value=>({type:'literal',value:String(value)});
const pair=['urn:a','urn:b'];
const metadata={predicate:'urn:p',maxDepth:2,upWeight:1,downWeight:.5};

test('personal evidence uses only the current account endpoint and graph namespace',()=>{
 assert.equal(selector.providerEvidenceSession(`${base}/tensor@${session.graphStore}`,session),session);
 assert.equal(selector.providerEvidenceSession(`${base}#history@${protectedEndpoint}`,session),session);
 assert.equal(selector.providerEvidenceSession(`urn:public@${session.graphStore}`,session),null);
 assert.equal(selector.providerEvidenceSession(`${base}@https://other.test/sparql`,session),null);
 assert.throws(()=>selector.providerEvidenceSession(`urn:unrelated@${protectedEndpoint}`,session),/HTTP 401/);
 assert.throws(()=>selector.providerEvidenceSession(`${base}@${protectedEndpoint}`,null),/HTTP 401/);
});
test('evidence dispatch uses the existing Digest bridge and never falls back to anonymous on 401',async()=>{
 let requests=[],current=session,status=200;
 const response=()=>new Response(status===200?'{"results":{"bindings":[]}}':'unauthorized',{status,headers:{'X-Maestro-Upstream-Status':String(status)}});
 const transport=load('src/lib/maestro-provider-query-executor.ts',{
  '@/lib/client-query-cache':{maestroQueryFetch:async(_url,init)=>{requests.push(['public',init]);return response();}},
  '@/lib/upstream-error':{sanitizeUpstreamDiagnostic:s=>s},'@/lib/sparql-results-xml':{},
  './personal-auth':{loadPersonalAuthSession:async()=>current},'./provider-evidence-auth':selector,
  './client-personal-request':{personalAuthenticatedFetch:async(s,_url,init)=>{assert.equal(s,session);requests.push(['personal',init]);return response();}},
  './query-queue-observation':{inheritQueryQueueObservation:()=>{}},'./app-lifecycle/actor-query-authority':{inheritActorQueryAuthority:()=>{}}
 });
 const signal=new AbortController().signal,scope={tab:'view',ribbon:'perspectives:urn:r'};
 const query={addr:`${base}@${session.graphStore}`,sparql:'SELECT * WHERE {}',timeoutMs:5000,maxResponseBytes:4096};
 await transport.executeProviderEvidenceQuery(query,signal,scope);
 assert.equal(requests[0][0],'personal');assert.equal(JSON.parse(requests[0][1].body).personalRead,true);
 status=401;await assert.rejects(transport.executeProviderEvidenceQuery(query,signal,scope),/HTTP 401/);assert.equal(requests.length,2);
 current=null;await assert.rejects(transport.executeProviderEvidenceQuery({...query,addr:`${base}@${protectedEndpoint}`},signal,scope),/HTTP 401/);assert.equal(requests.length,2);
 status=200;await transport.executeProviderEvidenceQuery({...query,addr:'urn:graph@https://other.test/sparql'},signal,scope);
 assert.equal(requests[2][0],'public');assert.equal(JSON.parse(requests[2][1].body).personalRead,undefined);
 for(const [,init] of requests){
  assert.equal(init.headers['x-maestro-view-tab'],scope.tab);
  assert.equal(init.headers['x-maestro-view-ribbon'],scope.ribbon);
  assert.equal(init.headers['x-maestro-query-timeout-ms'],'5000');
  assert.equal(init.headers['x-maestro-debug-component'],'ProviderEvidence');
  assert.equal(init.signal,signal);
 }
 status=401;await assert.rejects(transport.executeProviderEvidenceQuery({...query,addr:'urn:graph@https://other.test/sparql'},signal,scope),/HTTP 401/);
 assert.equal(requests.length,4);assert.equal(requests[3][0],'public');
});
test('capability cache is positive-only, endpoint and restored-session scoped, and expires',()=>{
 const a=cache.graphCapabilityCache('https://a.test/sparql',session),b=cache.graphCapabilityCache('https://a.test/sparql',{}),c=cache.graphCapabilityCache('https://b.test/sparql',session);
 a.set('w',false);assert.equal(a.get('w'),undefined);a.set('w',true);
 assert.equal(cache.graphCapabilityCache('https://a.test/sparql',session).get('w'),true);
 assert.equal(b.get('w'),undefined);assert.equal(c.get('w'),undefined);assert.equal(cache.graphCapabilityCache('https://a.test/sparql',null).get('w'),undefined);
 let now=1000;const expiring=load('src/lib/client-graph-capability-cache.ts',{}, {Date:{now:()=>now}}).graphCapabilityCache('e',null);
 expiring.set('v',true);now+=300001;assert.equal(expiring.get('v'),undefined);
});
function comparisonFixture({fail=false,endpoint='https://fixture.test/sparql',controller=new AbortController()}={}){
 let queries=[],authReads=0,failRead=fail;
 const api={getWorkspaceContext:s=>{assert.equal(s,controller.signal);s.throwIfAborted();return {};},executeEvidenceQuery:async(q,s)=>{assert.equal(s,controller.signal);s.throwIfAborted();queries.push(q.sparql);if(failRead)throw Error('Provider evidence HTTP 401');const rows=q.sparql.includes('AS ?distance')?[{distance:term(2)}]:[{i:term(0),score:term(1)}];return {status:200,partial:false,bytes:new TextEncoder().encode(JSON.stringify({results:{bindings:rows}})).buffer};}};
 const executor=load('src/lib/tensor/provider-comparisons.ts',{
  '../predicate-synset':synset,'../property-synset-query':{SYNSET_SETTINGS:{}},'./remote-graph':remoteGraph,'./predicate-batch':{comparePredicateBatch:async()=>{throw Error('Unexpected predicate work');}},
  '../client-graph-capability-cache':cache,'../fct-execution-address':address,'../provider-evidence-auth':selector,'../personal-auth':{...auth,loadPersonalAuthSession:async()=>{authReads++;return null;}},'./limits':{readTensorLimits:()=>({megabytes:1})}
 }).providerComparisonExecutor(api,controller.signal,{attributes:{addr:`urn:g@${endpoint}`}},['graph.shortestPath','graph.taxonomy','graph.equivalence'],20000);
 return {queries,executor,controller,authReads:()=>authReads,fix:()=>{failRead=false;}};
}
test('creating remote executor or opening an empty batch performs no network or auth work',async()=>{
 const f=comparisonFixture();assert.equal(f.queries.length,0);assert.equal(f.authReads(),0);
 assert.deepEqual(plain(await f.executor('graph.shortestPath',[],metadata)),[]);assert.equal(f.queries.length,0);assert.equal(f.authReads(),0);
 await f.executor('graph.equivalence',[pair],metadata);assert.equal(f.queries.length,1);assert.doesNotMatch(f.queries[0],/urn:maestro:tensor:probe/);
});
test('selected transitive metric verifies once per graph server, remount reuses completed witness',async()=>{
 const endpoint='https://reuse.test/sparql',f=comparisonFixture({endpoint});await f.executor('graph.shortestPath',[pair],metadata);assert.equal(f.queries.length,2);
 const next=comparisonFixture({endpoint});await next.executor('graph.taxonomy',[pair],metadata);assert.equal(next.queries.length,1);assert.doesNotMatch(next.queries[0],/urn:maestro:tensor:probe/);
});
test('401 stops selected probe immediately; unsuccessful capability is never cached',async()=>{
 const endpoint='https://failed.test/sparql',f=comparisonFixture({fail:true,endpoint});await assert.rejects(f.executor('graph.shortestPath',[pair],metadata),/HTTP 401/);assert.equal(f.queries.length,1);
 const next=comparisonFixture({endpoint});await next.executor('graph.shortestPath',[pair],metadata);assert.equal(next.queries.length,2);
 next.controller.abort();await assert.rejects(next.executor('graph.taxonomy',[pair],metadata),/abort/i);assert.equal(next.queries.length,2);
});

test('predicate phase batches keep pairwise budget evidence, order and complete rows',async()=>{
 // This is a transport-contract fixture: the real FCT compiler integration is
 // separately exercised by the TypeScript compiler tests with installed deps.
 const compile=(xml)=>{const [,b]=JSON.parse(xml);return {query:`SELECT (<${b}> AS ?c1) WHERE {}`,statusBindings:[],maxPredicateIncidenceRows:10,predicateSynset:{pairCandidate:b,algorithm:'relation-agreement',confidenceN:15,budgetQuery:'SELECT ?pairs ?candidates WHERE {}'}};};
 const batch=load('src/lib/tensor/predicate-batch.ts',{'../fct-sparql-translator':{compileFctXmlToSparql:compile},'../predicate-synset':synset,'./predicate-adapter':{predicateComparisonXml:(_scope,_settings,_alg,a,b)=>JSON.stringify([a,b])}});
 const inputs=[['urn:a','urn:b'],['urn:a','urn:c'],['urn:a','urn:d']];let reads=0;
 const read=async(q)=>{reads++;assert.equal((q.match(/AS \?maestroPairIndex/g)||[]).length,3);return {results:{bindings:inputs.map((p,i)=>({maestroPairIndex:term(i),...(q.includes('?pairs')?{pairs:term(4),candidates:term(1)}:{c1:{type:'uri',value:p[1]},reference:term(2),candidate:term(2),common:term(i?1:0),agreeingSubjects:term(i?1:0),subjectsUnion:term(2)})})).reverse()}};};
 const signal=new AbortController().signal;
 const scores=await batch.comparePredicateBatch({}, {}, 'relation-agreement',inputs,{},read,signal);
 assert.equal(reads,2);assert.equal(scores[0],0);assert.ok(scores[1]>0);assert.equal(scores[1],scores[2]);
 reads=0;await assert.rejects(batch.comparePredicateBatch({}, {}, 'relation-agreement',inputs,{},async()=>{reads++;return {results:{bindings:[{maestroPairIndex:term(0)}]}};},signal),/Incomplete/);assert.equal(reads,1);
 assert.throws(()=>batch.indexedPredicateQuery(['SELECT * WHERE {}','DEFINE input:same-as "yes"\nSELECT * WHERE {}']),/directives differ/);
});

test('population remote preflight groups distinct operands before ranking and checks budget before I/O',async()=>{
 // Exercise the real traversal/execution logic with an explicit fake registry
 // and matrix implementation, isolating the grouping contract from stdlib.
 const mui='gttp://ggg.maestro.ecosys/ns/ui#';const sum=x=>x.reduce((a,b)=>a+b,0);
 const executor=load('src/lib/tensor/executor.ts',{'./numerics':{maximum:x=>Math.max(...x),sum,dot:(a,b)=>sum(a.map((x,i)=>x*b[i])),axisMatrix:(rows,cols)=>{const m=Array.from({length:rows},()=>Array(cols).fill(0));return {set:(i,j,v)=>m[i][j]=v,rowMax:i=>cols?Math.max(...m[i]):0,columnMax:j=>rows?Math.max(...m.map(r=>r[j])):0};}},'../sankey-query-tree':{sankeyTermKey:t=>t.value},'./registry':{MUI:mui},'../maestro-kinds':{snapshotMaestroKinds:()=>({})},'./operand':{resolveTensorOperand:t=>({value:t.value})}});
 const ref=iri=>({iri,version:'1.0.0',metadata:{}}),polygon={aggregation:ref('aggregate'),specification:ref('specification')};
 const t=value=>({type:'uri',value});const axis={branch:{id:'b',iri:'urn:p',direction:'forward'},features:[{id:'f',term:t('urn:prototype'),weight:1,children:[]}],specification:{mode:'terminal',metric:ref('remote'),normalization:ref('normalize'),polygon,missing:{iri:mui+'MissingZero',version:'1.0.0'},ties:'first',penalty:{tau:.5,semanticUnder:0,semanticOver:0,cardinalityUnder:0,cardinalityOver:0}}};
 const candidates=Array.from({length:70},(_,i)=>({root:t('urn:root:'+i),axes:[{branchId:'b',missing:false,objects:[{term:t('urn:object:'+(i%35)),axes:[],witnessRows:[i]}]}],witnessRows:[i]}));
 const materialized={complete:true,plan:{authoring:{rankKey:'test',prototype:{term:t('urn:proto'),axes:[axis],polygon}}},evidence:{complete:true,scope:'test',rows:candidates.map(c=>({root:c.root}))},candidates};
 const batches=[];const registry={get:iri=>({entryPoint:iri,input:'iri',output:'unit',implementation:'trusted',implementationVersion:'1'}),isEligible:()=>true,hasBatchAdapter:entry=>entry==='remote',resolve:()=>({compareBatch:async pairs=>{batches.push(pairs.length);return pairs.map(()=>1);}}),normalize:(_iri,raw)=>raw,aggregate:(_iri,scores)=>scores[0],specification:(_iri,score)=>score,missing:[]};
 await assert.rejects(executor.executeTensorPlan(materialized,registry,{maxComparisons:69,batchSize:32}),/budget exceeded/);assert.equal(batches.length,0);
 const result=await executor.executeTensorPlan(materialized,registry,{maxComparisons:70,batchSize:32});assert.equal(result.comparisons,70);assert.equal(result.ranked.length,70);assert.deepEqual(batches,[32,3]);assert.ok(result.ranked.every(r=>r.score===1));
});
