const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('Categories Sunburst automatically fits its frame to each completed render',()=>{
  const source=fs.readFileSync('src/canvas/left/facet-presentation.tsx','utf8');
  assert.match(source,/const fitted:FrameDimensions=\{\.\.\.paint/);
  assert.match(source,/applyFrame\(svg,fitted,true\)/);
  assert.match(source,/discard stale whitespace from the[\s\S]*?previous dataset\/provider/);
  assert.doesNotMatch(source,/applyFrame\(svg,includePaint\(frameBoundsRef\.current,paint\),true\)/);
  // Font completion and provider DOM replacement trigger a fresh measurement.
  assert.match(source,/fonts\?\.addEventListener\("loadingdone",onFontLoaded\)/);
  assert.match(source,/mutationObserver\.observe\(root,\{childList:true,subtree:true\}\)/);
  // Fitting changes the frame but preserves the separately stored zoom.
  assert.match(source,/frameBoundsRef\.current\?\.scale===undefined\?\{\}:\{scale:frameBoundsRef\.current\.scale\}/);
});
