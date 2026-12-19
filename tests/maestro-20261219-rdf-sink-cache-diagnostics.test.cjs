"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");

test("browser graph assets use stable archive URLs and HTTP ETag revalidation",()=>{
 const source=readFileSync("src/lib/client-graph-seed.ts","utf8");
 const route=readFileSync("src/app/graph/[...path]/route.ts","utf8");
 assert.match(source,/fetch\("\/graph\/manifest\.json",\{cache:"no-cache"/);
 assert.match(source,/const url=\x60\/graph\/\$\{sink\.archive\.split\("\/"\)\.map\(encodeURIComponent\)\.join\("\/"\)\}\x60/);
 assert.doesNotMatch(source,/\?v=/);
 assert.match(source,/fetch\(url,\{cache:"no-cache"/);
 assert.match(source,/actual!==archive\.digest/);
 assert.match(route,/const cacheControl = "public, no-cache, must-revalidate"/);
 assert.match(route,/request\.headers\.get\("if-none-match"\)/);
 assert.match(route,/status: 304/);
 assert.doesNotMatch(route,/requestedRevision|searchParams\.get\("v"\)/);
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
 assert.match(client,/error\\.upstreamStatus===409&&\\/ODS409\\s\\+Invalid path/);
 assert.match(client,/operation!=="briefcase\\.collection\\.info"/);
 assert.match(client,/briefcase\\.collection\\.info",\\{path:folder\\},signal/);
 assert.match(client,/briefcase\\.collection\\.create",\\{path:folder\\},signal/);
 assert.match(proxy,/allowCollectionWithoutSlash = operation\\.operationId === "briefcase\\.collection\\.info"/);
 assert.match(proxy,/!validPath\\(values\\.path, allowResource, resourceStore, allowCollectionWithoutSlash\\)/);
 assert.ok(client.includes('briefcase.list",{path:folder.replace(/\\/+$/,"")+"/"},signal)'));
 assert.match(client,/error\.status!==404 && error\.upstreamStatus!==404/);
 assert.match(client,/const collectionPath=folder\+"\\/"/);
 assert.match(client,/briefcase\.collection\.info",\{path:collectionPath\}/);
 assert.match(client,/briefcase\.collection\.create",\{path:collectionPath\}/);
 assert.match(proxy,/const collectionPath = value\.endsWith\("\/"\)/);
 assert.match(proxy,/collectionPath && parts\.length === 1 && parts\[0\] === sink\.folder/);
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
