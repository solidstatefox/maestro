/** npm lifecycle wrapper: preserve all prebuild asset preparation, without
 * shell-specific environment syntax or recursive profile scripts. */
import { spawnSync } from 'node:child_process';
import { verificationProfile } from './verification-profile.mjs';
const [value, ...rest] = process.argv.slice(2);
if (!value || rest.length) throw new Error('Specify exactly one build verification profile.');
const profile = verificationProfile(value);
if (!process.env.npm_execpath) throw new Error('Invoke via npm run build:fast, build:targeted or build:full.');
const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', 'build'], {
  stdio: 'inherit', env: { ...process.env, MAESTRO_VERIFICATION: profile },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
