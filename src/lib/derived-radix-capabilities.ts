
import {
  RADIX_CONVERSIONS,
  type DerivedRadix,
} from "@/lib/derived-function-catalog";

export type SupportedRadixConversions = Partial<
  Record<DerivedRadix, readonly DerivedRadix[]>
>;

type ServerCompatibility = {
  product: string;
  minVersion: string;
  conversions: SupportedRadixConversions;
};

/**
 * Minimum Virtuoso server build versions.
 *
 * 05.00.0000:
 *   Binary <-> Decimal
 *   Hexadecimal <-> Decimal
 *
 *   These paths use decode_to_intvec, aref, and native arithmetic.
 *   The threshold is the conservative compatibility baseline used
 *   by this registry; it is not a claim that every dependency first
 *   appeared in this exact release.
 *
 * 05.12.3041:
 *   encode_b32_num / decode_b32_num
 *
 * 07.10.3211:
 *   base36enc / base36dec
 *
 * Later server builds inherit earlier capabilities.
 *
 * bin2hex / hex2bin are byte-string conversions, not numeric
 * radix conversions, and are deliberately not used here.
 */
const SERVER_COMPATIBILITY: readonly ServerCompatibility[] = [
  {
    product: "OpenLink Virtuoso",
    minVersion: "05.00.0000",
    conversions: {
      binary: ["decimal", "hexadecimal"],
      decimal: ["binary", "hexadecimal"],
      hexadecimal: ["binary", "decimal"],
    },
  },
  {
    product: "OpenLink Virtuoso",
    minVersion: "05.12.3041",
    conversions: {
      decimal: ["base32"],
      base32: ["decimal"],
    },
  },
  {
    product: "OpenLink Virtuoso",
    minVersion: "07.10.3211",
    conversions: {
      decimal: ["base36"],
      base36: ["decimal", "base32"],
      base32: ["base36"],
    },
  },
];

function normalizeProduct(product: string): string {
  return product.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Virtuoso reports st_dbms_ver as a dotted build identifier,
 * for example 07.20.3228. Compare its numeric components rather
 * than treating it as an exact release label.
 */
function parseBuildVersion(version: string): number[] | null {
  const match = version.trim().match(/^v?(\d+\.\d+\.\d+)/i);

  if (!match) return null;

  return match[1].split(".").map(Number);
}

function compareBuildVersions(
  actual: string,
  minimum: string,
): number | null {
  const actualParts = parseBuildVersion(actual);
  const minimumParts = parseBuildVersion(minimum);

  if (!actualParts || !minimumParts) return null;

  const length = Math.max(actualParts.length, minimumParts.length);

  for (let index = 0; index < length; index += 1) {
    const actualPart = actualParts[index] ?? 0;
    const minimumPart = minimumParts[index] ?? 0;

    if (actualPart < minimumPart) return -1;
    if (actualPart > minimumPart) return 1;
  }

  return 0;
}

export function supportedRadixConversionsForServer(
  product: string,
  version: string,
): SupportedRadixConversions {
  const normalizedProduct = normalizeProduct(product);

  if (!normalizedProduct.startsWith("openlink virtuoso")) {
    return {};
  }

  const result: SupportedRadixConversions = {};

  for (const server of SERVER_COMPATIBILITY) {
    const requiredProduct = normalizeProduct(server.product);

    // st_dbms_name may include a product suffix/build label. Match the
    // registered product prefix rather than requiring an exact string.
    if (
      normalizedProduct !== requiredProduct &&
      !normalizedProduct.startsWith(`${requiredProduct} `)
    ) {
      continue;
    }

    const comparison = compareBuildVersions(
      version,
      server.minVersion,
    );

    if (comparison === null || comparison < 0) continue;

    for (const [source, targets] of Object.entries(
      server.conversions,
    ) as [DerivedRadix, readonly DerivedRadix[]][]) {
      const allowedTargets = RADIX_CONVERSIONS[source];

      const validTargets = targets.filter(target =>
        allowedTargets.includes(target),
      );

      if (validTargets.length) {
        result[source] = [
          ...new Set([
            ...(result[source] ?? []),
            ...validTargets,
          ]),
        ];
      }
    }
  }

  return result;
}
