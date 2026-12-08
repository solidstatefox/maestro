import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source=readFileSync(new URL('../src/canvas/top/breadcrumb-renderers.tsx',import.meta.url),'utf8');

test('Glide breadcrumb headers reuse breadcrumb semantics without sibling dropdowns or breadcrumb chrome',()=>{
  assert.match(source,/function renderPathBreadcrumb\([^\n]*tableHeader = false/);
  assert.match(source,/tableHeader \? "relative flex h-full min-w-0 max-w-full items-center gap-1"/);
  assert.match(source,/tableHeader \? "h-full min-w-0 w-full max-w-full flex-nowrap overflow-hidden border-0 bg-transparent p-0 shadow-none"/);
  assert.match(source,/tableHeader \? "h-full min-h-0 min-w-0 flex-1 cursor-pointer/);
  assert.match(source,/BreadcrumbNodeMinus variant="input"/);
  assert.match(source,/OrUidIcon uid=\{breadcrumbNode\?\.attributes\.uid\}/);
  assert.match(source,/if \(!hasMenu \|\| tableHeader\) return null/);
});
