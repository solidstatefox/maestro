// Source-level regression checks compare code, not Git checkout line endings.
// Do not use this helper for byte-level asset integrity or runtime RDF values.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

function normalizeSourceText(text) {
  return text.replace(/\r\n/g, '\n');
}

function readSource(file) {
  return normalizeSourceText(readFileSync(join(__dirname, '..', file), 'utf8'));
}

// Fail closed on missing or misplaced markers: slice(-1) and split()[0]
// otherwise silently scan unrelated code and can mask a real regression.
function sourceSection(source, startMarker, endMarker) {
  const text = normalizeSourceText(source);
  const start = normalizeSourceText(startMarker);
  const end = normalizeSourceText(endMarker);
  assert.ok(start.length && end.length, 'Source section markers must not be empty');
  const first = text.indexOf(start);
  assert.ok(first >= 0, `Missing source section start: ${start}`);
  const last = text.indexOf(end, first + start.length);
  assert.ok(last >= 0, `Missing source section end after start: ${end}`);
  return text.slice(first, last);
}

module.exports = { normalizeSourceText, readSource, sourceSection };
