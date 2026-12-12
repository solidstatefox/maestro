const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/canvas/top/appbar-pane.tsx'), 'utf8');

test('broom navigation button immediately follows Home and uses a broom-cleaning Lucide icon', () => {
  const home = source.indexOf('aria-label="Reset query to home"');
  const broom = source.indexOf('aria-label="Reset query to home and clear graph"');
  assert.ok(home >= 0, 'Home reset button should exist');
  assert.ok(broom > home, 'broom button should follow Home');
  const between = source.slice(home, broom);
  assert.match(between, /<Home className="size-4"/);
  assert.match(source.slice(broom - 500, broom + 500), /<Broom className="size-4"/);
  assert.ok(!source.slice(home, broom).includes('aria-label="Reset query to home and clear graph"'));
});

test('broom action repeats Home reset behavior and clears the graph text field', () => {
  const start = source.indexOf('aria-label="Reset query to home and clear graph"');
  const end = source.indexOf('</Tooltip>', start);
  assert.ok(start >= 0 && end > start, 'broom action tooltip should exist');
  const button = source.slice(start - 900, end);
  assert.match(button, /resetQuery\(\)/);
  assert.match(button, /fctQueryExecutionAddress\(workspace\.queryXml\)/);
  assert.match(button, /workspace\.setQueryAttribute\("addr", server \? `\$ALL\$@\$\{server\}` : "\$ALL\$"\)/);
  assert.match(button, /currentAddr\.slice\(currentAddr\.indexOf\("@"\) \+ 1\)/);
  assert.match(button, /setSearch\(""\)/);
  assert.match(button, /if \(centralTab === "groups"\) setCentralTab\("results"\)/);
  assert.match(button, /setSearchPipelineRun\(\(current\) => current \+ 1\)/);
  assert.match(button, /setGraphText\(""\)/);
  assert.match(button, /Reset query and clear graph/);
});
