/** Heuristic guard: string literals carrying SPARQL syntax outside the builder
 * may only decrease. After migrating code, lower the numbers with
 *   UPDATE_SPARQL_BASELINE=1 node --import tsx --test tests/maestro-sparql-raw-ratchet.test.ts */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import test from "node:test";

const root = resolve(__dirname, "..");
const baselinePath = join(root, "tests/sparql-raw-baseline.json");
const owners = new Set(["src/lib/sparql-builder.ts", "src/lib/fct-sparql-translator.ts"]);
const syntax = /["'`][^"'`\n]*(\bSELECT[ (]|\bASK\b[ {]|\bWHERE ?\{|\bVALUES \?|\bFILTER ?\(|\bOPTIONAL ?\{|\bUNION ?\{|\bGRAPH <|\bINSERT DATA\b|\bDELETE DATA\b)/;

function scan(folder: string, found: Record<string, number> = {}): Record<string, number> {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) scan(path, found);
    else if (/\.tsx?$/.test(entry.name)) {
      const name = relative(root, path).replace(/\\/g, "/");
      const count = owners.has(name) ? 0 : readFileSync(path, "utf8").split("\n").filter((line) => syntax.test(line)).length;
      if (count) found[name] = count;
    }
  }
  return found;
}

test("no file gains hand-written SPARQL", () => {
  const current = scan(join(root, "src"));
  if (process.env.UPDATE_SPARQL_BASELINE) writeFileSync(baselinePath, JSON.stringify(current, Object.keys(current).sort(), 1) + "\n");
  const baseline: Record<string, number> = JSON.parse(readFileSync(baselinePath, "utf8"));
  const grown = Object.entries(current).filter(([file, count]) => count > (baseline[file] ?? 0))
    .map(([file, count]) => `${file}: ${baseline[file] ?? 0} -> ${count}`);
  assert.deepEqual(grown, [], "Build these with src/lib/sparql-patterns.ts instead of strings.");
});
