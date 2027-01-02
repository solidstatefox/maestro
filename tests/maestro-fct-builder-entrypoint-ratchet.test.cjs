const test = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join, relative, resolve } = require("node:path");

const sourceRoot = resolve(process.cwd(), "src");
const toolRoot = resolve(process.cwd(), "tools");
const testRoot = resolve(process.cwd(), "tests");
function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx|js|cjs|mjs)$/.test(entry.name) ? [path] : [];
  });
}

test("production FCT query consumers use builder entry points, not legacy compilers", () => {
  const offenders = [...sourceFiles(sourceRoot), ...sourceFiles(toolRoot), ...sourceFiles(testRoot)]
    .filter(path => !path.endsWith(join("lib", "fct-sparql-translator.ts")))
    .filter(path => !path.endsWith("maestro-fct-builder-entrypoint-ratchet.test.cjs"))
    .filter(path => /\b(?:compileFctXmlToSparql|compileFctScopeToSparql)\b/.test(readFileSync(path, "utf8")))
    .map(path => relative(process.cwd(), path).replaceAll("\\", "/"));
  assert.deepEqual(offenders, [], "Replace legacy FCT compiler imports/calls with buildFctSparql or a query-family builder.");
  const translator = readFileSync(join(sourceRoot, "lib", "fct-sparql-translator.ts"), "utf8");
  assert.match(translator, /export function buildFctSparql\(/);
  assert.match(translator, /export function buildFctScopeSparql\(/);
  assert.match(translator, /@deprecated Use buildFctSparql or a query-family builder/);
  assert.match(translator, /@deprecated Use buildFctScopeSparql/);
  assert.ok(translator.includes("createSparqlBuilder(document.serverProfile)"));
  assert.ok(translator.includes("getCachedGraphServerCompilerProfile(endpoint)"));
});
