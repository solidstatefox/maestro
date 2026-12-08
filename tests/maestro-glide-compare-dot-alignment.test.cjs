const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");
test("Compare Table presence dots are centered in Glide Grid cells",()=>{
 const source=fs.readFileSync("src/components/maestro-analysis-data-table.tsx","utf8");
 assert.match(source,/const displayData=present\?"●"/);
 assert.match(source,/contentAlign:source\?\.align\?\?\(present\?"center":cellStyle\?\.textAlign/);
});

test("Analyze Table compact-columns control toggles between compact and expanded widths",()=>{
 const page=fs.readFileSync("src/canvas/tab/analyze/page.tsx","utf8");
 const table=fs.readFileSync("src/components/maestro-analysis-data-table.tsx","utf8");
 assert.match(page,/const \[compactColumns,setCompactColumns\] = useState\(true\)/);
 assert.match(page,/onClick=\{\(\)=>setCompactColumns\(value=>!value\)\}/);
 assert.match(page,/compactColumns=\{compactColumns\}/);
 assert.match(table,/width:compactColumns\?Math\.min\(/);
 assert.match(table,/widths\[column\.id\]\?\?column\.width\?\?190/);
});
