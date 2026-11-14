import { appendFileSync, readFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export function tagCommitOnMain(tagRef, cwd = process.cwd()) {
  if (!tagRef?.startsWith('refs/tags/')) throw new Error('Release requires a tag ref.');
  const commit = execFileSync('git', ['rev-parse', '--verify', `${tagRef}^{commit}`], { cwd, encoding: 'utf8' }).trim();
  const result = spawnSync('git', ['merge-base', '--is-ancestor', commit, 'refs/remotes/origin/main'], { cwd, encoding: 'utf8' });
  if (result.status !== 0 && result.status !== 1) throw new Error(result.stderr || 'Cannot verify origin/main.');
  return { commit, eligible: result.status === 0 };
}
export function releaseVersion(tag, cwd = process.cwd()) {
  const read = name => readFileSync(resolve(cwd, name), 'utf8');
  const version = read('version.properties').match(/^VERSION=(.+)$/m)?.[1].trim();
  if (!version || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error('Invalid release version in version.properties.');
  const versions = [JSON.parse(read('package.json')).version, JSON.parse(read('src-tauri/tauri.conf.json')).version,
    read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1]];
  if (versions.some(value => value !== version)) throw new Error('Version files disagree. Run pnpm sync-version and commit before tagging.');
  if (tag !== `v${version}` && tag !== version) throw new Error(`Tag must be v${version} or ${version}.`);
  return { version, prerelease: version.includes('-') };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const state = tagCommitOnMain(process.env.GITHUB_REF);
    const values = { ...state, ...(state.eligible ? releaseVersion(process.env.GITHUB_REF_NAME) : {}) };
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,
      Object.entries(values).map(([key, value]) => `${key}=${value}`).join('\n') + '\n');
    if (!state.eligible) console.log('Tag commit is not in origin/main. Validation, build and publication are skipped.');
    else console.log(`Release ${values.version}: main contains ${state.commit}`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
