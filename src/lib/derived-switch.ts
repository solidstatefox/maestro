import { validateInlineFctExpression } from "./fct-inline-expressions";

export type DerivedSwitchOperator = "=" | "!=" | ">" | ">=" | "<" | "<=";
export type DerivedSwitchCase = {
  operator: DerivedSwitchOperator;
  value: string;
  output: string;
};

function operand(raw: string, ids: ReadonlySet<string>, label: string): string {
  const value = raw.trim();
  if (!value || value.length > 4096) {
    throw new Error(`${label} must contain 1–4096 characters.`);
  }

  // Preserve scalar RDF/SPARQL terms as typed terms rather than quoting them.
  if (/^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|true|false)$/i.test(value)) {
    return value;
  }
  if (/^(?:"(?:[^"\\\x00-\x1f]|\\["\\nrt])*"|'(?:[^'\\\x00-\x1f]|\\['\\nrt])*')$/.test(value)) {
    return value;
  }

  validateInlineFctExpression(value, ids);
  return value;
}

export function buildDerivedSwitchExpression(
  input: string,
  cases: readonly DerivedSwitchCase[],
  elseOutput: string,
): string {
  const ids = new Set((input.match(/\?[a-z0-9]+/gi) ?? []).map(item => item.slice(1)));
  if (!cases.length || cases.length > 32) {
    throw new Error("Switch needs 1–32 cases.");
  }

  let result = operand(elseOutput, ids, "ELSE output");
  for (let index = cases.length - 1; index >= 0; index--) {
    const item = cases[index];
    if (!["=", "!=", ">", ">=", "<", "<="].includes(item.operator)) {
      throw new Error("Unsupported Switch comparison operator.");
    }
    const value = operand(item.value, ids, `Case ${index + 1} comparison value`);
    const output = operand(item.output, ids, `Case ${index + 1} output`);
    result = `IF((${input}) ${item.operator} (${value}), (${output}), (${result}))`;
  }
  return result;
}
