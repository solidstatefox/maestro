import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read=(path:string)=>readFileSync(path,"utf8");

test("Browse Results keeps its canvas while the four Browse sort toggles and all provider wiring are absent",()=>{
 const browse=read("src/canvas/tab/browse/page.tsx");
 const center=read("src/canvas/center/pane.tsx");
 const workspace=read("src/canvas/utils/workspace-controller.tsx");
 const toolbar=read("src/components/ui/fct-sort-control.tsx");
 const builder=read("src/lib/sparql-builder.ts");
 const catalogue=read("src/lib/sparql-builder-catalogue-store.ts");
 const parser=read("src/lib/client-sparql-builder-catalogue.ts");
 const ttl=read("graph/builder/sparql/builders.ttl");
 const translator=read("src/lib/fct-sparql-translator.ts");
 assert.match(browse,/<BrowseResults/);
 assert.doesNotMatch(browse,/FctBrowseSortToolbar|createBrowseSortToggleDefinitions|setBrowseSort|labelSortExpression|profileSortToggles/);
 assert.doesNotMatch(center,/activeBrowseSort|browseSortAsc|browseSortDesc|rankSortExpression|labelSortExpression|ROOT_LABEL|IRI_RANK|data-maestro-browse-sort|setBrowseSort|Sort by selected root label properties|Sort by IRI rank/);
 assert.match(center,/aria-label="Results sorting, badges, and query inspector"/);
 assert.match(center,/aria-label="View source"/);
 assert.match(center,/aria-label={showResultBadges \? "Badges On" : "Badges Off"}/);
 assert.match(center,/aria-label={queryTreeOpen \? "Hide Query Tree" : "Show Query Tree"}/);
 assert.doesNotMatch(workspace,/setBrowseSort/);
 assert.match(toolbar,/export function FctSortControl/);
 assert.doesNotMatch(toolbar,/FctBrowseSortToolbar|FctSortToggleGroup|SortToggleDefinition|CableCar|LoaderCircle/);
 assert.doesNotMatch(builder,/createBrowseSortToggleDefinitions|SortToggleDefinition/);
 assert.match(builder,/buildOrderByClause/);
 assert.match(builder,/buildSortMetadata/);
 assert.doesNotMatch(catalogue,/SortToggleDefinition|SparqlBuilderSortToggle|SparqlBuilderSortProvider|sortProviders|sortToggles/);
 assert.doesNotMatch(parser,/SortButton|SortWidget|sortProviders|sortToggles/);
 assert.doesNotMatch(ttl,/SortProvider|SortButton|SortWidget|IriRankAscending|IriRankDescending/);
 assert.doesNotMatch(translator,/ROOT_LABEL|rootLabelSort|browse_sort_label/);
});
