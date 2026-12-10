const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(path, dependencies={}, extra='', globals={}) {
 const code=ts.transpileModule(fs.readFileSync(path,'utf8')+extra,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};new Function('require','exports','module',...Object.keys(globals),code)(name=>{if(name in dependencies)return dependencies[name];throw Error(name)},mod.exports,mod,...Object.values(globals));return mod.exports;
}
const cache=load('src/lib/bounded-value-cache.ts');
test('cache accounts for large values, replaces old entries, evicts and rejects oversized values',()=>{
 const c=new cache.BoundedValueCache(10,2048);for(let i=0;i<1000;i++)c.set(String(i),{s:'a'.repeat(200)});assert(c.size<=10);assert(c.retainedBytes<=2048);c.set('large','x'.repeat(2000));assert(!c.has('large'));c.clear();assert.equal(c.retainedBytes,0);
});
function observations(transport){const timers=[];const api=load('src/lib/uri-labels.ts',{'./bounded-value-cache':cache,'./proxy-transport-observation':{observeProxyFetch:transport},'@/lib/proxy-debug':{proxyDebugHeaders:()=>({})}},'\nexport const diagnostic=()=>({count:observationQueue.size,bytes:observationBytes,failures:observationFailures}); export {flushUriObservations};',{window:{addEventListener(){}},setTimeout:(fn,delay)=>{timers.push({fn,delay});return timers.length;},clearTimeout:()=>{}});api.setObservationQueryAddr('https://example.org/sparql');return {api,timers};}
const observationsFor=(n,from=0)=>Array.from({length:n},(_,i)=>({uri:'https://example.org/resource/'+(i+from),label:'Resource '+i}));
test('20,000 observations remain bounded even during a stalled transport; batch is limited and abortable',async()=>{
 let finish;let sent;const {api}=observations((url,options)=>{sent=options;return new Promise(resolve=>finish=resolve);});api.rememberShortforms(observationsFor(500));const pending=api.flushUriObservations();api.rememberShortforms(observationsFor(20000,500));assert(api.diagnostic().count<=5000);assert(api.diagnostic().bytes<=2*1024*1024);assert.equal(JSON.parse(sent.body).payload.observations.length,500);assert(sent.signal instanceof AbortSignal);finish({ok:true});await pending;assert(api.diagnostic().count<=5000);
});
test('failed observations back off, remain bounded, and eventually drop old best-effort telemetry',async()=>{
 const {api,timers}=observations(async()=>({ok:false}));api.rememberShortforms(observationsFor(20000));for(let i=0;i<5;i++){await api.flushUriObservations();assert(api.diagnostic().count<=5000);assert(api.diagnostic().bytes<=2*1024*1024);}assert.equal(api.diagnostic().failures,5);assert(api.diagnostic().count<5000);assert(timers.length>0);
});
