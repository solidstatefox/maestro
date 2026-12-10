const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=p=>fs.readFileSync(p,'utf8');
const constants={exports:{}};
new Function('module','exports',ts.transpileModule(read('src/constants.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(constants,constants.exports);
const {ICON_STROKE_WIDTH}=constants.exports;
// Exercise the production resolver and rendered props with a controlled Lucide
// catalog. The separate dependency test verifies the real installed catalog.
function loadIcon(catalog){
 const mod={exports:{}};
 const DynamicIcon=()=>null;
 const code=ts.transpileModule(read('src/components/ui/provider-icon.tsx'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function('require','module','exports',code)(name=>{
  if(name==='lucide-react/dynamic')return {DynamicIcon,iconNames:catalog};
  if(name==='@/constants')return constants.exports;
  if(name==='react/jsx-runtime')return {jsx:(type,props)=>({type,props})};
  throw Error('Unexpected import '+name);
 },mod,mod.exports);
 return { ...mod.exports,DynamicIcon };
}
test('valid provider icon names take precedence; absent or invalid names use a validated secondary declaration or fallback',()=>{
 const {resolveProviderIconName,isProviderIconName,ProviderIcon,DynamicIcon}=loadIcon(['network','map-pin','graph-path','diagram-sankey','chart-radar','history','bookmark','new-icon']);
 assert.equal(resolveProviderIconName('map-pin','network','network'),'map-pin');
 assert.equal(resolveProviderIconName(' new-icon ','map-pin','network'),'new-icon');
 assert.equal(resolveProviderIconName('invalid','graph-path','network'),'graph-path');
 assert.equal(resolveProviderIconName(undefined,undefined,'network'),'network');
 assert.equal(isProviderIconName('__proto__'),false);assert.equal(isProviderIconName('constructor'),false);assert.equal(isProviderIconName(null),false);
 const rendered=ProviderIcon({name:'graph-path',fallbackName:'network',className:'size-7',strokeWidth:7,'aria-hidden':true});
 assert.equal(rendered.type,DynamicIcon);assert.deepEqual(rendered.props,{name:'graph-path',className:'size-7',strokeWidth:ICON_STROKE_WIDTH,'aria-hidden':true});assert.equal(ICON_STROKE_WIDTH,1);
});
test('both ribbons and existing RDF icon consumers use the same component; no provider-specific icon switch remains',()=>{
 const view=read('src/canvas/tab/view/ribbon.tsx'),analyze=read('src/canvas/tab/analyze/ribbon.tsx');
 assert.match(view,/<ProviderIcon name=\{view.icon\} secondaryName=\{xsltIcon\}/);
 assert.match(view,/<ProviderIcon name=\{provider.icon\} secondaryName=\{xsltIcon\}/);
 assert.match(analyze,/<ProviderIcon name="graph-path"[^>]+\/>Node Analytics/);
 assert.equal((analyze.match(/<ProviderIcon name=\{definition.icon\}/g)||[]).length,2);
 assert.doesNotMatch(view,/const Icon\s*=\s*icon\s*===/);assert.doesNotMatch(analyze,/const Icon\s*=\s*definition.icon\s*===/);
 for(const path of ['src/canvas/top/appbar-pane.tsx','src/canvas/tab/view/personal-perspectives.tsx','src/canvas/left/facet-presentation.tsx','src/lib/facet-decoration-contract.tsx'])assert.match(read(path),/<ProviderIcon\b/,path);
 assert.match(read('graph/map/provider.ttl'),/mui:icon "map-pin"/);
});
test('installed Lucide catalog provides all bundled Perspective and Analyze provider icon declarations, including graph-path',async()=>{
 const {iconNames}=await import('lucide-react/dynamic');
 const available=new Set(iconNames);
 for(const icon of ['graph-path','map-pin','diagram-sankey','chart-radar','mirror-round','network','history','bookmark','chart-column','chart-pie','table-2','table-properties','kanban','layout-grid','database','server','globe','mail','shapes','sliders-horizontal','tags','chart-scatter','workflow','radar','columns-3','calendar-days','book-open','clapperboard','building-2','user-round','paw-print','briefcase-business','shield-check','eye','shield'])assert.ok(available.has(icon),`Installed Lucide is missing ${icon}`);
});
