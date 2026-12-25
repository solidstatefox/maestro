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
 assert.ok(client.includes("createError.upstreamStatus!==409"));
 assert.ok(client.includes(String.raw`return error.upstreamStatus===409&&/\bODS409\s+Invalid path\b/i`));
 assert.ok(client.includes("if(!isMissingRdfSinkCollection(error))throw error;"));
 assert.ok(client.includes('"briefcase.collection.info",{path:paths.collectionLookup(folder)},signal'));
 assert.ok(client.includes('"briefcase.collection.create",{path:paths.collectionLookup(folder)},signal'));
 assert.ok(client.includes("function createBriefcasePathFactory(home:string)"));
 assert.ok(client.includes("trimTrailingSlashes(home)"));
 assert.ok(client.includes("trimRelativeSlashes(folder)"));
 assert.ok(client.includes("collection:(folder:string)=>`${trimTrailingSlashes(folder)}/`"));
 assert.ok(client.includes("resource:(folder:string,name:string)=>`${trimTrailingSlashes(folder)}/${name}`"));
 assert.ok(client.includes('"briefcase.property.set",{path:collectionPath,name:WEBDAV_RDF_GRAPH_PROPERTY'));
assert.ok(client.includes('"briefcase.property.get",{path:collectionPath,name:"maestro:sha256"'));
 assert.ok(client.includes('"briefcase.property.set",{path:collectionPath,name:"maestro:sha256"'));
 assert.ok(client.includes('"briefcase.list",{path:collectionPath},signal'));
 assert.ok(client.includes("path:paths.resource(folder,file.name)"));
 assert.ok(proxy.includes('const allowCollectionWithoutSlash = operation.operationId === "briefcase.collection.info" || operation.operationId === "briefcase.collection.create"'));
 assert.ok(proxy.includes("!validPath(values.path, allowResource, resourceStore, allowCollectionWithoutSlash)"));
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
