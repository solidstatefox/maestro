const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
// Render the actual TSX functions into a lightweight JSX tree and exercise their
// event handlers with the real provider furniture channel. No browser/DOM claim.
const jsx=(type,props,key)=>({type,props:props??{},key});
// Persist state/refs only for the explicitly mounted chart function. Other
// functions retain the original one-render harness. Effects are not simulated.
let mountedHooks=null;
function mountRender(fn,props,slots){const previous=mountedHooks;mountedHooks={slots,index:0};try{return fn(props);}finally{mountedHooks=previous;}}
const hooks={memo:f=>f,useState:v=>{const init=()=>typeof v==='function'?v():v;if(!mountedHooks)return [init(),()=>{}];const {slots}=mountedHooks,i=mountedHooks.index++;if(!(i in slots))slots[i]=init();return [slots[i],next=>{slots[i]=typeof next==='function'?next(slots[i]):next;}];},useRef:v=>{if(!mountedHooks)return {current:v};const {slots}=mountedHooks,i=mountedHooks.index++;return slots[i]??(slots[i]={current:v});},useEffect:()=>{},useMemo:f=>f(),useSyncExternalStore:(_s,get)=>get(),useLayoutEffect:()=>{},useCallback:f=>f,Fragment:'Fragment'};
const tooltip={Tooltip:'Tooltip',TooltipTrigger:'TooltipTrigger',TooltipContent:'TooltipContent'};
function load(path,imports={},stubUI=false){
 const mod={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 new Function('require','module','exports',code)(name=>{
   if(name==='react/jsx-runtime')return {jsx,jsxs:jsx,Fragment:'Fragment'};
   if(name==='react')return hooks;
   if(name in imports)return imports[name];
   if(stubUI)return new Proxy({}, {get:(_t,key)=>String(key)});
   throw Error(`Unexpected import ${name}`);
 },mod,mod.exports);
 return mod.exports;
}
const furniture=load('src/lib/provider-workspace-furniture.ts',{'./rdf-iri':load('src/lib/rdf-iri.ts')});
const presentation=load('src/lib/tensor/resemblance-presentation.ts',{'../provider-workspace-furniture':furniture,'../sankey-query-tree':load('src/lib/sankey-query-tree.ts')});
const browse=load('src/canvas/tab/browse/results-view.tsx',{'@/components/ui/tooltip':tooltip,'@/lib/uri-labels':{toLabel:v=>v}},true);
const pane=load('src/canvas/tab/view/provider-workspace-panes.tsx',{'@/canvas/tab/browse/results-view':browse,'@/canvas/utils/pagination':{formatPagePosition:()=>''}},true);
const radar=load('src/components/ui/radar-presentation.tsx',{'@/components/ui/tooltip':tooltip,'@/lib/tensor/resemblance-presentation':presentation,'@/lib/provider-radar-series':{coincidentRadarSeries:()=>[]},'@/lib/tensor/spider-hit-index':load('src/lib/tensor/spider-hit-index.ts'),'@/lib/maestro-client-logging':{browserLog:{debug(){}}}},true);
function all(node,predicate){if(!node)return [];if(Array.isArray(node))return node.flatMap(n=>all(n,predicate));if(typeof node!=='object'||!node.props)return [];return [...(predicate(node)?[node]:[]),...all(node.props.children,predicate)];}
const one=(node,predicate)=>{const matches=all(node,predicate);assert.equal(matches.length,1);return matches[0]};
function fixture(){
 const channel=new furniture.ProviderFurnitureChannel(2),owner=new AbortController();channel.attach(owner.signal);
 const rows=[{uri:'urn:a',title:'A',score:.5},{uri:'urn:b',title:'B',score:.5},{uri:'urn:c',title:'C',score:.3}];channel.publish(owner.signal,{complete:true,rows});
 const props=()=>one(pane.ProviderResultsPane({workspace:{queryTreeHeightPercent:50,resultsPageSizeOptions:[2]},channel}),n=>n.type===browse.BrowseResults).props;
 const cards=()=>all(browse.BrowseResults(props()),n=>n.props['data-result-selected']!==undefined);
 const geometry={anchors:[{label:'rank',branchId:'b',angle:0}],series:[{key:'prototype',label:'Prototype',prototype:true,color:'#111111',vertices:[{angle:0,radius:1,label:'rank',branchId:'b',winner:true}]},...rows.slice(0,2).map(r=>({key:r.uri,label:r.title,color:'#123456',vertices:[{angle:0,radius:.5,label:'rank',branchId:'b',winner:true,values:[{label:'38',closeness:.5,state:'scored',winner:true},{label:'42',closeness:.2,state:'scored',winner:false}]}]}))]};
 const chart=()=>radar.RadarPresentation({chart:{chart:[],members:[],description:''},geometry,selectedKey:channel.getSnapshot().selectedUri,highlightedKey:channel.getSnapshot().highlightedUri,onHighlight:k=>channel.highlight(k==='prototype'?'':k),onSelect:k=>channel.select(k)});
 const plotSlots=[];const plot=()=>{const view=one(chart(),n=>typeof n.type==='function'&&n.type.name==='InterpolatedRadar');return mountRender(view.type,view.props,plotSlots)};
 const series=()=>all(plot(),n=>n.props['data-radar-series']!==undefined);
 return {channel,owner,props,cards,chart,plot,series,geometry};
}
const click=(card,nested=false,inside=true)=>card.props.onClick({target:{closest:()=>nested?{}:null},currentTarget:{contains:()=>inside},shiftKey:false});
test('provider card surface and accessible title use one channel selection; repeated click clears',()=>{
 const {channel,cards}=fixture();const a=cards()[0];click(a);assert.equal(channel.getSnapshot().selectedUri,'urn:a');
 assert.equal(cards()[0].props['data-result-selected'],'true');assert.match(cards()[0].props.className,/ring-2 ring-ring/);
 const title=one(cards()[0],n=>n.type==='button'&&n.props['aria-pressed']!==undefined);assert.equal(title.props['aria-pressed'],true);
 title.props.onClick({shiftKey:false});click(a,true);assert.equal(channel.getSnapshot().selectedUri,''); // bubbling must not toggle a second time
 click(cards()[1],false,false);assert.equal(channel.getSnapshot().selectedUri,''); // tooltip portal
 click(cards()[1]);assert.equal(channel.getSnapshot().selectedUri,'urn:b');click(cards()[1]);assert.equal(channel.getSnapshot().selectedUri,'');
});
test('selection wins over hover, is drawn last, and the selected coincident dot keeps its shadcn tooltip',()=>{
 const {channel,cards,series,geometry,plot}=fixture();const before=JSON.stringify(geometry);cards()[1].props.onMouseEnter();assert.equal(series().at(-1).props['data-radar-series'],'urn:b');
 click(cards()[0]);cards()[0].props.onMouseLeave();cards()[1].props.onMouseEnter();
 assert.equal(channel.getSnapshot().selectedUri,'urn:a');assert.equal(channel.getSnapshot().highlightedUri,'urn:b');
 const groups=series(),selected=groups.at(-1);assert.equal(selected.props['data-radar-series'],'urn:a');assert.equal(selected.props['data-foregrounded'],'true');assert.equal(selected.props.opacity,1);assert.equal(groups.find(g=>g.props['data-radar-series']==='urn:b').props.opacity,.25);
 const trigger=one(selected,n=>n.type==='circle'&&n.props.className?.includes('maestro-spider-vertex'));assert.equal(trigger.type,'circle');assert.equal(trigger.props.r,4);assert.match(fs.readFileSync("src/app/globals.css","utf8"),/data-foregrounded="true"\] \.maestro-spider-vertex \{ r: 5\.5px/);assert.equal(trigger.props.tabIndex,0);assert.equal(trigger.props.pointerEvents,'all');assert.match(trigger.props['aria-label'],/A · rank: 50%/);assert.equal(trigger.props.title,undefined);
 assert.equal(all(plot(),n=>n.type==='Tooltip'&&n.props.open===true).length,0);trigger.props.onMouseEnter();const shared=one(plot(),n=>n.type==='Tooltip'&&n.props.open===true);const content=one(shared,n=>n.type==='TooltipContent');const evidence=content.props.children;const text=JSON.stringify(evidence.type(evidence.props));assert.match(text,/38/);assert.match(text,/42/);assert.match(text,/50.00/);assert.match(text,/20.00/);
 trigger.props.onMouseLeave();assert.equal(all(plot(),n=>n.type==='Tooltip'&&n.props.open===true).length,0);trigger.props.onFocus();assert.equal(all(plot(),n=>n.type==='Tooltip'&&n.props.open===true).length,1);trigger.props.onBlur();assert.equal(all(plot(),n=>n.type==='Tooltip'&&n.props.open===true).length,0);assert.equal(series().at(-1).props['data-radar-series'],'urn:a');assert.equal(channel.getSnapshot().selectedUri,'urn:a');assert.equal(JSON.stringify(geometry),before);
});
test('legend mirrors and clears selection; pagination and inactive owner retain existing guards',()=>{
 const {channel,owner,chart,cards}=fixture();click(cards()[0]);const legend=one(chart(),n=>n.type==='TooltipTrigger'&&n.props.render?.type==='button'&&n.props.render.props['aria-pressed']===true&&JSON.stringify(n.props.render.props.children).includes('"A"'));legend.props.render.props.onClick();assert.equal(channel.getSnapshot().selectedUri,'');
 click(cards()[0]);channel.setPage(1);assert.equal(channel.getSnapshot().selectedUri,'');assert.equal(channel.getSnapshot().highlightedUri,'');assert.equal(channel.getSnapshot().rows[0].uri,'urn:c');owner.abort();click(cards()[0]);assert.equal(channel.getSnapshot().selectedUri,'');
});
test('ordinary Browse does not gain whole-card selection or pressed semantics',()=>{
 const {props}=fixture();const cards=all(browse.BrowseResults({...props(),selectableCard:false}),n=>n.props['data-result-selected']!==undefined);assert.equal(cards[0].props.onClick,undefined);assert.equal(one(cards[0],n=>n.type==='button').props['aria-pressed'],undefined);
});
test('multi-axis polygon foreground and vertex actions do not alter interpolated geometry',()=>{
 const {geometry}=fixture();const axes=[0,120,240];const expanded={anchors:axes.map((angle,i)=>({angle,branchId:`b${i}`,label:`axis ${i}`})),series:geometry.series.map(s=>({...s,vertices:axes.map((angle,i)=>({...s.vertices[0],angle,branchId:`b${i}`,displayRadius:i===1?.8:undefined}))}))};
 const before=JSON.stringify(expanded);const events=[];
 const chart=radar.RadarPresentation({chart:{chart:[],members:[],description:''},geometry:expanded,selectedKey:'urn:b',highlightedKey:'urn:a',onSelect:k=>events.push(k),onVertex:(k,v)=>events.push([k,v.branchId])});
 const view=one(chart,n=>typeof n.type==='function'&&n.type.name==='InterpolatedRadar');const plot=view.type(view.props);const groups=all(plot,n=>n.props['data-radar-series']!==undefined);const selected=groups.at(-1);assert.equal(selected.props['data-radar-series'],'urn:b');
 assert.equal(one(selected,n=>n.type==='polygon').props.strokeWidth,2.5);const vertices=all(selected,n=>n.type==='circle'&&n.props.className?.includes('maestro-spider-vertex'));assert.equal(vertices.length,3);
 const vertex=vertices[1];assert.equal(vertex.props.cy,180-112*.8*Math.cos(120*Math.PI/180));vertex.props.onKeyDown({key:'Enter',preventDefault(){}});assert.deepEqual(events,[['urn:b','b1']]);assert.equal(JSON.stringify(expanded),before);
});
