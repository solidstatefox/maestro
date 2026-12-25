const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = path => fs.readFileSync(path, 'utf8');

test('Calendar owns strict date lexical validation and complete-population checks in XSLT', () => {
  const compiler = read('src/lib/fct-sparql-translator.ts');
  const calendar = read('graph/shacl-policies/maestro-personal-perspectives.ttl');
  assert.match(compiler, /query\.groupBy\.map\(expression => `\(\$\{serializeExpression\(expression, iriContext\)\}\)`\)/);
  assert.doesNotMatch(compiler, /CALENDAR_DATE_FORMATS|dateFormat|nativeFinite|numericLexical/);
  assert.match(calendar, /<xsl:variable name="date-time"/);
  assert.match(calendar, /<xsl:variable name="compact"/);
  assert.match(calendar, /AS \?__maestro_date_valid/);
  assert.match(calendar, /COUNT\(\*\) AS \?__maestro_total/);
  assert.match(calendar, /SUM\(IF\(\?__maestro_date_valid, 1, 0\)\) AS \?__maestro_eligible/);
});

test('Broom resets like Home, clears graph scope, and preserves graph-server address', () => {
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
  assert.match(broomAction, /setGraphText\(""\)/);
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
