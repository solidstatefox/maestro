/** Validate browser-supplied generic SPARQL reads before proxy dispatch.
 *
 * `SERVICE` as a standalone SPARQL keyword is forbidden. `?service` and
 * `svc:Service` are ordinary variable/prefixed-name tokens, not federation.
 * Likewise, do not confuse `?load`, `ex:Delete`, etc. with update operators.
 * Keep the existing query-size and SELECT/ASK-only restrictions.
 */
const PREFIX_DIRECTIVE = /^PREFIX\s+(?:[A-Za-z_][\w.-]*)?:\s*<[^<>\s]*>\s*/i;
const SAFE_DEFINE_DIRECTIVES = [
  /^DEFINE\s+input:inference\s+(?:"(?:\\.|[^"\\])*"|<[^<>\s]+>)\s*/i,
  /^DEFINE\s+input:same-as\s+"(?:yes|SAME_AS_OFF|SAME_AS_S|SAME_AS_O|SAME_AS_S_O|SAME_AS|SAME_AS_P)"\s*/i,
  /^DEFINE\s+input:ifp\s+"(?:IFP_OFF|IFP_S|IFP_O|IFP)"\s*/i,
  /^DEFINE\s+get:soft\s+"(?:soft|replace)"\s*/i,
  /^DEFINE\s+input:grab-all\s+"yes"\s*/i,
  /^DEFINE\s+input:grab-intermediate\s+"yes"\s*/i,
  /^DEFINE\s+input:grab-depth\s+5\s*/i,
  /^DEFINE\s+input:grab-limit\s+(?:100|200|500)\s*/i,
  /^DEFINE\s+input:grab-seealso\s+<(?:http:\/\/www\.w3\.org\/2000\/01\/rdf-schema#seeAlso|http:\/\/xmlns\.com\/foaf\/0\.1\/seeAlso)>\s*/i,
];

/** Consume only complete, generated read-only directives at the query head. */
function stripAllowedLeadingDirectives(source: string): string | null {
  let remaining = source;
  const seen = new Set<string>();
  while (true) {
    remaining = remaining.replace(/^\s+/, "").replace(/^(?:#[^\r\n]*(?:\r?\n|$)\s*)+/, "");
    const prefix = PREFIX_DIRECTIVE.exec(remaining);
    if (prefix) {
      remaining = remaining.slice(prefix[0].length);
      continue;
    }
    let consumed = false;
    for (const pattern of SAFE_DEFINE_DIRECTIVES) {
      const match = pattern.exec(remaining);
      if (!match) continue;
      const name = /^DEFINE\s+([^\s]+)/i.exec(match[0])?.[1]?.toLowerCase() ?? "";
      const key = name === "input:grab-seealso" ? match[0].trim().toLowerCase() : name;
      if (seen.has(key)) return null;
      seen.add(key);
      remaining = remaining.slice(match[0].length);
      consumed = true;
      break;
    }
    if (!consumed) break;
  }
  return remaining;
}

export function isBoundedReadOnlySparql(query: string, maximumQueryLength: number): boolean {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length > maximumQueryLength) return false;
  // SPARQL permits leading comments. Strip complete comment lines for the
  // safety gate but forward the original query unchanged to the endpoint.
  const withoutHeaderComments = trimmed.replace(/^(?:#[^\r\n]*(?:\r?\n|$)\s*)+/, "");
  const withoutSafeDirectives = stripAllowedLeadingDirectives(withoutHeaderComments);
  if (!withoutSafeDirectives || !/^(?:SELECT|ASK)\b/i.test(withoutSafeDirectives)) return false;

  // Strings and IRI references are data, not SPARQL operators.
  const executable = withoutSafeDirectives.replace(/<[^>]*>|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, " ");
  // A keyword must be a complete bare token. Variables and prefixed local
  // names may legitimately contain any of these words.
  return !/(?<![\w?:$])(?:DEFINE|INSERT|DELETE|LOAD|CLEAR|CREATE|DROP|MOVE|COPY|ADD|SERVICE)(?![\w:-])/i.test(executable);
}
