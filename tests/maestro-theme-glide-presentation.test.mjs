import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('beforeInteractive bootstrap applies visual theme and resolved color mode together', () => {
  const layout = read('../src/app/layout.tsx');
  assert.match(layout, /id="maestro-theme-bootstrap" strategy="beforeInteractive"/);
  assert.match(layout, /localStorage\.getItem\("maestro:visual-theme:v1"\)/);
  assert.match(layout, /localStorage\.getItem\("theme"\)/);
  assert.match(layout, /classList\.toggle\("dark", dark\)/);
  assert.match(layout, /style\.colorScheme = dark \? "dark" : "light"/);
});

test('storage migration retains synchronous theme bootstrap mirrors', () => {
  const storage = read('../src/lib/maestro-storage.ts');
  assert.match(storage, /key !== "theme" && key !== "maestro:visual-theme:v1"/);
  const migrationEnd = storage.indexOf('indexedDbAvailable = true;');
  assert(migrationEnd > 0);
  assert.doesNotMatch(storage.slice(0, migrationEnd), /window\.localStorage\.clear\(\)/);
});

test('Glide starts from the matching light or dark default palette and centers comparison marks', () => {
  const table = read('../src/components/maestro-analysis-data-table.tsx');
  assert.match(table, /getDefaultTheme\(\)/);
  assert.match(table, /createGridTheme\(isDark\)/);
  assert.match(table, /isDark\?"#e5ecf7":"#111827"/);
  assert.match(table, /source\?\.align/);
  assert.match(table, /contentAlign:source\?\.align/);
  assert.match(table, /compactColumns/);
  const page = read('../src/canvas/tab/analyze/page.tsx');
  assert.match(page, /Compact columns/);
  assert.match(page, /align: "center" as const/);
});

test('personal analysis discovery declares the mui prefix it uses', () => {
  const reads = read('../src/lib/personal-sparql-reads.ts');
  const start = reads.indexOf('export function buildAnalysisDiscoverySparql');
  const end = reads.indexOf('\n}', start);
  const query = reads.slice(start, end);
  assert.match(query, /PREFIX mui: <\$\{MUI\}>/);
  assert.match(query, /mui:icon/);
});
