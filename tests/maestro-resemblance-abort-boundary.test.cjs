const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
function fixture(){
 const source=fs.readFileSync('src/lib/tensor/resemblance-worker-client.ts','utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText.replaceAll('import.meta.url',JSON.stringify('file:///maestro/resemblance-worker-client.ts'));
 let worker;class FakeWorker{constructor(){worker=this;this.sent=[];this.terminated=0;}postMessage(message){this.sent.push(message);}terminate(){this.terminated++;}}
 const exports={};new Function('exports','Worker','URL','DOMException',code)(exports,FakeWorker,URL,DOMException);
 const client=new exports.ResemblanceWorkerClient();return {client,worker};
}
test('revoked mount before a passive effect: worker call returns a rejected promise without dispatching or throwing synchronously',async()=>{
 const {client,worker}=fixture(),owner=new AbortController();owner.abort();
 try{let result;assert.doesNotThrow(()=>{result=client.call('child',{ref:'stale'},owner.signal,()=>{});});
 assert.ok(result instanceof Promise);await assert.rejects(result,{name:'AbortError'});assert.equal(worker.sent.length,0);
 }finally{client.dispose();}
});
test('revocation during computation terminates worker once and rejects all pending work; late replies are inert',async()=>{
 const {client,worker}=fixture(),owner=new AbortController();let phases=0;
 const a=client.call('compute',{},owner.signal,()=>phases++);
 const b=client.call('page',{rows:[]},owner.signal,()=>phases++);
 const checks=Promise.all([assert.rejects(a,{name:'AbortError'}),assert.rejects(b,{name:'AbortError'})]);
 owner.abort();await checks;assert.equal(worker.terminated,1);assert.equal(client.alive,false);
 worker.onmessage({data:{id:worker.sent[0].id,phase:'late',milliseconds:1}});
 worker.onmessage({data:{id:worker.sent[1].id,ok:true,value:'late'}});assert.equal(phases,0);
 await assert.rejects(client.call('child',{ref:'old'},owner.signal,()=>{}),{name:'AbortError'});
 assert.equal(worker.sent.length,2);client.dispose();assert.equal(worker.terminated,1);
});
test('active mount still receives successful replies and genuine worker failures',async()=>{
 const {client,worker}=fixture(),owner=new AbortController();
 try{const a=client.call('child',{ref:'child'},owner.signal,()=>{});worker.onmessage({data:{id:worker.sent[0].id,ok:true,value:'geometry'}});assert.equal(await a,'geometry');
 const b=client.call('child',{ref:'other'},owner.signal,()=>{});worker.onmessage({data:{id:worker.sent[1].id,ok:false,error:'Invalid geometry'}});await assert.rejects(b,/Invalid geometry/);
 }finally{client.dispose();}
});
test('presentation skips stale passive effects and retains error handling for live mounts',()=>{
 const source=fs.readFileSync('src/canvas/tab/view/resemblance-provider.tsx','utf8');
 assert.match(source,/useEffect\(\(\)=>\{[^]*?if\(signal\.aborted\)return;[^]*?setChild\(null\);[^]*?worker\.call\("child"/);
 assert.match(source,/if\(current&&!signal\.aborted\)setActionError\(String\(error\)\)/);
});

test('presentation cancellation rejects the old requests without terminating retained computation',async()=>{
 const {client,worker}=fixture(),owner=new AbortController(),replacement=new AbortController();let phases=0;
 try {const a=client.call('child',{ref:'child'},owner.signal,()=>phases++);const b=client.call('page',{rows:[]},owner.signal,()=>phases++);
 const checks=Promise.all([assert.rejects(a,{name:'AbortError'}),assert.rejects(b,{name:'AbortError'})]);owner.abort();await checks;assert.equal(worker.terminated,0);assert.equal(client.alive,true);
 worker.onmessage({data:{id:worker.sent[0].id,phase:'late',milliseconds:1}});worker.onmessage({data:{id:worker.sent[1].id,ok:true,value:'late'}});assert.equal(phases,0);
 const next=client.call('page',{rows:[]},replacement.signal,()=>{});worker.onmessage({data:{id:worker.sent[2].id,ok:true,value:'current'}});assert.equal(await next,'current');
 }finally{client.dispose();}assert.equal(worker.terminated,1);
});
