"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const workspace = fs.readFileSync(path.join(root, "src/canvas/utils/workspace-controller.tsx"), "utf8");
const cache = fs.readFileSync(path.join(root, "src/lib/client-query-cache.ts"), "utf8");

test("workspace actor identity is SSR-stable, per-instance, and not generated randomly during render", () => {
  assert.match(workspace, /import\s*\{[^}]*\buseId\b[^}]*\}\s*from\s*["']react["']/s);
  assert.match(workspace, /const queryWorkspaceId\s*=\s*`workspace:\$\{useId\(\)\}`/);
  assert.doesNotMatch(workspace, /useState\s*\(\s*\(\)\s*=>\s*`workspace:\$\{crypto\.randomUUID\(\)\}`\s*\)/);
  assert.match(workspace, /registerMaestroQueryWorkspace\(queryWorkspaceId, queryViewController\)/);
  assert.match(workspace, /return\s*\(\)\s*=>\s*\{\s*unregister\(\);\s*queryViewController\.stop\(\);\s*\}/);
  assert.match(cache, /const queryWorkspaces = new Map<string, MaestroQueryViewCoordinator>\(\)/);
  assert.match(cache, /if \(!workspaceId \|\| queryWorkspaces\.has\(workspaceId\)\)/);
});

test("render-stable ID changes only the workspace registry; query dispatch remains actor-owned", () => {
  assert.match(workspace, /const \[queryViewController\] = useState\(createMaestroQueryViewCoordinator\)/);
  assert.match(workspace, /queryViewController\.select\(\{ \.\.\.queryViewController\.getSelection\(\), \.\.\.change \}\)/);
  assert.match(workspace, /const viewSelection = viewActorSnapshot\.context\.selection;/);
  assert.match(workspace, /const foregroundOwner = maestroQueryViewOwner\(viewSelection\);/);
  assert.match(workspace, /const activeViewQueryHeaders = \{\s*"x-maestro-view-tab": foregroundOwner\.tab,\s*"x-maestro-view-ribbon": foregroundOwner\.ribbon,\s*\};/);
  assert.match(workspace, /queryViewController\.getSnapshot, queryViewController\.getSnapshot\)/);
  const authority = fs.readFileSync(path.join(root, "src/lib/app-lifecycle/query-view-ownership.ts"), "utf8");
  assert.match(authority, /if \(tab === "browse"\) return \{ key: "browse", tab, ribbon: "browse" \};/);
  assert.match(authority, /selection\.viewPanel === "providers" \? `providers:/);
  assert.match(authority, /: `perspectives:\$\{selection\.selectedViewUri/);
  assert.match(authority, /const ribbon = `\$\{selection\.selectedAnalysisUri \|\| "default"\}\$\{selection\.histogram/);
});
