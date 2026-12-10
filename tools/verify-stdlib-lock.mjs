import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createRequire} from 'node:module';
const root=resolve(process.argv[2]??'.');
const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const lock=JSON.parse(readFileSync(join(root,'package-lock.json'),'utf8'));
const stable=o=>JSON.stringify(Object.entries(o??{}).sort(([a],[b])=>a.localeCompare(b)));
for(const field of ['dependencies','devDependencies','optionalDependencies','peerDependencies'])if(stable(manifest[field])!==stable(lock.packages?.['']?.[field]))throw Error(`Lock root ${field} mismatch`);
if(process.argv.includes('--baseline')){
 if(manifest.dependencies?.mathjs && (manifest.dependencies.mathjs!=='15.3.0'||lock.packages?.['node_modules/mathjs']?.version!=='15.3.0'))throw Error('Previous Math.js lock is inconsistent');
 console.log('Existing resolved lock matches its source manifest.');process.exit(0);
}
const required={"@stdlib/ndarray-array": "0.2.3", "@stdlib/blas-base-ddot": "0.4.1", "@stdlib/blas-base-daxpy": "0.4.1", "@stdlib/blas-ext-base-dsumors": "0.3.1", "@stdlib/stats-strided-dmax": "0.1.1", "@stdlib/stats-strided-dmin": "0.1.1", "talisman": "1.1.6"};
for(const [name,version] of Object.entries(required)){
 const p=lock.packages?.['node_modules/'+name];
 if(manifest.dependencies?.[name]!==version||lock.packages?.['']?.dependencies?.[name]!==version||p?.version!==version||!/^sha(512|256)-/.test(p.integrity??''))throw Error('Missing or mismatched lock: '+name);
}
if(manifest.dependencies?.mathjs||Object.keys(lock.packages??{}).some(k=>k.endsWith('/mathjs')))throw Error('Retired Math.js remains in the dependency graph');
if(process.argv.includes('--installed')){
 const req=createRequire(join(root,'package.json')); const x=new Float64Array([1,2,3,4]);
 const a=req('@stdlib/ndarray-array')(x,{dtype:'float64',shape:[2,2],copy:false});a.set(1,0,5);
 if(x[2]!==5||req('@stdlib/blas-base-ddot')(2,x,1,x,1)!==5||req('@stdlib/stats-strided-dmax').ndarray(2,x,2,0)!==5||req('@stdlib/stats-strided-dmin')(4,x,1)!==1||req('@stdlib/blas-ext-base-dsumors')(4,x,1)!==12)throw Error('Numerical backend smoke failed');
 const y=new Float64Array([2,3]);req('@stdlib/blas-base-daxpy')(2,-1,x,1,y,1);if(y[0]!==1||y[1]!==1)throw Error('BLAS smoke failed');
 if(req('talisman/metrics/levenshtein')(['😀'],['😃'])!==1||req('talisman/metrics/hamming')(['😀'],['😃'])!==1)throw Error('Lexical backend smoke failed');
}
console.log('Verified pinned stdlib and Talisman dependency graph'+(process.argv.includes('--installed')?' and installed runtime':'')+'.');
