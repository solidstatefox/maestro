const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const jsx = (type, props) => ({type, props});
const compilerCalls = [];
let intervalCallback,intervalDelay,cleared;
const fakeHooks = {useMemo: fn => fn(), useState: v => [v, () => {}], useEffect: () => {}};
function load(file, stubs = {}) {
  const out = ts.transpileModule(read(file), {fileName:file, compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020, jsx:ts.JsxEmit.ReactJSX, esModuleInterop:true},reportDiagnostics:true});
  assert.deepEqual(out.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error), []);
  const exports = {};
  vm.runInNewContext(out.outputText,{exports,module:{exports},setInterval:(fn,delay)=>{intervalCallback=fn;intervalDelay=delay;return 7;},clearInterval:id=>{cleared=id;},require(id){
    if(id==='react/jsx-runtime') return {jsx,jsxs:jsx,Fragment:'Fragment'};
    if(id==='react') return fakeHooks;
    if(id in stubs) return stubs[id];
    return new Proxy({}, {get:(_,name)=>name});
  }},{filename:file});
  return exports;
}
const {LeftPaneNavigation} = load('src/canvas/left/pane-navigation.tsx', {
  '@/lib/utils':{shortenCount:n=>n},
  '@/lib/fct-view-types':{FCT_VIEW_TYPES:{PROPERTIES:'properties',PROPERTIES_IN:'properties-in'}},
  '@/canvas/left/configure-pane':{configureInspectorTabs:(tree,xml,direction,first)=>{compilerCalls.push({tree,xml,direction,first});return [{id:direction,query:xml}];}},
});
const base = {defaultLeftTab:'personal',endpointReadyForQuery:true, personalWidgets:[],activeRoleFilters:[],classFacets:[],graphFacets:[],propertyFacets:[],roleFacets:[],autoConfigureFacetCount:0,queryTree:{attributes:{addr:'$ALL$@https://example.org/sparql'}},queryWithoutPagingXml:type=>`<query><view type="${type}"/></query>`};
function flatten(v) {
  if(!v || typeof v!=='object') return [];
  if(Array.isArray(v)) return v.flatMap(flatten);
  return [v,...flatten(v.props?.children),...flatten(v.props?.render)];
}
function nav(overrides={},restoring=false) {return flatten(LeftPaneNavigation({workspace:{...base,...overrides},restoring}));}
function fallback(nodes) {return nodes.filter(n=>n.type?.name==='EmptyConfigureQueryButton');}
function names(nodes) {return Array.from(fallback(nodes),n=>n.props.direction);}
test('zero settled facet results replace only the missing Configure slots',()=>{
  assert.deepEqual(names(nav()),['property','role']);
  assert.deepEqual(names(nav({propertyFacets:[{uri:'p'}],showConfigureProperties:true})),['role']);
  assert.deepEqual(names(nav({roleFacets:[{uri:'r'}],showConfigureRoles:true})),['property']);
  assert.deepEqual(names(nav({propertyFacets:[{}],roleFacets:[{}],showConfigureProperties:true,showConfigureRoles:true})),[]);
  assert.deepEqual(names(nav({showConfigureProperties:true,showPropertiesSpinner:true})),['role']);
  assert.deepEqual(names(nav({propertyFacetError:'upstream error'})),['property','role']);
});
test('no fallback during per-direction loading, transition, restore, or outside Filters',()=>{
  assert.deepEqual(names(nav({isLoadingProperties:true})),['role']);
  assert.deepEqual(names(nav({showRolesSpinner:true})),['property']);
  assert.deepEqual(names(nav({isLoadingProperties:true,isLoadingRoles:true})),[]);
  assert.deepEqual(names(nav({},true)),[]);
  assert.deepEqual(names(nav({endpointReadyForQuery:false})),[]);
  assert.deepEqual(names(nav({defaultLeftTab:'facets'})),[]);
  assert.deepEqual(names(nav({defaultLeftTab:'community'})),[]);
});
test('fallback delegates the exact facet XML, execution address and original tabs to existing inspector',()=>{
  compilerCalls.length=0;
  for (const [i,node] of fallback(nav()).entries()) {
    const groupControl=node.type(node.props);
    assert.equal(groupControl.type,"InputGroup");
    const inspector=flatten(groupControl).find(n=>n.type==="QueryInspectorButton");
    const group=i===0?'Properties':'Roles';
    const type=i===0?'properties':'properties-in';
    assert.equal(inspector.type,'QueryInspectorButton');
    assert.equal(inspector.props.buttonText,`${group} Query`);
    assert.equal(inspector.props.primaryTabLabel,"XML");
    assert.equal(inspector.props.query,base.queryWithoutPagingXml(type));
    assert.equal(inspector.props.addr,base.queryTree.attributes.addr);
    assert.equal(inspector.props.toolbarButton,true);
    assert.equal(inspector.props.inputGroupTrigger,true);
    assert.equal(compilerCalls[i].xml,inspector.props.query);
    assert.equal(compilerCalls[i].direction,node.props.direction);
    assert.equal(compilerCalls[i].first,undefined);
    assert.equal(inspector.props.extraQueries[0].query,inspector.props.query);
  }
});
test('labeled inspector uses native outline button and existing Code2 icon; ordinary tray is unchanged',()=>{
  const source=read('src/canvas/utils/query-inspector.tsx');
  // Verify actual trigger selection, not the ordering of ternary branches.
  const {QueryInspectorButton}=load('src/canvas/utils/query-inspector.tsx',{
    '@/components/ui/facet-button-factory':{facetButtonFactory:icon=>icon,completeFacetButton:(icon,props)=>jsx('ordinary-facet-button',{...props,children:icon})},
    '@/lib/fct-query-clone':{fctQueryExecutionAddress:()=>base.queryTree.attributes.addr,withFctQueryExecutionAddress:xml=>xml},
  });
  const props={query:'<query/>',filename:'test.xml'};
  const trigger=options=>flatten(QueryInspectorButton({...props,...options})).find(n=>n.type==='TooltipTrigger').props.render;
  const labeled=trigger({buttonText:'Roles Query',inputGroupTrigger:true,buttonGroupTrigger:true});
  assert.equal(labeled.type,'Button');assert.equal(labeled.props.variant,'outline');assert.equal(labeled.props['aria-label'],'Roles Query');
  assert.match(labeled.props.className,/rounded-none border-0/);assert.ok(flatten(labeled).some(n=>n.type==='Code2'));
  const joined=trigger({buttonGroupTrigger:true,controlledOpen:true});assert.equal(joined.type,'Toggle');assert.equal(joined.props.pressed,true);
  const ordinary=trigger({});assert.equal(ordinary.type,'ordinary-facet-button');assert.match(ordinary.props.className,/group-hover\/header:opacity-100/);
  assert.match(source,/<Button type="button" variant="outline" size="sm"[^]*?aria-label=\{buttonText\} onClick=\{\(\) => \{ setActiveTab\("widget"\); setOpen\(true\); \}\}>\s*<Code2[^>]*\/> \{buttonText\}/);
  assert.match(source,/completeFacetButton\(facetButtonFactory\(<Code2/);
  assert.match(source,/<CodeBlock[^>]*code=\{displayedCode\}/);
  assert.match(read('src/canvas/left/configure-pane.tsx'),/export function configureInspectorTabs\(/);
});

test('error popover is the leftmost button of the Code Block input group',()=>{
  const error='fct: Virtuoso HTTP 504 Gateway Time-out\nExact response and SPARQL';
  const [node]=fallback(nav({propertyFacetError:error}));
  const group=node.type(node.props), children=flatten(group);
  const hazard=children.find(n=>n.type==='ErrorDetails'), inspector=children.find(n=>n.type==='QueryInspectorButton');
  assert.ok(hazard && inspector && children.indexOf(hazard)<children.indexOf(inspector));
  assert.equal(hazard.props.error,error);assert.equal(hazard.props.iconOnly,true);
});

test('Configure loading uses five Lucide tally frames at one-second intervals and clears its timer',()=>{
 const node=nav({showConfigureProperties:true,showPropertiesSpinner:true}).find(n=>n.type?.name==='ConfigureTally');assert.ok(node);
 const oldState=fakeHooks.useState,oldEffect=fakeHooks.useEffect;let frame=0,cleanup;
 try{fakeHooks.useState=()=>[frame,fn=>{frame=fn(frame);}];fakeHooks.useEffect=fn=>{cleanup??=fn();};
 const icons=[];for(let i=0;i<7;i++){icons.push(node.type(node.props).type);intervalCallback();}
 assert.deepEqual(icons,['Tally1','Tally2','Tally3','Tally4','Tally5','Tally1','Tally2']);assert.equal(intervalDelay,1000);cleanup();assert.equal(cleared,7);
 }finally{fakeHooks.useState=oldState;fakeHooks.useEffect=oldEffect;}
});
