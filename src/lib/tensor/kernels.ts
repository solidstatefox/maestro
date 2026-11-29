/** Trusted mathematical kernels. RDF selects a registered key, never code. */
export type Metadata = Readonly<Record<string, unknown>>;
export type Kernel = (a: unknown, b: unknown, m: Metadata) => number;
export function finite(x: unknown): number { if (typeof x !== "number" || !Number.isFinite(x))
    throw new Error("Expected finite number"); return x; }
function range(x: unknown, min: number, max = Infinity): number { const n = finite(x); if (n < min || n > max)
    throw new Error("Number outside domain"); return n; }
function positive(x: unknown): number { const n = finite(x); if (n <= 0)
    throw new Error("Expected positive number"); return n; }
function text(x: unknown): string { if (typeof x !== "string")
    throw new Error("Expected string"); return x; }
function array(x: unknown): unknown[] { if (!Array.isArray(x))
    throw new Error("Expected array"); return x; }
export function vector(x: unknown): number[] { const a = array(x).map(finite); if (!a.length || a.length > 65536)
    throw new Error("Empty or oversized vector"); return a; }
function vectors(a: unknown, b: unknown) { const x = vector(a), y = vector(b); if (x.length !== y.length)
    throw new Error("Unequal vector dimensions"); return [x, y] as const; }
function diffs(a: unknown, b: unknown) { const [x, y] = vectors(a, b); return x.map((v, i) => Math.abs(v - y[i])); }
function cosine(a: unknown, b: unknown) { const [x, y] = vectors(a, b); const sx = Math.max(...x.map(Math.abs)), sy = Math.max(...y.map(Math.abs)); if (!sx || !sy)
    throw new Error("Zero norm"); const u = x.map(v => v / sx), v = y.map(v => v / sy); const d = u.reduce((s, z, i) => s + z * v[i], 0) / Math.sqrt(u.reduce((s, z) => s + z * z, 0) * v.reduce((s, z) => s + z * z, 0)); return Math.max(-1, Math.min(1, d)); }
function minkowski(a: unknown, b: unknown, p: number) { const d = diffs(a, b), s = Math.max(...d); return s === 0 ? 0 : s * Math.pow(d.reduce((v, x) => v + Math.pow(x / s, p), 0), 1 / p); }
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
function edit(a: unknown, b: unknown, damerau: boolean) { const x = Array.from(text(a)), y = Array.from(text(b)); if ((x.length + 2) * (y.length + 2) > 4000000)
    throw new Error("Edit distance input exceeds cell budget"); const n = x.length, m = y.length, inf = n + m; const d = Array.from({ length: n + 2 }, () => Array<number>(m + 2).fill(0)); d[0][0] = inf; for (let i = 0; i <= n; i++) {
    d[i + 1][0] = inf;
    d[i + 1][1] = i;
} for (let j = 0; j <= m; j++) {
    d[0][j + 1] = inf;
    d[1][j + 1] = j;
} const last = new Map<string, number>(); for (let i = 1; i <= n; i++) {
    let db = 0;
    for (let j = 1; j <= m; j++) {
        const i1 = last.get(y[j - 1]) ?? 0, j1 = db;
        const cost = x[i - 1] === y[j - 1] ? 0 : 1;
        if (!cost)
            db = j;
        d[i + 1][j + 1] = Math.min(d[i][j] + cost, d[i + 1][j] + 1, d[i][j + 1] + 1, ...(damerau ? [d[i1][j1] + i - i1 - 1 + 1 + j - j1 - 1] : []));
    }
    last.set(x[i - 1], i);
} return d[n + 1][m + 1]; }
function jaro(a: unknown, b: unknown) { const x = Array.from(text(a)), y = Array.from(text(b)); if (!x.length && !y.length)
    return 1; const w = Math.max(0, Math.floor(Math.max(x.length, y.length) / 2) - 1), u = new Set<number>(), v = new Set<number>(); for (let i = 0; i < x.length; i++)
    for (let j = Math.max(0, i - w); j < Math.min(y.length, i + w + 1); j++)
        if (!v.has(j) && x[i] === y[j]) {
            u.add(i);
            v.add(j);
            break;
        } const m = u.size; if (!m)
    return 0; const xx = x.filter((_, i) => u.has(i)), yy = y.filter((_, i) => v.has(i)); const t = xx.filter((c, i) => c !== yy[i]).length / 2; return (m / x.length + m / y.length + (m - t) / m) / 3; }
function delta(a: unknown, b: unknown) { const parse = (x: unknown) => { const s = text(x); if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s))
    throw new Error("Expected timezone-qualified dateTime"); return finite(Date.parse(s)); }; return (parse(b) - parse(a)) / 1000; }
function haversine(a: unknown, b: unknown, m: Metadata) { const [x, y] = vectors(a, b); if (x.length !== 2)
    throw new Error("Expected [latitude,longitude]"); for (const p of [x, y]) {
    range(p[0], -90, 90);
    range(p[1], -180, 180);
} const rad = Math.PI / 180, u = x[0] * rad, v = y[0] * rad; const h = Math.sin((v - u) / 2) ** 2 + Math.cos(u) * Math.cos(v) * Math.sin((y[1] - x[1]) * rad / 2) ** 2; return 2 * positive(m.radius) * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h)))); }
function weighted(a: unknown, b: unknown) { const [q, w] = vectors(a, b); q.forEach(v => range(v, 0, 1)); w.forEach(v => range(v, 0)); const scale = positive(Math.max(...w)); const ww = w.map(v => v / scale), sum = ww.reduce((s, v) => s + v, 0); return { q, w: ww.map(v => v / sum) }; }
function mean(q: number[], w: number[], f: (v: number) => number) { return q.reduce((s, v, i) => w[i] === 0 ? s : s + w[i] * f(v), 0); }
export const kernels: Readonly<Record<string, Kernel>> = Object.freeze({
    "identity.rdfTerm": (a, b) => +(rdfKey(a) === rdfKey(b)), "lexical.exact": (a, b) => +(text(a) === text(b)),
    "numeric.absolute": (a, b) => Math.abs(finite(a) - finite(b)), "numeric.relative": (a, b) => { const x = finite(a), y = finite(b), s = Math.max(Math.abs(x), Math.abs(y)); return s ? Math.abs(x / s - y / s) : 0; }, "numeric.log": (a, b, m) => { const base = positive(m.base); if (base <= 1)
        throw new Error("Invalid log base"); return Math.abs(Math.log(positive(a)) - Math.log(positive(b))) / Math.log(base); }, "numeric.squared": (a, b) => (finite(a) - finite(b)) ** 2, "numeric.ratio": (a, b) => { const x = range(a, 0), y = range(b, 0); return Math.max(x, y) ? Math.min(x, y) / Math.max(x, y) : 1; },
    "lexical.levenshtein": (a, b) => edit(a, b, false), "lexical.damerauLevenshtein": (a, b) => edit(a, b, true), "lexical.hamming": (a, b) => { const x = Array.from(text(a)), y = Array.from(text(b)); if (x.length !== y.length)
        throw new Error("Unequal string lengths"); return x.filter((v, i) => v !== y[i]).length; }, "lexical.jaro": jaro, "lexical.jaroWinkler": (a, b, m) => { const j = jaro(a, b), x = Array.from(text(a)), y = Array.from(text(b)); let l = 0; while (l < 4 && l < x.length && l < y.length && x[l] === y[l])
        l++; return j > .7 ? j + l * range(m.prefixScale, 0, .25) * (1 - j) : j; },
    "vector.euclidean": (a, b) => minkowski(a, b, 2), "vector.manhattan": (a, b) => diffs(a, b).reduce((s, v) => s + v, 0), "vector.chebyshev": (a, b) => Math.max(...diffs(a, b)), "vector.minkowski": (a, b, m) => minkowski(a, b, range(m.order, 1)), "vector.cosine": cosine, "vector.cosineDistance": (a, b) => 1 - cosine(a, b), "vector.dot": (a, b) => { const [x, y] = vectors(a, b); return x.reduce((s, v, i) => s + v * y[i], 0); },
    "set.jaccard": jaccard, "set.jaccardDistance": (a, b) => 1 - jaccard(a, b), "set.dice": (a, b) => { const [x, y, c] = counts(a, b); return x + y ? 2 * c / (x + y) : 1; }, "set.tversky": (a, b, m) => { const [x, y, c] = counts(a, b); const d = c + range(m.alpha, 0) * (x - c) + range(m.beta, 0) * (y - c); return x + y === 0 ? 1 : d ? c / d : 0; }, "set.overlap": (a, b) => { const [x, y, c] = counts(a, b); return x + y === 0 ? 1 : Math.min(x, y) ? c / Math.min(x, y) : 0; }, "set.containment": (a, b) => { const [x, , c] = counts(a, b); return x ? c / x : 1; },
    "temporal.interval": (a, b) => Math.abs(delta(a, b)), "temporal.directional": (a, b, m) => { const d = delta(a, b); return Math.abs(d) * range(d < 0 ? m.beforeFactor : m.afterFactor, 0); }, "spatial.haversine": haversine, "spatial.cartesian": (a, b) => minkowski(a, b, 2),
    "normalization.identity": a => range(a, 0, 1), "normalization.linear": (a, _, m) => Math.max(0, 1 - range(a, 0) / positive(m.scale)), "normalization.reciprocal": (a, _, m) => 1 / (1 + range(a, 0) / positive(m.scale)), "normalization.exponential": (a, _, m) => Math.exp(-range(a, 0) / positive(m.scale)), "normalization.gaussian": (a, _, m) => Math.exp(-((range(a, 0) / positive(m.scale)) ** 2)), "normalization.exact": a => +(range(a, 0) === 0), "normalization.threshold": (a, _, m) => +(range(a, 0) <= range(m.tolerance, 0)), "normalization.signedUnit": a => (range(a, -1, 1) + 1) / 2, "normalization.bounded": (a, _, m) => Math.max(0, Math.min(1, (finite(a) - finite(m.lower)) / positive(finite(m.upper) - finite(m.lower)))),
    "aggregation.weightedRadialRMS": (a, b) => { const { q, w } = weighted(a, b); return 1 - Math.sqrt(Math.min(1, mean(q, w, v => (1 - v) ** 2))); }, "aggregation.weightedArithmeticMean": (a, b) => { const { q, w } = weighted(a, b); return Math.min(1, mean(q, w, v => v)); }, "aggregation.minimum": (a, b) => { const { q, w } = weighted(a, b); return Math.min(...q.filter((_, i) => w[i] > 0)); }, "aggregation.weightedGeometricMean": (a, b) => { const { q, w } = weighted(a, b); return q.some((v, i) => v === 0 && w[i] > 0) ? 0 : Math.exp(mean(q, w, Math.log)); },
    "specification.exponential": (a, b) => { const phi = range(a, 0, 1); const groups = array(b).map(x => { if (!x || typeof x !== "object")
        throw new Error("Invalid specification group"); return x as Record<string, unknown>; }); const total = positive(groups.reduce((s, g) => s + range(g.weight, 0), 0)); return phi * Math.exp(-groups.reduce((s, g) => s + range(g.weight, 0) / total * (range(g.semanticUnder, 0) * range(g.Us, 0, 1) + range(g.semanticOver, 0) * range(g.Es, 0, 1) + range(g.cardinalityUnder, 0) * range(g.Uc, 0, 1) + range(g.cardinalityOver, 0) * range(g.Ec, 0, 1)), 0)); }
});
