"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");

test("browser graph assets use manifest digests and immutable archive URLs",()=>{
 const source=readFileSync("src/lib/client-graph-seed.ts","utf8");
 assert.match(source,/fetch\("\/graph\/manifest\.json",\{cache:"no-cache"/);
 assert.match(source,/\?v=\$\{archive\.digest\.slice\(7\)\}/);
 assert.match(source,/fetch\(url,\{cache:"default"/);
 assert.match(source,/actual!==archive\.digest/);
});

test("Briefcase errors retain operation, path, upstream status, and response detail",()=>{
 const client=readFileSync("src/lib/ods-briefcase-client.ts","utf8");
 const proxy=readFileSync("src/app/proxy/api/service/route.ts","utf8");
 assert.match(client,/readonly upstreamStatus\?:number/);
 assert.match(client,/operation=\$\{operation\}/);
 assert.match(client,/path=\$\{path\}/);
 assert.match(client,/Briefcase response: \$\{summary\}/);
 assert.match(proxy,/upstreamStatus:upstream\.status/);
 assert.match(client,/createError\.upstreamStatus!==409/);
 assert.match(client,/error\.status!==404 && error\.upstreamStatus!==404/);
 assert.match(client,/briefcase\.collection\.info",\{path:folder\},signal\);\s*\}\s*catch\{throw createError/);
});

test("View software enrichment effect depends on stable scalar metadata, not endpoint array identity",()=>{
 const source=readFileSync("src/canvas/utils/workspace-controller.tsx","utf8");
 const start=source.indexOf("const viewSoftwareDataKey");
 const effectStart=source.indexOf("  useEffect(() => {",start+10);
 const effectEnd=source.indexOf("  useEffect(() => {",effectStart+10);
 assert.ok(start>=0&&effectStart>start&&effectEnd>effectStart);
 const effect=source.slice(effectStart,effectEnd);
 assert.match(effect,/\[viewSoftwareDataKey, setViewServerSoftware\]/);
 assert.doesNotMatch(effect,/\bfctEndpoints\b/);
});
