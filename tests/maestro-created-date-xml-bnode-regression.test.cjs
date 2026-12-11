const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = path => fs.readFileSync(path, 'utf8');

test('Created Date evidence emits parenthesized GROUP BY expressions and uses compact ISO detection', () => {
  const compiler = read('src/lib/fct-sparql-translator.ts');
  assert.match(compiler, /query\.groupBy\.map\(expression => `\(\$\{serializeExpression\(expression, iriContext\)\}\)`\)/);
  assert.match(compiler, /id === "xsd-dateTime"/);
  assert.match(compiler, /id === "iso-date"/);
  assert.doesNotMatch(compiler, /dateFormatCandidates/);
  assert.match(compiler, /groupBy: \[termExpr\(predicateTerm\), inferred, original, termKind, nativeFinite, dateFormat\]/);
});

test('Broom resets like Home, widens the graph address, and leaves the graph text draft alone', () => {
  const appbar = read('src/canvas/top/appbar-pane.tsx');
  const broomAt = appbar.indexOf('<Broom className="size-4"');
  assert.ok(broomAt >= 0);
  const broomAction = appbar.slice(appbar.lastIndexOf('<Tooltip>', broomAt), appbar.indexOf('</Tooltip>', broomAt));
  assert.match(broomAction, /resetQuery\(\)/);
  assert.match(broomAction, /setSearch\(" "\)|setSearch\(""/);
  assert.match(broomAction, /setSearchPipelineRun/);
  assert.match(broomAction, /fctQueryExecutionAddress\(workspace\.queryXml\)/);
  assert.match(broomAction, /\$ALL\$@\$\{server\}/);
  assert.match(broomAction, /slice\(currentAddr\.indexOf\("@"\) \+ 1\)/);
  assert.doesNotMatch(broomAction, /setQueryAttribute\("addr", "\$ALL\$"\)/);
  assert.doesNotMatch(broomAction, /setGraphText/);
});

test('Merged Values XML Code Block does not format an empty projection source', () => {
  const pane = read('src/canvas/center/pane.tsx');
  assert.match(pane, /resultsListValuesXml \? xmlFormat\(resultsListValuesXml, \{ indentation: "  " \}\) : "<!-- No Merged Values XML source was generated./);
});

test('blank-node Records remain on their independent request-scoped loading path', () => {
  const workspace = read('src/canvas/utils/workspace-controller.tsx');
  const loader = read('src/lib/bnode/client-record.ts');
  assert.match(workspace, /results\.filter\(item => item\.uri && item\.termType !== "bnode"\)/);
  assert.match(workspace, /browserLog\.warn\("results\.list-values\.xml-build-failed", error\)/);
  assert.match(workspace, /await loadBlankNodeRecord\(/);
  assert.match(loader, /responseScope: "request"/);
  assert.match(loader, /buildBlankNodeRecordSparql\(/);
});
