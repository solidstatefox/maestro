const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
function load(file,imports={}){
 const mod={exports:{}};
 new Function('require','module','exports',ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(name=>{if(!(name in imports))throw Error(name);return imports[name]},mod,mod.exports);
 return mod.exports;
}
const constants=load('src/constants.ts');
const base='https://store.example/ods/home/alice/query';
const personalGraph=constants.resolveGraph(constants.GRAPH.GRAPHS,base);
const personalServersGraph=constants.resolveGraph(constants.GRAPH.GRAPH_SERVERS,base);

test('general graph catalogue and personal graph-server directory have distinct canonical named graphs',()=>{
 assert.equal(personalGraph,base+'/graph');
 assert.equal(personalServersGraph,base+'/graph/servers');
 assert.notEqual(personalGraph,personalServersGraph);
 const manifest=JSON.parse(read('graph/manifest.json'));
 assert.equal(manifest['graphserver-seed.ttl'],'graphs');
 const seed=read('src/lib/client-graph-seed.ts');
 assert.match(seed,/\[\"graphserver-seed\.ttl\",\"eu-data\/endpoints\.ttl\"\]\.includes\(entry\.file\)/);
 const serverDirectory=read('src/lib/client-personal-graph-servers.ts');
 assert.match(serverDirectory,/resolveGraph\(GRAPH\.GRAPH_SERVERS, base\)/);
 assert.match(serverDirectory,/updatePersonal\(\`INSERT DATA \{ GRAPH \$\{iri\(names\.graph\)\}/);
 assert.match(serverDirectory,/fetchPersonalGraphServers[\s\S]*GRAPH \$\{iri\(names\.graph\)\}/);
 assert.match(serverDirectory,/DELETE WHERE \{ GRAPH \$\{iri\(names\.graph\)\}/);
});

test('personal graph-server CRUD writes, reads and deletes only in the dedicated graph',async()=>{
 const ctx={base,session:{id:'session'}},reads=[],writes=[];
 const api=load('src/lib/client-personal-graph-servers.ts',{
  '@/constants':constants,
  '@/lib/client-personal-sparql':{
   personalContext:async()=>ctx,
   selectPersonal:async(query)=>{reads.push(query);return [];},
   updatePersonal:async(query)=>{writes.push(query);},
  },
  '@/lib/client-digest-session':{updateSessionSnapshot:async()=>{}},
  '@/lib/personal-auth':{personalReadEndpoint:()=> 'https://store.example/sparql'},
  '@/lib/graph-server-directory':{validGraphServerUrl:value=>{try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)?url.href:null;}catch{return null;}}},
 });
 const subject=await api.addPersonalGraphServer({url:'https://public.example/sparql',label:'Public endpoint',description:'Test',group:'Research'});
 assert.ok(subject.startsWith(personalServersGraph+'#endpoint-'));
 assert.equal(writes.length,1);
 assert.match(writes[0],new RegExp('GRAPH <'+personalServersGraph.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'>'));
 assert.doesNotMatch(writes[0],new RegExp('GRAPH <'+personalGraph.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'>'));
 assert.ok(reads.length>=2);
 assert.ok(reads.every(query=>query.includes('GRAPH <'+personalServersGraph+'>')));
 await api.deletePersonalGraphServer(subject);
 assert.match(writes[1],/DELETE WHERE/);
 assert.ok(writes[1].includes('GRAPH <'+personalServersGraph+'>'));
 assert.ok(!writes[1].includes('GRAPH <'+personalGraph+'>'));
});

test('Graph Manager bootstrap enumerates the existing TypeScript graph-key map',()=>{
 const manager=read('src/lib/client-personal-graph-manager.ts');
 const compatibility=load('src/lib/constants/graphs.ts',{'../../constants':constants});
 assert.equal(compatibility.GRAPH_IRI,constants.GRAPH_IRI);
 assert.match(manager,/Object\.keys\(GRAPH_IRI\) as GraphKey\[\]/);
 assert.doesNotMatch(manager,/graphRegistry/);
});

test('personal courtesy-directory persistence pairs its subject with the same dedicated graph',()=>{
 const directory=read('src/lib/graph-server-directory.ts');
 assert.match(directory,/function personalDirectoryNames\(base: string\): \{ graph: string; subject: string \}/);
 assert.match(directory,/const graph = resolveGraph\(GRAPH\.GRAPH_SERVERS, base\)/);
 assert.match(directory,/const \{ graph, subject \} = personalDirectoryNames\(ctx\.base\)/);
 assert.doesNotMatch(directory,/personalDirectorySubject/);
});
