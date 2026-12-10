import ddot from "@stdlib/blas-base-ddot";
import dsumors from "@stdlib/blas-ext-base-dsumors";
import dmax from "@stdlib/stats-strided-dmax";
import dmin from "@stdlib/stats-strided-dmin";
type Vector = readonly number[] | Float64Array;
const buffer = (x:Vector):Float64Array => x instanceof Float64Array ? x : Float64Array.from(x);
export const sum = (x:Vector):number => x.length ? 0+dsumors(x.length,buffer(x),1) : 0;
export const maximum = (x:Vector):number => x.length ? dmax(x.length,buffer(x),1) : -Infinity;
export const minimum = (x:Vector):number => x.length ? dmin(x.length,buffer(x),1) : Infinity;
export function dot(x:Vector,y:Vector):number {
  if(x.length!==y.length)throw new Error("Unequal vector dimensions");
  return x.length ? 0+ddot(x.length,buffer(x),1,buffer(y),1) : 0;
}
