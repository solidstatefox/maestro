/** Sheet-owned cap for complete Tensor evidence acquisition. */
export const DEFAULT_TENSOR_EVIDENCE_LIMIT = 10000;
export const MAX_TENSOR_EVIDENCE_LIMIT = 50000;
export const TENSOR_EVIDENCE_LIMIT_STORAGE_KEY = "maestro-tensor-evidence-limit";
export const TENSOR_EVIDENCE_LIMIT_OPTIONS = [1000, 5000, 10000, 20000, 50000] as const;
export function validateTensorEvidenceLimit(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_TENSOR_EVIDENCE_LIMIT)
    throw new Error(`Tensor evidence row limit must be a whole number between 1 and ${MAX_TENSOR_EVIDENCE_LIMIT.toLocaleString()}.`);
  return value;
}
export function readTensorEvidenceLimit(value: string | null): number {
  if (value === null) return DEFAULT_TENSOR_EVIDENCE_LIMIT;
  const parsed = Number(value);
  return TENSOR_EVIDENCE_LIMIT_OPTIONS.includes(parsed as typeof TENSOR_EVIDENCE_LIMIT_OPTIONS[number]) ? parsed : DEFAULT_TENSOR_EVIDENCE_LIMIT;
}
