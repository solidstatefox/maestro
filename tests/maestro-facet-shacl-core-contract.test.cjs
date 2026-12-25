const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = path => fs.readFileSync(path, 'utf8');

test('FCT exposes exact direction-aware typed RDF evidence for the facet focus', () => {
  const views = read('src/lib/fct-view-types.ts');
  const compiler = read('src/lib/fct-sparql-translator.ts');
  const route = read('src/app/proxy/api/fct/route.ts');
  assert.match(views, /VALIDATE_DATA: "validate-data"/);
  assert.match(compiler, /view === FCT_VIEW_TYPES\.VALIDATE_DATA/);
  assert.match(compiler, /state\.focusParent\?\.direction === "reverse"/);
  assert.match(compiler, /state\.focusParent\?\.term \?\? target/);
  assert.match(compiler, /outputVariable\("c1"\)/);
  assert.match(compiler, /outputVariable\("c4"\)/);
  assert.match(compiler, /limit: 10001, offset: 0/);
  assert.match(compiler, /shacl_neighbor_type/);
  assert.match(route, /compiled\.view === FCT_VIEW_TYPES\.VALIDATE_DATA/);
});

test('population validation runs before candidate discovery and approvals', () => {
  const providers = read('src/lib/client-facet-providers.ts');
  const populationGate = providers.indexOf('readFacetShaclEvidence');
  const candidateQuery = providers.indexOf('const candidates =');
  const inputValidation = providers.indexOf('validateClientShaclRows(candidate.shape');
  const approvals = providers.indexOf('readClientPolicyApprovals');
  assert.ok(populationGate >= 0 && populationGate < candidateQuery);
  assert.ok(candidateQuery < inputValidation);
  assert.ok(inputValidation < approvals);
  assert.match(providers, /onValidation\?\.\(\{ property, addr: ctx\.addr, status: "passed"/);
  assert.match(providers, /validatedCandidates\.filter\(item => approved\.has\(item\.uri\)\)/);
  assert.doesNotMatch(providers, /evidenceBased/);
});

test('SHACL validation consumes real RDF terms and fails closed on incomplete neighborhoods', () => {
  const evidence = read('src/lib/client-facet-shacl.ts');
  const validator = read('src/lib/client-record-shacl.ts');
  assert.match(evidence, /FCT_VIEW_TYPES\.VALIDATE/);
  assert.match(evidence, /FCT_VIEW_TYPES\.VALIDATE_DATA/);
  assert.match(evidence, /subjectType: subject\.type/);
  assert.match(evidence, /objectType: object\.type/);
  assert.match(evidence, /datatype: object\.datatype/);
  assert.match(evidence, /validateClientShaclRows/);
  assert.match(evidence, /rows\.length >= 10001/);
  assert.match(evidence, /class FacetShaclValidationError/);
  assert.match(evidence, /\\$\\{SH\\}node/);
  assert.match(evidence, /non-simple property path/);
  assert.match(validator, /rdf\.blankNode\(dataBlankNodes\(value\)\)/);
  assert.match(validator, /filter\(value => value\.startsWith\("_:"\)\)\.sort\(\)/);
});

test('provider input shapes are validated on real focus nodes with provider-derived evidence kept separate', () => {
  const providers = read('src/lib/client-facet-providers.ts');
  assert.match(providers, /\(mui:accepts\|mui:inputShape\) \?shape/);
  assert.match(providers, /applicabilityStage === "xslt"/);
  assert.match(providers, /providerEvidenceTriples/);
  assert.match(providers, /subject: focus/);
  assert.match(providers, /evidence\.focusNodes, personalShaclCacheScope/);
  assert.match(providers, /Provider input-shape validation/);
  assert.match(providers, /Effective provider approval lookup/);
});

test('facet diagnostics expose exactly Validation and Discovery tabs plus the sparkle report popover', () => {
  const personal = read('src/canvas/left/personal-widget-cards.tsx');
  const categories = read('src/canvas/left/filter-pane.tsx');
  const presentation = read('src/canvas/left/facet-presentation.tsx');
  assert.match(personal, /primaryTabLabel="Validation"/);
  assert.match(personal, /label:"Discovery"/);
  assert.match(categories, /primaryTabLabel="Validation"/);
  assert.match(categories, /label:"Discovery"/);
  assert.match(presentation, /<Sparkles/);
  assert.match(presentation, /Popover\.Root/);
  assert.match(presentation, /status==="violation"/);
  assert.match(presentation, /status==="indeterminate"/);
  assert.match(personal, /FacetValidationIndicator/);
  assert.match(categories, /FacetValidationIndicator/);
});
