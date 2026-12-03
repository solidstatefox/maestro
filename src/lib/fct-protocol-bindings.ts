import type { SparqlJsonResults, SparqlBindingTerm } from "./fct-sparql-translator";

/** Restore the external FCT response-column contract after the compiler has
 * used canonical-ID-safe internal SPARQL variables. No data or RDF term
 * coercion occurs here; only binding keys/head.vars are translated. */
export function normalizeCompiledFctBindings(
  parsed: SparqlJsonResults,
  bindingAliases: Readonly<Record<string, string>> | undefined,
): SparqlJsonResults {
  if (!bindingAliases || !Object.keys(bindingAliases).length) return parsed;
  const keys = parsed.head?.vars ?? [];
  const convert = (key: string) => bindingAliases[key] ?? key;
  const mappedKeys = keys.map(convert);
  if (new Set(mappedKeys).size !== mappedKeys.length)
    throw new Error("FCT compiler produced duplicate external result-column names.");
  return {
    ...parsed,
    ...(parsed.head ? { head: { ...parsed.head, ...(parsed.head.vars ? { vars: mappedKeys } : {}) } } : {}),
    ...(parsed.results ? { results: { ...parsed.results,
      ...(parsed.results.bindings ? { bindings: parsed.results.bindings.map(row => {
        const next: Record<string, SparqlBindingTerm> = {};
        for (const [key, term] of Object.entries(row)) {
          const external = convert(key);
          if (Object.hasOwn(next, external)) throw new Error("Duplicate external FCT result binding.");
          next[external] = term;
        }
        return next;
      }) } : {}),
    } } : {}),
  };
}

