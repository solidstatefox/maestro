const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(path, dependencies={}, extra='', globals={}) {
 const code=ts.transpileModule(fs.readFileSync(path,'utf8')+extra,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const mod={exports:{}};new Function('require','exports','module',...Object.keys(globals),code)(name=>{if(name in dependencies)return dependencies[name];throw Error(name)},mod.exports,mod,...Object.values(globals));return mod.exports;
}
const cache=load('src/lib/bounded-value-cache.ts');
test('cache accounts for large values, replaces old entries, evicts and rejects oversized values',()=>{
 const c=new cache.BoundedValueCache(10,2048);for(let i=0;i<1000;i++)c.set(String(i),{s:'a'.repeat(200)});assert(c.size<=10);assert(c.retainedBytes<=2048);c.set('large','x'.repeat(2000));assert(!c.has('large'));c.clear();assert.equal(c.retainedBytes,0);
});
test('URI label client contains no observation queue or service transport',()=>{
 const source=fs.readFileSync('src/lib/uri-labels.ts','utf8');
 assert.doesNotMatch(source,/observationQueue|flushUriObservations|recordUriObservations|sendBeacon|proxy\\/api\\/service/);
 assert.match(source,/export function rememberShortforms/);
});
