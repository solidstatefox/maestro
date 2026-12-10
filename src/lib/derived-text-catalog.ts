
/**
 * Text operations for user-authored Derived Facets.
 *
 * Each operation wraps the entire expression produced by the
 * preceding operation, allowing chains such as:
 *
 * STRLEN(STR(REPLACE(LCASE(STR(?abc)), "old", "new", "i")))
 *
 * The resulting expression is compiled through the existing
 * inline-derived-facet FCT path.
 */

export type DerivedTextOperation =
  | "replace"
  | "regex"
  | "concat"
  | "lcase"
  | "ucase"
  | "strlen"
  | "str"
  | "substr";

export type DerivedTextStep = {
  id: string;
  operation: DerivedTextOperation;
  pattern: string;
  replacement: string;
  flags: string;
  start: string;
  length: string;
};

export type DerivedTextOperationSpec = {
  id: DerivedTextOperation;
  label: string;
  description: string;
};

export const DERIVED_TEXT_CATALOG: readonly DerivedTextOperationSpec[] = [
  {
    id: "replace",
    label: "Regex replace",
    description: "Replace matching text using a regular expression.",
  },
  {
    id: "regex",
    label: "Regex match",
    description: "Test whether the text matches a regular expression.",
  },
  {
    id: "concat",
    label: "Concatenate",
    description: "Append text to the current value.",
  },
  {
    id: "lcase",
    label: "Lowercase",
    description: "Convert text to lowercase.",
  },
  {
    id: "ucase",
    label: "Uppercase",
    description: "Convert text to uppercase.",
  },
  {
    id: "strlen",
    label: "String length",
    description: "Return the number of characters.",
  },
  {
    id: "str",
    label: "String (STR)",
    description: "Convert the current RDF value to its lexical string.",
  },
  {
    id: "substr",
    label: "Substring (SUBSTR)",
    description: "Extract a substring using SPARQL one-based indexing and a character count.",
  },  
] as const;

const MAX_STEPS = 32;
const MAX_EXPRESSION_LENGTH = 4096;
const MAX_PATTERN_LENGTH = 2000;
const MAX_REPLACEMENT_LENGTH = 2000;

/**
 * Encode a JavaScript string as a SPARQL string literal.
 *
 * JSON string escaping provides the double-quoted literal form
 * needed by the SPARQL expression builder.
 */
function sparqlStringLiteral(value: string): string {
  return JSON.stringify(value);
}

/**
 * Validate the parameters shared by regex operations.
 *
 * XPath/SPARQL regular-expression flags:
 * i = case-insensitive
 * m = multiline
 * s = dot matches newline
 * x = free-spacing
 */
function validateRegexParameters(
  pattern: string,
  flags: string,
): void {
  if (pattern.length > MAX_PATTERN_LENGTH) {
    throw new Error("Regular-expression pattern exceeds 2000 characters.");
  }

  if (!/^[imsx]*$/.test(flags)) {
    throw new Error("Regex flags may only contain i, m, s, or x.");
  }

  if (new Set(flags).size !== flags.length) {
    throw new Error("Regex flags cannot contain duplicates.");
  }
}

/**
 * Build an ordered text-operation chain.
 *
 * The first operation receives the source Query Tree variable.
 * Every subsequent operation receives the preceding result.
 *
 * Example:
 *
 *   Lowercase -> Regex replace -> Concatenate
 *
 * becomes:
 *
 *   CONCAT(
 *     REPLACE(LCASE(STR(?abc)), "old", "new", "i"),
 *     " suffix"
 *   )
 */
export function buildDerivedTextChain(
  sourceId: string,
  steps: readonly DerivedTextStep[],
  inputExpression = `?${sourceId}`,
): string {
  if (!/^[a-z][a-z0-9]*$/.test(sourceId)) {
    throw new Error("Invalid FCT source node ID.");
  }

  if (!steps.length || steps.length > MAX_STEPS) {
    throw new Error("Add 1–32 text operations to the chain.");
  }

  let expression = inputExpression;

  for (const step of steps) {
    const operation = DERIVED_TEXT_CATALOG.find(
      (item) => item.id === step.operation,
    );

    if (!operation) {
      throw new Error(`Unknown text operation: ${step.operation}.`);
    }

    if (step.pattern.length > MAX_PATTERN_LENGTH) {
      throw new Error("Text pattern exceeds 2000 characters.");
    }

    if (step.replacement.length > MAX_REPLACEMENT_LENGTH) {
      throw new Error("Text replacement exceeds 2000 characters.");
    }

    const input = `STR(${expression})`;

    switch (step.operation) {
      case "str": {
        expression = `STR(${expression})`;
        break;
      }

      case "substr": {
        if (!/^[1-9]\d*$/.test(step.start)) {
          throw new Error(
            "Substring start must be a positive whole number (SPARQL uses one-based indexing).",
          );
        }

        if (!/^(0|[1-9]\d*)$/.test(step.length)) {
          throw new Error(
            "Substring length must be a non-negative whole number.",
          );
        }

        const start = Number(step.start);
        const length = Number(step.length);

        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length)) {
          throw new Error("Substring start and length must be safe whole numbers.");
        }

        // Preserve native SPARQL one-based substring indexing.
        expression = `SUBSTR(${input}, ${start}, ${length})`;
        break;
      }		
		
		
      case "replace": {
        validateRegexParameters(step.pattern, step.flags);

        expression =
          `REPLACE(${input}, ` +
          `${sparqlStringLiteral(step.pattern)}, ` +
          `${sparqlStringLiteral(step.replacement)}, ` +
          `${sparqlStringLiteral(step.flags)})`;
        break;
      }

      case "regex": {
        validateRegexParameters(step.pattern, step.flags);

        expression =
          `REGEX(${input}, ` +
          `${sparqlStringLiteral(step.pattern)}, ` +
          `${sparqlStringLiteral(step.flags)})`;
        break;
      }

      case "concat": {
        expression =
          `CONCAT(${input}, ` +
          `${sparqlStringLiteral(step.replacement)})`;
        break;
      }

      case "lcase": {
        expression = `LCASE(${input})`;
        break;
      }

      case "ucase": {
        expression = `UCASE(${input})`;
        break;
      }

      case "strlen": {
        expression = `STRLEN(${input})`;
        break;
      }
    }

    if (expression.length > MAX_EXPRESSION_LENGTH) {
      throw new Error(
        "The composed expression exceeds the 4096-character limit.",
      );
    }
  }

  return expression;
}
