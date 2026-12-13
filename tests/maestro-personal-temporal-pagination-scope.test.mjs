import test from 'node:test';
import assert from 'node:assert/strict';
import sourceText from './source-text.cjs';
const { readSource } = sourceText;

const source = readSource('src/canvas/left/personal-widget-cards.tsx');

test('temporal facet renders its own calendar navigation without referencing another branch\'s local values', () => {
  const temporalBranch = source.match(/\{temporal && temporalProvider && providerEnabled && \([\s\S]*?<TemporalFacetContent\b[\s\S]*?\/>\s*\)\}/)?.[0];
  assert.ok(temporalBranch, 'Expected temporal facet branch');
  assert.doesNotMatch(temporalBranch, /\\borderedValues\\b/, 'orderedValues is scoped to the regular facet values IIFE');
  assert.doesNotMatch(temporalBranch, /\\bsetPersonalWidgets\\b/, 'calendar navigation is owned by TemporalFacetContent');
});

test('normal personal facet paginates its own distinct ordered values', () => {
  assert.match(source, /const orderedValues = distinctFacetValues\(/);
  assert.match(source, /const unselectedValues = orderedValues\.filter\(value => !checkedValueKeys\.has\(facetValueKey\(value\)\)\)/);
  assert.match(source, /const pageCount = Math\.max\([\s\S]*Math\.ceil\(unselectedValues\.length \/ FACET_PAGE_SIZE\)/);
  assert.match(source, /pageValues = unselectedValues\.slice\(/);
});
