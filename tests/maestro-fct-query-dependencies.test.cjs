'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function load(relative,imports={}) {
 const source=fs.readFileSync(path.join(root,relative),'utf8');
 const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const mod={exports:{}};
 new Function('require','module','exports',output)(name=>{
  if(Object.hasOwn(imports,name))return imports[name];
  throw Error('Unmocked '+name+' from '+relative);
 },mod,mod.exports);
 return mod.exports;
}
const address={requireFctExecutionAddress(value){
 const at=value.lastIndexOf('@');
 if(at<1||!/^https?:\/\//.test(value.slice(at+1)))throw Error('Invalid FCT execution address');
 return value;
}};
const deps=load('src/lib/fct-query-dependencies.ts',{'./fct-execution-address':address});
const refs=load('src/lib/fct-value-references.ts');
test('query consumers can declare root attributes and XML namespaces generically',()=>{
 const tree={name:'query',attributes:{addr:'data@https://data.example/sparql',version:'0.9'},children:[]};
 const requirements=deps.mergeFctQueryDependencyRequirements(
  {rootAttributes:{'aux-addr':'math@https://personal.example/sparql'},namespaces:{math:'https://personal.example/math#'}},
  {rootAttributes:{'aux-addr':'math@https://personal.example/sparql'}}
 );
 const applied=deps.applyFctQueryDependencyRequirements(tree,requirements);
 assert.equal(applied.attributes['aux-addr'],'math@https://personal.example/sparql');
 assert.equal(deps.resolveFctQueryQualifiedName(applied,'math:RelativeDistance'),'https://personal.example/math#RelativeDistance');
 assert.equal(deps.requireFctQueryAuxiliaryAddress(applied),'math@https://personal.example/sparql');
});
test('dependency conflicts and missing auxiliary addresses fail closed',()=>{
 assert.throws(()=>deps.mergeFctQueryDependencyRequirements(
  {rootAttributes:{'aux-addr':'a@https://a.example/sparql'}},
  {rootAttributes:{'aux-addr':'b@https://b.example/sparql'}}
 ),/Conflicting/);
 assert.throws(()=>deps.requireFctQueryAuxiliaryAddress({name:'query',attributes:{},children:[]}),/missing/);
 assert.throws(()=>deps.resolveFctQueryQualifiedName({name:'query',attributes:{},children:[]},'math:RelativeDistance'),/Undeclared/);
});


test('Remove All clears sort attributes instead of attempting to delete the view node',()=>{
 const source=fs.readFileSync(path.join(root,'src/lib/fct-query.ts'),'utf8');
 assert.match(source,/dependent\.kind === "sort-asc" \|\| dependent\.kind === "sort-desc"/);
 assert.match(source,/delete attributes\[dependent\.kind\]/);
});
