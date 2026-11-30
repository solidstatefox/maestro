const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
// TypeScript AST, not substring matching: follow actual runtime imports/exports of the metadata entry points.
function walk(file,seen=new Set()){
 if(seen.has(file))return seen;seen.add(file);
 const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
 for(const node of source.statements){
  if(!ts.isImportDeclaration(node)&&!ts.isExportDeclaration(node))continue;
  if(node.isTypeOnly||node.importClause?.isTypeOnly)continue;
  const spec=node.moduleSpecifier?.text;if(!spec||(!spec.startsWith('.')&&!spec.startsWith('@/')))continue;
  const stem=spec.startsWith('@/')?path.resolve('src',spec.slice(2)):path.resolve(path.dirname(file),spec);const target=[stem,stem+'.ts',stem+'.tsx',path.join(stem,'index.ts')].find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());if(target)walk(target,seen);
 }
 return seen;
}
test('metadata, axis authoring and compiler do not statically reach executable Tensor kernels',()=>{
 for(const entry of ['catalog','client-registry','provider-registry','compiler','axis-specification','execution-plan','operand','worker-protocol','value-domain']){
  const files=walk(path.resolve('src/lib/tensor',entry+'.ts'));
  for(const forbidden of ['registry.ts','kernels.ts','numerics.ts','executor.ts','resemblance.worker.ts'])assert.ok(!files.has(path.resolve('src/lib/tensor',forbidden)),`${entry} reached ${forbidden}`);
 }
});
