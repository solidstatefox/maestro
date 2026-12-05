const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/share-query-url.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
vm.runInNewContext(compiled, { module: mod, exports: mod.exports, require, URLSearchParams, TextEncoder, TextDecoder, Uint8Array, Map, btoa, atob });
const { encodeShareQueryParameter, decodeShareQueryParameter } = mod.exports;
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<query xmlns="http://openlinksw.com/services/facets/1.0" version="0.9" addr="$ALL$@https://example.test/sparql">
  ${Array.from({ length: 80 }, (_, i) => `<property id="a${i.toString(36)}" iri="https://example.test/vocabulary/repeatedPredicate"><value datatype="string">Repeated filter value ${i % 4}</value></property>`).join("")}
  <view type="text" limit="30" offset="0"/>
</query>`;
test('q uses versioned raw DEFLATE + Base64URL when it reduces URL-encoded size', () => {
  const encoded = encodeShareQueryParameter(xml);
  assert.match(encoded, /^z1\.[A-Za-z0-9_-]+$/);
  assert(encoded.length < new URLSearchParams([['q', xml]]).toString().length - 2);
  assert.equal(decodeShareQueryParameter(encoded), xml);
});
test('legacy uncompressed q XML remains readable and small queries need not be compressed', () => {
  const legacy = '<query addr="$ALL$@https://example.test/sparql"><view/></query>';
  assert.equal(decodeShareQueryParameter(legacy), legacy);
  assert.equal(decodeShareQueryParameter(encodeShareQueryParameter(legacy)), legacy);
});
test('URLSearchParams round-trips compressed q without altering the payload', () => {
  const params = new URLSearchParams();
  params.set('q', encodeShareQueryParameter(xml));
  assert.equal(decodeShareQueryParameter(params.get('q')), xml);
});
test('malformed and unsupported compressed q versions fail explicitly', () => {
  assert.throws(() => decodeShareQueryParameter('z1.!'), /Malformed compressed q payload/);
  assert.throws(() => decodeShareQueryParameter('z2.AAAA'), /Unsupported compressed q version/);
});
