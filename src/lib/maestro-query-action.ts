"use client";

import { fctQueryTreeApi } from "@/lib/fct-query-api";

const ALLOWED_ACTIONS = new Set([
  "addProperty", "removeProperty", "setPropertyValues", "setPropertyValue", "setPropertyRange", "setRoleValue",
  "addNestedProperty", "addNestedPropertyOf", "addClass", "removeClass", "setRoleFilter",
  "setResultsPage", "showClassResults", "deleteNode", "setSearchText", "resetQuery", "setView",
  "setQueryAttribute", "setNodeAttribute", "setNodeText", "setValue", "insertNode", "replaceNode", "removeNode",
]);

function splitArguments(source: string): string[] {
  const args: string[] = [];
  let start = 0, quote = "", escaped = false, depth = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\"" || ch === "'") quote = ch;
    else if (ch === "{" || ch === "[" || ch === "(") depth++;
    else if (ch === "}" || ch === "]" || ch === ")") depth--;
    else if (ch === "," && depth === 0) { args.push(source.slice(start, i).trim()); start = i + 1; }
  }
  if (source.slice(start).trim()) args.push(source.slice(start).trim());
  return args;
}

function datasetValue(element: Element, name: string): unknown {
  const value = (element as HTMLElement).dataset[name];
  if (value === undefined) throw new Error(`Missing mui:action data binding: ${name}`);
  if (name === "checked") {
    if (value !== "true" && value !== "false") throw new Error("The checked data binding must be true or false.");
    return value === "true";
  }
  if (name === "jsonTerm") {
    if (value.length > 12000) throw new Error("The RDF term binding is too large.");
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("The RDF term binding must be a JSON object.");
    const term = parsed as Record<string, unknown>;
    if (typeof term.text !== "string" || term.text.length > 8000 ||
        (term.datatype !== undefined && (typeof term.datatype !== "string" || term.datatype.length > 2048)) ||
        (term.lang !== undefined && (typeof term.lang !== "string" || term.lang.length > 128)) ||
        Object.keys(term).some(key => !["text", "datatype", "lang"].includes(key))) {
      throw new Error("The RDF term binding must contain text and optional datatype/lang strings.");
    }
    return term;
  }
  return value;
}

/** Interpret only a direct allowlisted API call. No JavaScript evaluation occurs. */
export function dispatchMaestroQueryAction(source: string, element: Element): unknown {
  if (source.length > 4000) throw new Error("Template action is too long.");
  const match = source.trim().match(/^fctQueryTreeApi\.([A-Za-z][A-Za-z0-9]*)\(([\s\S]*)\)\s*;?$/);
  if (!match || !ALLOWED_ACTIONS.has(match[1])) throw new Error("Only direct calls to Maestro's allowlisted query-update API are permitted in mui:action.");
  const args = splitArguments(match[2]).map(raw => {
    if (raw === "undefined") return undefined;
    if (raw === "null" || raw === "true" || raw === "false" || /^-?\d+(?:\.\d+)?$/.test(raw)) return JSON.parse(raw);
    const binding = raw.match(/^event\.currentTarget\.dataset\.([A-Za-z][A-Za-z0-9]*)$/);
    if (binding) return datasetValue(element, binding[1]);
    if (raw.startsWith('"')) return JSON.parse(raw);
    if (raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, "\\");
    throw new Error("mui:action arguments must be literals or event.currentTarget.dataset bindings.");
  });
  if (args.length === 0 || args[0] !== undefined) throw new Error("A mui:action must pass undefined first so Maestro applies the operation to the live query.");
  const operation = (fctQueryTreeApi as unknown as Record<string, (...values: unknown[]) => unknown>)[match[1]];
  if (typeof operation !== "function") throw new Error("The requested live-query operation is unavailable.");
  return operation(...args);
}
