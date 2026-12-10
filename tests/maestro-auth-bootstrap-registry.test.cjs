const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const mapping=JSON.parse(read('graph/graph-registry.json'));
const manifest=JSON.parse(read('graph/manifest.json'));
test('one file-backed graph registry is authoritative for all seed destinations',()=>{
  assert.equal(mapping['state-machines'],'{base}/state-machines');
  assert.equal(mapping.status,'{base}/status');
  assert.equal(manifest['maestro-status-machines.ttl'],'state-machines');
  for(const [file,key] of Object.entries(manifest))
    assert.ok(mapping[key],`${file} references missing graph key ${key}`);
  assert.equal(mapping.tensor,'{base}/tensor');
  assert.deepEqual([...new Set(Object.values(manifest))].sort(),
    ['graphs','ontology-cache','otc-transcoders','shacl-policies','state-machines','tensor'].sort());
  const tensorManifest=Object.entries(manifest).filter(([file,key])=>key==='tensor');
  assert.ok(tensorManifest.length>0);
  for(const [file] of tensorManifest) assert.ok(file.startsWith('tensor/'),file);
  assert.equal(manifest['tensor/provider.ttl'],'shacl-policies');
  assert.match(read('graph/tensor/provider.ttl'),/a mui:PerspectiveWidget/);
  for(const [file,key] of Object.entries(manifest)) if(file.startsWith('tensor/') && file !== 'tensor/provider.ttl') assert.equal(key,'tensor',file);
});
