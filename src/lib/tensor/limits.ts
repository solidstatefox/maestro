import { maestroStorageGet, maestroStorageSet } from "../maestro-storage";
export const TENSOR_LIMIT_OPTIONS = {
  rows:[100,500,1000,2500,5000,10000,25000,50000],
  comparisons:[1000,5000,10000,25000,50000,100000,250000,500000],
  megabytes:[1,2,4,8,16,32,64],
} as const;
export type TensorLimits = Record<keyof typeof TENSOR_LIMIT_OPTIONS,number>;
export const TENSOR_LIMIT_DEFAULTS:TensorLimits = {rows:5000,comparisons:50000,megabytes:16};
const KEY="maestro-tensor-limits";
export function validateTensorLimits(raw:Partial<TensorLimits>):TensorLimits {
  const result={...TENSOR_LIMIT_DEFAULTS};
  for (const key of Object.keys(TENSOR_LIMIT_OPTIONS) as (keyof TensorLimits)[]) {
    if ((TENSOR_LIMIT_OPTIONS[key] as readonly number[]).includes(raw[key] ?? -1)) result[key]=raw[key]!;
  }
  return result;
}
export function readTensorLimits():TensorLimits {try{return validateTensorLimits(JSON.parse(maestroStorageGet(KEY)||"{}"));}catch{return {...TENSOR_LIMIT_DEFAULTS};}}
export function writeTensorLimits(value:TensorLimits) {maestroStorageSet(KEY,JSON.stringify(validateTensorLimits(value)));}
