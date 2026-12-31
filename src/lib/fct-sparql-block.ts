import { validateInlineFctExpression } from "./fct-inline-expressions";

export type ValidatedSparqlBlock = { block: string; outputVariable: string };

const valueToken = /"(?:[^"\\\x00-\x1f]|\\["\\nrt])*"|'(?:[^'\\\x00-\x1f]|\\['\\nrt])*'|<[A-Za-z][A-Za-z0-9+.-]*:[^<>"{}|^`\s]*>|\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|true|false|[()]/gy;

function validateValues(raw: string, variables: string[]): void {
  const tokens: string[] = [];
  for (let at = 0; at < raw.length;) {
    // SPARQL DataBlock rows separate RDF terms with arbitrary whitespace.
    // Skip it before applying the sticky RDF-term tokenizer.
    const whitespace = /^\s+/.exec(raw.slice(at));
    if (whitespace) at += whitespace[0].length;
    if (at >= raw.length) break;
    valueToken.lastIndex = at;
    const match = valueToken.exec(raw);
    if (!match) throw new Error("SPARQL Block VALUES contains an unsupported RDF term.");
    tokens.push(match[0]); at = valueToken.lastIndex;
    if (tokens.length > 2048) throw new Error("SPARQL Block VALUES is too large.");
  }
  if (variables.length === 1) {
    if (tokens.some(token => token === "(" || token === ")"))
      throw new Error("Single-variable VALUES must contain a flat list of RDF terms.");
    return;
  }
  let cursor = 0;
  while (cursor < tokens.length) {
    if (tokens[cursor++] !== "(") throw new Error("Tuple VALUES rows must be parenthesized.");
    let count = 0;
    while (cursor < tokens.length && tokens[cursor] !== ")") {
      if (tokens[cursor] === "(") throw new Error("Nested VALUES tuples are not supported.");
      cursor++; count++;
    }
    if (tokens[cursor++] !== ")" || count !== variables.length)
      throw new Error("Each tuple VALUES row must provide one RDF term per variable.");
  }
}

function decodeNestedXmlCharacterReferences(value: string): string {
  // Some FCT clients preserve quotes as a nested numeric entity in the
  // expression attribute (e.g. &amp;#34;). XMLParser decodes only the outer
  // entity layer, leaving &#34; in the SPARQL text. Decode that remaining
  // character-reference layer before tokenization and compilation.
  return value.replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (reference, digits: string) => {
    const codePoint = digits[0].toLowerCase() === "x"
      ? Number.parseInt(digits.slice(1), 16)
      : Number.parseInt(digits, 10);
    if (!Number.isInteger(codePoint) || codePoint < 1 || codePoint > 0x10ffff ||
      (codePoint >= 0xd800 && codePoint <= 0xdfff)) return reference;
    return String.fromCodePoint(codePoint);
  });
}

function splitStatements(source: string): string[] {
  const result: string[] = [];
  let start = 0, parens = 0, braces = 0, quote = "", escaped = false, iri = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === quote) quote = "";
      continue;
    }
    if (iri) { if (c === ">") iri = false; continue; }
    if (c === '"' || c === "'") { quote = c; continue; }
    if (c === "<" && /^<[A-Za-z][A-Za-z0-9+.-]*:/.test(source.slice(i))) { iri = true; continue; }
    if (c === "(") parens++;
    else if (c === ")") parens--;
    else if (c === "{") braces++;
    else if (c === "}") braces--;
    else if (parens === 0 && braces === 0 &&
      (c === "\n" || /\s/.test(c) && /^(?:BIND|FILTER|VALUES)\\b/i.test(source.slice(i).trimStart()) &&
        i > start && /\\S/.test(source.slice(start, i)))) {
      const statement = source.slice(start, i).trim();
      if (statement) result.push(statement);
      start = i + 1;
    }
    if (parens < 0 || braces < 0) throw new Error("SPARQL Block has unbalanced delimiters.");
  }
  if (quote || iri || parens !== 0 || braces !== 0) throw new Error("SPARQL Block has unbalanced quotes or delimiters.");
  const tail = source.slice(start).trim();
  if (tail) result.push(tail);
  return result;
}

/** Restrict advanced derived facets to expression-only graph-pattern clauses.
 * No triples, SERVICE, GRAPH, subqueries, updates, or endpoint-controlled scope. */
export function validateDerivedSparqlBlock(raw: string, availableIds: ReadonlySet<string>, outputVariable = "output"): ValidatedSparqlBlock {
  if (!raw.trim() || raw.length > 16000) throw new Error("SPARQL Block must contain 1–16,000 characters.");
  if (!/^[a-z][a-z0-9_]*$/i.test(outputVariable)) throw new Error("Invalid SPARQL Block output variable.");
  const source = decodeNestedXmlCharacterReferences(raw).replace(/(^|\n)\\s*#[^\n]*/g, "$1").trim();
  const statements = splitStatements(source);
  if (!statements.length || statements.length > 128) throw new Error("SPARQL Block must contain 1–128 clauses.");
  const permitted = new Set(availableIds);
  const normalized: string[] = [];
  let outputCount = 0;
  for (const statement of statements) {
    const bind = statement.match(/^BIND\\s*\\(([\\s\\S]*)\\s+AS\\s+(\\?[a-z][a-z0-9_]*)\\s*\\)$/i);
    if (bind) {
      const alias = bind[2].slice(1);
      validateInlineFctExpression(bind[1], permitted);
      if (alias === outputVariable) outputCount++;
      else if (permitted.has(alias)) throw new Error("SPARQL Block cannot overwrite existing variable ?" + alias + ".");
      permitted.add(alias);
      normalized.push(statement);
      continue;
    }
    const filter = statement.match(/^FILTER\\s*(?:\\(([\\s\\S]*)\\)|([\\s\\S]+))$/i);
    if (filter) {
      validateInlineFctExpression(filter[1] ?? filter[2], permitted);
      normalized.push(statement);
      continue;
    }
    const values = statement.match(/^VALUES\\s+(\\?[a-z][a-z0-9_]*|\\(\\s*\\?[a-z][a-z0-9_]*(?:\\s+\\?[a-z][a-z0-9_]*)*\\s*\\))\\s*\\{([\\s\\S]*)\\}$/i);
    if (values) {
      const variables = [...values[1].matchAll(/\\?([a-z][a-z0-9_]*)/gi)].map(match => match[1]);
      if (!variables.length || variables.some(name => permitted.has(name)))
        throw new Error("SPARQL Block VALUES must introduce new local variables.");
      validateValues(values[2], variables);
      variables.forEach(name => permitted.add(name));
      normalized.push(statement);
      continue;
    }
    throw new Error("SPARQL Block supports only BIND, FILTER, and VALUES clauses.");
  }
  if (outputCount !== 1) throw new Error("SPARQL Block must contain exactly one BIND(... AS ?" + outputVariable + ").");
  return { block: normalized.join("\n"), outputVariable };
}
