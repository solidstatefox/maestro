const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '..', 'src/lib/personal-sparql-reads.ts'), 'utf8');

test('analysis discovery declares every prefixed name used by its generated SPARQL', () => {
  const start = source.indexOf('export function buildAnalysisDiscoverySparql');
  const end = source.indexOf('export type AnalysisProvider', start);
  assert.ok(start >= 0 && end > start);
  const builder = source.slice(start, end);
  assert.match(builder, /PREFIX mui: <\$\{MUI\}>/);
  const template = builder.match(/return \x60([\s\S]*?)\x60;/)?.[1] ?? '';
  assert.ok(template);
  const withoutIris = template.replace(/<[^>]*>/g, ' ').replace(/"(?:[^"\\]|\\.)*"/g, ' ');
  const declared = new Set(Array.from(template.matchAll(/PREFIX\s+([A-Za-z][\w-]*):/gi), match => match[1].toLowerCase()));
  const used = new Set(Array.from(withoutIris.matchAll(/\b([A-Za-z][\w-]*):[A-Za-z_][\w-]*/g), match => match[1].toLowerCase()));
  for (const prefix of used) assert.ok(declared.has(prefix), \`Missing PREFIX declaration for \${prefix}:\`);
});
