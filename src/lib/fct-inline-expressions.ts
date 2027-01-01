/** Query Tree IDs are document-local base36 identifiers; underscore is reserved
 * for deterministic compiler-owned variable suffixes. */
import { isValidFctNodeId } from "./fct-node-identity";
export function fctVar(id: string, suffix?: string): string {
  if (!isValidFctNodeId(id)) throw new Error(`Invalid canonical FCT node ID: ${id}`);
  if (suffix !== undefined && !/^[a-z][a-z0-9_]*$/.test(suffix)) throw new Error("Invalid compiler variable suffix.");
  return `?${id}${suffix ? `_${suffix}` : ""}`;
}

/** Canonical suffixes for compiler-owned FCT projection variables. */
export const FCT_VAR_SUFFIX = {
  COUNT: "ct",
  OUTPUT_COUNT: "out_ct",
  OUTPUT_PREFIX: "out",
  TEXT_VALUE: "text_value",
  TEXT_PREDICATE: "text_predicate",
  TEXT_RESOURCE_TYPE: "text_resource_type",
} as const;

export function fctCountVar(nodeId: string): string {
  return fctVar(nodeId, FCT_VAR_SUFFIX.COUNT);
}

export function fctOutputCountVar(nodeId: string): string {
  return fctVar(nodeId, FCT_VAR_SUFFIX.OUTPUT_COUNT);
}

export function fctOutputColumnVar(nodeId: string, column: string): string {
  if (!/^[a-z][a-z0-9_]*$/i.test(column)) throw new Error("Invalid FCT output column.");
  return fctVar(nodeId, `${FCT_VAR_SUFFIX.OUTPUT_PREFIX}_${column.toLowerCase()}`);
}

/** Match the translator's historic outputVariable("n") special case. */
export function fctOutputVar(nodeId: string, column: string): string {
  return column.toLowerCase() === "n" ? fctCountVar(nodeId) : fctOutputColumnVar(nodeId, column);
}

export function fctTextValueVar(nodeId: string): string {
  return fctVar(nodeId, FCT_VAR_SUFFIX.TEXT_VALUE);
}

export function fctTextPredicateVar(nodeId: string): string {
  return fctVar(nodeId, FCT_VAR_SUFFIX.TEXT_PREDICATE);
}

export function fctTextResourceTypeVar(nodeId: string): string {
  return fctVar(nodeId, FCT_VAR_SUFFIX.TEXT_RESOURCE_TYPE);
}
/** This is an expression-only surface, not a SPARQL statement editor.
 * Every byte must belong to the restricted scalar-expression token language. */
export function allowedBifFunctionsFromChain(functionChain?: string, allowsExtensionFunction?: (name:string)=>boolean): ReadonlySet<string> {
  if (!functionChain) return new Set();
  try {
    const parsed = JSON.parse(functionChain) as {kind?:unknown;bifStage?:{canonicalName?:unknown}};
    const name = parsed?.kind === "pipeline" ? parsed.bifStage?.canonicalName : undefined;
    const qualified=typeof name==="string"&&/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)?`bif:${name.toLowerCase()}`:"";
    return qualified&&allowsExtensionFunction?.(qualified)?new Set([qualified]):new Set();
  } catch { return new Set(); }
}
export function validateInlineFctExpression(raw: string, availableIds: ReadonlySet<string>, allowedBifFunctions: ReadonlySet<string> = new Set()): string[] {
  if (raw.length > 4096 || !raw.trim()) throw new Error("Inline expression must contain 1–4096 characters.");
  const ids = new Set<string>();
  const tokens: string[] = [];
  const lex = /\s*(\?[a-z0-9][a-z0-9_]*|\"(?:[^\"\\\x00-\x1f]|\\[\"\\nrt])*\"|'(?:[^'\\\x00-\x1f]|\\['\\nrt])*'|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|(?:[a-zA-Z][a-zA-Z0-9_]*:)?[a-zA-Z_][a-zA-Z0-9_]*|!=|<=|>=|&&|\|\||[()+*\/,%<>=!-])/gy;
  for(let at=0;at<raw.length;) {
    if (!raw.slice(at).trim()) break;
    lex.lastIndex=at; const match=lex.exec(raw);
    if(!match || tokens.length>1024) throw new Error("Inline function contains unsupported SPARQL syntax.");
    tokens.push(match[1]);at=lex.lastIndex;
  }
  const fns=new Set(["if","coalesce","bound","str","strlen","strdt","substr","concat","replace","regex","contains","strstarts","strends","lcase","ucase","lang","datatype","iri","isiri","isliteral","isnumeric","isblank","sameTerm","abs","ceil","floor","round","rand","year","month","day","hours","minutes","seconds","now","encode_for_uri","xsd:double","xsd:decimal","xsd:integer","xsd:float","xsd:string","xsd:boolean","xsd:date","xsd:datetime","bif:log","bif:log10","bif:exp","bif:power","bif:sqrt","bif:sin","bif:cos","bif:tan","bif:floor","bif:ceiling","bif:round","bif:asin","bif:acos","bif:atan","bif:sinh","bif:cosh","bif:tanh","bif:mod","bif:pi","bif:encode_b32_num","bif:decode_b32_num","bif:base36dec","bif:base36enc","bif:bin2hex","bif:hex2bin","bif:aref","bif:sprintf_inverse","bif:sprintf"]);
  let depth=0;
  for(let i=0;i<tokens.length;i++) {
    const token=tokens[i], lower=token.toLowerCase();
    if(token.startsWith("?")) {
      const id=token.slice(1);if(!availableIds.has(id))throw new Error(`Expression references unavailable Query Tree variable ?${id}.`);
      ids.add(id);
    } else if(token==="(") {if(++depth>48) throw new Error("Expression nesting exceeds 48 levels.");}
    else if(token===")") {if(--depth<0)throw new Error("Unbalanced expression parentheses.");}
    else if(/^[a-z]/i.test(token) && !token.startsWith("xsd:") && !token.startsWith("bif:") && !token.startsWith("sql:")) {
      if(!["true","false","and","or","not","in"].includes(lower) && !(tokens[i+1]==="(" && fns.has(lower)))throw new Error(`Unsupported function or identifier ${token}.`);
    } else if((token.startsWith("xsd:")||token.startsWith("bif:")||token.startsWith("sql:")) && !(tokens[i+1]==="(" && (fns.has(lower) || token.startsWith("bif:") && allowedBifFunctions.has(lower) || token.startsWith("sql:"))))throw new Error(`Unsupported scalar function ${token}.`);
  }
  if(depth!==0 || !ids.size)throw new Error("Expression needs balanced parentheses and at least one bound Query Tree variable.");
  return [...ids];
}
