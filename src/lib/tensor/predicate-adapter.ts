"use client";
import type { FctQueryTree } from "../fct-query";
import { cloneFctQueryTree } from "../fct-query-clone";
import { buildSynsetQuery, synsetCarrier, synsetTreeForRankedProperty, validSynsetSetting, type SynsetSettings } from "../property-synset-query";
import type { PredicateSynsetAlgorithm } from "../fct-view-types";
import { parseFctResponse } from "@/canvas/utils/fct-response";
import type { RemoteComparison } from "./registry";
/** Consumer injects its existing authorized, cancellable FCT read bridge.
 * The adapter does not invent a new endpoint, credentials or query authority. */
export type CompleteFctRead = (xml: string, signal?: AbortSignal) => Promise<string>;
export function predicateComparisonXml(scope:FctQueryTree,settings:SynsetSettings,algorithm:PredicateSynsetAlgorithm,a:unknown,b:unknown,metadata:import("./value-domain").Metadata):string {
    if (typeof a !== "string" || typeof b !== "string" || ![a, b].every(s => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|^`\\]+$/i.test(s)))
            throw new Error("Expected predicate IRIs");
        const source = cloneFctQueryTree(scope, "data");
        // The Tensor population is root-focused. Create a detached carrier
        // for operand A, retaining all population constraints.
        const tree = synsetCarrier(source) ? source : synsetTreeForRankedProperty(source,a);
        if(!tree) throw new Error("A concrete FCT comparison scope is required");
        const c = synsetCarrier(tree);
        if (!c)
            throw new Error("A concrete FCT comparison scope is required");
        // The carrier is the reference relationship. Constrained carriers cannot
        // silently be replaced by another predicate; the caller supplies a scope
        // with a carrier for operand A (same rule as existing synset launch).
        if (c.carrier.attributes.iri !== a) {
            if (c.carrier.children.some(n => n.name !== "view") || Object.keys(c.carrier.attributes).some(k => !["iri", "id", "uid"].includes(k)))
                throw new Error("A constrained comparison scope cannot be retargeted");
            c.carrier.attributes.iri = a;
        }
        const parameters = { ...settings };
        for (const k of (algorithm === "relation-agreement" ? ["confidenceN"] : ["maxRuleLength", "minSupport", "minHeadCoverage", "minConfidence"]) as (keyof SynsetSettings)[]) {
            if (Object.hasOwn(metadata, k)) {
                const n = metadata[k];
                if (typeof n !== "number" || !validSynsetSetting(k, n))
                    throw new Error(`Invalid ${k}`);
                parameters[k] = n;
            }
        }
    return buildSynsetQuery(tree,algorithm,parameters,b);
}
export function predicateComparisons(scope: FctQueryTree, settings: SynsetSettings, read: CompleteFctRead, rulealign: boolean): Readonly<Record<string, RemoteComparison>> {
    const make = (algorithm: PredicateSynsetAlgorithm): RemoteComparison => async (a, b, metadata, signal) => {
        const xml=predicateComparisonXml(scope,settings,algorithm,a,b,metadata);
        signal?.throwIfAborted();
        const data = parseFctResponse(await read(xml, signal));
        signal?.throwIfAborted();
        if (data.incomplete || data.complete !== "yes" || data.viewType !== "properties-synset" || data.rows.length !== 1)
            throw new Error("Incomplete predicate comparison response");
        const row = data.rows[0];
        const p = row.find(c => c.attributes.var === "c1"), score = row.find(c => c.attributes.var === "similarity");
        const n = score?.value.trim() ? Number(score.value) : NaN;
        if (p?.termType !== "uri" || p.value !== b || !Number.isFinite(n) || n < 0 || n > 1)
            throw new Error("Invalid predicate comparison response");
        return n;
    };
    return Object.freeze({ "predicate.relationAgreement": make("relation-agreement"), ...(rulealign ? { "predicate.rulealign": make("rulealign") } : {}) });
}
