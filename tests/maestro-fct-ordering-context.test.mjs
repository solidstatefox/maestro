import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('root and legacy view ordering flags are not serialized into shared FCT XML', () => {
  const serializer = read('../src/lib/fct-query-serialize.ts');
  const clone = read('../src/lib/fct-query-clone.ts');
  assert.match(serializer, /!\["graph", "order", "order-results"\]\.includes\(name\)/);
  assert.match(serializer, /\["indexLang", "order", "sort"\]\.includes\(name\)/);
  assert.match(clone, /delete copy\.attributes\.order/);
  assert.match(clone, /delete copy\.attributes\["order-results"\]/);
  assert.match(clone, /delete attributes\.order/);
  assert.match(clone, /delete attributes\.sort/);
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
  assert.match(compiler, /const legacyOrderResults = _orderResults/);
  assert.match(compiler, /parseFctSortOrders\\(root, viewNode\\)/);
  assert.doesNotMatch(compiler, /shouldOrder/);
  assert.doesNotMatch(compiler, /root\.attributes\.order|root\.attributes\["order-results"\]|viewNode\?\.attributes\.order/);
});
