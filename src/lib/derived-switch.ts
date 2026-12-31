import { validateInlineFctExpression } from "./fct-inline-expressions";

export type DerivedSwitchOperator = "=" | "!=" | ">" | ">=" | "<" | "<=";
export type DerivedSwitchCase = { operator: DerivedSwitchOperator; value: string; output: string };

function operand(raw: string, ids: ReadonlySet<string>, label: string): string {
  const value = raw.trim();
  if (!value || value.length > 4096) throw new Error(`${label} must contain 1–4096 characters.`);
  if (/^(?:[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|true|false)$/i.test(value)) return value;
  if (/^(?:"(?:[^"\\\x00-\x1f]|\\["\\nrt])*"|\x27(?:[^\x27\\\x00-\x1f]|\\[\x27\\nrt])*\x27)$/.test(value)) return value;
  validateInlineFctExpression(value, ids);
  return value;
}

export function buildDerivedSwitchExpression(input: string, cases: readonly DerivedSwitchCase[], elseOutput: string): string {
  const ids = new Set((input.match(/\?[a-z][a-z0-9]*/g) ?? []).map(item => item.slice(1)));
  if (!cases.length || cases.length > 32) throw new Error("Switch needs 1–32 cases.");
  let result = operand(elseOutput, ids, "ELSE output");
  for (let index = cases.length - 1; index >= 0; index--) {
    const item = cases[index];
    if (!["=", "!=", ">", ">=", "<", "<="].includes(item.operator)) throw new Error("Unsupported Switch comparison operator.");
    const value = operand(item.value, ids, `Case ${index + 1} comparison value`);
    const output = operand(item.output, ids, `Case ${index + 1} output`);
    result = `IF((${input}) ${item.operator} (${value}), (${output}), (${result}))`;
  }
  return result;
}
