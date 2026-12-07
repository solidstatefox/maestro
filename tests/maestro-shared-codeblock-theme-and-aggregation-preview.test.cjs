'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=relative=>fs.readFileSync(path.join(root,relative),'utf8');

test('all CodeBlocks derive editor and viewer appearance from the Sheet theme setting',()=>{
 const source=read('src/components/ui/code-block.tsx');
 assert.match(source,/from "next-themes"/);
 assert.match(source,/const \{ resolvedTheme \} = useTheme\(\)/);
 assert.match(source,/HighlightStyle\.define/);
 assert.match(source,/tags\.number/);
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
