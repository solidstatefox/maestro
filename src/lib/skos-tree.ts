/** @deprecated Compatibility exports; the Tree perspective now supports
 * hierarchy relations from multiple Linked Open Data vocabularies. */
export {
  SKOS,
  TREE_HIERARCHY_RELATIONS,
  buildHierarchy as buildSkosHierarchy,
  rollupNumericValues as rollupSkosNumericValues,
  validateAggregateExpression as validateSkosAggregateExpression,
  buildTreePerspectiveQueries as buildSkosPerspectiveQueries,
  readTreePerspectiveData as readSkosPerspectiveData,
  readWebDavChildren,
} from "./tree-perspective";
export type {
  TreeNode as SkosConcept,
  TreeHierarchy as SkosHierarchy,
  TreeNumericValue as SkosNumericValue,
  TreeNumericCell as SkosNumericCell,
  TreeNumericRollups as SkosNumericRollups,
  TreeAggregateCard as SkosAggregateCard,
  TreePerspectiveData as SkosPerspectiveData,
  WebDavResource,
} from "./tree-perspective";
