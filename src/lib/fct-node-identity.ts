import { VERSION_0_8, VERSION_0_9, CURRENT_FCT_QUERY_VERSION } from "../constants";
export { VERSION_0_8, VERSION_0_9, CURRENT_FCT_QUERY_VERSION };

/** Persistent, document-local identities for Maestro's FCT query tree.
 * `ctr` and generated IDs are base-36 next-allocation offsets.
 * The internal FctQueryNode.id is the only authority for its XML @id.
 */
export type IdentifiedQueryNode = {
  id: string;
  /** Legacy UI lookup key, never serialized as XML @id. */
  uiKey?: string;
  name: string;
  attributes: Record<string, string>;
  children: IdentifiedQueryNode[];
  text?: string;
};
export type IdentifiedQueryTree<T extends IdentifiedQueryNode = IdentifiedQueryNode> = {
  name: "query";
  attributes: Record<string, string>;
  children: T[];
};

/** Jump past numeric-leading base-36 blocks using the highest positional digit.
 * A modulo test fails for values such as 46 (1a); no candidate-by-candidate loop. */
export function nextLetterLeadingFctCounter(n: number): number {
  if (!Number.isSafeInteger(n) || n < 10) throw new RangeError("Invalid FCT ID counter.");
  // Base-36 block boundaries are a, a0, a00, ... (decimal 10, 360,
  // 12960, ...). Integer multiplication avoids floating-log rounding at
  // powers of 36; at most 11 iterations cover Number.MAX_SAFE_INTEGER.
  let place = 1;
  while (place <= Math.floor(n / 36)) place *= 36;
  const minimum = 10 * place;
  const next = n < minimum ? minimum : n;
  if (!Number.isSafeInteger(next)) throw new RangeError("FCT ID counter exhausted the safe integer range.");
  return next;
}

/** Select the first all-letter offset at or above n, before encoding. */
export type FctCounterRange = (n: number) => number | null;
export const pureLetterRange: FctCounterRange = n => {
  if (!Number.isSafeInteger(n) || n < 10) return null;
  let place = 1;
  while (place <= Math.floor(n / 36)) place *= 36;
  for (; place >= 1; place /= 36) {
    const digit = Math.floor(n / place) % 36;
    if (digit < 10) {
      const next = n - n % place + (10 - digit) * place + 10 * ((place - 1) / 35);
      return Number.isSafeInteger(next) ? next : null;
    }
  }
  return n;
};
function selectRange(n: number, range: FctCounterRange): number {
  const next = range(n);
  if (next === null || !Number.isSafeInteger(next) || next < n) throw new RangeError("FCT ID counter exhausted or invalid range.");
  return next;
}
export function isValidFctUnionId(id: string | undefined): id is string {
  return isValidFctNodeId(id) && pureLetterRange(parseInt(id, 36)) === parseInt(id, 36);
}
/** A canonical base-36 FCT ID must begin with a letter (a-z). The initial
 * digit is checked arithmetically, not by looking at the final digit. */
export function isValidFctNodeId(id: string | undefined): id is string {
  if (!id || !/^[0-9a-z]+$/.test(id)) return false;
  const n = Number.parseInt(id, 36);
  return Number.isSafeInteger(n) && n >= 10 && n.toString(36) === id && nextLetterLeadingFctCounter(n) === n;
}

/** All FCT-generated identifiers share one allocator. Version 0.8 stores all
 * counters in base36; earlier and unrecognized versions decode ctr as decimal. */
export type FctCounterEncoding = "decimal" | "base36";
export function parseFctIdCounter(value: string | undefined, encoding: FctCounterEncoding, range: FctCounterRange = nextLetterLeadingFctCounter): number {
  if (!value || !(encoding === "decimal" ? /^\d+$/ : /^[0-9a-z]+$/).test(value)) return selectRange(10, range);
  const n = Number.parseInt(value, encoding === "decimal" ? 10 : 36);
  return Number.isSafeInteger(n) && n >= 10 ? selectRange(n, range) : selectRange(10, range);
}
export function serializeFctIdCounter(n: number, encoding: FctCounterEncoding, range: FctCounterRange = nextLetterLeadingFctCounter): string {
  return selectRange(n, range).toString(encoding === "decimal" ? 10 : 36);
}
export function allocateLetterLeadingFctId(
  counter: string | undefined, encoding: FctCounterEncoding,
  reserved: ReadonlySet<string> = new Set(),
  range: FctCounterRange = nextLetterLeadingFctCounter,
): { id: string; counter: string } {
  let next = parseFctIdCounter(counter, encoding, range);
  let id: string;
  do { id = next.toString(36); next = selectRange(next + 1, range); }
  while (reserved.has(id));
  return { id, counter: serializeFctIdCounter(next, encoding, range) };
}

/** Explicit query-document version dispatch. Absent/unknown versions retain the
 * historic decimal ctr interpretation. Never infer a version from the digits. */
export function isFctQueryVersionAtLeast(version: string | undefined, minimum: string): boolean {
  const parse = (value: string) => {
    const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)(?:\.(0|[1-9]\d*))?$/.exec(value);
    return match ? [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)] as const : undefined;
  };
  if (!version) return false;
  const actual = parse(version), required = parse(minimum);
  if (!actual || !required) return false;
  for (let i = 0; i < 3; i++) if (actual[i] !== required[i]) return actual[i] > required[i];
  return true;
}
/** All 0.8-era counter behavior remains active in every later format. */
export function fctNodeCounterEncoding(version: string | undefined): FctCounterEncoding {
  return isFctQueryVersionAtLeast(version, VERSION_0_8) ? "base36" : "decimal";
}
export function parseFctNodeCounter(value: string | undefined, version?: string): number {
  return parseFctIdCounter(value, fctNodeCounterEncoding(version));
}
export function serializeFctNodeCounter(n: number): string {
  return serializeFctIdCounter(n, "base36");
}
/** Inputs may come from differently versioned snapshots; decode each using its
 * own root version before emitting version-0.8 base36 output. */
export function mergeFctNodeCounters(
  a: string | undefined, b: string | undefined, versionA?: string, versionB?: string,
): string {
  return serializeFctNodeCounter(Math.max(parseFctNodeCounter(a, versionA), parseFctNodeCounter(b, versionB)));
}

/** XML @id and the monotonic ctr use base36. Old descriptive identifiers
 * become ephemeral UI lookup keys, not XML IDs.
 */
export function ensureFctQueryIds<T extends IdentifiedQueryNode>(tree: IdentifiedQueryTree<T>): IdentifiedQueryTree<T> {
  const compact = isValidFctNodeId;
  const reserved = new Set<string>();
  let highestId = 9;
  const reserve = (id: string | undefined) => {
    if (compact(id)) { reserved.add(id); highestId = Math.max(highestId, Number.parseInt(id, 36)); }
  };
  const collect = (node: T): void => {
    reserve(node.id || node.attributes.id);
    node.children.forEach(child => collect(child as T));
  };
  reserve(tree.attributes.id);
  tree.children.forEach(collect);
  const sourceVersion = tree.attributes.version;
  const version = sourceVersion && /^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:\\.(0|[1-9]\\d*))?$/.test(sourceVersion) ? sourceVersion : VERSION_0_8;
  const counterEncoding = fctNodeCounterEncoding(sourceVersion);
  const outputCounterEncoding = fctNodeCounterEncoding(version);
  let counter = nextLetterLeadingFctCounter(Math.max(parseFctNodeCounter(tree.attributes.ctr, sourceVersion), highestId + 1));
  const used = new Set<string>();
  // Reuse one reserved-ID set across allocations. Rebuilding the union on
  // each new node made normalizing a large query tree quadratic.
  const unavailable = new Set(reserved);
  const allocate = (): string => {
    const allocated = allocateLetterLeadingFctId(serializeFctNodeCounter(counter), "base36", unavailable);
    counter = parseFctNodeCounter(allocated.counter, VERSION_0_8);
    used.add(allocated.id);
    unavailable.add(allocated.id);
    return allocated.id;
  };
  const take = (requested?: string): string => {
    if (compact(requested) && !used.has(requested)) {
      used.add(requested);
      return requested;
    }
    return allocate();
  };
  const rootId = take(tree.attributes.id);
  const update = (node: T): T => {
    const original = node.id || node.attributes.id;
    const id = take(original);
    const attributes = { ...node.attributes };
    delete attributes.id;
    const uiKey = node.uiKey || (!compact(original) && original ? original : undefined);
    return { ...node, id, ...(uiKey ? { uiKey } : {}), attributes, children: node.children.map(child => update(child as T)) };
  };
  const children = tree.children.map(update);

  // A UID identifies a shared OR group (several nodes may carry the same UID),
  // while an RID identifies one relationship occurrence. Both are independent
  // of @id and share its letter-leading base-36 allocation policy.
  const groupMapping = new Map<string, string>();
  const allGroupIds = new Set<string>();
  const allRids = new Set<string>();
  let nextGroup = parseFctIdCounter(tree.attributes.uctr, "base36", pureLetterRange);
  let nextRelation = parseFctIdCounter(tree.attributes.rctr, "base36");
  const reserveExisting = (nodes: T[]): void => {
    for (const node of nodes) {
      if (isValidFctNodeId(node.attributes.uid)) {
        allGroupIds.add(node.attributes.uid);
        nextGroup = Math.max(nextGroup, Number.parseInt(node.attributes.uid, 36) + 1);
      }
      if ((node.name === "property" || node.name === "property-of") && isValidFctNodeId(node.attributes.rid)) {
        allRids.add(node.attributes.rid);
        nextRelation = Math.max(nextRelation, Number.parseInt(node.attributes.rid, 36) + 1);
      }
      reserveExisting(node.children as T[]);
    }
  };
  reserveExisting(children);
  nextGroup = selectRange(nextGroup, pureLetterRange);
  nextRelation = nextLetterLeadingFctCounter(nextRelation);
  const assignedRids = new Set<string>();
  const unavailableRids = new Set(allRids);
  const ensureRelations = (nodes: T[]): T[] => nodes.map((node) => {
    const attributes = { ...node.attributes };
    if (node.name === "property" || node.name === "property-of") {
      if (!isValidFctNodeId(attributes.rid) || assignedRids.has(attributes.rid)) {
        const next = allocateLetterLeadingFctId(serializeFctIdCounter(nextRelation, "base36"), "base36", unavailableRids);
        attributes.rid = next.id;
        unavailableRids.add(next.id);
        nextRelation = parseFctIdCounter(next.counter, "base36");
      }
      assignedRids.add(attributes.rid);
    }
    // Numeric-leading legacy group identities are migrated *as groups*, not
    // separately per member; preserve valid existing group IDs unchanged.
    if (attributes.uid && !isValidFctUnionId(attributes.uid)) {
      const legacy = attributes.uid;
      if (!groupMapping.has(legacy)) {
        const next = allocateLetterLeadingFctId(serializeFctIdCounter(nextGroup, "base36", pureLetterRange), "base36", allGroupIds, pureLetterRange);
        groupMapping.set(legacy, next.id);
        allGroupIds.add(next.id);
        nextGroup = parseFctIdCounter(next.counter, "base36", pureLetterRange);
      }
      attributes.uid = groupMapping.get(legacy)!;
    }
    return { ...node, attributes, children: ensureRelations(node.children as T[]) };
  });
  const relatedChildren = ensureRelations(children);
  return { ...tree, attributes: { ...tree.attributes, id: rootId, version,
    ctr: serializeFctIdCounter(counter, outputCounterEncoding), uctr: serializeFctIdCounter(nextGroup, "base36", pureLetterRange),
    rctr: serializeFctIdCounter(nextRelation, "base36") }, children: relatedChildren };
}

/** Allocate a compact ID when building a new FCT node. Returns a new tree
 * so callers can commit it through the existing subscriber pipeline. */
export function nextFctQueryId<T extends IdentifiedQueryNode>(tree: IdentifiedQueryTree<T>): { id: string; ctr: string } {
  const normalized = ensureFctQueryIds(tree);
  const ids = new Set<string>([normalized.attributes.id]);
  const visit = (node: T): void => { ids.add(node.id); node.children.forEach(child => visit(child as T)); };
  normalized.children.forEach(visit);
  const allocated = allocateLetterLeadingFctId(normalized.attributes.ctr, "base36", ids);
  return { id: allocated.id, ctr: allocated.counter };
}

export function mergeFctIdCounters(a: string | undefined, b: string | undefined, encoding: FctCounterEncoding, range: FctCounterRange = nextLetterLeadingFctCounter): string {
  return serializeFctIdCounter(Math.max(parseFctIdCounter(a, encoding, range), parseFctIdCounter(b, encoding, range)), encoding, range);
}
