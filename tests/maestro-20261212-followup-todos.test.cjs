const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=path=>fs.readFileSync(path,'utf8');

function extractFunction(path,name,extraNames=[]){
 const source=ts.createSourceFile(path,read(path),ts.ScriptTarget.Latest,true,path.endsWith('.tsx')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
 const wanted=new Set([name,...extraNames]);
 const declarations=source.statements.filter(statement=>ts.isFunctionDeclaration(statement)&&statement.name&&wanted.has(statement.name.text));
 for(const item of wanted)assert.ok(declarations.some(statement=>statement.name.text===item),`Missing function ${item} in ${path}`);
 const code=declarations.map(statement=>statement.getText(source).replace(/^export /, '')).join('\n')+`\nreturn ${name};`;
 return new Function(ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText)();
}
function loadTs(path,imports={}){
 const module={exports:{}};
 const js=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',js)(name=>{if(!(name in imports))throw Error(name);return imports[name];},module,module.exports);
 return module.exports;
}

test('elapsed timers are independently configurable and default ON regardless of Console Logging',()=>{
 const logging=read('src/lib/maestro-client-logging.ts'),spinner=read('src/components/ui/elapsed-status.tsx');
 const settings=read('src/canvas/sheet/settings.tsx'),pane=read('src/canvas/sheet/settings-pane.tsx');
 assert.match(logging,/subscribeMaestroBrowserLogging/);
 assert.match(logging,/getMaestroBrowserLoggingEnabled/);
 assert.match(logging,/let timersEnabled = true/);
 assert.match(logging,/configureMaestroTimers/);
 assert.match(spinner,/useSyncExternalStore\\(subscribeMaestroTimers, getMaestroTimersEnabled, \\(\\) => true\\)/);
 assert.match(spinner,/timersEnabled && <span[^>]*>\\{phase\\}<\\/span>/);
 assert.match(spinner,/timersEnabled && hasDispatched && \\(/);
 assert.match(pane,/maestro-timers-enabled/);
 assert.match(pane,/checked=\\{timersEnabled\\}/);
 assert.match(settings,/maestro-timers-enabled/);
 assert.match(settings,/!== "no"/);
 assert.match(spinner,/<Clock className=/);
});
test('Graph Manager roots at the active addr graph and preserves $ALL$ root behavior',()=>{
 const graph=loadTs('src/lib/personal-graph-tree.ts',{'./rdf-iri':{isValidRdfIri:value=>typeof value==='string'&&/^[a-z][a-z0-9+.-]*:/i.test(value)}});
 const base='https://store.example/ods/home/alice/query';
 const rows=[{iri:base,count:2},{iri:base+'/tensor',count:8},{iri:base+'/tensor/r/a',count:12},{iri:base+'/tensor/r/b',count:6},{iri:base+'/tensor/rival/x',count:1},{iri:base+'/history',count:4}];
 const root=graph.graphAddressTree(base+'/tensor',rows);
 assert.equal(root.iri,base+'/tensor');
 assert.equal(root.actual,true);
 assert.equal(root.own,8);
 assert.equal(root.total,27);
 assert.deepEqual(root.children.map(node=>node.label),['/r','/rival']);
 const manager=read('src/canvas/tab/view/personal-graph-manager.tsx');
 assert.ok(manager.includes('addressGraph && addressGraph !== "$ALL$"'));
 assert.ok(manager.includes('graphAddressTree(addressGraph, graphs)'));
 assert.ok(manager.includes('personalGraphTree(personal.base, graphs)'));
 assert.ok(manager.includes('graphServerTree(ctx.endpoint, graphs)'));
});

test('Record fragment-only predicate is resolved against its focus URI before SHACL validation',()=>{
 const normalize=extractFunction('src/canvas/controllers/record-description-loader.ts','normalizeRecordPredicateIri');
 const focus="http://dbpedia.org/resource/Don't_Drink_the_Water_(1994_film)";
 assert.equal(normalize('#end',focus),focus+'#end');
 assert.equal(normalize('http://example.org/p',focus),'http://example.org/p');
 assert.equal(normalize('relative',focus),'relative');
 const loader=read('src/canvas/controllers/record-description-loader.ts');
 assert.match(loader,/const predicateValue = normalizeRecordPredicateIri\(predicate\.value, value\)/);
});

test('FCT SPARQL serializer keeps absolute IRIs that cannot form a QName',()=>{
 const serialize=extractFunction('src/lib/fct-sparql-translator.ts','serializeTerm',['compactRawSparqlIris']);
 const iri='http://en.gravatar.com/2hijab01/';
 const context={compact:()=>undefined};
 assert.equal(serialize({kind:'iri',value:iri},context),'<'+iri+'>');
 const raw='FILTER(?resource = <'+iri+'>)';
 assert.equal(serialize({kind:'raw-term',value:raw},context),raw);
});

test('Record dereference deduplicates by property/value map and retains the DESCRIBE union',()=>{
 const selectDelta=extractFunction('src/canvas/controllers/record-description-loader.ts','recordDereferenceDelta');
 const describe=[
  {subject:'urn:s',subjectType:'uri',predicate:'rdf:type',object:'skos:Concept',objectType:'uri',sources:['graph-server']},
  {subject:'urn:s',subjectType:'uri',predicate:'rdfs:label',object:'Concept label',objectType:'literal',lang:'en',sources:['graph-server']}
 ];
 const dereference=[
  {subject:'urn:other',subjectType:'uri',predicate:'rdf:type',object:'skos:Concept',objectType:'uri',sources:['linked-data']},
  {subject:'urn:s',subjectType:'uri',predicate:'rdf:type',object:'skos:Collection',objectType:'uri',sources:['linked-data']},
  {subject:'urn:s',subjectType:'uri',predicate:'rdfs:label',object:'Concept label',objectType:'literal',lang:'fr',sources:['linked-data']}
 ];
 const additions=selectDelta(describe,dereference);
 assert.equal(additions.length,2);
 assert.deepEqual(additions.map(item=>[item.predicate,item.object]),[
  ['rdf:type','skos:Collection'],['rdfs:label','Concept label']
 ]);
 const formatter=[...describe,...additions];
 assert.equal(formatter.length,4);
 assert.ok(formatter.some(item=>item.predicate==='rdf:type'&&item.object==='skos:Concept'));
 const loader=read('src/canvas/controllers/record-description-loader.ts');
 assert.match(loader,/new Map<string, Set<string>>\(\)/);
 assert.match(loader,/describeValuesByProperty\.get\(triple\.predicate\)/);
 assert.match(loader,/\[\.\.\.describeFormatterTriples, \.\.\.recordDereferenceDelta/);
});
test('same-domain Record object links use labels without favicon decoration',()=>{
 const pane=read('src/canvas/right/pane.tsx');
 assert.match(pane,/const subjectHost = new URL\(selectedUri \?\? ""\)\.hostname\.toLowerCase\(\)/);
 assert.match(pane,/const objectHost = new URL\(value\.value\)\.hostname\.toLowerCase\(\)/);
 assert.match(pane,/if \(!sharesSubjectDomain && value\.value === label\)/);
});

test('Share URL button preserves its former outlined Link/Check presentation and 2.5s feedback',()=>{
 const appbar=read('src/canvas/top/appbar-pane.tsx'),factory=read('src/components/ui/copy-button.tsx');
 assert.match(appbar,/createCopyButton\(<Link className="size-4"/);
 assert.match(appbar,/createCopyButton\([\s\S]*?undefined, 2500\)/);
 assert.match(appbar,/\[&>button\]:border \[&>button\]:border-border/);
 assert.match(appbar,/setShareLinkCopied\(false\), 2500\)/);
 assert.match(factory,/resetAfterMs = 1800/);
 assert.match(factory,/setCopied\(false\)\}, resetAfterMs/);
});

test('Analyze Overview has At a glance and VoID tabs backed by the stored VoID description record',()=>{
 const overview=read('src/canvas/tab/view/overview.tsx');
 assert.match(overview,/<Tabs defaultValue="glance"/);
 assert.match(overview,/<TabsTrigger value="glance">At a glance<\/TabsTrigger>/);
 assert.match(overview,/<TabsTrigger value="void">VoID<\/TabsTrigger>/);
 assert.match(overview,/personalContext\(\)/);
 assert.match(overview,/selectPersonal\(query,ctx,signal,"Overview:VoIDRecord"/);
 assert.match(overview,/replace\(/);
 assert.match(overview,/\/void/);
 assert.match(overview,/GRAPH <"\+graph\+"> \{ <"\+voidRecordGraph\+">/);
});
