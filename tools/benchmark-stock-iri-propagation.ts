/** Read-only diagnostic, no production compiler switch. Run with installed tsx.
 * Arguments: FCT XML path, SPARQL endpoint, rounds (default 3, max 12).
 * Both directions are tested; entire aggregate sets must agree before timing comparisons. */
import {readFileSync} from 'node:fs';
import {compileFctXmlToSparql,compileFctScopeToSparql,compilePopulationFirstFacetBenchmark} from '../src/lib/fct-sparql-translator';
import {facetResult,compareFacetRuns} from './facet-benchmark-results.mjs';
const xml=readFileSync(process.argv[2]??'tests/fixtures/stock-john-idaho.xml','utf8');
const endpoint=new URL(process.argv[3]??'https://vec.demo.openlinksw.com/sparql');
if(!['http:','https:'].includes(endpoint.protocol)||endpoint.username||endpoint.password)throw new Error('Expected HTTP(S) SPARQL endpoint without credentials');
const rounds=Number(process.argv[4]??3);
if(!Number.isInteger(rounds)||rounds<1||rounds>12)throw new Error('Rounds must be 1–12');
const names=['original','optimized','populationFirst'] as const;
function unpage(query:string){return query.trimEnd().replace(/\n(?:LIMIT \d+\nOFFSET \d+|LIMIT \d+|OFFSET \d+)$/,'');}
async function run(query:string,variant:typeof names[number]){
 const start=performance.now();
 try{
  const res=await fetch(endpoint,{method:'POST',headers:{accept:'application/sparql-results+json','content-type':'application/x-www-form-urlencoded','cache-control':'no-cache'},body:new URLSearchParams({query,format:'application/sparql-results+json',timeout:'25000'}),signal:AbortSignal.timeout(60000),cache:'no-store'});
  const text=await res.text();return {variant,elapsed:Math.round(performance.now()-start),status:res.status,...facetResult(res.status,res.headers,text)};
 }catch(e){return {variant,elapsed:Math.round(performance.now()-start),status:null,complete:false,keys:null,reason:e instanceof Error?`${e.message}: ${String(e.cause??'')}`:String(e)};}
}
async function main(){let failed=false;
 for(const view of ['properties','properties-in']){
  const q=xml.replace(/(<view\b[^>]*\btype\s*=\s*["'])(properties-in|properties)(["'])/,`$1${view}$3`);
  if(!/<view\b[^>]*\btype\s*=\s*["']properties(?:-in)?["']/.test(q))throw new Error('Supply a Properties or Roles FCT query XML');
  const queries={original:unpage(compileFctScopeToSparql(q).query),optimized:unpage(compileFctXmlToSparql(q).query),populationFirst:unpage(compilePopulationFirstFacetBenchmark(q).query)};
  console.log(JSON.stringify({view,endpoint:endpoint.href,queries}));
  const results:Awaited<ReturnType<typeof run>>[]=[];
  for(let i=0;i<rounds;i++)for(let j=0;j<names.length;j++){
   const k=names[(i+j)%names.length];const r=await run(queries[k],k);results.push(r);
   console.log(JSON.stringify({view,round:i+1,...r,keys:undefined,count:r.keys?.length??null}));
  }
  const summary=compareFacetRuns(results);console.log(JSON.stringify({view,...summary}));failed ||= !summary.equivalent;
 }
 if(failed)process.exitCode=1;
}
main().catch(e=>{console.error(e);process.exitCode=1;});
