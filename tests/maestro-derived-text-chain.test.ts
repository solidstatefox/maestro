
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DERIVED_TEXT_CATALOG,
  buildDerivedTextChain,
} from "../src/lib/derived-text-catalog";

import { validateInlineFctExpression } from "../src/lib/fct-inline-expressions";

const availableIds = new Set(["ak"]);

function build(operation: string, overrides: Partial<{
  pattern: string;
  replacement: string;
  flags: string;
}> = {}) {
  return buildDerivedTextChain("ak", [{
    id: "step-1",
    operation: operation as "replace",
    pattern: "",
    replacement: "",
    flags: "",
	start: "1",
length: "1",
    ...overrides,
  }]);
}

test("text catalogue has unique stable operation IDs", () => {
  assert.equal(
    new Set(DERIVED_TEXT_CATALOG.map((item) => item.id)).size,
    DERIVED_TEXT_CATALOG.length,
  );

  assert.deepEqual(
    DERIVED_TEXT_CATALOG.map((item) => item.id),
    ["replace", "regex", "concat", "lcase", "ucase", "strlen", "str", "substr"],
  );
});

test("every text operation produces a valid inline FCT expression", () => {
  for (const operation of DERIVED_TEXT_CATALOG) {
    const expression = build(operation.id, {
      pattern: "old",
      replacement: "new",
      flags: "i",
    });

    assert.deepEqual(
      validateInlineFctExpression(expression, availableIds),
      ["ak"],
      operation.id,
    );
  }
});

test("operations compose in order, each wrapping the preceding result", () => {
  const expression = buildDerivedTextChain("ak", [
    {
      id: "1",
      operation: "lcase",
      pattern: "",
      replacement: "",
      flags: "",
	  	start: "1",
length: "1",
    },
    {
      id: "2",
      operation: "replace",
      pattern: "old",
      replacement: "new",
      flags: "i",
	  	start: "1",
length: "1",
    },
    {
      id: "3",
      operation: "strlen",
      pattern: "",
      replacement: "",
      flags: "",
	  	start: "1",
length: "1",
    },
  ]);

  assert.equal(
    expression,
    'STRLEN(STR(REPLACE(STR(LCASE(STR(?ak))), "old", "new", "i")))',
  );

  assert.deepEqual(
    validateInlineFctExpression(expression, availableIds),
    ["ak"],
  );
});

test("regex matching produces a boolean expression accepted by the validator", () => {
  const expression = build("regex", {
    pattern: "^Maestro",
    flags: "i",
  });

  assert.equal(
    expression,
    'REGEX(STR(?ak), "^Maestro", "i")',
  );

  assert.deepEqual(
    validateInlineFctExpression(expression, availableIds),
    ["ak"],
  );
});

test("text literals safely preserve quotes, backslashes and whitespace", () => {
  const expression = build("concat", {
    replacement: 'say "hello"\\world\nnext\tline',
  });

  assert.deepEqual(
    validateInlineFctExpression(expression, availableIds),
    ["ak"],
  );
});

test("regex flags accept only supported unique flags", () => {
  assert.doesNotThrow(() => build("regex", {
    pattern: "test",
    flags: "imsx",
  }));

  assert.throws(
    () => build("regex", { pattern: "test", flags: "g" }),
    /flags/,
  );

  assert.throws(
    () => build("replace", { pattern: "test", flags: "ii" }),
    /duplicates/,
  );
});

test("source IDs, empty chains and excessive chains are rejected", () => {
  assert.throws(
    () => buildDerivedTextChain("bad_id", [{
      id: "1",
      operation: "lcase",
      pattern: "",
      replacement: "",
      flags: "",
	  	start: "1",
length: "1",
    }]),
    /node ID/,
  );

  assert.throws(
    () => buildDerivedTextChain("ak", []),
    /1–32/,
  );

  const steps = Array.from({ length: 33 }, (_, index) => ({
    id: String(index),
    operation: "lcase" as const,
    pattern: "",
    replacement: "",
    flags: "",
		start: "1",
length: "1",
  }));

  assert.throws(
    () => buildDerivedTextChain("ak", steps),
    /1–32/,
  );
});

test("oversized patterns and replacements are rejected", () => {
  assert.throws(
    () => build("regex", { pattern: "x".repeat(2001) }),
    /pattern exceeds/,
  );

  assert.throws(
    () => build("concat", { replacement: "x".repeat(2001) }),
    /replacement exceeds/,
  );
});

test("unknown operations are rejected", () => {
  assert.throws(
    () => buildDerivedTextChain("ak", [{
      id: "1",
      operation: "unknown" as "lcase",
      pattern: "",
      replacement: "",
      flags: "",
	  	start: "1",
length: "1",
    }]),
    /Unknown text operation/,
  );
});
