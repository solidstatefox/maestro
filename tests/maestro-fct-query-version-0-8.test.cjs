'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const root=require('node:path').resolve(__dirname,'..');
function load(relative, imports={}) {
  const src=fs.readFileSync(require('node:path').join(root,relative),'utf8');
  const out=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const mod={exports:{}};
  new Function('require','module','exports',out)(name=>{
    if (Object.hasOwn(imports,name)) return imports[name];
    throw Error('Unmocked '+name+' from '+relative);
  },mod,mod.exports);
  return mod.exports;
}
const app=load('src/constants.ts');
const prefixes=load('src/lib/rdf-prefixes.ts');
const ids=load('src/lib/fct-node-identity.ts',{'../constants':app});
const xml=load('src/lib/fct-query-serialize.ts',{
  './fct-node-identity':ids,
  './fct-query-dependencies':{applyFctQueryDependencyRequirements:tree=>tree},
  './rdf-prefixes':prefixes
});
const node=(name,id,attrs={})=>({name,id,attributes:attrs,children:[]});
const query=(ctr,version)=>({name:'query',attributes:{xmlns:'http://openlinksw.com/services/facets/1.0',id:'a',ctr,...(version?{version}:{})},children:[node('view','b',{type:'list'})]});
test('VERSION_0_8 is an app-wide constant, with explicit base36 and decimal fallback',()=>{
  assert.equal(app.VERSION_0_8,'0.8');
  assert.equal(ids.VERSION_0_8,app.VERSION_0_8);
  assert.equal(ids.fctNodeCounterEncoding(), 'decimal');
  assert.equal(ids.fctNodeCounterEncoding('0.7'), 'decimal');
  assert.equal(ids.fctNodeCounterEncoding('unknown'), 'decimal');
  assert.equal(ids.fctNodeCounterEncoding('0.8'), 'base36');
  assert.equal(ids.fctNodeCounterEncoding('0.9'), 'base36');
  assert.equal(ids.fctNodeCounterEncoding('1.0'), 'base36');
  assert.equal(ids.parseFctNodeCounter('10'),10);
  assert.equal(ids.parseFctNodeCounter('10','0.8'),360); // skip numeric-leading base36 block
});
test('unqualified query version 0.8 identifies base36 ctr and normalization is idempotent',()=>{
  const old=ids.ensureFctQueryIds(query('36'));
  const next=ids.ensureFctQueryIds(query('10',app.VERSION_0_8));
  assert.equal(old.attributes.ctr,'a0'); // existing view b keeps highwater below a0
  assert.equal(next.attributes.ctr,'a0');
  assert.equal(old.attributes.version,'0.8');
  assert.equal(next.attributes.version,'0.8');
  assert.deepEqual(ids.ensureFctQueryIds(old),old);
  assert.deepEqual(ids.ensureFctQueryIds(next),next);
  const serialized=xml.serializeFctQuery(old);
  assert.match(serialized, /<query\b[^>]*\bversion="0\.8"/);
  assert.match(serialized, /\bctr="a0"/);
  assert.equal((serialized.match(/xmlns=/g)||[]).length,1);
  assert.doesNotMatch(serialized,/xmlns:maestro/);
});
test('numeric counter digits are decoded by declared version, not guessed from characters',()=>{
  assert.equal(ids.ensureFctQueryIds(query('10')).attributes.ctr,'c');
  assert.equal(ids.ensureFctQueryIds(query('10','0.8')).attributes.ctr,'a0');
  assert.equal(ids.ensureFctQueryIds(query('10','1.0')).attributes.ctr,'a0');
  assert.equal(ids.ensureFctQueryIds(query('10','0.9')).attributes.ctr,'a0');
  assert.equal(ids.ensureFctQueryIds(query('360')).attributes.ctr,'a0');
});

test('FCT XML declares shared vocabulary prefixes and compacts URI-valued fields',()=>{
 const tree={name:'query',attributes:{xmlns:'http://openlinksw.com/services/facets/1.0',id:'a',ctr:'a0'},children:[
  {id:'p1',name:'property',attributes:{iri:'http://www.w3.org/1999/02/22-rdf-syntax-ns#type'},children:[
   {id:'v1',name:'value',attributes:{datatype:'uri'},text:'http://www.w3.org/2000/01/rdf-schema#Class',children:[]}
  ]},node('view','b',{type:'list'})
 ]};
 const serialized=xml.serializeFctQuery(tree);
 assert.match(serialized,/xmlns:rdf="http:\/\/www\.w3\.org\/1999\/02\/22-rdf-syntax-ns#"/);
 assert.match(serialized,/xmlns:rdfs="http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#"/);
 assert.match(serialized,/iri="rdf:type"/);
 assert.match(serialized,/>rdfs:Class<\/value>/);
});
