'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'src/lib/fct-query.ts'),'utf8');
const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const clone=value=>structuredClone(value);
const imports={
 './tensor/axis-authoring':{pruneUnusedAxes:tree=>tree},
 react:{useMemo:fn=>fn(),useSyncExternalStore:(_s,get)=>get()},
 '../constants':{CURRENT_FCT_QUERY_VERSION:'0.8'},
 './fct-node-identity':{
  mergeFctIdCounters:(_a,b)=>b,
  mergeFctNodeCounters:(_a,b)=>b,
  pureLetterRange:[],
  ensureFctQueryIds:tree=>tree
 },
 './fct-query-clone':{cloneFctQueryTree:tree=>clone(tree)},
 './fct-value-references':{
  dependentFctNodeReferences:()=>[],
  deletionReferenceId:id=>id,
  FctNodeInUseError:class extends Error{}
 },
 './fct-query-serialize':{serializeFctQuery:()=>'<query/>'}
};
const mod={exports:{}};
new Function('require','module','exports',output)(name=>{
 if(Object.hasOwn(imports,name))return imports[name];
 throw Error('Unmocked '+name);
},mod,mod.exports);
const api=mod.exports.fctQueryTreeApi;
test('Home reset clears sort expressions whose facet nodes are removed and preserves other view settings',()=>{
 const tree={name:'query',attributes:{id:'a',ctr:'af'},children:[
  {id:'ac',name:'property',attributes:{iri:'urn:example:sort-key'},children:[]},
  {id:'m',uiKey:'query-view',name:'view',attributes:{
   type:'table',limit:'100',offset:'25',indexLabels:'rdfs:label',
   'sort-asc':'?ac','custom-view-setting':'keep'
  },children:[]}
 ]};
 const reset=api.resetQuery(tree);
 const view=reset.children.find(node=>node.name==='view');
 assert.ok(view);
 assert.equal(reset.children.some(node=>node.id==='ac'),false);
 assert.equal(view.attributes.type,'list');
 assert.equal(view.attributes.offset,'0');
 assert.equal(view.attributes.limit,'100');
 assert.equal(view.attributes.indexLabels,'rdfs:label');
 assert.equal(view.attributes['custom-view-setting'],'keep');
 assert.equal(Object.hasOwn(view.attributes,'sort-asc'),false);
 assert.equal(Object.hasOwn(view.attributes,'sort-desc'),false);
 assert.equal(Object.hasOwn(view.attributes,'sort'),false);
});
test('Home reset clears each legacy and directional sort attribute',()=>{
 for(const sort of ['sort-asc','sort-desc','sort']){
  const tree={name:'query',attributes:{id:'a',ctr:'af'},children:[
   {id:'m',uiKey:'query-view',name:'view',attributes:{type:'list',limit:'30',offset:'0',[sort]:'?ac'},children:[]}
  ]};
  const reset=api.resetQuery(tree);
  assert.equal(Object.hasOwn(reset.children.find(node=>node.name==='view').attributes,sort),false);
 }
});
