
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
  { value: "decimal", label: "Base 10 — Decimal" },
  { value: "binary", label: "Binary — Octets" },
  { value: "hexadecimal", label: "Hexadecimal — Byte string / integer" },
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
  // Binary is an octet sequence; hexadecimal is either its byte-string
  // representation or a scalar integer representation depending on the edge.
  binary: ["hexadecimal"],
  decimal: ["hexadecimal", "base32", "base36"],
  hexadecimal: ["decimal", "binary"],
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
  if (source === target) return expression;

  if (!RADIX_CONVERSIONS[source]?.includes(target)) {
    throw new Error(
      `Unsupported radix conversion: ${source} to ${target}.`,
    );
  }

  // Only compact Virtuoso BIFs are used. No positional arithmetic expansion.
  if (source === "hexadecimal" && target === "binary") {
    return `bif:hex2bin(STR((${expression})))`;
  }
  if (source === "binary" && target === "hexadecimal") {
    return `bif:bin2hex((${expression}))`;
  }

  const decimal = (() => {
    switch (source) {
      case "decimal":
        return `xsd:integer((${expression}))`;
      case "base32":
        return `bif:decode_b32_num(STR((${expression})))`;
      case "base36":
        return `bif:base36dec(STR((${expression})))`;
      case "hexadecimal":
        // sprintf_inverse parses the hexadecimal %x conversion and returns
        // the parsed value in a vector; aref extracts its first field.
        return `bif:aref(bif:sprintf_inverse(STR((${expression})), "%x", 0), 0)`;
      case "binary":
        throw new Error("Binary octets must be converted to hexadecimal before numeric parsing.");
    }
  })();

  switch (target) {
    case "decimal":
      return decimal;
    case "base32":
      return `bif:encode_b32_num(${decimal})`;
    case "base36":
      return `bif:base36enc(${decimal})`;
    case "hexadecimal":
      return `bif:sprintf("%x", ${decimal})`;
    case "binary":
      throw new Error("Binary octets are produced from a hexadecimal byte string.");
  }
}

/** Every next function wraps the entire previous expression: f(g(a(b(?id)))). */
export function buildDerivedFunctionChain(
  sourceId: string,
  steps: readonly DerivedFunctionStep[],
  inputExpression = `?${sourceId}`,
  supportedConversions: Partial<Record<DerivedRadix, readonly DerivedRadix[]>> = RADIX_CONVERSIONS,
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

        if (!supportedConversions[step.srcRadix]?.includes(step.tarRadix)) {
          throw new Error(
            `Radix conversion ${step.srcRadix} to ${step.tarRadix} is not supported by the selected server version.`,
          );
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
  }

  return expression;
}
