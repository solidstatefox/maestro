import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
const args=process.argv.slice(2);
const option=n=>{const i=args.indexOf(n);return i<0?undefined:args[i+1];};
const options=n=>{const a=[];for(let i=0;i<args.length;i++)if(args[i]===n&&args[i+1])a.push(args[++i]);return a;};
const root=process.cwd(),commit=option("--commit"),files=[...new Set(options("--file"))].sort();
if(!/^[0-9a-f]{40}$/.test(commit??""))throw Error("A full --commit SHA is required.");
if(!files.length||files.some(f=>!f.startsWith("src/")||f.split("/").some(p=>p===".."||p===".")))throw Error("Supply source paths beneath src/ with --file.");
const N={rdf:"http://www.w3.org/1999/02/22-rdf-syntax-ns#",schema:"https://schema.org/",xsd:"http://www.w3.org/2001/XMLSchema#",dct:"http://purl.org/dc/terms/",prov:"http://www.w3.org/ns/prov#",m:"https://maestro.openlinksw.com/ontology/source#",b:"https://maestro.openlinksw.com/source/"};
const I=v=>"<"+v.replace(/[<>]/g,c=>c===">"?"%3E":"%3C")+">";
const L=v=>'"'+String(v).replace(/\\/g,"\\\\").replace(/"/g,'\\"').replace(/\r/g,"\\r").replace(/\n/g,"\\n")+'"';
const X=v=>'"'+v+'"^^<'+N.xsd+'integer>';
const commitUri="https://github.com/solidstatefox/maestro/commit/"+commit,rootUri=N.b+"commit/"+commit;
const dirs=new Map();
for(const file of files){const d=path.posix.dirname(file)==="src"?"root":path.posix.dirname(file).slice(4);if(!dirs.has(d))dirs.set(d,[]);dirs.get(d).push(file);}
const models=[];
for(const [dir,entries] of [...dirs].sort(([a],[b])=>a.localeCompare(b))){
 const dirPath=dir==="root"?"src":"src/"+dir,encoded=dir==="root"?"root":dir.split("/").map(encodeURIComponent).join("/");
 const dirUri=N.b+"directory/"+commit+"/"+encoded,lines=[
 "@prefix rdf: <"+N.rdf+"> .","@prefix schema: <"+N.schema+"> .","@prefix prov: <"+N.prov+"> .","@prefix maestro: <"+N.m+"> .","",
 I(dirUri)+" a prov:Collection, schema:DataCatalog ;","  maestro:sourceDirectory "+L(dirPath)+" ;","  maestro:modelDocument "+I(N.b+"model/"+commit+"/"+encoded)+" ;","  prov:wasDerivedFrom "+I(commitUri)+" .",""
 ];
 for(const file of entries){
  const full=path.resolve(root,file),exists=fs.existsSync(full)&&fs.statSync(full).isFile(),bytes=exists?fs.readFileSync(full):null;
  const fileUri=N.b+"file/"+commit+"/"+file.split("/").map(encodeURIComponent).join("/");
  const ext=path.extname(file).toLowerCase(),language=({".ts":"TypeScript",".tsx":"TypeScript JSX",".js":"JavaScript",".jsx":"JavaScript JSX",".css":"CSS",".json":"JSON",".md":"Markdown",".yml":"YAML",".yaml":"YAML",".ttl":"Turtle",".xml":"XML",".xsl":"XSLT",".xslt":"XSLT",".sparql":"SPARQL",".sql":"SQL",".mjs":"JavaScript module",".cjs":"CommonJS"}[ext]??(ext?ext.slice(1).toUpperCase():"Text"));
  lines.push(I(fileUri)+" a schema:SoftwareSourceCode ;","  schema:name "+L(path.posix.basename(file))+" ;","  maestro:sourcePath "+L(file)+" ;","  maestro:sourceStatus "+L(exists?"present":"deleted")+" ;","  schema:programmingLanguage "+L(language)+" ;","  prov:wasDerivedFrom "+I(commitUri)+" ;");
  if(exists){const text=bytes.toString("utf8");lines.push("  maestro:sha256 "+L(createHash("sha256").update(bytes).digest("hex"))+" ;","  maestro:byteLength "+X(bytes.byteLength)+" ;","  maestro:lineCount "+X(text.length?text.split(/\r\n|\r|\n/).length:0)+" ;");}
  lines.push("  prov:wasMemberOf "+I(dirUri)+" .","",I(dirUri)+" prov:hadMember "+I(fileUri)+" .");
 }
 const out=path.join(root,"graph","graphs","src",dir==="root"?"root":dir,"model.ttl");fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,lines.join("\n")+"\n");
 models.push({dirUri,modelUri:N.b+"model/"+commit+"/"+encoded,path:path.relative(root,out).replaceAll("\\\\","/"),count:entries.length});
}
const top=["@prefix schema: <"+N.schema+"> .","@prefix dcterms: <"+N.dct+"> .","@prefix prov: <"+N.prov+"> .","@prefix maestro: <"+N.m+"> .","",I(rootUri)+" a prov:Entity, schema:Dataset ;","  dcterms:title "+L("Maestro source model "+commit)+" ;","  schema:identifier "+L(commit)+" ;","  prov:wasDerivedFrom "+I(commitUri)+" ;","  maestro:sourceRoot "+L("src/")+" ;","  maestro:directoryModelCount "+models.length+" ;","  maestro:sourceFileCount "+files.length+" ;"];
for(const m of models)top.push("  prov:hadMember "+I(m.dirUri)+" ;","  maestro:directoryModel "+I(m.modelUri)+" ;");
top.push("  maestro:generatedBy "+I("https://github.com/solidstatefox/maestro/blob/"+commit+"/tools/graph-maestro-source.mjs")+" .");
fs.mkdirSync(path.join(root,"graph","graphs","src"),{recursive:true});fs.writeFileSync(path.join(root,"graph","graphs","src","model.ttl"),top.join("\n")+"\n");
console.log(JSON.stringify({commit,files:files.length,directories:models},null,2));
