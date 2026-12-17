const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const manifest=JSON.parse(read('graph/manifest.json'));
const constants=read('src/constants.ts');
  assert.ok(constants.includes('constantdelimiter: "/"'));
  assert.ok(constants.includes("export function getGraph(key: GraphKey)"));
  assert.ok(constants.includes("export function getPersonalGraph(base: string, key: GraphKey)"));
  assert.match(constants,/export function getPersonalGraph\\(base: string, key: GraphKey\\)/);
  for(const suffix of ['state-machines','status','shacl/policies','graph/servers','tensor','builder'])
    assert.ok(constants.includes(JSON.stringify(suffix)),`missing TypeScript graph suffix: ${suffix}`);
  assert.equal(manifest['maestro-status-machines.ttl'],'state-machines');
  for(const key of Object.values(manifest)) assert.ok(new RegExp(': "'+key+'"').test(constants), 'missing graph key '+key);
  assert.ok(read("src/lib/graph-context.ts").includes("getPersonalGraph(base, GRAPH.SERVER_STATUS)"));
  assert.ok(read("src/lib/personal-status-graph.ts").includes("getPersonalGraph(getUserGraph(request), GRAPH.STATUS)"));
  assert.match(read('src/lib/personal-status-graph.ts'),/getPersonalGraph\\(getUserGraph\\(request\\), GRAPH\\.STATUS\\)/);
  assert.deepEqual([...new Set(Object.values(manifest))].sort(),
    ['builder','graphs','ontology-cache','otc-transcoders','shacl-policies','state-machines','tensor'].sort());
  const tensorManifest=Object.entries(manifest).filter(([file,key])=>key==='tensor');
  assert.ok(tensorManifest.length>0);
  for(const [file] of tensorManifest) assert.ok(file.startsWith('tensor/'),file);
  assert.equal(manifest['tensor/provider.ttl'],'shacl-policies');
  assert.match(read('graph/tensor/provider.ttl'),/a mui:PerspectiveWidget/);
  for(const [file,key] of Object.entries(manifest)) if(file.startsWith('tensor/') && file !== 'tensor/provider.ttl') assert.equal(key,'tensor',file);
});
