const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const path='src/lib/fct-sparql-translator.ts',src=ts.createSourceFile(path,fs.readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
const fn=src.statements.find(s=>ts.isFunctionDeclaration(s)&&s.name?.text==='propagateMandatoryIris');
const pass=new Function(ts.transpileModule(fn.getText(src),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText+';return propagateMandatoryIris;')();
const v=name=>({kind:'variable',name}),i=value=>({kind:'iri',value}),e=term=>({kind:'term',term});
const t=(subject,predicate,object)=>({kind:'triple',subject,predicate,object});
const f=(x,y,marker=true)=>({kind:'filter',expression:{kind:'binary',operator:'=',left:e(x),right:e(y)},...(marker?{mandatoryIriEquality:true}:{})});
const a=v('a'),b=v('b'),p=i('urn:p'),q=i('urn:q'),c=i('urn:c'),d=i('urn:d');
const base={kind:'select',directives:[],projections:[{expression:e(a)}],where:[t(a,p,b),t(b,q,d),f(b,c)]};
test('mandatory URI propagates through both triple endpoints without mutation',()=>{const copy=structuredClone(base);assert.deepEqual(pass(base).where,[t(a,p,c),t(c,q,d)]);assert.deepEqual(base,copy);});
test('preserve projection, cross references, conflicts, directives and explicit scope consumers',()=>{
 for(const x of [{...base,projections:[{expression:e(b)}]},{...base,groupBy:[e(b)]},{...base,orderBy:[{direction:'ASC',expression:e(b)}]},{...base,preserveScopeBindings:true},{...base,directives:[{name:'input:same-as',value:'yes'}]},{...base,where:[...base.where,f(b,d)]},{...base,where:[...base.where,f(b,a,false)]}])assert.deepEqual(pass(x),x);
});
test('OR, OPTIONAL, NOT EXISTS, bind, VALUES, variable GRAPH and subquery remain untouched',()=>{
 for(const pattern of [{kind:'union',branches:[[t(a,p,b)],[t(a,q,b)]]},{kind:'optional',patterns:[t(b,q,d)]},{kind:'not-exists',patterns:[t(b,q,d)]},{kind:'bind',expression:e(b),as:v('z')},{kind:'values',variable:b,values:[c]},{kind:'graph',graph:v('g'),patterns:base.where},{kind:'subquery',query:base}]){const x={...base,where:[...base.where,pattern]};assert.deepEqual(pass(x),x);}
});
test('fixed GRAPH scope, singleton predicate and literal value equality',()=>{
 const label=v('label'),text=v('text'),lit={kind:'literal',value:'38',datatype:i('urn:integer')};
 const select={...base,where:[{kind:'graph',graph:i('urn:g'),patterns:[...base.where,t(a,label,text),{kind:'filter',mandatoryIriEquality:true,expression:{kind:'in',value:e(label),options:[q]}},f(text,lit,false)]}]};
 assert.deepEqual(pass(select).where,[{kind:'graph',graph:i('urn:g'),patterns:[t(a,p,c),t(c,q,d),t(a,q,text),f(text,lit,false)]}]);
});
