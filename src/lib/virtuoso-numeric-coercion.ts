/** Generic FCT numeric range semantics. Coercion is explicit in the FCT value
 * metadata; RDF terms are never silently rewritten or retyped in storage. */

// SPARQL regex: signed integers, decimals (.5, -2., +3.125) and exponent
// notation (1e-3). Deliberately excludes time offsets, units, NaN and INF.
// Character class [.] avoids embedded SPARQL/backslash escaping differences.
export const NUMERIC_LEXICAL_PATTERN = "^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$";

export function isCoercibleNumericLexical(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 80 &&
    new RegExp(NUMERIC_LEXICAL_PATTERN).test(trimmed) && Number.isFinite(Number(trimmed));
}

/** Sanitize the argument of the standard SPARQL cast itself. Do not depend
 * on FILTER/BIND execution order to protect a throwing SQL bif:number call.
 * Native numeric terms never need lexical conversion; reject invalid/nonfinite
 * lexical values rather than interpreting a fallback zero as evidence. */
export function numericLexicalEligible(term: string): string {
  const lexical = `bif:trim(STR(${term}))`;
  return `IF(isLiteral(${term}) && !isNumeric(${term}), STRLEN(${lexical}) <= 80 && REGEX(${lexical}, "${NUMERIC_LEXICAL_PATTERN}"), false)`;
}
export function safeLexicalNumericCast(term: string): string {
  const lexical = `bif:trim(STR(${term}))`;
  return `<http://www.w3.org/2001/XMLSchema#double>(IF(${numericLexicalEligible(term)}, ${lexical}, "0"))`;
}
export function guardedNumericRangeFilter(term: string, operator: ">=" | "<=", bound: string): string {
  const converted = safeLexicalNumericCast(term);
  return `(IF(isNumeric(${term}), bif:isfinitenumeric(${term}) && ${term} ${operator} ${bound}, IF(${numericLexicalEligible(term)}, bif:isfinitenumeric(${converted}) && ${converted} ${operator} ${bound}, false)))`;
}
