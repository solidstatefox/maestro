/**
 * Public query API. UI code subscribes to the live source of truth through
 * useFctQuery(). All derived-query construction and transformation is exposed
 * through this module so UI components never edit query trees directly.
 */
export {
  useFctQuery,
  serializeFctQuery,
  attachViewToPropertyInQueryTree,
  fctQueryTreeApi,
} from "./fct-query";
export { createFctQueryIriApi } from "./fct-query-iri";
export type { FctQueryIriApi } from "./fct-query-iri";
export type {
  FctQueryNode,
  FctQueryTree,
  FctUiResultSummary,
  FctQueryState,
  FctNodeName,
  FctValue,
  FctValueInput,
} from "./fct-query";
export {
  createPropertyWidgetQuery,
  createPersonalFacetValuesQuery,
  createPersonalRoleValuesQuery,
  createGroupValuesQuery,
  createGroupMemberQuery,
  createDistinctCountQuery,
  createCooccurringPropertyWidgetQuery,
} from "./fct-query-derived";
export type { QueryResultValue } from "./fct-query-derived";

export {
  setQueryViewAttributes,
  createRecordDescriptionQuery,
} from "./fct-query-derived";
export type { DistinctCountKind } from "./fct-query-derived";

/** The sole supported cloning interface for FCT clients and XSLT hosts. */
export { cloneFctQueryTree, cloneFctQueryNode, snapshotFctQueryXml, parseFctAuthoringTree } from "./fct-query-clone";
export type { FctClonePlane } from "./fct-query-clone";
