/** Thin adapters over stdlib's Float64 ndarray and strided BLAS/statistics.
 * Empty-array identities and shape checks are Maestro's domain conventions.
 * No alternate numerical backend or generic arithmetic fallback. */
import ndarray from "@stdlib/ndarray-array";
import daxpy from "@stdlib/blas-base-daxpy";
import dmax from "@stdlib/stats-strided-dmax";
import dmin from "@stdlib/stats-strided-dmin";
type Vector = readonly number[] | Float64Array;
const buffer = (x:Vector):Float64Array => x instanceof Float64Array ? x : Float64Array.from(x);
export {sum,maximum,minimum,dot} from "./scalar-reductions";
export function absoluteDifference(x:Vector,y:Vector):Float64Array {
  if(x.length!==y.length)throw new Error("Unequal vector dimensions");
  const out=Float64Array.from(x);
  if(out.length)daxpy(out.length,-1,buffer(y),1,out,1);
  return out.map(Math.abs);
}
/** A bounded axis matrix; all reductions use the library's strided kernels.
 * Caller reserves the complete Cartesian product against its comparison budget. */
export function axisMatrix(rows:number,columns:number){
  const data=new Float64Array(rows*columns);
  const tensor=rows&&columns?ndarray(data,{dtype:"float64",shape:[rows,columns],order:"row-major",copy:false}):null;
  return {
    set(row:number,column:number,value:number){if(!tensor)throw new Error("Empty axis");tensor.set(row,column,value);},
    rowMax(row:number):number{return columns?dmax.ndarray(columns,data,1,row*columns):0;},
    columnMax(column:number):number{return rows?dmax.ndarray(rows,data,columns,column):0;},
  };
}
