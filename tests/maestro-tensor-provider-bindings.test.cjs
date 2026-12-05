'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function load(relative,imports={}){const source=fs.readFileSync(path.join(root,relative),'utf8');const output=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;const mod={exports:{}};new Function('require','module','exports',output)(name=>{if(Object.hasOwn(imports,name))return imports[name];throw Error('Unmocked '+name);},mod,mod.exports);return mod.exports;}
test('provider resolves finite numeric query bindings before the worker boundary',()=>{const rows=[{bindings:{a1:{type:'literal',value:'0.25'}}},{bindings:{a1:{type:'literal',value:'not numeric'}}},{bindings:{a1:{type:'literal',value:'0.75'}}}];const helper=load('src/lib/tensor/provider-aggregation-bindings.ts',{'../maestro-kinds':{snapshotMaestroKinds:()=>({})},'./evidence':{decodeTensorEvidence:()=>({rows})},'./registry':{MUI:'urn:mui#'},'./operand':{resolveTensorOperand(term){if(!/^(?:0|[1-9]\\d*)(?:\\.\\d+)?$/.test(term.value))throw Error('not numeric');return {value:Number(term.value)};}}});const plan={authoring:{},projection:{columns:[{branchId:'a1'}]}};const response={status:200,partial:false,scope:'scope',bytes:new TextEncoder().encode('{}').buffer};const result=helper.resolveProviderAggregationBindings(plan,response,{revision:1,definitions:[]});assert.deepEqual(result,[{row:0,nodeId:'a1',value:0.25},{row:2,nodeId:'a1',value:0.75}]);assert.equal(result.every(item=>Number.isFinite(item.value)),true);});
