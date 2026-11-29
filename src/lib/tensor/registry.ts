import type { SeedTerm, SeedTriple } from "../seed-rdf-types";
import { kernels, finite, vector, type Metadata } from "./kernels";
export const MUI = "gttp://ggg.maestro.ecosys/ns/ui#";
const SH = "http://www.w3.org/ns/shacl#", RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#", RDFS = "http://www.w3.org/2000/01/rdf-schema#", XSD = "http://www.w3.org/2001/XMLSchema#";
const types = ["DistanceFunction", "SimilarityFunction", "NormalizationFunction", "AggregationFunction", "SpecificationFunction", "EmbeddingFunction"] as const;
export type FunctionKind = typeof types[number];
export type ComparisonMetadata = Metadata;
export interface ComparisonFunction<T = unknown> {
    compare(a: T, b: T, metadata?: ComparisonMetadata): Promise<number>;
    compareBatch(pairs: readonly (readonly [
        T,
        T
    ])[], metadata?: ComparisonMetadata): Promise<number[]>;
}
export type Parameter = {
    name: string;
    label: string;
    description?: string;
    required: boolean;
    datatype: string;
    order: number;
    defaultValue?: string | number | boolean;
    choices?: readonly (string | number | boolean)[];
    choiceSource?: string;
    bounds: Readonly<Record<string, number>>;
};
export type Definition = {
    iri: string;
    kind: FunctionKind;
    label: string;
    family: string;
    input: string;
    output: string;
    version: string;
    implementation: string;
    entryPoint: string;
    implementationVersion: string;
    backend: string;
    parameters: readonly Parameter[];
    accepts: readonly string[];
    normalization?: string;
    embedding?: string;
    embeddingVersion?: string;
    formula: string;
    domain: string;
    status: string;
};
export type MissingPolicy = {
    iri: string;
    label: string;
    version: string;
    rule: string;
    default: boolean;
};
export type RemoteComparison = (a: unknown, b: unknown, metadata: Metadata, signal?: AbortSignal) => Promise<number>;
/** Only trusted application callers supply these capabilities, never RDF. */
export type ExecutionAdapters = {
    predicates?: Readonly<Record<string, RemoteComparison>>;
    embedding?: {
        models: ReadonlyMap<string, {
            revision: string;
            dimensions: number;
        }>;
        embed: (texts: readonly string[], model: string, revision: string, signal?: AbortSignal) => Promise<readonly (readonly number[])[]>;
    };
    signal?: AbortSignal;
};
const key = (t: SeedTerm) => JSON.stringify([t.termType, t.value, t.datatype?.value ?? "", t.language ?? ""]);
const termId = (t: SeedTerm) => t.termType === "BlankNode" ? `_:${t.value}` : t.value;
function index(triples: readonly SeedTriple[]) { const idx = new Map<string, Map<string, SeedTerm[]>>(); for (const t of triples) {
    const s = termId(t.subject);
    let ps = idx.get(s);
    if (!ps)
        idx.set(s, ps = new Map());
    let os = ps.get(t.predicate.value);
    if (!os)
        ps.set(t.predicate.value, os = []);
    if (!os.some(o => key(o) === key(t.object)))
        os.push(t.object);
} return idx; }
function scalar(t: SeedTerm): string | number | boolean { if (t.termType === "NamedNode")
    return t.value; if (t.termType !== "Literal")
    throw new Error("Expected parameter literal or IRI"); const d = t.datatype?.value ?? XSD + "string"; if (d === XSD + "integer" || d === XSD + "decimal" || d === XSD + "double") {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(t.value))
        throw new Error("Invalid numeric literal");
    const n = finite(Number(t.value));
    if (d === XSD + "integer" && !Number.isSafeInteger(n))
        throw new Error("Invalid integer");
    return n;
} if (d === XSD + "boolean") {
    if (!["true", "false", "1", "0"].includes(t.value))
        throw new Error("Invalid Boolean");
    return t.value === "true" || t.value === "1";
} return t.value; }
const validIri = (s: string) => /^[a-z][a-z\d+.-]*:[^\s<>"{}|^`\\]+$/i.test(s);
export function validateValue(p: Parameter, value: unknown) { if (p.datatype === SH + "IRI" || p.datatype === XSD + "anyURI") {
    if (typeof value !== "string" || !validIri(value))
        throw new Error(`Invalid ${p.name} IRI`);
}
else if ([XSD + "integer", XSD + "decimal", XSD + "double"].includes(p.datatype)) {
    const n = finite(value);
    if (p.datatype === XSD + "integer" && !Number.isSafeInteger(n))
        throw new Error(`Invalid ${p.name} integer`);
    for (const [k, b] of Object.entries(p.bounds)) {
        if (k === "minInclusive" && n < b || k === "minExclusive" && n <= b || k === "maxInclusive" && n > b || k === "maxExclusive" && n >= b)
            throw new Error(`Parameter ${p.name} outside bounds`);
    }
}
else if (p.datatype === XSD + "string") {
    if (typeof value !== "string" || value.length < (p.bounds.minLength ?? 0))
        throw new Error(`Invalid ${p.name} string`);
}
else if (p.datatype === XSD + "boolean") {
    if (typeof value !== "boolean")
        throw new Error(`Invalid ${p.name} boolean`);
}
else
    throw new Error(`Unsupported datatype ${p.datatype}`); if (p.choices && !p.choices.includes(value as string | number | boolean))
    throw new Error(`Invalid choice for ${p.name}`); }
export function validateParameters(def: Definition, metadata: Metadata = {}): Metadata { const result: Record<string, unknown> = { ...metadata }; for (const p of def.parameters) {
    const value = Object.hasOwn(metadata, p.name) ? metadata[p.name] : p.defaultValue;
    if (value === undefined)
        throw new Error(`Missing parameter ${p.name}`);
    validateValue(p, value);
    result[p.name] = value;
} if (def.entryPoint === "normalization.bounded" && finite(result.upper) <= finite(result.lower))
    throw new Error("upper must exceed lower"); return Object.freeze(result); }
export function decodeRegistry(triples: readonly SeedTriple[]) {
    const idx = index(triples);
    const all = (s: string, p: string) => idx.get(s)?.get(p) ?? [];
    const one = (s: string, p: string, optional = false) => { const v = all(s, p); if (v.length > 1 || (!optional && !v.length))
        throw new Error(`Invalid cardinality ${s} ${p}`); return v[0]; };
    const val = (s: string, p: string) => one(s, p).value;
    const opt = (s: string, p: string) => one(s, p, true)?.value;
    const list = (t: SeedTerm) => { const a: SeedTerm[] = [], seen = new Set<string>(); let s = termId(t); while (s !== RDF + "nil") {
        if (seen.has(s) || a.length >= 1000)
            throw new Error("Cyclic or oversized RDF list");
        seen.add(s);
        a.push(one(s, RDF + "first"));
        s = termId(one(s, RDF + "rest"));
    } return a; };
    const label = (s: string, p: string) => { const labels = all(s, p); const l = labels.find(t => t.language === "en") ?? labels.find(t => !t.language) ?? labels[0]; if (!l || l.termType !== "Literal")
        throw new Error(`Missing label ${s}`); return l.value; };
    const defs: Definition[] = [], missing: MissingPolicy[] = [];
    for (const s of idx.keys()) {
        const ts = all(s, RDF + "type").map(t => t.value);
        if (ts.includes(MUI + "TensorMissingPolicy")) {
            missing.push(Object.freeze({ iri: s, label: label(s, RDFS + "label"), version: val(s, MUI + "tensorVersion"), rule: val(s, MUI + "tensorEvidenceRule"), default: scalar(one(s, MUI + "tensorDefault")) === true }));
        }
        const kinds = types.filter(t => ts.includes(MUI + t));
        if (!kinds.length)
            continue;
        if (kinds.length !== 1 || !validIri(s))
            throw new Error(`Invalid function identity ${s}`);
        const i = val(s, MUI + "tensorImplementation");
        if (!all(i, RDF + "type").some(t => t.value === MUI + "TensorFunctionImplementation"))
            throw new Error("Missing implementation type");
        const params = all(s, MUI + "tensorParameter").map(t => { const p = termId(t), dt = opt(p, SH + "datatype"), nk = opt(p, SH + "nodeKind"); if ((!dt && !nk) || (dt && nk) || nk && nk !== SH + "IRI")
            throw new Error("Invalid parameter type"); const bounds: Record<string, number> = {}; for (const n of ["minInclusive", "minExclusive", "maxInclusive", "maxExclusive", "minLength"]) {
            const b = one(p, SH + n, true);
            if (b)
                bounds[n] = finite(scalar(b));
        } const d = one(p, SH + "defaultValue", true), c = one(p, SH + "in", true); const result: Parameter = { name: val(p, MUI + "tensorParameterName"), label: label(p, SH + "name"), description: opt(p, SH + "description"), required: val(p, SH + "minCount") === "1", datatype: dt ?? nk!, order: finite(scalar(one(p, SH + "order"))), bounds: Object.freeze(bounds), ...(d ? { defaultValue: scalar(d) } : {}), ...(c ? { choices: Object.freeze(list(c).map(scalar)) } : {}), choiceSource: opt(p, MUI + "tensorChoiceSource") }; if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(result.name) || ["constructor", "prototype"].includes(result.name) || !Number.isSafeInteger(result.order) || result.order < 1 || !result.required || val(p, SH + "maxCount") !== "1")
            throw new Error("Invalid parameter declaration"); if (d)
            validateValue(result, result.defaultValue); return Object.freeze(result); }).sort((a, b) => a.order - b.order);
        if (new Set(params.map(p => p.name)).size !== params.length || new Set(params.map(p => p.order)).size !== params.length)
            throw new Error("Duplicate parameters");
        const def: Definition = { iri: s, kind: kinds[0], label: label(s, RDFS + "label"), family: val(s, MUI + "tensorFamily"), input: val(s, MUI + "tensorInputKind"), output: val(s, MUI + "tensorOutputKind"), version: val(s, MUI + "tensorVersion"), implementation: i, entryPoint: val(i, MUI + "tensorEntryPoint"), implementationVersion: val(i, MUI + "tensorVersion"), backend: val(i, MUI + "tensorBackend"), status: val(i, MUI + "tensorImplementationStatus"), parameters: Object.freeze(params), accepts: Object.freeze(all(s, MUI + "tensorAcceptsOutput").map(t => t.value)), normalization: opt(s, MUI + "tensorDefaultNormalization"), embedding: opt(s, MUI + "tensorEmbeddingFunction"), embeddingVersion: opt(s, MUI + "tensorEmbeddingVersion"), formula: val(s, MUI + "tensorFormula"), domain: val(s, MUI + "tensorDomain") };
        if (!/^\d+\.\d+\.\d+$/.test(def.version) || !/^\d+\.\d+\.\d+$/.test(def.implementationVersion))
            throw new Error("Invalid version");
        defs.push(Object.freeze(def));
    }
    return { definitions: Object.freeze(defs), missing: Object.freeze(missing) };
}
function output(def: Definition, x: unknown) { const n = finite(x); if (def.output === MUI + "TensorUnitCloseness" && (n < 0 || n > 1) || def.output === MUI + "TensorSignedUnitSimilarity" && (n < -1 || n > 1) || def.output === MUI + "TensorNonNegativeDistance" && n < 0)
    throw new Error("Kernel output outside declared domain"); return n; }
function sameContract(d: Definition, t: Definition) { return d.implementationVersion === t.implementationVersion && d.kind === t.kind && d.backend === t.backend && d.input === t.input && d.output === t.output && d.embedding === t.embedding && d.embeddingVersion === t.embeddingVersion && JSON.stringify([...d.accepts].sort()) === JSON.stringify([...t.accepts].sort()) && d.parameters.length === t.parameters.length && t.parameters.every(p => d.parameters.some(q => q.name === p.name && q.datatype === p.datatype && q.choiceSource === p.choiceSource)); }
export class TensorRegistry {
    readonly definitions: readonly Definition[];
    readonly missing: readonly MissingPolicy[];
    private readonly trusted: readonly Definition[];
    private readonly adapters: ExecutionAdapters;
    constructor(builtin: readonly SeedTriple[], extensions: readonly SeedTriple[] = [], adapters: ExecutionAdapters = {}) { const base = decodeRegistry(builtin); this.trusted = base.definitions; const managed = new Set(builtin.map(t => termId(t.subject))); if (extensions.some(t => managed.has(termId(t.subject))))
        throw new Error("Extension may not override a distributed definition"); const catalog = decodeRegistry([...builtin, ...extensions]); this.definitions = catalog.definitions; this.missing = catalog.missing; this.adapters = adapters; for (const d of this.definitions) {
        if (d.normalization) {
            const n = this.get(d.normalization);
            if (n.kind !== "NormalizationFunction" || !n.accepts.includes(d.output))
                throw new Error(`Incompatible normalization ${d.iri}`);
        }
        if (d.embedding) {
            const e = this.get(d.embedding, d.embeddingVersion);
            if (e.kind !== "EmbeddingFunction" || e.output !== MUI + "TensorEmbeddingVector")
                throw new Error("Invalid embedding dependency");
        }
    } }
    get(iri: string, version?: string) { const d = this.definitions.find(x => x.iri === iri && (!version || x.version === version)); if (!d)
        throw new Error(`Unknown tensor function ${iri}`); return d; }
    isResolved(d: Definition) { return this.trusted.some(t => t.entryPoint === d.entryPoint && sameContract(d, t)) && (Object.hasOwn(kernels, d.entryPoint) || Object.hasOwn(this.adapters.predicates ?? {}, d.entryPoint) || d.entryPoint === "semantic.textDistance" || d.entryPoint === "virtuoso.embedding.namedModel"); }
    isEligible(d: Definition) { return this.isResolved(d) && (!["semantic.textDistance", "virtuoso.embedding.namedModel"].includes(d.entryPoint) || !!this.adapters.embedding?.models.size); }
    private parameters(d: Definition, m: Metadata) { const values = validateParameters(d, m); const contract = this.trusted.find(t => t.entryPoint === d.entryPoint && sameContract(d, t)); if (!contract)
        throw new Error("Untrusted implementation contract"); return validateParameters(contract, values); }
    private require(d: Definition) { if (!this.isEligible(d))
        throw new Error(`Tensor function unavailable: ${d.label}`); this.adapters.signal?.throwIfAborted(); }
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
