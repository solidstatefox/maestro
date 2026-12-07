import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { buildVerificationProfile, selectVerificationTests, CORE_TARGETS, ACTIVE_TARGETS } from '../tools/verification-profile.mjs';
const dir = resolve('tests');
const names = [...CORE_TARGETS, ...ACTIVE_TARGETS];
const discovered = [...new Set([...names, 'unrelated.test.ts'])].map(p => resolve(dir,p));
test('normal build is targeted and direct npm test remains full regardless of environment', () => {
  assert.equal(buildVerificationProfile(['--build'], {}), 'Targeted');
  for (const p of ['Fast','Targeted','Full']) assert.equal(buildVerificationProfile(['--build'], {MAESTRO_VERIFICATION:p}),p);
  assert.equal(buildVerificationProfile([], {MAESTRO_VERIFICATION:'Fast'}),'Full');
  assert.throws(()=>buildVerificationProfile(['--build'],{MAESTRO_VERIFICATION:'typo'}),/Unknown/);
  assert.throws(()=>buildVerificationProfile(['--unknown'],{}),/Usage/);
});
test('targeted tests retain critical coverage and active subsystem, with strict additive selection', () => {
  assert.equal(new Set(names).size,names.length);
  assert.ok(names.every(p => existsSync(resolve(dir,p))));
  assert.deepEqual(selectVerificationTests(discovered,dir,'Fast'),[]);
  assert.deepEqual(selectVerificationTests(discovered,dir,'Full'),discovered);
  assert.deepEqual(selectVerificationTests(discovered,dir,'Targeted'),names.map(p=>resolve(dir,p)).sort());
  assert.deepEqual(selectVerificationTests(discovered,dir,'Targeted',['unrelated.test.ts',names[0]]),[...discovered].sort());
  assert.throws(()=>selectVerificationTests(discovered,dir,'Targeted',['../package.json']),/invalid targeted/);
  assert.throws(()=>selectVerificationTests(discovered.slice(1),dir,'Targeted'),/Missing/);
});
test('package lifecycle calls the profile runner once while retaining build preparation', () => {
  const {scripts} = JSON.parse(readFileSync('package.json','utf8'));
  assert.equal(scripts.test,'node tools/run-tests.mjs');
  assert.equal(scripts.build,'next build');
  // Regression execution is an explicit workflow step; npm's prebuild hook
  // remains limited to deterministic asset/seed preparation.
  assert.match(scripts.test,/node tools\/run-tests\.mjs/);
  assert.doesNotMatch(scripts.prebuild,/run-tests\.mjs|npm run test/);
  const wrapper=readFileSync('tools/build-with-profile.mjs','utf8');
  assert.match(wrapper,/verificationProfile\(value\)/);
  assert.match(wrapper,/MAESTRO_VERIFICATION: profile/);
  for (const hook of ['prebuild','predev']) assert.match(scripts[hook], /node tools\/prepare-string-metrics-wasm\.mjs/);
  assert.ok(ACTIVE_TARGETS.includes('maestro-string-metrics-wasm-preparation.test.mjs'));
  for (const file of ['round5-static-graph-seed.mjs','round3-publish-maplibre-assets.mjs','compile-eurio-record-sef.mjs','repair-stale-view-chunks.mjs','clean-obsolete-sunburst.mjs']) assert.ok(scripts.prebuild.includes(file));
  for (const p of ['Fast','Targeted','Full']) assert.equal(scripts[`build:${p.toLowerCase()}`],`node tools/build-with-profile.mjs ${p}`);
});
test('cross-platform profile wrapper forwards the actual npm build lifecycle and exit status', async () => {
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {join}=await import('node:path');
  const {spawnSync}=await import('node:child_process');
  const tmp=mkdtempSync(join(tmpdir(),'maestro-profile-'));
  try {
    const npm=join(tmp,'mock-npm.cjs');
    writeFileSync(npm,'process.stdout.write(JSON.stringify({args:process.argv.slice(2),profile:process.env.MAESTRO_VERIFICATION}));process.exit(7);');
    for(const profile of ['Fast','Targeted','Full']) {
      const r=spawnSync(process.execPath,['tools/build-with-profile.mjs',profile],{encoding:'utf8',env:{...process.env,npm_execpath:npm,MAESTRO_VERIFICATION:'Fast'}});
      assert.equal(r.status,7);
      assert.deepEqual(JSON.parse(r.stdout),{args:['run','build'],profile});
    }
  } finally {rmSync(tmp,{recursive:true,force:true});}
});
