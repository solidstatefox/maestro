const test = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join, relative, resolve } = require("node:path");

const root = resolve(process.cwd(), "src");
function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

test("production FCT query consumers use the builder entry point, not the legacy compiler", () => {
  const offenders = sourceFiles(root)
    .filter(path => !path.endsWith(join("lib", "fct-sparql-translator.ts")))
    .filter(path => /\bcompileFctXmlToSparql\b/.test(readFileSync(path, "utf8")))
    .map(path => relative(process.cwd(), path).replaceAll("\\", "/"));
  assert.deepEqual(offenders, [], "Replace legacy FCT compiler imports/calls with buildFctSparql or a query-family builder.");
  const translator = readFileSync(join(root, "lib", "fct-sparql-translator.ts"), "utf8");
  assert.match(translator, /export function buildFctSparql\(/);
  assert.match(translator, /export function buildFctScopeSparql\\(/);\n  assert.match(translator, /@deprecated Use buildFctSparql or a query-family builder/);\n  assert.match(translator, /@deprecated Use buildFctScopeSparql/);
});
