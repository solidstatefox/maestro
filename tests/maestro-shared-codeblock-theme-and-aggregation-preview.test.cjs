'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=relative=>fs.readFileSync(path.join(root,relative),'utf8');

test('all CodeBlocks derive editor and viewer appearance from the Sheet theme setting',()=>{
 const source=read('src/components/ui/code-block.tsx');
 assert.doesNotMatch(source,/next-themes|useTheme\(\)/);
 assert.match(source,/useMaestroColorMode/);
 assert.match(source,/resolvedColorMode === "light"/);
 assert.match(source,/useMaestroVisualTheme/);
 assert.match(source,/nexusTheme \? "var\(--card\)"/);
 assert.match(source,/HighlightStyle\.define/);
 assert.match(source,/tags\.number/);
 assert.match(source,/xml as xmlMode/);
 assert.match(source,/mode === "xml".*StreamLanguage\.define\(xmlMode\)/);
 assert.match(source,/highlightActiveLine\(\)/);
 assert.match(source,/highlightActiveLineGutter\(\)/);
 assert.match(source,/tag: tags\.tagName/);
 assert.match(source,/tag: tags\.attributeName/);
 assert.match(source,/lightTheme \? "#ffffff" : "#0d1117"/);
 assert.doesNotMatch(source,/defaultHighlightStyle/);
});

test('literal-only Tensor focus previews from the selected entry retained root trace',()=>{
 const worker=read('src/lib/tensor/resemblance.worker.ts');
 assert.match(worker,/isLiteralOnlyFocus\(evidence,population\.focusId\)&&selected\.trace\s*\?\[selected\.trace\]/);
 assert.match(worker,/rootContextsForFocus\(result\.ranked\.map\(item=>item\.trace\),population\.focusId,plan\.authoring\.rootId,selected\.term\)/);
});

test('Axis Aggregate and Derived Facets editors constrain content and scrolling',()=>{
 const axis=read('src/components/ui/tensor-axis-editor.tsx');
 const derived=read('src/canvas/left/derived-facet-button.tsx');
 assert.match(axis,/grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-\[minmax\(0,1\.2fr\)_minmax\(16rem,0\.8fr\)\]/);
 assert.match(axis,/overflow-y-auto overflow-x-hidden space-y-4 px-2/);
 assert.match(derived,/<TabsContent value="functions" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden/);
 assert.match(derived,/className="h-full min-h-0 w-full min-w-0 max-w-full flex-1"/);
 assert.match(derived,/<TabsContent value="expression" className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">/);
});

test('NEXUS visual theme is persisted independently from Light/Dark mode',()=>{
 const provider=read('src/components/theme-provider.tsx');
 const toggle=read('src/components/theme-toggle.tsx');
 const layout=read('src/app/layout.tsx');
 const css=read('src/app/globals.css');
 assert.match(provider,/maestro:visual-theme:v1/);
 assert.match(provider,/default:"Default",nexus:"NEXUS"/); assert.match(toggle,/MAESTRO_VISUAL_THEMES\.map\(theme=>/); assert.match(toggle,/MAESTRO_VISUAL_THEME_LABELS\[theme\]/);

 assert.match(toggle,/<option value="light">Light<\/option>/);
 assert.match(toggle,/<option value="dark">Dark<\/option>/);
 assert.match(layout,/maestro-theme-bootstrap/);
 for (const color of ['#080F20','#101B32','#172641','#233653','#263954','#E5ECF7','#D8E3F3','#9BAEC9','#5B9BFF','#071326']) assert.ok(css.includes(color),`Missing NEXUS dark palette color ${color}`);
 assert.ok(css.includes('html.dark[data-maestro-theme="nexus"]'));
});
test('Record category filter is constrained by the Record URI rdf:type values and SPARQL filter',()=>{
 const pane=read('src/canvas/right/pane.tsx');
 const loader=read('src/canvas/controllers/record-description-loader.ts');
 const route=read('src/app/proxy/api/sparql/route.ts');
 assert.ok(pane.includes('title="Filter Record description by rdf:type"'));
 assert.ok(pane.includes('recordTypeOptions'));
 assert.ok(loader.includes('typeFilter'));
 assert.ok(route.includes('?recordType <http://www.w3.org/2000/01/rdf-schema#subClassOf>* <${typeFilter}>'));
 assert.ok(route.includes('const outgoingSchemaFilter = schemaPropertyFilter("domain")'));
 assert.ok(route.includes('const incomingSchemaFilter = schemaPropertyFilter("range")'));
 assert.ok(route.includes('?predicate <http://www.w3.org/2000/01/rdf-schema#subPropertyOf>* ?schemaPredicate'));
 assert.ok(route.includes('<${typeFilter}> <http://www.w3.org/2000/01/rdf-schema#subClassOf>* ?schemaClass'));
 assert.ok(route.includes('<http://www.w3.org/2000/01/rdf-schema#${facet}> ?schemaClass'));
});
test('Virtual Record label describes shared features across the active FCT population',()=>{
 const pane=read('src/canvas/right/pane.tsx');
 assert.ok(pane.includes('Virtual Record · features shared by every matching member of the active FCT population.'));
});
test('Configure query inspector uses Lucide Code instead of Code2',()=>{
 const configure=read('src/canvas/left/configure-pane.tsx');
 assert.match(configure,/import \{[^}]*\bCode\b[^}]*\} from "lucide-react"/);
 assert.doesNotMatch(configure,/\bCode2\b/);
});
