const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const source=fs.readFileSync('src/lib/client-digest-session.ts','utf8');
// Test the actual private connection lifecycle without expanding the public API.
function fixture({missing=false, throwOpen}={}) {
 const holder={exports:{}};const requests=[];const timers=new Map();let nextTimer=0;
 const nativeTimers={setTimeout(fn,ms){assert.equal(ms,15000);const key=++nextTimer;timers.set(key,fn);return key;},clearTimeout(key){timers.delete(key);}};
 const indexedDB={open(name,version){assert.equal(name,'session');assert.equal(version,1);if(throwOpen)throw throwOpen;const req={};requests.push(req);return req;}};
 const code=ts.transpileModule(source+'\nexport { openDb, sessionTransaction };',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const globals={module:holder,exports:holder.exports,require(id){if(id==='./maestro-client-logging')return {browserLog:{warn(){}}};if(id==='./app-lifecycle/actor-query-authority')return require('./actor-query-authority-test-loader.cjs');if(id==='./digest-session-record')return {DIGEST_SESSION_DB:'session',DIGEST_SESSION_STORE:'store'};if(id==='@/lib/sparql-request-attribution')return {};if(id==='./initialization-query-observation')return {};throw Error(id);},AbortController,DOMException,Error,console,...nativeTimers};
 if(!missing)globals.indexedDB=indexedDB;
 vm.runInNewContext(code,globals);
 const db=()=>({closed:0,transactions:0,close(){this.closed++;},transaction(name,mode){assert.equal(name,'store');this.transactions++;return {mode};},objectStoreNames:{contains:()=>true}});
 const success=(request,handle)=>{request.result=handle;request.onsuccess();};
 return {...holder.exports,requests,timers,db,success,expire(){for(const [key,fn] of [...timers]){timers.delete(key);fn();}}};
}
test('concurrent session operations reuse a single open and keep the handle until version change or abnormal close',async()=>{
 const f=fixture(),a=f.openDb(),b=f.openDb();assert.equal(a,b);assert.equal(f.requests.length,1);
 const db=f.db();f.success(f.requests[0],db);assert.equal(await a,db);assert.equal(await b,db);assert.equal(await f.openDb(),db);assert.equal(f.timers.size,0);
 assert.equal(await f.sessionTransaction('readonly',undefined,async tx=>tx.mode),'readonly');assert.equal(db.closed,0);
 db.onversionchange();assert.equal(db.closed,1);
 const c=f.openDb();assert.equal(f.requests.length,2);const replacement=f.db();f.success(f.requests[1],replacement);assert.equal(await c,replacement);
 db.onclose();assert.equal(await f.openDb(),replacement);replacement.onclose();const d=f.openDb();assert.equal(f.requests.length,3);f.success(f.requests[2],f.db());await d;
});
test('opening timeout does not create additional native opens; late success closes and allows a fresh attempt',async()=>{
 const f=fixture(),p=f.openDb();const failed=assert.rejects(p,/timed out after 15000 ms/);f.expire();await failed;
 await assert.rejects(f.openDb(),/timed out/);assert.equal(f.requests.length,1);
 const late=f.db();f.success(f.requests[0],late);assert.equal(late.closed,1);
 const fresh=f.openDb();assert.equal(f.requests.length,2);const db=f.db();f.success(f.requests[1],db);assert.equal(await fresh,db);
});
test('blocked open reports distinct cause, aborts obsolete upgrade and remains single-flight until terminal event',async()=>{
 const f=fixture(),p=f.openDb(),failure=assert.rejects(p,/blocked by another connection/);const req=f.requests[0];req.onblocked();await failure;
 await assert.rejects(f.openDb(),/blocked/);assert.equal(f.requests.length,1);
 let aborted=0;req.transaction={abort(){aborted++;}};req.onupgradeneeded();assert.equal(aborted,1);
 req.error=new DOMException('Upgrade aborted','AbortError');req.onerror();const fresh=f.openDb();assert.equal(f.requests.length,2);f.success(f.requests[1],f.db());await fresh;
});
test('API absence, synchronous SecurityError and asynchronous QuotaExceededError have separate diagnostics',async()=>{
 await assert.rejects(fixture({missing:true}).openDb(),/IndexedDB API is unavailable/);
 const native=new DOMException('Access denied','SecurityError');await assert.rejects(fixture({throwOpen:native}).openDb(),e=>e.cause===native&&/SecurityError: Access denied/.test(e.message));
 const f=fixture(),p=f.openDb(),error=new DOMException('Quota exhausted','QuotaExceededError'),failure=assert.rejects(p,e=>e.cause===error&&/QuotaExceededError: Quota exhausted/.test(e.message));f.requests[0].error=error;f.requests[0].onerror();await failure;
 const retry=f.openDb();assert.equal(f.requests.length,2);f.success(f.requests[1],f.db());await retry;
});
test('closed transaction handle is reopened once before work starts; failed work is never replayed',async()=>{
 const f=fixture(),first=f.openDb(),db=f.db();f.success(f.requests[0],db);await first;
 db.transaction=()=>{throw new DOMException('Closing','InvalidStateError');};let calls=0;
 const p=f.sessionTransaction('readwrite',undefined,async()=>++calls);await Promise.resolve();assert.equal(f.requests.length,2);assert.equal(db.closed,1);
 const replacement=f.db();f.success(f.requests[1],replacement);assert.equal(await p,1);
 await assert.rejects(f.sessionTransaction('readwrite',undefined,async()=>{calls++;throw Error('ambiguous commit');}),/ambiguous commit/);assert.equal(calls,2);assert.equal(f.requests.length,2);
});
test('aborted foreground intent waiting for a shared open does not create a transaction or close the connection',async()=>{
 const f=fixture(),intent=new AbortController();let called=0;
 const p=f.sessionTransaction('readwrite',intent.signal,async()=>++called);const failure=assert.rejects(p,{name:'AbortError'});
 const shared=f.openDb();intent.abort();const db=f.db();f.success(f.requests[0],db);await failure;
 assert.equal(await shared,db);assert.equal(db.transactions,0);assert.equal(db.closed,0);assert.equal(called,0);
});
test('pending badge surfaces change only fill; the stencil text tracks existing button backgrounds',()=>{
 const appbar=fs.readFileSync('src/canvas/top/appbar-pane.tsx','utf8'),ribbon=fs.readFileSync('src/canvas/tab/view/ribbon.tsx','utf8');
 assert.match(appbar,/bg-blue-600 dark:bg-blue-400[^"\n]*text-muted group-data-\[active\]\/view-tab:text-background/);
 assert.match(ribbon,/bg-blue-600 dark:bg-blue-400[^\n]*text-sky-100 dark:text-sky-950[^\n]*text-background group-hover\/provider-button:text-accent/);
});

// Exercise the invoked operation callback independently of the XState package.
// Full machine admission/transitions are additionally tested in maestro-lifecycle-scope.test.ts.
function workerFixture(){
 const owner=fs.readFileSync('src/lib/app-lifecycle/query-view-ownership.ts','utf8');
 const body=owner.slice(owner.indexOf('type OperationEvent ='),owner.indexOf('\nexport const maestroQueryViewMachine'));
 const code=ts.transpileModule(body+'\nexport { viewOperations };',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};new Function('exports','fromCallback','maestroOffstageError',code)(exports,fn=>fn,()=>new DOMException('Offstage','AbortError'));
 let receive;const stop=exports.viewOperations({receive:fn=>receive=fn});
 const submit=(run,signal,options={})=>new Promise((resolve,reject)=>receive({type:'EXECUTE',ownerKey:'browse',generation:1,run,signal,resolve,reject,...options}));
 return {submit,stop,revoke:()=>receive({type:'REVOKE_PERSONAL'})};
}
test('the actual invoked worker single-flights equivalent intents and preserves an independent subscriber',async()=>{
 const w=workerFixture(),a=new AbortController(),b=new AbortController();let count=0,lease,finish;
 const run=s=>{count++;lease=s;return new Promise(r=>finish=r);};const options={personalSessionKey:'test',dedupeKey:'property:revision'};
 const first=w.submit(run,a.signal,options),second=w.submit(run,b.signal,options);const cancelled=assert.rejects(first,{name:'AbortError'});
 await Promise.resolve();assert.equal(count,1);a.abort();await cancelled;assert.equal(lease.aborted,false);finish('fields');assert.equal(await second,'fields');
 const fresh=w.submit(run,undefined,options);await Promise.resolve();assert.equal(count,2);finish('new');assert.equal(await fresh,'new');w.stop();
});
test('personal revocation stops only personal work, actor stop stops all work, late completions cannot publish',async()=>{
 const w=workerFixture();let personal,ordinary,late;
 const p=w.submit(s=>{personal=s;return new Promise(r=>late=r);},undefined,{personalSessionKey:'test',dedupeKey:'key'});
 const q=w.submit(s=>{ordinary=s;return new Promise(()=>{});});const pCancelled=assert.rejects(p,{name:'AbortError'}),qCancelled=assert.rejects(q,{name:'AbortError'});
 await Promise.resolve();w.revoke();await pCancelled;assert.ok(personal.aborted);assert.equal(ordinary.aborted,false);late('stale');
 w.stop();await qCancelled;assert.ok(ordinary.aborted);
});
test('last subscriber abort cancels shared work, and replacement intent cannot reuse a cancelled flight',async()=>{
 const w=workerFixture(),a=new AbortController();let starts=0,leases=[],finish=[];
 const run=s=>{starts++;leases.push(s);return new Promise(r=>finish.push(r));};const options={dedupeKey:'same'};
 const p=w.submit(run,a.signal,options);const failed=assert.rejects(p,{name:'AbortError'});await Promise.resolve();a.abort();await failed;assert.ok(leases[0].aborted);
 const q=w.submit(run,undefined,options);await Promise.resolve();assert.equal(starts,2);finish[0]('old');finish[1]('fresh');assert.equal(await q,'fresh');w.stop();
});
