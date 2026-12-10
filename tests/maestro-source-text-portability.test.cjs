const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSourceText, sourceSection } = require('./source-text.cjs');

test('source normalization changes only CRLF line endings, not content or whitespace', () => {
  const lf = '  start\n\tvalue  \nend\n';
  assert.equal(normalizeSourceText(lf), lf);
  assert.equal(normalizeSourceText(lf.replace(/\n/g, '\r\n')), lf);
  assert.equal(normalizeSourceText('literal\rvalue\r\n'), 'literal\rvalue\n');
  assert.notEqual(normalizeSourceText(lf.replace('value', 'other')), lf);
});

test('source sections use the same exact boundaries on LF, CRLF and mixed text', () => {
  const lf = 'unrelated Promise.all\nstart\n  actual\nend\n  orderedValues\n';
  for (const source of [lf, lf.replace(/\n/g, '\r\n'), lf.replace('actual\n', 'actual\r\n')]) {
    const section = sourceSection(source, 'start\n', 'end\n');
    assert.equal(section, 'start\n  actual\n');
    assert.doesNotMatch(section, /Promise\.all|orderedValues/);
    // A forbidden expression inside the actual section remains detectable.
    assert.match(sourceSection(source.replace('actual', 'Promise.all'), 'start\n', 'end\n'), /Promise\.all/);
  }
});

test('missing or out-of-order section boundaries fail instead of scanning unrelated source', () => {
  assert.throws(() => sourceSection('body\nend', 'start', 'end'), /Missing source section start/);
  assert.throws(() => sourceSection('start\nbody', 'start', 'end'), /Missing source section end/);
  assert.throws(() => sourceSection('end\nstart\nbody', 'start', 'end'), /Missing source section end/);
  assert.throws(() => sourceSection('body', '', 'end'), /must not be empty/);
});
