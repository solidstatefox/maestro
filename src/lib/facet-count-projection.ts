/** Count endpoint contract shared with FCT v0.8 canonical projection aliases.
 * Accept only the legacy scalar shape or the compiler's two scalar subqueries.
 * Mask literals/IRIs before inspecting delimiters; never rewrite the query. */
export type FacetCountProjection = {count:string; min?:string; max?:string};
const mask = (s:string) => s.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|<[^<>\s]*>|#[^\r\n]*/g, m=>" ".repeat(m.length));
const aliasPattern = "(?:[a-z][a-z0-9]*_)?ct";
const countPattern = `\\(\\s*COUNT\\s*\\(\\s*(?:DISTINCT\\s+\\?[A-Za-z_][A-Za-z0-9_]*|\\*)\\s*\\)\\s+AS\\s+\\?(${aliasPattern})\\s*\\)`;
const prologue = /^(?:BASE\s+<[^>]*>|PREFIX\s+(?:[A-Za-z_][A-Za-z0-9_-]*)?:\s*<[^>]*>|DEFINE\s+[A-Za-z_][A-Za-z0-9_-]*:[A-Za-z_][A-Za-z0-9_-]*\s+(?:<[^>]*>|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s]+))\s*/i;
function group(s:string):{inside:string; rest:string}|null {
  const value=s.trimStart(); if(value[0]!=="{")return null;
  const syntax=mask(value);let depth=0;
  for(let i=0;i<syntax.length;i++){
    if(syntax[i]==="{")depth++;
    if(syntax[i]==="}"&&--depth===0)return {inside:value.slice(1,i),rest:value.slice(i+1).trim()};
  }
  return null;
}
function domainNames(count:string){const prefix=count==="ct"?"":count.slice(0,-2)+"out_";return {min:prefix+"min",max:prefix+"max"};}
function scalar(query:string, domain:"numeric"|"temporal"|null, expected?:string):FacetCountProjection|null{
  const count=new RegExp(`^SELECT\\s*${countPattern}`,"i").exec(query.trim());
  if(!count||expected&&count[1]!==expected)return null;
  const names=domainNames(count[1]); let rest=query.trim().slice(count[0].length);
  if(domain){const tail=domainProjection(rest,domain,names);if(tail===null)return null;rest=tail;}
  const where=/^\s*WHERE\s*/i.exec(rest);if(!where)return null;
  const body=group(rest.slice(where[0].length));if(!body||body.rest)return null;
  return {count:count[1],...(domain?names:{})};
}
function domainProjection(rest:string,domain:"numeric"|"temporal",names:{min:string;max:string}):string|null{
  const seen=new Set<string>();let source:string|undefined;let temporalMode:"lexical"|"day"|undefined;
  for(let i=0;i<2;i++){
    const match=/^\\s*\\(\\s*(MIN|MAX)\\s*\\(\\s*\\?([A-Za-z_][A-Za-z0-9_]*)\\s*\\)\\s+AS\\s+\\?([A-Za-z_][A-Za-z0-9_]*)\\s*\\)/i.exec(rest);
    if(!match)return null;const kind=match[1].toLowerCase() as "min"|"max";
    if(match[3]!==names[kind]||seen.has(kind))return null;
    if(domain==="temporal"){
      const mode=match[2]==="facetLex"?"lexical"
        :(kind==="min"&&match[2]==="facetMinDay"||kind==="max"&&match[2]==="facetMaxDay")?"day":undefined;
      if(!mode||temporalMode!==undefined&&temporalMode!==mode)return null;
      temporalMode=mode;
    }else{
      if(source!==undefined&&source!==match[2])return null;
      source=match[2];
    }
    seen.add(kind);rest=rest.slice(match[0].length);
  }return rest;
}
export function facetCountProjection(query:string,numeric=false,temporal=false):FacetCountProjection|null{
  let text=query.trim();if(!text||text.length>100_000||numeric&&temporal)return null;
  while(true){const p=prologue.exec(text);if(!p)break;text=text.slice(p[0].length).trimStart();}
  if(/\b(?:SERVICE|LOAD|INSERT|DELETE|CLEAR|CREATE|DROP|MOVE|COPY|ADD|WITH|UPDATE)\b/i.test(mask(text)))return null;
  const flat=scalar(text,numeric?"numeric":temporal?"temporal":null);if(flat||!numeric)return flat;
  const outer=new RegExp(`^SELECT\\s+\\?(${aliasPattern})\\s+\\?([A-Za-z_][A-Za-z0-9_]*)\\s+\\?([A-Za-z_][A-Za-z0-9_]*)\\s+WHERE\\s*`,"i").exec(text);
  if(!outer)return null;const names=domainNames(outer[1]);if(new Set([outer[2],outer[3]]).size!==2||![outer[2],outer[3]].includes(names.min)||![outer[2],outer[3]].includes(names.max))return null;
  const body=group(text.slice(outer[0].length));if(!body||body.rest)return null;
  const first=group(body.inside);if(!first||!scalar(first.inside,null,outer[1]))return null;
  const second=group(first.rest);if(!second||second.rest)return null;
  const select=/^\s*SELECT\s*/i.exec(second.inside);if(!select)return null;
  const tail=domainProjection(second.inside.slice(select[0].length),"numeric",names);if(tail===null)return null;
  const where=/^\s*WHERE\s*/i.exec(tail);if(!where)return null;
  const domain=group(tail.slice(where[0].length));if(!domain||domain.rest)return null;
  return {count:outer[1],...names};
}
