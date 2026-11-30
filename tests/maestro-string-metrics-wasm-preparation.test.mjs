import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { correctGeneratedGlue, inspectPackage, prepareStringMetricsWasm } from '../tools/prepare-string-metrics-wasm.mjs';

const branch = `if (typeof module_or_path === 'undefined') {
        module_or_path = new URL('string_metrics_wasm_bg.wasm', import.meta.url);
    }`;
const glue = `export function initSync(input) { return input; }
export default async function __wbg_init(module_or_path) {
    ${branch}
    return module_or_path;
}`;

function fixture(t, { version = '0.3.11', source = glue, bytes = 'AGFzbQEAAAA=', wrapper, fail = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'maestro-string-metrics-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pkg = join(root, 'node_modules/@3leaps/string-metrics-wasm');
  mkdirSync(join(pkg, 'dist'), { recursive: true });
  mkdirSync(join(pkg, 'pkg/web'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{}');
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({name:'@3leaps/string-metrics-wasm', version, type:'module', main:'./dist/index.js', exports:{'.':{import:'./dist/index.js',default:'./dist/index.js'}}}));
  writeFileSync(join(pkg, 'dist/wasm.js'), wrapper ?? `import * as glue from '../pkg/web/string_metrics_wasm.js';
import { WASM_BASE64 } from './wasm-inline.js';
export function init() { return glue.initSync({module:new WebAssembly.Module(Buffer.from(WASM_BASE64, 'base64'))}); }`);
  writeFileSync(join(pkg, 'dist/wasm-inline.js'), `export const WASM_BASE64 = '${bytes}';`);
  // Synthetic package fixture only: verify the preparation/rollback path,
  // not the numerical algorithm (covered by the real Tensor kernel suite).
  writeFileSync(join(pkg, 'dist/index.js'), `import { init } from './wasm.js';
export function damerau_levenshtein(a,b) { init(); return ${fail ? '999' : 'a===b?0:(a==="CA"||a==="ABC"?2:1)'}; }`);
  const path = join(pkg, 'pkg/web/string_metrics_wasm.js');
  writeFileSync(path, source);
  return { root, pkg, path };
}

test('remove only the generated default URL; explicit input and sync initialization remain', async () => {
  const corrected = correctGeneratedGlue(glue);
  assert.doesNotMatch(corrected, /new URL\(/);
  const mod = await import('data:text/javascript;base64,' + Buffer.from(corrected).toString('base64'));
  const explicit = new Uint8Array([1,2]);
  assert.equal(mod.initSync(explicit), explicit);
  assert.equal(await mod.default(explicit), explicit);
  await assert.rejects(mod.default(), /Standalone WASM is not published/);
  assert.equal(correctGeneratedGlue(corrected), corrected);
});
test('unexpected and duplicate generated branches fail closed', () => {
  assert.throws(() => correctGeneratedGlue('export default function unrelated(){}'), /unexpected/);
  assert.throws(() => correctGeneratedGlue(glue + '\n' + branch), /unexpected/);
  assert.throws(() => correctGeneratedGlue(glue + `\nconst extra = new URL('string_metrics_wasm_bg.wasm', import.meta.url);`), /unresolved/);
});
test('pinned version, embedded initializer and valid embedded binary required before writing', t => {
  for (const opts of [{version:'0.3.12'}, {wrapper:'export const unrelated = true;'}, {bytes:'AAAA'}]) {
    const f = fixture(t, opts);
    assert.throws(() => inspectPackage(f.pkg), /expected|not recognized|invalid embedded/);
    assert.equal(readFileSync(f.path,'utf8'),glue);
  }
});
test('preparation resolves installed package, checks public API, and is idempotent', async t => {
  const f = fixture(t);
  await prepareStringMetricsWasm(f.root);
  const prepared = readFileSync(f.path,'utf8');
  assert.equal(prepared, correctGeneratedGlue(glue));
  await prepareStringMetricsWasm(f.root);
  assert.equal(readFileSync(f.path,'utf8'),prepared);
  assert.equal(readFileSync(join(f.pkg,'dist/wasm-inline.js'),'utf8'), "export const WASM_BASE64 = 'AGFzbQEAAAA=';");
});
test('failed public API smoke check restores original glue', async t => {
  const f = fixture(t, {fail:true});
  await assert.rejects(prepareStringMetricsWasm(f.root), /smoke test failed/);
  assert.equal(readFileSync(f.path,'utf8'),glue);
});
