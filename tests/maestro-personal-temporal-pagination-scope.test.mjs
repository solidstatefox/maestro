import test from 'node:test';
import assert from 'node:assert/strict';
import sourceText from './source-text.cjs';
const { readSource } = sourceText;

const source = readSource('src/canvas/left/personal-widget-cards.tsx');

test('Personal facet provider renderers do not own a separate temporal pagination branch', () => {
  assert.doesNotMatch(source, /TemporalFacetContent|NumericFacetContent|temporalProvider|numericProvider/);
});

test('normal personal facet paginates its own distinct ordered values', () => {
  assert.match(source, /const orderedValues = distinctFacetValues\(/);
  assert.match(source, /const unselectedValues = orderedValues\.filter\(value => !checkedValueKeys\.has\(facetValueKey\(value\)\)\)/);
  assert.match(source, /const pageCount = Math\.max\([\s\S]*Math\.ceil\(unselectedValues\.length \/ FACET_PAGE_SIZE\)/);
  assert.match(source, /pageValues = unselectedValues\.slice\(/);
});
