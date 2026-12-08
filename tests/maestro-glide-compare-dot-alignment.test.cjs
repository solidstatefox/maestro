const test=require("node:test");const assert=require("node:assert/strict");const fs=require("node:fs");
test("Compare Table presence dots are centered in Glide Grid cells",()=>{
 const source=fs.readFileSync("src/components/maestro-analysis-data-table.tsx","utf8");
 assert.match(source,/const displayData=present\?"●"/);
 assert.match(source,/contentAlign:source\?\.align\?\?\(present\?"center":cellStyle\?\.textAlign/);
});
