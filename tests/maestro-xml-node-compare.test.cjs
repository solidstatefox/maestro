const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadCompare() {
  const file = path.join(__dirname, '..', 'src/lib/xml-node.ts');
  const source = fs.readFileSync(file, 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports }, { filename: file });
  return mod.exports.compare;
}

const element = (namespaceURI, localName, prefix = null) => ({
  nodeType: 1,
  namespaceURI,
  localName,
  prefix,
});

test('compare uses namespace URI and local name, not prefix', () => {
  const compare = loadCompare();
  const namespace = 'http://openlinksw.com/services/facets/1.0';

  assert.equal(compare(element(namespace, 'view', 'fct'), element(namespace, 'view')), true);
  assert.equal(compare(element(null, 'view'), element(null, 'view')), true);
  assert.equal(compare(element(namespace, 'view'), element(null, 'view')), false);
  assert.equal(compare(element(namespace, 'view'), element(namespace, 'query')), false);
});

test('compare rejects missing nodes and non-element nodes', () => {
  const compare = loadCompare();

  assert.equal(compare(null, element(null, 'view')), false);
  assert.equal(compare(element(null, 'view'), undefined), false);
  assert.equal(compare({ nodeType: 3, namespaceURI: null, localName: null }, { nodeType: 3, namespaceURI: null, localName: null }), false);
  assert.equal(compare({ nodeType: 9, namespaceURI: null, localName: null }, element(null, 'view')), false);
});

test('compare is element-name equality, not structural equality', () => {
  const compare = loadCompare();
  const a = { ...element('urn:test', 'item'), getAttribute: () => 'one' };
  const b = { ...element('urn:test', 'item'), getAttribute: () => 'two' };

  assert.equal(compare(a, b), true);
});
