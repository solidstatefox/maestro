import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('legacy root ordering is omitted, but a removed view sort attribute is rejected', () => {
  const serializer = read('../src/lib/fct-query-serialize.ts');
  const clone = read('../src/lib/fct-query-clone.ts');
  assert.match(serializer, /!\["graph", "order", "order-results"\]\.includes\(name\)/);
  assert.match(serializer, /Object\.hasOwn\(node\.attributes, "sort"\)/);
  assert.doesNotMatch(serializer, /\["indexLang", "order", "sort"\]/);
  assert.match(clone, /delete copy\.attributes\.order/);
  assert.match(clone, /delete copy\.attributes\["order-results"\]/);
  assert.match(clone, /delete attributes\.order/);
  assert.match(clone, /Object\.hasOwn\(attributes, "sort"\)/);
  assert.match(clone, /Malformed FCT Query: <view sort> is not supported/);
  assert.doesNotMatch(clone, /delete attributes\.sort/);
});

test('Sheet ordering preference reaches the FCT compiler as request context', () => {
  const workspace = read('../src/canvas/utils/workspace-controller.tsx');
  const route = read('../src/app/proxy/api/fct/route.ts');
  const compiler = read('../src/lib/fct-sparql-translator.ts');
  assert.doesNotMatch(workspace, /order: orderResults \?/);
  assert.match(workspace, /"x-maestro-order-results": orderResults \? "true" : "false"/);
  assert.match(workspace, /order:\$\{orderResults\}/);
  assert.match(route, /request\.headers\.get\("x-maestro-order-results"\) === "true"/);
  assert.match(route, /compileWithOrderPreference\(false,/);
  assert.match(route, /orderResults\]\)/);
  assert.doesNotMatch(compiler, /legacyOrderResults/);
  assert.equal((compiler.match(/_orderResults/g) ?? []).length, 1);
  assert.match(compiler, /parseFctSortOrders\(root, viewNode\)/);
  assert.doesNotMatch(compiler, /shouldOrder/);
  assert.doesNotMatch(compiler, /root\.attributes\.order|root\.attributes\["order-results"\]|viewNode\?\.attributes\.order/);
});
