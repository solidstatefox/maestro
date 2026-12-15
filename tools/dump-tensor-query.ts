import {readFileSync,writeFileSync} from "node:fs";
import {Parser} from "n3";
import type {SeedTerm,SeedTriple} from "../src/lib/seed-rdf-types";
import {TensorRegistry} from "../src/lib/tensor/registry";
import {compileTensorExecutionPlanFromXml} from "../src/lib/tensor/execution-plan";
const manifest=JSON.parse(readFileSync("graph/manifest.json","utf8")) as Record<string,string>;
const builtin:SeedTriple[]=Object.entries(manifest).filter(([,v])=>v==="tensor").flatMap(([file])=>{
 const quads=new Parser({format:"Turtle"}).parse(readFileSync("graph/"+file,"utf8"));
 const term=(t:typeof quads[number]["object"]):SeedTerm=>t.termType==="Literal"?{termType:"Literal",value:t.value,language:t.language,datatype:{value:t.datatype.value}}:{termType:t.termType as "NamedNode"|"BlankNode",value:t.termType==="BlankNode"?file+":"+t.value:t.value};
 return quads.map(q=>({subject:term(q.subject as typeof q.object),predicate:term(q.predicate),object:term(q.object)}));
});
const xml=readFileSync(process.argv[2],"utf8");
const plan=compileTensorExecutionPlanFromXml(xml,new TensorRegistry(builtin),10000);
writeFileSync(process.argv[3],plan.sparql+"\n");
console.log("SPARQL chars:",plan.sparql.length);
console.log("Evidence projection:",JSON.stringify(plan.projection));
