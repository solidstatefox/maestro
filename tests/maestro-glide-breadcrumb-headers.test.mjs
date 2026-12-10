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

test('Glide renders interactive breadcrumb React nodes in a scroll-synchronized DOM header',()=>{
  const table=readFileSync(new URL('../src/components/maestro-analysis-data-table.tsx',import.meta.url),'utf8');
  assert.match(table,/data-maestro-grid-header="true"/);
  assert.match(table,/<div className="min-w-0 flex-1 overflow-hidden pr-5">\{column\.heading\}<\/div>/);
  assert.match(table,/onVisibleRegionChanged=\{\(_range,tx\)=>setHeaderScrollOffset\(tx\)\}/);
  assert.match(table,/aria-sort=\{active\?/);
  assert.match(table,/target\.closest\("button,a,input,\[role='button'\]"\)/);
  assert.match(source,/tableHeader \? .*breadcrumbLabel.*crumb\.uri/);
  assert.match(source,/if \(!hasMenu \|\| tableHeader\) return null/);
});

test('DOM header width narrows Glide auto columns without assuming a width field',()=>{
  const table=readFileSync(new URL('../src/components/maestro-analysis-data-table.tsx',import.meta.url),'utf8');
  assert.match(table,/const gridColumn=gridColumns\[index\]/);
  assert.match(table,/"width" in gridColumn\?gridColumn\.width:column\.width\?\?190/);
  assert.match(table,/style=\{\{width:headerWidth/);
  assert.doesNotMatch(table,/gridColumns\[index\]\?\.width/);
});
