import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { tagCommitOnMain, releaseVersion } from './check-tag.mjs';
const cwd = mkdtempSync(join(tmpdir(), 'stockwatch-release-'));
after(() => rmSync(cwd, { recursive: true, force: true }));
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
git('init', '-b', 'main');
git('config', 'user.name', 'Release test'); git('config', 'user.email', 'release@example.invalid');
writeFileSync(join(cwd, 'file'), 'initial'); git('add', 'file'); git('commit', '-m', 'initial');
const initial = git('rev-parse', 'HEAD');
git('tag', 'lightweight'); git('tag', '-a', 'annotated', '-m', 'annotated');
writeFileSync(join(cwd, 'file'), 'next'); git('commit', '-am', 'next');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
git('checkout', '-b', 'feature'); writeFileSync(join(cwd, 'file'), 'feature'); git('commit', '-am', 'feature'); git('tag', 'feature-only');
test('accepts both tag types on historical main commits', () => {
  for (const tag of ['lightweight', 'annotated']) assert.deepEqual(tagCommitOnMain(`refs/tags/${tag}`, cwd), { eligible: true, commit: initial });
});
test('rejects unmerged branch tags and non-tag refs', () => {
  assert.equal(tagCommitOnMain('refs/tags/feature-only', cwd).eligible, false);
  assert.throws(() => tagCommitOnMain('refs/heads/main', cwd), /tag ref/);
});
test('refuses to proceed when main cannot be verified', () => {
  git('update-ref', '-d', 'refs/remotes/origin/main');
  assert.throws(() => tagCommitOnMain('refs/tags/lightweight', cwd));
});
test('requires tag and all application versions to agree', () => {
  mkdirSync(join(cwd, 'src-tauri'), { recursive: true });
  writeFileSync(join(cwd, 'version.properties'), 'VERSION=1.2.3-rc.1\n');
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: '1.2.3-rc.1' }));
  writeFileSync(join(cwd, 'src-tauri/tauri.conf.json'), JSON.stringify({ version: '1.2.3-rc.1' }));
  writeFileSync(join(cwd, 'src-tauri/Cargo.toml'), '[package]\nversion = "1.2.3-rc.1"\n');
  assert.deepEqual(releaseVersion('v1.2.3-rc.1', cwd), { version: '1.2.3-rc.1', prerelease: true });
  assert.throws(() => releaseVersion('v9.0.0', cwd), /Tag must/);
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: '0.0.0' }));
  assert.throws(() => releaseVersion('v1.2.3-rc.1', cwd), /disagree/);
});
