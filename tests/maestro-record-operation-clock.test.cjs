const fs = require("node:fs");
const test = require("node:test");
const assert = require("node:assert/strict");
const lifecycle = fs.readFileSync("src/lib/app-lifecycle/record-session.ts", "utf8");
const controller = fs.readFileSync("src/canvas/controllers/record-session-controller.tsx", "utf8");
const loader = fs.readFileSync("src/canvas/controllers/record-description-loader.ts", "utf8");
const pane = fs.readFileSync("src/canvas/right/pane.tsx", "utf8");
const interfaces = fs.readFileSync("src/canvas/controllers/workspace-interfaces.ts", "utf8");

test("Record description clock is owned by the Record session and replaced on selection", () => {
  assert.match(lifecycle, /createMaestroOperationClock/);
  assert.match(lifecycle, /const replaceClocks = \(\) =>/);
  assert.match(lifecycle, /const disposeClocks = \(\) =>/);
  assert.match(lifecycle, /if \(clocksDisposed\) \{ clocks = makeClocks\(\)/);
  assert.match(lifecycle, /selectRecord\(key: string\)[\s\S]*?replaceClocks\(\)/);
  assert.match(lifecycle, /getClock\(operation: RecordOperation\): MaestroOperationClock \| null/);
  assert.match(controller, /operationClockId: own\.recordLifecycle\.getClock\("description"\)\?\.id/);
  assert.match(loader, /X-Maestro-Operation-Clock/);
  const blankNode = fs.readFileSync("src/lib/bnode/client-record.ts", "utf8");
  assert.match(blankNode, /operationClockId\?: string/);
  assert.match(blankNode, /X-Maestro-Operation-Clock/);
  assert.match(interfaces, /recordDescriptionClock\?: MaestroOperationClock/);
  assert.match(controller, /recordDescriptionClock: own\.recordLifecycle\.getClock\("description"\)/);
  assert.match(pane, /operationClock=\{workspace\.recordDescriptionClock\}/);
  assert.match(pane, /operationClock=\{isDescribing \? workspace\.recordDescriptionClock : undefined\}/);
});

test("Record graph, author, policy, format and validation work use separate session-owned clocks", () => {
  assert.match(lifecycle, /graphs: createMaestroOperationClock\(\)/);
  assert.match(lifecycle, /authors: createMaestroOperationClock\(\)/);
  assert.match(controller, /getClock\("graphs"\)/);
  assert.match(controller, /getClock\("authors"\)/);
  assert.match(controller, /getClock\("policy"\)/);
  assert.match(controller, /getClock\("format"\)/);
  assert.match(controller, /getClock\("validation"\)/);
  assert.match(controller, /X-Maestro-Operation-Clock/);
  assert.match(fs.readFileSync("src/lib/record-authors.ts", "utf8"), /operationClockId/);
  assert.match(fs.readFileSync("src/lib/client-personal-sparql.ts", "utf8"), /X-Maestro-Operation-Clock/);
  assert.match(fs.readFileSync("src/canvas/right/validator.tsx", "utf8"), /operationClockId/);
  assert.match(pane, /operationClock=\{workspace\.recordGraphClock\}/);
  assert.match(pane, /operationClock=\{workspace\.recordAuthorClock\}/);
  assert.match(pane, /workspace\.recordPolicyClock/);
  assert.match(pane, /workspace\.recordFormatClock/);
  assert.match(pane, /workspace\.recordValidationClock/);
  assert.doesNotMatch(fs.readFileSync("src/canvas/right/formatted-record-skeleton.tsx", "utf8"), /clockScope/);
});
