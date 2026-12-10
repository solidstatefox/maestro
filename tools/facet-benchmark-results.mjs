/** A diagnostic comparison must never treat partial or malformed rows as a win. */
export function facetResult(status, headers, body) {
  const diagnostics=Object.fromEntries(headers.entries());
  const failure=reason=>({complete:false,reason,diagnostics,body,keys:null});
  if(status!==200 || ['x-sql-state','x-sql-message','x-sparql-anytime','x-maestro-incomplete','x-maestro-partial'].some(h=>headers.has(h))) return failure('Upstream completion not established');
  let json;try{json=JSON.parse(body);}catch{return failure('Malformed JSON');}
  const rows=json?.results?.bindings;
  if(!Array.isArray(rows)||!json.head?.vars?.includes('c1')||!json.head?.vars?.includes('n'))return failure('Missing aggregate bindings');
  const counts=new Map();
  for(const row of rows){
    const p=row?.c1,n=row?.n;
    if(p?.type!=='uri'||typeof p.value!=='string'||!p.value||counts.has(p.value)||!['literal','typed-literal'].includes(n?.type)||typeof n.value!=='string'||!/^\+?\d+$/.test(n.value))return failure('Invalid or duplicate facet aggregate');
    counts.set(p.value,BigInt(n.value).toString());
  }
  return {complete:true,reason:null,diagnostics,keys:[...counts].sort(([a],[b])=>a<b?-1:a>b?1:0)};
}
export function compareFacetRuns(results) {
  const names=['original','optimized','populationFirst'];
  const first=results[0];
  const equivalent=results.length>0&&results.every(r=>r.complete&&JSON.stringify(r.keys)===JSON.stringify(first.keys))&&names.every(n=>results.some(r=>r.variant===n));
  const median=values=>{const a=[...values].sort((x,y)=>x-y);const i=Math.floor(a.length/2);return a.length%2?a[i]:(a[i-1]+a[i])/2;};
  return {equivalent,medianMs:equivalent?Object.fromEntries(names.map(name=>[name,median(results.filter(r=>r.variant===name).map(r=>r.elapsed))])):null};
}
