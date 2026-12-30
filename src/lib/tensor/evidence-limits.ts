/** Sheet-owned budget for complete Tensor evidence acquisition. */
export const DEFAULT_TENSOR_EVIDENCE_LIMIT = 10000;
export const TENSOR_EVIDENCE_LIMIT_STORAGE_KEY = "maestro-tensor-evidence-limit";
export const TENSOR_EVIDENCE_LIMIT_OPTIONS = [1000, 5000, 10000, 20000, 50000] as const;
export function validateTensorEvidenceLimit(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("Tensor evidence row limit must be a positive whole number within JavaScript's safe integer range.");
  return value;
}
export function readTensorEvidenceLimit(value: string | null): number {
  if (value === null) return DEFAULT_TENSOR_EVIDENCE_LIMIT;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : DEFAULT_TENSOR_EVIDENCE_LIMIT;
}
