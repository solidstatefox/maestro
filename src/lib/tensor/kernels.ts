import {scalarAggregation} from "./scalar-aggregation";
/** RDF metric adapters; generic numerical reductions use stdlib Float64. */
import { absoluteDifference, dot, sum, maximum, minimum } from "./numerics";
import levenshtein from "talisman/metrics/levenshtein";
import hamming from "talisman/metrics/hamming";
import jaroScore from "talisman/metrics/jaro";
import {custom as jaroWinklerScore} from "talisman/metrics/jaro-winkler";
import {damerau_levenshtein} from "@3leaps/string-metrics-wasm";
import { finite, vector, type Metadata } from "./value-domain";
export { finite, vector, type Metadata } from "./value-domain";
export type Kernel = (a: unknown, b: unknown, m: Metadata) => number;
function range(x: unknown, min: number, max = Infinity): number { const n = finite(x); if (n < min || n > max)
    throw new Error("Number outside domain"); return n; }
function positive(x: unknown): number { const n = finite(x); if (n <= 0)
    throw new Error("Expected positive number"); return n; }
function text(x: unknown): string { if (typeof x !== "string")
    throw new Error("Expected string"); return x; }
function array(x: unknown): unknown[] { if (!Array.isArray(x))
    throw new Error("Expected array"); return x; }
function vectors(a: unknown, b: unknown) { const x = vector(a), y = vector(b); if (x.length !== y.length)
    throw new Error("Unequal vector dimensions"); return [x, y] as const; }
function diffs(a: unknown, b: unknown) { const [x, y] = vectors(a, b); return absoluteDifference(x,y); }
function cosine(a: unknown, b: unknown) { const [x, y] = vectors(a, b); const sx = maximum(x.map(Math.abs)), sy = maximum(y.map(Math.abs)); if (!sx || !sy)
    throw new Error("Zero norm"); const u = x.map(v => v / sx), v = y.map(v => v / sy); const d = dot(u,v) / Math.sqrt(dot(u,u) * dot(v,v)); return Math.max(-1, Math.min(1, d)); }
function minkowski(a: unknown, b: unknown, p: number) { const d = diffs(a, b), s = maximum(d); return s === 0 ? 0 : s * Math.pow(sum(d.map(x => Math.pow(x / s, p))), 1 / p); }
export function rdfKey(t: unknown): string { if (!t || typeof t !== "object")
    throw new Error("Expected RDF term"); const r = t as Record<string, unknown>, v = text(r.value); if (r.termType === "NamedNode")
    return JSON.stringify([r.termType, v]); if (r.termType === "BlankNode")
    return JSON.stringify([r.termType, text(r.scope), v]); if (r.termType === "Literal") {
    const d = typeof r.datatype === "string" ? r.datatype : (r.datatype as {
        value?: unknown;
    } | undefined)?.value;
    const lang = text(r.language ?? "").toLowerCase();
    return JSON.stringify([r.termType, v, text(d ?? (lang ? "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString" : "http://www.w3.org/2001/XMLSchema#string")), lang]);
} throw new Error("Unsupported RDF term"); }
function counts(a: unknown, b: unknown) { const x = new Set(array(a).map(rdfKey)), y = new Set(array(b).map(rdfKey)); return [x.size, y.size, [...x].filter(v => y.has(v)).length]; }
function jaccard(a: unknown, b: unknown) { const [x, y, c] = counts(a, b); return x + y === 0 ? 1 : c / (x + y - c); }
function editInputs(a:unknown,b:unknown){const x=Array.from(text(a)),y=Array.from(text(b));if((x.length+2)*(y.length+2)>4000000)throw new Error("Edit distance input exceeds cell budget");return [x,y] as const;}
// Unrestricted Damerau, not optimal-string-alignment. Preserve the cell budget.
function damerauEdit(a:unknown,b:unknown){editInputs(a,b);return damerau_levenshtein(text(a),text(b));}
function jaroInputs(a:unknown,b:unknown){return [Array.from(text(a)),Array.from(text(b))] as const;}
function jaro(a:unknown,b:unknown){const [x,y]=jaroInputs(a,b);return x.length||y.length?jaroScore(x,y):1;}
function jaroWinkler(a:unknown,b:unknown,m:Metadata){const [x,y]=jaroInputs(a,b);const j=jaro(a,b);return j>.7?jaroWinklerScore({boostThreshold:.7,scalingFactor:range(m.prefixScale,0,.25)},x,y):j;}
function delta(a: unknown, b: unknown) { const parse = (x: unknown) => { const s = text(x); if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s))
    throw new Error("Expected timezone-qualified dateTime"); return finite(Date.parse(s)); }; return (parse(b) - parse(a)) / 1000; }
function haversine(a: unknown, b: unknown, m: Metadata) { const [x, y] = vectors(a, b); if (x.length !== 2)
    throw new Error("Expected [latitude,longitude]"); for (const p of [x, y]) {
    range(p[0], -90, 90);
    range(p[1], -180, 180);
} const rad = Math.PI / 180, u = x[0] * rad, v = y[0] * rad; const h = Math.sin((v - u) / 2) ** 2 + Math.cos(u) * Math.cos(v) * Math.sin((y[1] - x[1]) * rad / 2) ** 2; return 2 * positive(m.radius) * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h)))); }
export const kernels: Readonly<Record<string, Kernel>> = Object.freeze({
    "identity.rdfTerm": (a, b) => +(rdfKey(a) === rdfKey(b)), "ontological.zeroDistance": () => 0, "lexical.exact": (a, b) => +(text(a) === text(b)),
    "numeric.absolute": (a, b) => Math.abs(finite(a) - finite(b)), "numeric.relative": (a, b) => { const x = finite(a), y = finite(b), s = Math.max(Math.abs(x), Math.abs(y)); return s ? Math.abs(x / s - y / s) : 0; }, "numeric.log": (a, b, m) => { const base = positive(m.base); if (base <= 1)
        throw new Error("Invalid log base"); return Math.abs(Math.log(positive(a)) - Math.log(positive(b))) / Math.log(base); }, "numeric.squared": (a, b) => (finite(a) - finite(b)) ** 2, "numeric.ratio": (a, b) => { const x = range(a, 0), y = range(b, 0); return Math.max(x, y) ? Math.min(x, y) / Math.max(x, y) : 1; },
    "lexical.levenshtein": (a, b) => levenshtein(...editInputs(a,b)), "lexical.damerauLevenshtein": damerauEdit, "lexical.hamming": (a, b) => { const x = Array.from(text(a)), y = Array.from(text(b)); if (x.length !== y.length)
        throw new Error("Unequal string lengths"); return hamming(x,y); }, "lexical.jaro": jaro, "lexical.jaroWinkler": jaroWinkler,
    "vector.euclidean": (a, b) => minkowski(a, b, 2), "vector.manhattan": (a, b) => sum(diffs(a, b)), "vector.chebyshev": (a, b) => maximum(diffs(a, b)), "vector.minkowski": (a, b, m) => minkowski(a, b, range(m.order, 1)), "vector.cosine": cosine, "vector.cosineDistance": (a, b) => 1 - cosine(a, b), "vector.dot": (a, b) => { const [x, y] = vectors(a, b); return dot(x,y); },
    "set.jaccard": jaccard, "set.jaccardDistance": (a, b) => 1 - jaccard(a, b), "set.dice": (a, b) => { const [x, y, c] = counts(a, b); return x + y ? 2 * c / (x + y) : 1; }, "set.tversky": (a, b, m) => { const [x, y, c] = counts(a, b); const d = c + range(m.alpha, 0) * (x - c) + range(m.beta, 0) * (y - c); return x + y === 0 ? 1 : d ? c / d : 0; }, "set.overlap": (a, b) => { const [x, y, c] = counts(a, b); return x + y === 0 ? 1 : Math.min(x, y) ? c / Math.min(x, y) : 0; }, "set.containment": (a, b) => { const [x, , c] = counts(a, b); return x ? c / x : 1; },
    "temporal.interval": (a, b) => Math.abs(delta(a, b)), "temporal.directional": (a, b, m) => { const d = delta(a, b); return Math.abs(d) * range(d < 0 ? m.beforeFactor : m.afterFactor, 0); }, "spatial.haversine": haversine, "spatial.cartesian": (a, b) => minkowski(a, b, 2),
    "normalization.identity": a => range(a, 0, 1), "normalization.linear": (a, _, m) => Math.max(0, 1 - range(a, 0) / positive(m.scale)), "normalization.reciprocal": (a, _, m) => 1 / (1 + range(a, 0) / positive(m.scale)), "normalization.exponential": (a, _, m) => Math.exp(-range(a, 0) / positive(m.scale)), "normalization.gaussian": (a, _, m) => Math.exp(-((range(a, 0) / positive(m.scale)) ** 2)), "normalization.exact": a => +(range(a, 0) === 0), "normalization.threshold": (a, _, m) => +(range(a, 0) <= range(m.tolerance, 0)), "normalization.signedUnit": a => (range(a, -1, 1) + 1) / 2, "normalization.bounded": (a, _, m) => Math.max(0, Math.min(1, (finite(a) - finite(m.lower)) / positive(finite(m.upper) - finite(m.lower)))),
    ...scalarAggregation,
    "specification.exponential": (a, b) => { const phi = range(a, 0, 1); const groups = array(b).map(x => { if (!x || typeof x !== "object")
        throw new Error("Invalid specification group"); return x as Record<string, unknown>; }); const total = positive(sum(groups.map(g=>range(g.weight,0)))); return phi * Math.exp(-dot(groups.map(g=>range(g.weight,0)/total),groups.map(g=>dot([range(g.semanticUnder,0),range(g.semanticOver,0),range(g.cardinalityUnder,0),range(g.cardinalityOver,0)],[range(g.Us,0,1),range(g.Es,0,1),range(g.Uc,0,1),range(g.Ec,0,1)])))); }
});
