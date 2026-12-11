const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const read = path => fs.readFileSync(path, "utf8");

test("SHACL page-validation metadata does not suppress a discovered Analysis stylesheet table", () => {
  const workspace = read("src/canvas/utils/workspace-controller.tsx");
  const discovery = read("src/lib/personal-sparql-reads.ts");
  const page = read("src/canvas/tab/analyze/page.tsx");
  const renderStart = workspace.indexOf("if (!foregroundCapabilities.analysis)");
  const renderEnd = workspace.indexOf("// One interactive value badge renderer", renderStart);
  assert.ok(renderStart >= 0 && renderEnd > renderStart);
  const renderLifecycle = workspace.slice(renderStart, renderEnd);
  assert.doesNotMatch(renderLifecycle, /analysisDefinitions\.some\(item => item\.uri === selectedAnalysisUri && item\.pageValidationShape\)/);
  assert.match(renderLifecycle, /const definition = analysisDefinitions\.find\(\(item\) => item\.uri === selectedAnalysisUri\)/);
  assert.match(renderLifecycle, /definition\.stylesheet/);
  assert.match(discovery, /stylesheet: string; order: number; pageValidationShape\?: string/);
  assert.match(page, /title="No analysis to display"/);
});
