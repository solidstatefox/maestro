
/**
 * The graphable scalar intersection of function-plot's mathematical expression
 * vocabulary and SPARQL/Virtuoso expression syntax. This is NOT an enumeration
 * of all installed Virtuoso SQL BIFs (which is endpoint/version dependent).
 * Actual endpoint behavior is verified by an explicit user-invoked preview.
 */
export type DerivedFunctionGroup =
  | "Arithmetic"
  | "Powers and roots"
  | "Logarithms and exponentials"
  | "Trigonometry"
  | "Hyperbolic trigonometry"
  | "Rounding and magnitude"
  | "Mathematical constants";

export type DerivedFunctionSpec = {
  id: string;
  label: string;
  group: DerivedFunctionGroup;
  description: string;
  /** Additional argument beside the piped expression, where appropriate. */
  parameter?: { label: string; defaultValue: string };
  notation: string;
};

export type DerivedRadix =
  | "binary"
  | "decimal"
  | "hexadecimal"
  | "base32"
  | "base36";

export type DerivedFunctionStep = {
  id: string;
  functionId: string;
  parameter: string;
  srcRadix?: DerivedRadix;
  tarRadix?: DerivedRadix;
};

export const DERIVED_RADIX_OPTIONS: readonly {
  value: DerivedRadix;
  label: string;
}[] = [
  { value: "binary", label: "Base 2 — Binary" },
  { value: "decimal", label: "Base 10 — Decimal" },
  { value: "hexadecimal", label: "Base 16 — Hexadecimal" },
  { value: "base32", label: "Base 32 — RFC 4648" },
  { value: "base36", label: "Base 36 — Alphanumeric" },
];

/**
 * Supported conversions.
 *
 * Every conversion is routed through Decimal:
 *
 *   Binary      -> Decimal -> Hexadecimal
 *   Hexadecimal -> Decimal -> Binary
 *   Decimal     -> Binary
 *   Decimal     -> Hexadecimal
 *
 * Base32 and Base36 retain their existing Decimal-based conversions.
 *
 * Binary and hexadecimal conversions support unsigned integers up to
 * 60 bits: 60 binary digits or 15 hexadecimal digits.
 */
export const RADIX_CONVERSIONS: Readonly<
  Record<DerivedRadix, readonly DerivedRadix[]>
> = {
  binary: ["decimal", "hexadecimal"],
  decimal: ["binary", "hexadecimal", "base32", "base36"],
  hexadecimal: ["binary", "decimal"],
  base32: ["decimal", "base36"],
  base36: ["decimal", "base32"],
};

const entry = (
  group: DerivedFunctionGroup,
  id: string,
  label: string,
  notation: string,
  description: string,
  parameter?: { label: string; defaultValue: string },
): DerivedFunctionSpec => ({
  group,
  id,
  label,
  notation,
  description,
  ...(parameter ? { parameter } : {}),
});

export const DERIVED_FUNCTION_CATALOG: readonly DerivedFunctionSpec[] = [
  entry("Arithmetic", "add", "Add (+)", "x + k", "Add a numeric operand", {
    label: "Addend",
    defaultValue: "1",
  }),
  entry("Arithmetic", "subtract", "Subtract (−)", "x − k", "Subtract a numeric operand", {
    label: "Subtrahend",
    defaultValue: "1",
  }),
  entry("Arithmetic", "multiply", "Multiply (×)", "x × k", "Multiply by a number", {
    label: "Multiplier",
    defaultValue: "2",
  }),
  entry("Arithmetic", "divide", "Divide (÷)", "x ÷ k", "Divide by a number", {
    label: "Divisor",
    defaultValue: "2",
  }),
  entry("Arithmetic", "remainder", "Remainder / mod", "mod(x, k)", "Virtuoso numeric modulo", {
    label: "Divisor",
    defaultValue: "2",
  }),
  entry("Arithmetic", "negate", "Negate", "−x", "Change numeric sign"),
  entry("Powers and roots", "power", "Power", "x^k", "Virtuoso numeric power", {
    label: "Exponent",
    defaultValue: "2",
  }),
  entry("Powers and roots", "square", "Square", "x²", "Second power"),
  entry("Powers and roots", "sqrt", "Square root", "sqrt(x)", "Nonnegative square root"),
  entry("Powers and roots", "cbrt", "Cube root", "x^(1/3)", "Real cube root by sign-preserving power"),
  entry("Powers and roots", "nth-root", "Nth root", "x^(1/n)", "Odd integer roots preserve sign", {
    label: "Root degree",
    defaultValue: "3",
  }),
  entry("Logarithms and exponentials", "exp", "Exponential", "exp(x)", "e to the power of x"),
  entry("Logarithms and exponentials", "ln", "Natural logarithm", "ln(x)", "Virtuoso bif:log"),
  entry("Logarithms and exponentials", "log10", "Base-10 logarithm", "log10(x)", "Virtuoso bif:log10"),
  entry("Logarithms and exponentials", "log2", "Base-2 logarithm", "log2(x)", "Natural log divided by ln(2)"),
  entry("Trigonometry", "sin", "Sine", "sin(x)", "Input radians"),
  entry("Trigonometry", "cos", "Cosine", "cos(x)", "Input radians"),
  entry("Trigonometry", "tan", "Tangent", "tan(x)", "Input radians"),
  entry("Trigonometry", "asin", "Arc sine", "asin(x)", "Output radians"),
  entry("Trigonometry", "acos", "Arc cosine", "acos(x)", "Output radians"),
  entry("Trigonometry", "atan", "Arc tangent", "atan(x)", "Output radians"),
  entry("Hyperbolic trigonometry", "sinh", "Hyperbolic sine", "sinh(x)", "Virtuoso hyperbolic function"),
  entry("Hyperbolic trigonometry", "cosh", "Hyperbolic cosine", "cosh(x)", "Virtuoso hyperbolic function"),
  entry("Hyperbolic trigonometry", "tanh", "Hyperbolic tangent", "tanh(x)", "Virtuoso hyperbolic function"),
  entry("Rounding and magnitude", "abs", "Absolute value", "abs(x)", "SPARQL ABS"),
  entry("Rounding and magnitude", "ceil", "Ceiling", "ceil(x)", "SPARQL CEIL"),
  entry("Rounding and magnitude", "floor", "Floor", "floor(x)", "SPARQL FLOOR"),
  entry("Rounding and magnitude", "round", "Round", "round(x)", "SPARQL ROUND"),
  entry("Rounding and magnitude", "sign", "Sign", "sign(x)", "−1, 0, or 1 (via numeric comparison)"),
  entry("Mathematical constants", "pi-times", "Multiply by π", "π × x", "Virtuoso bif:pi()"),
  entry("Mathematical constants", "e-times", "Multiply by e", "e × x", "Virtuoso bif:exp(1)"),
  entry(
    "Arithmetic",
    "toRadix",
    "toRadix",
    "srcRadix → tarRadix",
    "Convert unsigned integer representations through decimal",
  ),
] as const;

export const DERIVED_FUNCTION_GROUPS: readonly DerivedFunctionGroup[] = [
  "Arithmetic",
  "Powers and roots",
  "Logarithms and exponentials",
  "Trigonometry",
  "Hyperbolic trigonometry",
  "Rounding and magnitude",
  "Mathematical constants",
];

const NUMERIC = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

export function derivedFunctionParameter(raw: string): string {
  const value = raw.trim();

  if (!NUMERIC.test(value) || !Number.isFinite(Number(value))) {
    throw new Error("Function parameter must be a finite numeric literal.");
  }

  if (value.length > 40) {
    throw new Error("Function parameter is too long.");
  }

  return value;
}

/** Maximum unsigned integer supported by the binary/hexadecimal path. */
const RADIX_MAX_BITS = 60;
const RADIX_MAX_VALUE = "1152921504606846976"; // 2^60

/** RFC 4648 Base32 alphabet used by Virtuoso encode_b32_num. */
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** All 32 five-bit representations, concatenated for SPARQL SUBSTR. */
const BASE32_BIT_TABLE = Array.from(
  { length: 32 },
  (_, value) => value.toString(2).padStart(5, "0"),
).join("");

/**
 * Pad binary text on the left to a complete four-bit nibble.
 * The input is assumed to have already passed binary validation.
 */
function buildPaddedBinary(value: string): string {
  const remainder = `bif:mod(STRLEN(${value}), 4)`;

  const prefix = `IF(
    ${remainder} = 1, "000",
    IF(
      ${remainder} = 2, "00",
      IF(${remainder} = 3, "0", "")
    )
  )`;

  return `CONCAT(${prefix}, ${value})`;
}

/**
 * Decode binary or hexadecimal text into a canonical decimal integer.
 *
 * decode_to_intvec packs each four-bit group into one integer-vector
 * element. The vector is interpreted as a big-endian base-16 number.
 *
 * Supports at most 15 nibbles (60 bits).
 */
function buildRadixToDecimal(
  expression: string,
  source: "binary" | "hexadecimal",
): string {
  const raw = `UCASE(STR((${expression})))`;

  const normalized = source === "binary"
    ? `REPLACE(${raw}, "^0B", "")`
    : `REPLACE(${raw}, "^0X", "")`;

  const input = source === "binary"
    ? buildPaddedBinary(normalized)
    : normalized;

  const alphabet = source === "binary"
    ? "01"
    : "0123456789ABCDEF";

  const vector = `bif:decode_to_intvec(${input}, "${alphabet}", 4)`;
  const vectorLength = `bif:length(${vector})`;

  const terms = Array.from({ length: 15 }, (_, index) => {
    const digit = `bif:aref(${vector}, ${index})`;
    const exponent = `(${vectorLength} - ${index + 1})`;

    return `IF(
      ${vectorLength} > ${index},
      (${digit} * bif:power(16, ${exponent})),
      0
    )`;
  });

  const validPattern = source === "binary"
    ? `^[01]{1,${RADIX_MAX_BITS}}$`
    : "^[0-9A-F]{1,15}$";

  return `IF(
    REGEX(${normalized}, "${validPattern}"),
    (${terms.join(" + ")}),
    (1 / 0)
  )`;
}

/**
 * Convert a canonical decimal integer into binary.
 *
 * Virtuoso encodes the integer using its RFC 4648 Base32 numeric encoder.
 * decode_to_intvec unpacks each Base32 digit into its five-bit representation.
 *
 * Leading zero bits are removed, then the result is left-padded to a complete
 * four-bit nibble. Zero is represented as "0000".
 *
 * Supports unsigned integers up to 60 bits.
 */
function buildDecimalToBinary(expression: string): string {
  const value = `xsd:integer((${expression}))`;
  const encoded = `bif:encode_b32_num(${value})`;

  const vector =
    `bif:decode_to_intvec(${encoded}, "${BASE32_ALPHABET}", 5)`;

  const vectorLength = `bif:length(${vector})`;

  // A 60-bit integer requires no more than 12 Base32 digits.
  const groups = Array.from({ length: 12 }, (_, index) =>
    `IF(
      ${vectorLength} > ${index},
      SUBSTR(
        "${BASE32_BIT_TABLE}",
        (bif:aref(${vector}, ${index}) * 5) + 1,
        5
      ),
      ""
    )`,
  );

  const combined = `CONCAT(${groups.join(", ")})`;

  const unpadded = `IF(
    ${value} = 0,
    "0",
    REPLACE(${combined}, "^0+", "")
  )`;

  const result = buildPaddedBinary(unpadded);

  return `IF(
    ${value} >= 0 && ${value} < ${RADIX_MAX_VALUE},
    ${result},
    (1 / 0)
  )`;
}

/**
 * Convert a canonical decimal integer into hexadecimal.
 *
 * Each hexadecimal digit is calculated from the decimal value.
 * Leading zeroes are removed; zero remains "0".
 *
 * Supports unsigned integers up to 60 bits (15 hexadecimal digits).
 */
function buildDecimalToHex(expression: string): string {
  const value = `xsd:integer((${expression}))`;

  const digits = Array.from({ length: 15 }, (_, index) => {
    const exponent = 14 - index;
    const weight = (16n ** BigInt(exponent)).toString();

    const quotient = `FLOOR(${value} / ${weight})`;
    const digit = `bif:mod(${quotient}, 16)`;

    return `SUBSTR(
      "0123456789ABCDEF",
      (${digit} + 1),
      1
    )`;
  });

  const combined = `CONCAT(${digits.join(", ")})`;

  return `IF(
    ${value} >= 0 && ${value} < ${RADIX_MAX_VALUE},
    IF(
      ${value} = 0,
      "0",
      REPLACE(${combined}, "^0+", "")
    ),
    (1 / 0)
  )`;
}

/**
 * Convert between supported integer representations.
 *
 * Decimal is the canonical intermediate representation:
 *
 *   Binary      -> Decimal -> Hexadecimal
 *   Hexadecimal -> Decimal -> Binary
 *   Decimal     -> Binary
 *   Decimal     -> Hexadecimal
 *   Base32      -> Decimal -> supported target
 *   Base36      -> Decimal -> supported target
 */
export function buildRadixConversion(
  expression: string,
  source: DerivedRadix,
  target: DerivedRadix,
): string {
  if (source === target) {
    return expression;
  }

  if (!RADIX_CONVERSIONS[source]?.includes(target)) {
    throw new Error(
      `Unsupported radix conversion: ${source} to ${target}.`,
    );
  }

  // Stage 1: Decode the source into canonical Decimal.
  let decimal: string;

  switch (source) {
    case "binary":
      decimal = buildRadixToDecimal(expression, "binary");
      break;

    case "hexadecimal":
      decimal = buildRadixToDecimal(expression, "hexadecimal");
      break;

    case "decimal":
      decimal = `xsd:integer((${expression}))`;
      break;

    case "base32":
      decimal = `bif:decode_b32_num(STR((${expression})))`;
      break;

    case "base36":
      decimal = `bif:base36dec(STR((${expression})))`;
      break;
  }

  // Stage 2: Encode canonical Decimal into the target representation.
  switch (target) {
    case "decimal":
      return decimal;

    case "binary":
      return buildDecimalToBinary(decimal);

    case "hexadecimal":
      return buildDecimalToHex(decimal);

    case "base32":
      return `bif:encode_b32_num(${decimal})`;

    case "base36":
      return `bif:base36enc(${decimal})`;
  }
}

/** Every next function wraps the entire previous expression: f(g(a(b(?id)))). */
export function buildDerivedFunctionChain(
  sourceId: string,
  steps: readonly DerivedFunctionStep[],
  inputExpression = `?${sourceId}`,
): string {
  if (!/^[a-z][a-z0-9]*$/.test(sourceId)) {
    throw new Error("Invalid FCT source node ID.");
  }

  if (!steps.length || steps.length > 32) {
    throw new Error("Add 1–32 functions to the chain.");
  }

  let expression = inputExpression;

  for (const step of steps) {
    const spec = DERIVED_FUNCTION_CATALOG.find(
      item => item.id === step.functionId,
    );

    if (!spec) {
      throw new Error(`Unknown function ${step.functionId}.`);
    }

    const x = `(${expression})`;

    const p = spec.parameter
      ? (/^[?][a-z][a-z0-9]*$/.test(step.parameter.trim())
        ? step.parameter.trim()
        : derivedFunctionParameter(step.parameter))
      : "";

    if (["divide", "remainder"].includes(spec.id) && Number(p) === 0) {
      throw new Error("Divisor cannot be zero.");
    }

    if (
      spec.id === "nth-root" &&
      (!Number.isSafeInteger(Number(p)) || Number(p) < 1)
    ) {
      throw new Error("Root degree must be a positive integer.");
    }

    const wrap: Record<string, () => string> = {
      add: () => `(${x} + ${p})`,
      subtract: () => `(${x} - ${p})`,
      multiply: () => `(${x} * ${p})`,
      divide: () => `((${x} * 1.0e0) / ${p})`,
      remainder: () => `bif:mod(${x}, ${p})`,
      negate: () => `(-${x})`,
      power: () => `bif:power(${x}, ${p})`,
      square: () => `bif:power(${x}, 2)`,
      sqrt: () => `bif:sqrt(${x})`,
      cbrt: () =>
        `(IF(${x} < 0, -bif:power(-${x}, 1.0 / 3.0), bif:power(${x}, 1.0 / 3.0)))`,
      "nth-root": () =>
        Number(p) % 2 === 1
          ? `(IF(${x} < 0, -bif:power(-${x}, 1 / ${p}), bif:power(${x}, 1 / ${p})))`
          : `bif:power(${x}, 1 / ${p})`,
      exp: () => `bif:exp(${x})`,
      ln: () => `bif:log(${x})`,
      log10: () => `bif:log10(${x})`,
      log2: () => `(bif:log(${x}) / bif:log(2))`,
      sin: () => `bif:sin(${x})`,
      cos: () => `bif:cos(${x})`,
      tan: () => `bif:tan(${x})`,
      asin: () => `bif:asin(${x})`,
      acos: () => `bif:acos(${x})`,
      atan: () => `bif:atan(${x})`,
      sinh: () => `bif:sinh(${x})`,
      cosh: () => `bif:cosh(${x})`,
      tanh: () => `bif:tanh(${x})`,
      abs: () => `ABS(${x})`,
      ceil: () => `CEIL(${x})`,
      floor: () => `FLOOR(${x})`,
      round: () => `ROUND(${x})`,
      sign: () => `IF(${x} > 0, 1, IF(${x} < 0, -1, 0))`,
      toRadix: () => {
        if (!step.srcRadix || !step.tarRadix) {
          return expression;
        }

        return buildRadixConversion(
          expression,
          step.srcRadix,
          step.tarRadix,
        );
      },
      "pi-times": () => `(bif:pi() * ${x})`,
      "e-times": () => `(bif:exp(1) * ${x})`,
    };

    expression = wrap[spec.id]();

    if (expression.length > 4096) {
      throw new Error(
        "The composed expression exceeds the 4096-character limit.",
      );
    }
  }

  return expression;
}
