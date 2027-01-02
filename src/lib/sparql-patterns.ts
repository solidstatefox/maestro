/** Typed SPARQL graph patterns. Callers describe structure; only this module
 * writes the syntax, so separators, escaping and bracing are decided once. */
export type SparqlVar = Readonly<{ kind: "var"; name: string }>;
export type SparqlIri = Readonly<{ kind: "iri"; value: string }>;
export type SparqlLiteral = Readonly<{ kind: "literal"; value: string | boolean }>;
export type SparqlTermNode = SparqlVar | SparqlIri | SparqlLiteral;
/** Property path over fixed IRIs: zero or more steps through any of them, in either direction. */
export type SparqlPath = Readonly<{ kind: "any-path"; iris: readonly SparqlIri[] }> | Readonly<{ kind: "one-or-more"; iri: SparqlIri }>;

export type SparqlExpr =
  | SparqlTermNode
  | Readonly<{ kind: "call"; name: "STR" | "LCASE" | "LANG" | "LANGMATCHES" | "REGEX" | "isNumeric" | "isIRI"; args: readonly SparqlExpr[] }>
  | Readonly<{ kind: "in"; value: SparqlExpr; options: readonly SparqlTermNode[] }>
  | Readonly<{ kind: "binary"; operator: "=" | "||" | "&&"; left: SparqlExpr; right: SparqlExpr }>;

export type SparqlGroupPattern =
  | Readonly<{ kind: "triple"; subject: SparqlVar | SparqlIri; predicate: SparqlVar | SparqlIri | SparqlPath; object: SparqlTermNode }>
  | Readonly<{ kind: "values"; variable: SparqlVar; terms: readonly SparqlIri[] }>
  | Readonly<{ kind: "filter"; expression: SparqlExpr }>
  | Readonly<{ kind: "bind"; expression: SparqlExpr; as: SparqlVar }>
  | Readonly<{ kind: "optional"; patterns: readonly SparqlGroupPattern[] }>
  | Readonly<{ kind: "union"; branches: readonly (readonly SparqlGroupPattern[])[] }>
  | Readonly<{ kind: "subquery"; distinct: boolean; projections: readonly Readonly<{ from: SparqlVar; as: SparqlVar }>[]; compiledWhere: string }>;

export function variable(name: string): SparqlVar {
  const bare = name.replace(/^\?/, "");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(bare)) throw new Error("Invalid SPARQL variable name.");
  return { kind: "var", name: bare };
}
export function iri(value: string): SparqlIri {
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:[^<>"{}|^`\\\u0000-\u0020]*$/.test(value)) throw new Error("Invalid SPARQL IRI.");
  return { kind: "iri", value };
}
export const literal = (value: string | boolean): SparqlLiteral => ({ kind: "literal", value });
export const call = (name: Extract<SparqlExpr, { kind: "call" }>["name"], ...args: SparqlExpr[]): SparqlExpr => ({ kind: "call", name, args });
export const binary = (operator: "=" | "||" | "&&", left: SparqlExpr, right: SparqlExpr): SparqlExpr => ({ kind: "binary", operator, left, right });
export const isIn = (value: SparqlExpr, options: readonly SparqlTermNode[]): SparqlExpr => ({ kind: "in", value, options });
export const triple = (subject: SparqlVar | SparqlIri, predicate: SparqlVar | SparqlIri | SparqlPath, object: SparqlTermNode): SparqlGroupPattern => ({ kind: "triple", subject, predicate, object });
export const values = (target: SparqlVar, terms: readonly SparqlIri[]): SparqlGroupPattern => ({ kind: "values", variable: target, terms });
export const filter = (expression: SparqlExpr): SparqlGroupPattern => ({ kind: "filter", expression });
export const bind = (expression: SparqlExpr, as: SparqlVar): SparqlGroupPattern => ({ kind: "bind", expression, as });
export const optional = (...patterns: SparqlGroupPattern[]): SparqlGroupPattern => ({ kind: "optional", patterns });
export const union = (...branches: SparqlGroupPattern[][]): SparqlGroupPattern => ({ kind: "union", branches });

export function renderTerm(term: SparqlTermNode): string {
  if (term.kind === "var") return "?" + term.name;
  if (term.kind === "iri") return "<" + term.value + ">";
  return typeof term.value === "boolean" ? String(term.value) : JSON.stringify(term.value);
}
function renderPath(path: SparqlPath): string {
  if (path.kind === "one-or-more") return renderTerm(path.iri) + "+";
  if (!path.iris.length) throw new Error("A SPARQL property path requires at least one IRI.");
  return "(" + path.iris.flatMap((item) => [renderTerm(item), "^" + renderTerm(item)]).join("|") + ")*";
}
export function renderExpression(expression: SparqlExpr): string {
  switch (expression.kind) {
    case "call": return expression.name + "(" + expression.args.map(renderExpression).join(", ") + ")";
    // IN lists are comma-separated; VALUES blocks (below) are space-separated.
    case "in": return renderExpression(expression.value) + " IN (" + expression.options.map(renderTerm).join(", ") + ")";
    case "binary": return "(" + renderExpression(expression.left) + " " + expression.operator + " " + renderExpression(expression.right) + ")";
    default: return renderTerm(expression);
  }
}
const group = (patterns: readonly SparqlGroupPattern[]): string => "{ " + patterns.map(renderPattern).join(" ") + " }";
export function renderPattern(pattern: SparqlGroupPattern): string {
  switch (pattern.kind) {
    case "triple": {
      const predicate = pattern.predicate.kind === "var" || pattern.predicate.kind === "iri" ? renderTerm(pattern.predicate) : renderPath(pattern.predicate);
      return renderTerm(pattern.subject) + " " + predicate + " " + renderTerm(pattern.object) + " .";
    }
    case "values": return "VALUES " + renderTerm(pattern.variable) + " { " + pattern.terms.map(renderTerm).join(" ") + " }";
    case "filter": return "FILTER(" + renderExpression(pattern.expression) + ")";
    case "bind": return "BIND(" + renderExpression(pattern.expression) + " AS " + renderTerm(pattern.as) + ")";
    case "optional": return "OPTIONAL " + group(pattern.patterns);
    case "union": return pattern.branches.map(group).join(" UNION ");
    // compiledWhere is the FCT compiler's own output, never user or caller-authored text.
    case "subquery": return "{ SELECT " + (pattern.distinct ? "DISTINCT " : "") +
      pattern.projections.map((item) => "(" + renderTerm(item.from) + " AS " + renderTerm(item.as) + ")").join(" ") +
      " WHERE { " + pattern.compiledWhere + " } }";
  }
}
