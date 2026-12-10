import { deflateRaw, Inflate } from "pako";

const PREFIX = "z1.";
const MAX_COMPRESSED_CHARS = 4 * 1024 * 1024;
const MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024;
const CACHE_ENTRIES = 4;
const encodedCache = new Map<string, string>();

function toBase64Url(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)));
  }
  return btoa(chunks.join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array {
  if (!value || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Malformed compressed q payload.");
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Encode canonical FCT XML as raw DEFLATE + unpadded Base64URL. */
export function encodeShareQueryParameter(xml: string): string {
  if (typeof xml !== "string") throw new TypeError("Share query XML must be a string.");
  const cached = encodedCache.get(xml);
  if (cached !== undefined) {
    encodedCache.delete(xml);
    encodedCache.set(xml, cached);
    return cached;
  }
  const bytes = new TextEncoder().encode(xml);
  const compressed = PREFIX + toBase64Url(deflateRaw(bytes, { level: 9 }));
  const rawLength = new URLSearchParams([["q", xml]]).toString().length - 2;
  const result = compressed.length < rawLength ? compressed : xml;
  if (xml.length <= 1024 * 1024) {
    encodedCache.set(xml, result);
    if (encodedCache.size > CACHE_ENTRIES) encodedCache.delete(encodedCache.keys().next().value!);
  }
  return result;
}

/** Decode versioned q values; pre-compression XML remains directly readable.
 * Streaming output accounting bounds decompression before assembling XML. */
export function decodeShareQueryParameter(value: string): string {
  if (typeof value !== "string") throw new TypeError("Share query parameter must be a string.");
  const marker = /^z(\d+)\./.exec(value);
  if (!marker) return value;
  if (marker[1] !== "1") throw new Error("Unsupported compressed q version z" + marker[1] + ".");
  const payload = value.slice(PREFIX.length);
  if (payload.length > MAX_COMPRESSED_CHARS) throw new Error("Compressed q payload exceeds the supported size.");
  const compressed = fromBase64Url(payload);
  const inflater = new Inflate({ raw: true, chunkSize: 64 * 1024 });
  const chunks: Uint8Array[] = [];
  let total = 0;
  inflater.onData = (chunk: Uint8Array) => {
    total += chunk.length;
    if (total > MAX_DECOMPRESSED_BYTES) throw new Error("Decompressed q exceeds the 16 MiB limit.");
    chunks.push(chunk);
  };
  const complete = inflater.push(compressed, true);
  if (!complete || inflater.err) throw new Error(inflater.msg || "Invalid compressed q payload.");
  if (!total) throw new Error("Compressed q payload is empty.");
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
