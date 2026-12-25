import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('graph archive URLs mirror the project graph directory and build from the canonical manifest', async () => {
  const generator = await read('tools/build_graph_seed_archives.py');
  const constants = await read('src/constants.ts');
  const packageJson = JSON.parse(await read('package.json'));
  for (const path of ['builder.tar.gz','graphs.tar.gz','ontology/cache.tar.gz','otc/transcoders.tar.gz',
    'shacl/policies.tar.gz','state-machines.tar.gz','tensor.tar.gz']) {
    assert.ok(generator.includes(path), 'generator writes ' + path);
    assert.ok(constants.includes('archive: "' + path + '"'), 'browser and public file route use ' + path);
  }
  assert.match(generator, /SOURCE_MANIFEST\s*=\s*GRAPH_ROOT\s*\/\s*"manifest\.json"/);
  assert.match(packageJson.scripts.predev, /build_graph_seed_archives\.py/);
  assert.match(packageJson.scripts.prebuild, /build_graph_seed_archives\.py/);
});

test('public graph archive route supports ETag revalidation and serves only registered archive paths', async () => {
  const route = await read('src/app/graph/[...path]/route.ts');
  assert.match(route, /GRAPH_SEED_SINKS\.find/);
  assert.match(route, /if-none-match/);
  assert.match(route, /status: 304/);
  assert.match(route, /public, no-cache, must-revalidate/);
  assert.match(route, /GRAPH_SEED_DIGEST_HEADER/);
});

test('browser seed loader revalidates and verifies gzip archives rather than fetching per-file JSON', async () => {
  const client = await read('src/lib/client-graph-seed.ts');
  assert.match(client, /fetch\(url,\{cache:"no-cache",credentials:"same-origin",signal\}\)/);
  assert.match(client, /extractGraphTarGzip/);
  assert.match(client, /parseClientRdf/);
  assert.match(client, /GRAPH_SEED_DIGEST_HEADER/);
  assert.doesNotMatch(client, /maestro-seed|manifest\.json/);
});
