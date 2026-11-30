/** Build integration for the pinned @3leaps/string-metrics-wasm 0.3.11.
 * Its public API lazily initializes the embedded binary via initSync; the
 * publisher excludes the standalone binary, but generated async glue still
 * contains a static URL to it. Turbopack resolves that URL even though the
 * package never invokes that default loader. Remove only the missing-asset
 * default branch, preserving explicit inputs, embedded bytes and all metrics.
 * Fail closed on any unexpected package layout or version. No algorithm fallback.
 */
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const NAME = '@3leaps/string-metrics-wasm';
const VERSION = '0.3.11';
const ASYNC_DEFAULT = /\bif\s*\(typeof module_or_path\s*===\s*(['"])undefined\1\)\s*\{\s*module_or_path\s*=\s*new URL\(\s*(['"])string_metrics_wasm_bg\.wasm\2\s*,\s*import\.meta\.url\s*\)\s*;\s*\}/g;
const EXPLICIT_ONLY = `if (typeof module_or_path === 'undefined') {\n        throw new Error('Standalone WASM is not published; pass explicit WASM bytes or use the package embedded API.');\n    }`;
const MISSING_URL = /new URL\(\s*(['"])string_metrics_wasm_bg\.wasm\1\s*,\s*import\.meta\.url\s*\)/;

export function correctGeneratedGlue(source) {
  const matches = [...source.matchAll(ASYNC_DEFAULT)];
  if (matches.length === 0 && source.includes(EXPLICIT_ONLY) && !MISSING_URL.test(source)) return source;
  if (matches.length !== 1 || source.includes(EXPLICIT_ONLY)) throw new Error(`${NAME}: unexpected generated async initializer; no changes made`);
  const corrected = source.replace(ASYNC_DEFAULT, EXPLICIT_ONLY);
  if (MISSING_URL.test(corrected)) throw new Error(`${NAME}: unresolved standalone WASM reference; no changes made`);
  return corrected;
}

function atomicWrite(path, source) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, source, { flag: 'wx' });
    renameSync(temporary, path);
  } finally {
    try { unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export function inspectPackage(packageRoot) {
  const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
  if (manifest.name !== NAME || manifest.version !== VERSION || manifest.main !== './dist/index.js') {
    throw new Error(`${NAME}: expected ${VERSION} with dist/index.js; review the build integration before upgrading`);
  }
  const wrapper = readFileSync(join(packageRoot, 'dist/wasm.js'), 'utf8');
  if (!/from\s+['"]\.\/wasm-inline\.js['"]/.test(wrapper) ||
      !/\bWASM_BASE64\b/.test(wrapper) ||
      !/\bglue\.initSync\s*\(/.test(wrapper) ||
      !/\bnew WebAssembly\.Module\s*\(/.test(wrapper)) {
    throw new Error(`${NAME}: embedded synchronous initializer not recognized; no changes made`);
  }
  // Validate the published embedded bytes, not a substitute binary.
  const inline = readFileSync(join(packageRoot, 'dist/wasm-inline.js'), 'utf8');
  const embedded = inline.match(/\bWASM_BASE64\s*=\s*(['"])([A-Za-z0-9+/=]+)\1/);
  if (!embedded || !WebAssembly.validate(Buffer.from(embedded[2], 'base64'))) {
    throw new Error(`${NAME}: missing or invalid embedded WASM; no changes made`);
  }
  const path = join(packageRoot, 'pkg/web/string_metrics_wasm.js');
  const original = readFileSync(path, 'utf8');
  return { path, original, corrected: correctGeneratedGlue(original) };
}

export async function prepareStringMetricsWasm(root) {
  const require = createRequire(join(root, 'package.json'));
  // Resolve through the installed package's public export, not a hard-coded
  // node_modules directory; no dependence on npm's hoisting layout.
  const entry = require.resolve(NAME);
  const packageRoot = resolve(entry, '../..');
  const { path, original, corrected } = inspectPackage(packageRoot);
  if (corrected !== original) atomicWrite(path, corrected);
  try {
    const { damerau_levenshtein: distance } = await import(pathToFileURL(entry).href);
    for (const [a, b, expected] of [['CA', 'ABC', 2], ['ABC', 'CA', 2], ['😀a', 'a😀', 1], ['😀', '', 1], ['same', 'same', 0]]) {
      if (distance(a, b) !== expected) throw new Error(`${NAME}: embedded metric smoke test failed`);
    }
  } catch (error) {
    if (corrected !== original) atomicWrite(path, original);
    throw error;
  }
  console.log(`Maestro: ${NAME}@${VERSION} embedded WASM verified (${corrected === original ? 'already prepared' : 'unused async URL removed'}).`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepareStringMetricsWasm(fileURLToPath(new URL('..', import.meta.url)));
}
