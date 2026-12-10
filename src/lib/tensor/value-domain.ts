/** Shared value validation, independent of executable numerical dependencies. */
export type Metadata = Readonly<Record<string, unknown>>;
export function finite(x: unknown): number {
  if (typeof x !== "number" || !Number.isFinite(x)) throw new Error("Expected finite number");
  return x;
}
export function vector(x: unknown): number[] {
  if (!Array.isArray(x)) throw new Error("Expected array");
  if (!x.length || x.length > 65536) throw new Error("Empty or oversized vector");
  return x.map(finite);
}
