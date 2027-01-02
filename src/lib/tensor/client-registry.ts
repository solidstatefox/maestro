"use client";
import { GRAPH, resolveGraph } from "../constants/graphs";
import { personalContext, selectPersonal } from "../client-personal-sparql";
import { createSparqlBuilder } from "../sparql-builder";
import { loadPersonalAuthSession } from "../personal-auth";
import { TensorCatalog, type CatalogCapabilities } from "./catalog";
import { validateTensorRegistryRdf } from "./rdf-validation";
import { readBrowserSeedTriples } from "../client-graph-seed";
import { MATH_NAMESPACE } from "./math-constants";
type SeedTerm = {termType:"NamedNode"|"BlankNode"|"Literal";value:string;datatype?:{value:string};language?:string};
type SeedTriple = {subject:SeedTerm;predicate:SeedTerm;object:SeedTerm};
type Cell = {
    type?: string;
    value?: string;
    datatype?: string;
    "xml:lang"?: string;
};
function fromCell(t: Cell | undefined): SeedTerm { if (typeof t?.value !== "string")
    throw new Error("Incomplete registry binding"); if (t.type === "uri")
    return { termType: "NamedNode", value: t.value }; if (t.type === "bnode")
    return { termType: "BlankNode", value: `personal:${t.value}` }; if (t.type !== "literal" && t.type !== "typed-literal")
    throw new Error("Invalid registry term type"); return { termType: "Literal", value: t.value, ...(t.datatype ? { datatype: { value: t.datatype } } : {}), ...(t["xml:lang"] ? { language: t["xml:lang"] } : {}) }; }
/** Math definitions share the user's Tensor graph address but are not Tensor kernels.
 * Keep them out of Tensor SHACL/catalog decoding; the math dependency loader
 * validates and resolves them separately before worker execution. */
export function filterTensorRegistryExtension<T extends {subject:{value:string}}>(rows:readonly T[],managed:ReadonlySet<string>):T[] {
  return rows.filter(triple=>!managed.has(triple.subject.value)&&!triple.subject.value.startsWith(MATH_NAMESPACE));
}
/** No independent lifecycle: invoked under the consumer's existing mount/actor signal. */
export async function loadTensorRegistry(signal: AbortSignal, capabilities: CatalogCapabilities = {}, includePersonal = true, scope?: import("../app-lifecycle/query-view-ownership").MaestroQueryScope): Promise<{
    registry: TensorCatalog;
    personalError?: string;
}> { signal.throwIfAborted(); const builtin:SeedTriple[] = await readBrowserSeedTriples(GRAPH.TENSOR,signal); signal.throwIfAborted(); await validateTensorRegistryRdf(builtin, []); signal.throwIfAborted(); const local = new TensorCatalog(builtin, [], capabilities); if (!includePersonal || !await loadPersonalAuthSession())
    return { registry: local }; try {
    signal.throwIfAborted();
    const ctx = await personalContext(), graph = resolveGraph(GRAPH.TENSOR, ctx.base);
    signal.throwIfAborted();
    const builder=createSparqlBuilder();
    const countQuery=builder.buildQuery({kind:"select",projections:["(COUNT(*) AS ?count)"],where:[`GRAPH <${graph}> { ?s ?p ?o }`]});
    const countRows = await selectPersonal(countQuery, ctx, signal, "TensorRegistry:Count", "view", scope);
    signal.throwIfAborted();
    const count = countRows.length === 1 && /^\d+$/.test(countRows[0].count?.value ?? "") ? Number(countRows[0].count.value) : NaN;
    if (!Number.isSafeInteger(count) || count > 10000)
        throw new Error("Registry exceeds complete-read budget or count evidence is invalid");
    const definitionsQuery=builder.buildQuery({kind:"select",projections:["?s","?p","?o"],where:[`GRAPH <${graph}> { ?s ?p ?o }`],limit:10001});
    const rows = await selectPersonal(definitionsQuery, ctx, signal, "TensorRegistry:Definitions", "view", scope);
    signal.throwIfAborted();
    if (rows.length !== count)
        throw new Error("Incomplete or concurrently modified personal registry");
    const managed = new Set(builtin.filter(t => t.subject.termType === "NamedNode").map(t => t.subject.value));
    const extension = filterTensorRegistryExtension(rows.map(r => ({ subject: fromCell(r.s), predicate: fromCell(r.p), object: fromCell(r.o) })), managed);
    await validateTensorRegistryRdf(builtin, extension);
    signal.throwIfAborted();
    if ((await personalContext()).session !== ctx.session)
        throw new Error("Personal session changed");
    signal.throwIfAborted();
    return { registry: new TensorCatalog(builtin, extension, capabilities) };
}
catch (e) {
    signal.throwIfAborted();
    return { registry: local, personalError: e instanceof Error ? e.message : String(e) };
} }
