/** Executable registry. Import only in an authorized execution context (worker). */
import type { SeedTriple } from "../seed-rdf-types";
import { TensorCatalog, MUI, type ComparisonFunction, type Definition } from "./catalog";
import { kernels } from "./kernels";
import { finite, vector, type Metadata } from "./value-domain";
export * from "./catalog";
export type RemoteComparison = (a: unknown, b: unknown, metadata: Metadata, signal?: AbortSignal) => Promise<number>;
export type RemoteComparisonBatch = (pairs:readonly (readonly [unknown,unknown])[],metadata:Metadata,signal?:AbortSignal)=>Promise<number[]>;
/** Only trusted application callers supply these capabilities, never RDF. */
export type ExecutionAdapters = {
    predicates?: Readonly<Record<string, RemoteComparison>>;
    batches?: Readonly<Record<string, RemoteComparisonBatch>>;
    embedding?: {
        models: ReadonlyMap<string, {
            revision: string;
            dimensions: number;
        }>;
        embed: (texts: readonly string[], model: string, revision: string, signal?: AbortSignal) => Promise<readonly (readonly number[])[]>;
    };
    signal?: AbortSignal;
};

function output(def: Definition, x: unknown) { const n = finite(x); if (def.output === MUI + "TensorUnitCloseness" && (n < 0 || n > 1) || def.output === MUI + "TensorSignedUnitSimilarity" && (n < -1 || n > 1) || def.output === MUI + "TensorNonNegativeDistance" && n < 0)
    throw new Error("Kernel output outside declared domain"); return n; }
export class TensorRegistry extends TensorCatalog {
    constructor(builtin:readonly SeedTriple[],extensions:readonly SeedTriple[]=[],private readonly adapters:ExecutionAdapters={}) {
        super(builtin,extensions,{predicateEntryPoints:[...Object.keys(adapters.predicates??{}),...Object.keys(adapters.batches??{})],embeddingAvailable:!!adapters.embedding?.models.size});
    }
    hasBatchAdapter(entryPoint:string):boolean { return Object.hasOwn(this.adapters.batches??{},entryPoint); }
    protected override require(d:Definition) { super.require(d); this.adapters.signal?.throwIfAborted(); }

    resolve<T = unknown>(iri: string, version?: string): ComparisonFunction<T> { const d = this.get(iri, version); if (d.kind !== "DistanceFunction" && d.kind !== "SimilarityFunction")
        throw new Error("Not a pairwise function"); this.require(d); const batch = async (pairs: readonly (readonly [
        T,
        T
    ])[], metadata: Metadata = {}) => { const m = this.parameters(d, metadata); this.require(d); let values: number[] = []; if (d.entryPoint === "semantic.textDistance") {
        const adapter = this.adapters.embedding!, model = String(m.model), witness = adapter.models.get(model);
        if (!witness || !witness.revision)
            throw new Error("Unverified embedding model");
        const texts: string[] = [...new Set(pairs.flatMap(([a, b]) => [a, b]).map(x => { if (typeof x !== "string")
                throw new Error("Expected text"); return x; }))];
        if (!texts.length)
            return [];
        const vectors = await this.embed(d.embedding!, texts, { model }, d.embeddingVersion);
        if (vectors.length !== texts.length)
            throw new Error("Incomplete embedding response");
        const map = new Map(texts.map((t, i) => { const v = vector(vectors[i]); if (v.length !== witness.dimensions)
            throw new Error("Unexpected embedding dimension"); return [t, v] as const; }));
        const metric = this.get(String(m.vectorMetric));
        if (metric.input !== MUI + "TensorVectorPair" || metric.kind !== "DistanceFunction" || !Object.hasOwn(kernels, metric.entryPoint))
            throw new Error("Invalid vector metric");
        const fn = this.resolve(metric.iri, metric.version);
        values = await fn.compareBatch(pairs.map(([a, b]) => [map.get(String(a))!, map.get(String(b))!]));
    }
    else if(Object.hasOwn(this.adapters.batches??{},d.entryPoint)) {
        values=await this.adapters.batches![d.entryPoint](pairs,m,this.adapters.signal);
        if(values.length!==pairs.length)throw new Error("Incomplete remote comparison batch");
    }
    else
        for (const [a, b] of pairs) {
            this.adapters.signal?.throwIfAborted();
            const local = Object.hasOwn(kernels, d.entryPoint) ? kernels[d.entryPoint] : undefined;
            const remote = this.adapters.predicates?.[d.entryPoint];
            if (!local && !remote)
                throw new Error("Missing implementation");
            values.push(local ? local(a, b, m) : await remote!(a, b, m, this.adapters.signal));
        } this.adapters.signal?.throwIfAborted(); return values.map(v => output(d, v)); }; return { compare: async (a, b, m) => (await batch([[a, b]], m))[0], compareBatch: batch }; }
    async embed(iri: string, texts: readonly string[], metadata: Metadata = {}, version?: string) { const d = this.get(iri, version); if (d.kind !== "EmbeddingFunction")
        throw new Error("Not an embedding function"); this.require(d); const m = this.parameters(d, metadata), adapter = this.adapters.embedding!, model = String(m.model), witness = adapter.models.get(model); if (!witness || !witness.revision || !Number.isSafeInteger(witness.dimensions) || witness.dimensions <= 0 || texts.some(t => typeof t !== "string"))
        throw new Error("Unverified model or invalid text"); const result = await adapter.embed(texts, model, witness.revision, this.adapters.signal); this.adapters.signal?.throwIfAborted(); if (result.length !== texts.length)
        throw new Error("Incomplete embedding response"); return result.map(v => { const x = vector(v); if (x.length !== witness.dimensions)
        throw new Error("Unexpected embedding dimension"); return x; }); }
    normalize(iri: string, value: number, sourceOutput: string, metadata: Metadata = {}, version?: string) { const d = this.get(iri, version); if (d.kind !== "NormalizationFunction" || !d.accepts.includes(sourceOutput))
        throw new Error("Incompatible normalization"); this.require(d); return output(d, kernels[d.entryPoint](value, undefined, this.parameters(d, metadata))); }
    aggregate(iri: string, scores: readonly number[], weights: readonly number[], metadata: Metadata = {}, version?: string) { const d = this.get(iri, version); if (d.kind !== "AggregationFunction")
        throw new Error("Not an aggregate"); this.require(d); return output(d, kernels[d.entryPoint](scores, weights, this.parameters(d, metadata))); }
    specification(iri: string, base: number, groups: readonly Metadata[], version?: string) { const d = this.get(iri, version); if (d.kind !== "SpecificationFunction")
        throw new Error("Not a specification function"); this.require(d); return output(d, kernels[d.entryPoint](base, groups.map(g => this.parameters(d, g)), {})); }
}
