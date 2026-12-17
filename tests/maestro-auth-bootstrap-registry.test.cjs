const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const manifest=JSON.parse(read('graph/manifest.json'));
const constants=read('src/constants.ts');
test('TypeScript constants are authoritative for all core named graphs',()=>{
  for(const iri of ['{base}/state-machines','{base}/status','{base}/shacl/policies','{base}/graph/servers','{base}/tensor','{base}/builder'])
    assert.ok(constants.includes(JSON.stringify(iri)),`missing TypeScript graph IRI: ${iri}`);
  assert.equal(manifest['maestro-status-machines.ttl'],'state-machines');
  for(const key of Object.values(manifest)) assert.ok(constants.includes(`[GRAPH.`) || constants.includes(`[${JSON.stringify(key)}]`),`missing graph key ${key}`);
  assert.equal(fs.existsSync('graph/graph-registry.json'),false);
  assert.deepEqual([...new Set(Object.values(manifest))].sort(),
    ['builder','graphs','ontology-cache','otc-transcoders','shacl-policies','state-machines','tensor'].sort());
  const tensorManifest=Object.entries(manifest).filter(([file,key])=>key==='tensor');
  assert.ok(tensorManifest.length>0);
  for(const [file] of tensorManifest) assert.ok(file.startsWith('tensor/'),file);
  assert.equal(manifest['tensor/provider.ttl'],'shacl-policies');
  assert.match(read('graph/tensor/provider.ttl'),/a mui:PerspectiveWidget/);
  for(const [file,key] of Object.entries(manifest)) if(file.startsWith('tensor/') && file !== 'tensor/provider.ttl') assert.equal(key,'tensor',file);
});
