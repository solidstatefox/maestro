/** Calendar-day intervals are half-open [start, end); the RDF domain is inclusive.
 * This keeps year/month/week/day navigation consistent at every zoom level. */
export type TemporalDomain = { min: string; max: string };
export type TemporalPage = { start: string; end: string };
export function temporalPageOverlapsDomain(page: TemporalPage, domain: TemporalDomain | null): boolean {
  return !domain || (page.start <= domain.max && page.end > domain.min);
}
export function temporalDayDomain(value: string | null | undefined, edge: "min" | "max"): string | null {
  if (!value) return null;
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?(?:[T ].*)?$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]), month = match[2] ? Number(match[2]) : edge === "min" ? 1 : 12;
  if (year < 1 || month < 1 || month > 12) return null;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = match[3] ? Number(match[3]) : edge === "min" ? 1 : lastDay;
  if (day < 1 || day > lastDay) return null;
  return `${String(year).padStart(4,"0")}-${String(month).padStart(2,"0")}-${String(day).padStart(2,"0")}`;
}


const DATE_YEAR = "(?:000[1-9]|00[1-9][0-9]|0[1-9][0-9]{2}|[1-9][0-9]{3})";
const DATE_LEAP_YEAR = "(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:[02468][048]|[13579][26])00)";
const DATE_MONTH_DAY = "(?:(?:01|03|05|07|08|10|12)-(?:0[1-9]|[12][0-9]|3[01])|(?:04|06|09|11)-(?:0[1-9]|[12][0-9]|30)|02-(?:0[1-9]|1[0-9]|2[0-8]))";
const DATE_COMPACT_MONTH_DAY = "(?:(?:01|03|05|07|08|10|12)(?:0[1-9]|[12][0-9]|3[01])|(?:04|06|09|11)(?:0[1-9]|[12][0-9]|30)|02(?:0[1-9]|1[0-9]|2[0-8]))";
const STRICT_ISO_DATE = "(?:" + DATE_YEAR + "-" + DATE_MONTH_DAY + "|" + DATE_LEAP_YEAR + "-02-29)";
const STRICT_COMPACT_DATE = "(?:" + DATE_YEAR + DATE_COMPACT_MONTH_DAY + "|" + DATE_LEAP_YEAR + "0229)";
const STRICT_TIME = "(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:[.][0-9]+)?";
const OPTIONAL_ZONE = "(?:Z|[+-](?:0[0-9]|1[0-3]):[0-5][0-9]|[+]14:00|[-]14:00)?";

export const CALENDAR_DATE_FORMATS = Object.freeze([
  { id: "iso-date", uri: "urn:maestro:date-format:iso-date", label: "ISO / XML Schema date", pattern: "^" + STRICT_ISO_DATE + "$" },
  { id: "xsd-dateTime", uri: "urn:maestro:date-format:xsd-dateTime", label: "XML Schema dateTime", pattern: "^" + STRICT_ISO_DATE + "T" + STRICT_TIME + OPTIONAL_ZONE + "$" },
  { id: "rfc3339", uri: "urn:maestro:date-format:rfc3339", label: "RFC 3339 timestamp", pattern: "^" + STRICT_ISO_DATE + "T" + STRICT_TIME + "(?:Z|[+-](?:0[0-9]|1[0-3]):[0-5][0-9]|[+]14:00|[-]14:00)$" },
  { id: "sql-dateTime", uri: "urn:maestro:date-format:sql-dateTime", label: "SQL date and time", pattern: "^" + STRICT_ISO_DATE + " " + STRICT_TIME + "$" },
  { id: "compact-yyyyMMdd", uri: "urn:maestro:date-format:compact-yyyyMMdd", label: "Compact yyyyMMdd", pattern: "^" + STRICT_COMPACT_DATE + "$" },
  { id: "us-M-d-yyyy", uri: "urn:maestro:date-format:us-M-d-yyyy", label: "US M/d/yyyy", pattern: "^(?:(?:(?:0?[13578]|1[02])/(?:0?[1-9]|[12][0-9]|3[01])|(?:0?[469]|11)/(?:0?[1-9]|[12][0-9]|30)|0?2/(?:0?[1-9]|1[0-9]|2[0-8]))/" + DATE_YEAR + "|0?2/29/" + DATE_LEAP_YEAR + ")$" },
] as const);

export type CalendarDateFormatId = typeof CALENDAR_DATE_FORMATS[number]["id"];

/** Return the canonical calendar day only after strict Gregorian validation. */
export function parseCalendarLexical(value: string, format: CalendarDateFormatId): string | null {
  const source = value.trim();
  const definition = CALENDAR_DATE_FORMATS.find(item => item.id === format);
  if (!definition || !new RegExp(definition.pattern).test(source)) return null;
  let year = 0, month = 0, day = 0, time = "";
  if (format === "compact-yyyyMMdd") {
    year = Number(source.slice(0, 4)); month = Number(source.slice(4, 6)); day = Number(source.slice(6, 8));
  } else if (format === "us-M-d-yyyy") {
    const parts = source.split("/");
    month = Number(parts[0]); day = Number(parts[1]); year = Number(parts[2]);
  } else {
    year = Number(source.slice(0, 4)); month = Number(source.slice(5, 7)); day = Number(source.slice(8, 10));
    if (format !== "iso-date") time = source.slice(11);
  }
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day); date.setUTCHours(0, 0, 0, 0);
  if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  if (time) {
    const timePart = time.replace(/(?:Z|[+-][0-9]{2}:[0-9]{2})$/, "");
    const [clock, fraction] = timePart.split(".");
    const [hour, minute, second] = clock.split(":").map(Number);
    if (hour > 23 || minute > 59 || second > 59 || (fraction !== undefined && !/^[0-9]+$/.test(fraction))) return null;
    const zone = time.slice(timePart.length);
    if (zone && zone !== "Z") {
      const [zoneHour, zoneMinute] = zone.slice(1).split(":").map(Number);
      if (zoneHour > 14 || zoneMinute > 59 || (zoneHour === 14 && zoneMinute !== 0)) return null;
    }
  }
  return String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}


/** Parse a Sheet-configured localized date pattern (yyyy, M/MM, d/dd).
 * Literal separators and localized words are preserved; Gregorian dates are
 * validated after token extraction rather than accepted by regex alone. */
export function parseConfiguredCalendarLexical(value: string, pattern: string): string | null {
  const source = value.trim(), format = pattern.trim();
  if (!source || !format || format.length > 128) return null;
  const tokenPattern = /yyyy|MM|M|dd|d/g;
  const tokens = [...format.matchAll(tokenPattern)];
  if (tokens.length !== 3 || tokens.filter(item => item[0] === "yyyy").length !== 1 ||
      tokens.filter(item => item[0] === "M" || item[0] === "MM").length !== 1 ||
      tokens.filter(item => item[0] === "d" || item[0] === "dd").length !== 1) return null;
  const escapeLiteral = (literal: string) => literal.replace(/[.*+?^()|[\]\\$]/g, "\\$&");
  let regex = "^", cursor = 0;
  const fields: Array<"year" | "month" | "day"> = [];
  for (const token of tokens) {
    regex += escapeLiteral(format.slice(cursor, token.index));
    if (token[0] === "yyyy") { regex += "([0-9]{4})"; fields.push("year"); }
    else if (token[0] === "MM" || token[0] === "dd") { regex += "([0-9]{2})"; fields.push(token[0] === "MM" ? "month" : "day"); }
    else { regex += "([0-9]{1,2})"; fields.push(token[0] === "M" ? "month" : "day"); }
    cursor = (token.index ?? 0) + token[0].length;
  }
  regex += escapeLiteral(format.slice(cursor)) + "$";
  const match = new RegExp(regex).exec(source);
  if (!match) return null;
  const values = Object.fromEntries(fields.map((field, index) => [field, Number(match[index + 1])]));
  const year = values.year, month = values.month, day = values.day;
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day) || year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0); date.setUTCFullYear(year, month - 1, day); date.setUTCHours(0, 0, 0, 0);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}

/** SPARQL lexical guard shared by Calendar bucket and domain projections.
 * The patterns are the same strict Gregorian catalog used by provider discovery;
 * non-canonical lexical formats are normalized before chronological grouping. */
function sparqlRegexLiteral(pattern: string): string {
  return pattern.replaceAll("(?:", "(").replace(/\\/g, "\\\\").replace(/\"/g, '\\\"');
}

export function calendarLexicalFilter(term: string, formats?: readonly string[]): string {
  const lexical = "STR(" + term + ")";
  const supported = formats?.length ? CALENDAR_DATE_FORMATS.filter(format => formats.includes(format.uri)) : CALENDAR_DATE_FORMATS;
  const patterns = supported.map(format => sparqlRegexLiteral(format.pattern));
  if (!formats?.length) patterns.push("^[0-9]{4}$", "^[0-9]{4}-(0[1-9]|1[0-2])$");
  if (!patterns.length) return "false";
  return "(" + patterns.map(pattern => "REGEX(" + lexical + ', "' + pattern + '")').join(" || ") + ")";
}

/** Produce a sortable ISO day expression for a supported lexical date.
 * Partial gYear/gYearMonth values use their first day for bucket grouping;
 * domain MAX retains the partial lexical form so temporalDayDomain can expand
 * it to the last day of its period. */
export function calendarDayExpression(term: string, edge: "min" | "max" = "min", formats?: readonly string[]): string {
  const lexical = "STR(" + term + ")";
  const supported = formats?.length ? CALENDAR_DATE_FORMATS.filter(format => formats.includes(format.uri)) : CALENDAR_DATE_FORMATS;
  let expression = lexical;
  const us = [
    "IF(REGEX(" + lexical + ', "^[0-9]/[0-9]/"), REPLACE(' + lexical + ', "^([0-9])/([0-9])/([0-9]{4})$", "$3-0$1-0$2"),',
    "IF(REGEX(" + lexical + ', "^[0-9]/"), REPLACE(' + lexical + ', "^([0-9])/([0-9]{1,2})/([0-9]{4})$", "$3-0$1-$2"),',
    "IF(REGEX(" + lexical + ', "^[0-9]{1,2}/[0-9]/"), REPLACE(' + lexical + ', "^([0-9]{1,2})/([0-9])/([0-9]{4})$", "$3-$1-0$2"),',
    "REPLACE(" + lexical + ', "^([0-9]{1,2})/([0-9]{1,2})/([0-9]{4})$", "$3-$1-$2"))))',
  ].join(" ");
  const normalizers: Array<{ pattern: string; value: string }> = [];
  const usFormat = supported.find(format => format.id === "us-M-d-yyyy");
  const compactFormat = supported.find(format => format.id === "compact-yyyyMMdd");
  if (usFormat) normalizers.push({ pattern: usFormat.pattern, value: us });
  if (compactFormat) normalizers.push({ pattern: compactFormat.pattern,
    value: "CONCAT(SUBSTR(" + lexical + ", 1, 4), \"-\", SUBSTR(" + lexical + ", 5, 2), \"-\", SUBSTR(" + lexical + ", 7, 2))" });
  for (const format of [...supported].reverse()) {
    if (format.id === "us-M-d-yyyy" || format.id === "compact-yyyyMMdd") continue;
    normalizers.push({ pattern: format.pattern, value: "SUBSTR(" + lexical + ", 1, 10)" });
  }
  if (!formats?.length && edge === "min") {
    normalizers.push({ pattern: "^[0-9]{4}$", value: "CONCAT(" + lexical + ', "-01-01")' });
    normalizers.push({ pattern: "^[0-9]{4}-(0[1-9]|1[0-2])$", value: "CONCAT(" + lexical + ', "-01")' });
  }
  if (!formats?.length && edge === "max") {
    normalizers.push({ pattern: "^[0-9]{4}$", value: "CONCAT(" + lexical + ', "-12-31")' });
  }
  for (const item of normalizers.reverse()) {
    expression = "IF(REGEX(" + lexical + ', "' + sparqlRegexLiteral(item.pattern) + '"), ' + item.value + ", " + expression + ")";
  }
  return expression;
}