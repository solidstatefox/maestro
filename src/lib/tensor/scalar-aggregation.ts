/** Pure, bounded scalar reductions shared by polygon kernels and importance authoring. */
import {sum,maximum,minimum,dot} from "./scalar-reductions";
import {finite,vector,type Metadata} from "./value-domain";
type Kernel=(a:unknown,b:unknown,m:Metadata)=>number;
function range(x:unknown,min:number,max=Infinity){const n=finite(x);if(n<min||n>max)throw new Error("Number outside domain");return n;}
function positive(x:unknown){const n=finite(x);if(n<=0)throw new Error("Expected positive number");return n;}
function vectors(a:unknown,b:unknown){const x=vector(a),y=vector(b);if(x.length!==y.length)throw new Error("Unequal vector dimensions");return [x,y] as const;}
function weighted(a: unknown, b: unknown) { const [q, w] = vectors(a, b); q.forEach(v => range(v, 0, 1)); w.forEach(v => range(v, 0)); const scale = positive(maximum(w)); const ww = w.map(v => v / scale), total = sum(ww); return { q, w: ww.map(v => v / total) }; }
function mean(q: number[], w: number[], f: (v: number) => number) { return dot(w,q.map((v,i)=>w[i]===0?0:f(v))); }
/** Scale by the smallest positive resemblance to avoid reciprocal overflow. */
function harmonic(a:unknown,b:unknown):number {
  const {q,w}=weighted(a,b);
  if(q.some((v,i)=>v===0&&w[i]>0))return 0;
  const floor=minimum(q.filter((_,i)=>w[i]>0));
  const denominator=sum(q.map((v,i)=>w[i]===0?0:w[i]*(floor/v)));
  return Math.min(1,floor/denominator);
}
export const scalarAggregation:Readonly<Record<string,Kernel>>=Object.freeze({
    "aggregation.weightedHarmonicMean": harmonic,
    "aggregation.weightedRadialRMS": (a, b) => { const { q, w } = weighted(a, b); return 1 - Math.sqrt(Math.min(1, mean(q, w, v => (1 - v) ** 2))); }, "aggregation.weightedArithmeticMean": (a, b) => { const { q, w } = weighted(a, b); return Math.min(1, mean(q, w, v => v)); }, "aggregation.minimum": (a, b) => { const { q, w } = weighted(a, b); return minimum(q.filter((_, i) => w[i] > 0)); }, "aggregation.weightedGeometricMean": (a, b) => { const { q, w } = weighted(a, b); return q.some((v, i) => v === 0 && w[i] > 0) ? 0 : Math.exp(mean(q, w, Math.log)); },
});
