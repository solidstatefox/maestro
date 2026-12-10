'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const read = relative => fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8');

test('Function-chain sample uses the typed authoritative Results page in personal facet cards', () => {
  const interfaces = read('src/canvas/controllers/workspace-interfaces.ts');
  const controller = read('src/canvas/utils/workspace-controller.tsx');
  const cards = read('src/canvas/left/personal-widget-cards.tsx');
  const block = interfaces.match(/export type PersonalWidgetCardsWorkspace\s*=\s*Pick<WorkspaceController,([\s\S]*?)>\s*;/);
  assert.ok(block, 'PersonalWidgetCardsWorkspace Pick contract must exist');
  assert.match(block[1], /\|\s*"visibleResultsPage"/, 'the page must be part of the explicit component contract');
  assert.match(controller, /\bvisibleResultsPage\s*,\s*\n/, 'the workspace controller must return its authoritative Results page');
  assert.match(cards, /pageTerms=\{workspace\.visibleResultsPage\.filter\(/, 'the function preview must use the live Results page');
  assert.doesNotMatch(cards, /\bas\s+any\b/, 'do not hide a missing field behind an any cast');
});
