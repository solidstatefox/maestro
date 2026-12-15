const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
const source=fs.readFileSync('src/lib/policy-registry.ts','utf8'),js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(authority={getActorQueryAuthority:()=>undefined,runActorQuery:(_owner,signal,run)=>run(signal)}){const module={exports:{}};vm.runInNewContext(js,{module,exports:module.exports,require:id=>{if(id==='./app-lifecycle/actor-query-authority')return authority;throw Error(`Unexpected require: ${id}`);},Map,Promise,AbortController,DOMException});return module.exports;}
test('registry caches completed values including empty results',async()=>{const r=load();let calls=0;const loader=async()=>{calls++;return[];};
 assert.deepEqual(await r.getOrLoadPolicyRegistry('query','q1','providers',loader),[]);assert.deepEqual(await r.getOrLoadPolicyRegistry('query','q1','providers',loader),[]);assert.equal(calls,1);
 assert.deepEqual(await r.getOrLoadPolicyRegistry('record','q1','providers',loader),[]);assert.equal(calls,2);});
test('concurrent consumers share lookup while one consumer can cancel independently',async()=>{const r=load(),first=new AbortController();let calls=0,shared,finish;
 const loader=signal=>{calls++;shared=signal;return new Promise(resolve=>finish=resolve);};
 const p1=r.getOrLoadPolicyRegistry('query','same','provider',loader,first.signal),p2=r.getOrLoadPolicyRegistry('query','same','provider',loader,new AbortController().signal);
 await Promise.resolve();assert.equal(calls,1);first.abort();await assert.rejects(p1,/AbortError|aborted/i);assert.equal(shared.aborted,false);
 finish(['provider']);assert.deepEqual(await p2,['provider']);assert.deepEqual(await r.getOrLoadPolicyRegistry('query','same','provider',loader),['provider']);assert.equal(calls,1);});
test('failed loads are not cached and clearing invalidates completed values',async()=>{const r=load();let calls=0;
 await assert.rejects(r.getOrLoadPolicyRegistry('policy','shape','closure',async()=>{calls++;throw Error('nope');}),/nope/);
 assert.deepEqual(await r.getOrLoadPolicyRegistry('policy','shape','closure',async()=>{calls++;return[1];}),[1]);r.clearPolicyRegistry();
 assert.deepEqual(await r.getOrLoadPolicyRegistry('policy','shape','closure',async()=>{calls++;return[2];}),[2]);assert.equal(calls,3);});

test('expired entries trigger the original loader again',async()=>{const r=load();let calls=0;
 const loader=async()=>[++calls];
 assert.deepEqual(await r.getOrLoadPolicyRegistry('query','ttl','candidate',loader,undefined,'providers',0),[1]);
 assert.deepEqual(await r.getOrLoadPolicyRegistry('query','ttl','candidate',loader,undefined,'providers',0),[2]);
 assert.equal(calls,2);
});

test('registry cache-miss loaders retain the initiating live XState actor authority',async()=>{const owners=new WeakMap();let observed='';
 const authority={getActorQueryAuthority:signal=>owners.get(signal),runActorQuery:async(owner,signal,run)=>{owners.set(signal,owner);try{return await run(signal);}finally{owners.delete(signal);}}};
 const caller=new AbortController();owners.set(caller.signal,'perspective-discovery');const r=load(authority);
 const result=await r.getOrLoadPolicyRegistry('query','history-scope','history-rdf',async signal=>{observed=authority.getActorQueryAuthority(signal);return ['prepared'];},caller.signal);
 assert.deepEqual(result,['prepared']);assert.equal(observed,'perspective-discovery');assert.equal(authority.getActorQueryAuthority(caller.signal),'perspective-discovery');
});

test('Analyze provider policy loading is registry-backed and GraphServerMetadata logs IndexedDB state before proxy reads',()=>{
 const provider=fs.readFileSync('src/lib/client-provider-validation.ts','utf8');
 const metadata=fs.readFileSync('src/lib/server-metadata.ts','utf8');
 const proxyDebug=fs.readFileSync('src/lib/proxy-debug-server.ts','utf8');
 assert.match(provider,/getOrLoadPolicyRegistry\("policy",preparedIdentity,`shape-closure:\$\{shape\}`/);
 assert.match(provider,/readClientShaclShapeTriples\(shape,sharedSignal,scope,ctx,undefined,preparedIdentity,300_000\)/);
 assert.match(metadata,/const GRAPH_METADATA_INDEXEDDB_DIAGNOSTIC = "STATE OF THE INDEXDB GRAPHMETADATA"/);
 const diagnostic=metadata.indexOf('console.info(GRAPH_METADATA_INDEXEDDB_DIAGNOSTIC)');
 const request=metadata.indexOf('const response = await transport("\/proxy\/api\/sparql"');
 assert.ok(diagnostic>=0 && request>diagnostic);
 assert.match(metadata,/maestroStorageGetPersistent\(indexedDbKey, true\)/);
 assert.match(metadata,/value-before-request/);
 assert.match(metadata,/graphServerMetadataIndexedDbValue: indexedDbValue/);
 assert.match(proxyDebug,/const GRAPH_METADATA_INDEXEDDB_DIAGNOSTIC = "STATE OF THE INDEXDB GRAPHMETADATA"/);
 assert.ok(proxyDebug.indexOf('proxyLog("info", GRAPH_METADATA_INDEXEDDB_DIAGNOSTIC)') < proxyDebug.indexOf('proxyLog("info", "proxy.request.graph-server-metadata"'));
 assert.match(proxyDebug,/indexedDbValue: typeof body\?\.graphServerMetadataIndexedDbValue/);
});
