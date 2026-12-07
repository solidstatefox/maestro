import type { BifFunctionMetadata } from "@/lib/server-metadata";

/** BIF stages intentionally use ordered expression slots: Virtuoso does not
 * expose argument names or RDF/SPARQL argument types in bif_metadata(). */
export type DerivedBifStage = {
  canonicalName: string;
  arguments: string[];
};
export function defaultBifArguments(spec: BifFunctionMetadata, inputExpression: string): string[] {
  const required = Math.max(1, spec.minArgCount ?? 1);
  if (required > 32) throw new Error("This BIF declares more than 32 required arguments.");
  return Array.from({ length: required }, (_, index) => index === 0 ? inputExpression : "");
}
export function buildBifFunctionExpression(spec: BifFunctionMetadata, stage: DerivedBifStage,
  inputExpression: string): string {
  if (stage.canonicalName !== spec.canonicalName) throw new Error("The selected BIF is no longer in the active Graph Server catalog.");
  const args = stage.arguments.map((value, index) => index === 0 && value === "{{input}}" ? inputExpression : value.trim());
  if (args.some(value => !value)) throw new Error("Complete every BIF argument expression before applying the Derived Facet.");
  const min = Math.max(0, spec.minArgCount ?? 0), max = spec.maxArgCount;
  if (args.length < min || (max !== null && args.length > max))
    throw new Error("The BIF argument count is outside the active server's declared bounds.");
  const increment = spec.argCountIncrement ?? 1;
  if (increment > 0 && args.length > min && (args.length - min) % increment !== 0)
    throw new Error("The BIF argument count does not match the server-declared argument increment.");
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(spec.canonicalName))
    throw new Error("The Graph Server returned an invalid BIF function name.");
  return `bif:${spec.canonicalName}(${args.join(", ")})`;
}
