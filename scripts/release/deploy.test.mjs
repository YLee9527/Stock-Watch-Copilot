import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { deploy } from '../deploy.js';
import { parseVersion, versionPlan, writeVersionPlan } from './version-files.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'stockwatch-deploy-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cwd = join(dir, 'local'), remote = join(dir, 'remote.git');
  mkdirSync(cwd);
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '--bare', remote); git('init', '-b', 'main');
  git('config', 'user.name', 'Release Test'); git('config', 'user.email', 'release@example.invalid');
  git('config', 'commit.gpgsign', 'false'); git('config', 'tag.gpgsign', 'false');
  mkdirSync(join(cwd, 'src-tauri/macos'), { recursive: true });
  const put = (path, text) => writeFileSync(join(cwd, path), text);
  const read = path => readFileSync(join(cwd, path), 'utf8');
  put('version.properties', 'VERSION=1.2.3\nBUILD_NUMBER=\n');
  for (const path of ['package.json', 'src-tauri/tauri.conf.json']) put(path, '{"version":"1.2.3"}\n');
  put('src-tauri/Cargo.toml', '[package]\nname = "test-app"\nversion = "1.2.3"\n\n[dependencies]\nsample = "9"\n');
  put('src-tauri/Cargo.lock', 'version = 4\n\n[[package]]\nname = "test-app"\nversion = "1.2.3"\n\n[[package]]\nname = "dependency"\nversion = "9.0.0"\n');
  put('src-tauri/macos/project.yml', 'settings:\n  MARKETING_VERSION: 1.2.3\n  CURRENT_PROJECT_VERSION: 4\n');
  git('add', '.'); git('commit', '-m', 'initial');
  git('remote', 'add', 'origin', remote); git('push', 'origin', 'main');
  return { cwd, remote, git, put, read, run: (dryRun, checkFormatting = () => {}) => deploy({ cwd, dryRun, log: () => {}, checkFormatting }) };
}
test('strict version parser rejects malformed, duplicate and injectable input', () => {
  for (const value of ['01.2.3','1.2.3-01','1.2.3+meta','1.2.3;echo bad','1.2.3-','1.2']) assert.throws(() => parseVersion(`VERSION=${value}`));
  assert.throws(() => parseVersion('VERSION=1.2.3\nVERSION=1.2.4'));
  assert.equal(parseVersion('VERSION=1.2.3-rc.1\r\n'), '1.2.3-rc.1');
});
test('synchronizes root lock version, native numeric version and optional build number', t => {
  const f = fixture(t);
  f.put('version.properties', 'VERSION=2.0.0-rc.1\nBUILD_NUMBER=5\n');
  writeVersionPlan(f.cwd, versionPlan(f.cwd));
  assert.match(f.read('src-tauri/Cargo.lock'), /name = "test-app"\nversion = "2.0.0-rc.1"/);
  assert.match(f.read('src-tauri/Cargo.lock'), /name = "dependency"\nversion = "9.0.0"/);
  assert.match(f.read('src-tauri/macos/project.yml'), /MARKETING_VERSION: 2.0.0\n  CURRENT_PROJECT_VERSION: 5/);
  assert.ok(versionPlan(f.cwd).files.every(file => file.before === file.after));
});
test('invalid target detected before any write', t => {
  const f = fixture(t); f.put('version.properties', 'VERSION=2.0.0'); f.put('src-tauri/Cargo.lock', 'version = 4');
  assert.throws(() => versionPlan(f.cwd), /根包/); assert.equal(JSON.parse(f.read('package.json')).version, '1.2.3');
});
test('dry run leaves files, HEAD, index, refs and remote unchanged', t => {
  const f = fixture(t); f.put('version.properties', 'VERSION=2.0.0');
  const before = [f.git('rev-parse', 'HEAD'), f.git('status', '--porcelain'), f.git('show-ref')];
  f.run(true, () => assert.fail('dry run must skip Rust formatting'));
  assert.deepEqual([f.git('rev-parse', 'HEAD'), f.git('status', '--porcelain'), f.git('show-ref')], before);
  assert.equal(JSON.parse(f.read('package.json')).version, '1.2.3');
  assert.equal(f.git('ls-remote', '--tags', 'origin'), '');
});
test('formatting failure leaves version files, HEAD and tags unchanged', t => {
  const f = fixture(t); f.put('version.properties', 'VERSION=2.0.0');
  const head = f.git('rev-parse', 'HEAD');
  assert.throws(() => f.run(false, cwd => {
    assert.equal(cwd, f.cwd);
    throw new Error('formatting failed');
  }), /formatting failed/);
  assert.equal(JSON.parse(f.read('package.json')).version, '1.2.3');
  assert.equal(f.git('rev-parse', 'HEAD'), head);
  assert.equal(f.git('tag', '--list'), '');
  assert.equal(f.git('ls-remote', 'origin', 'refs/heads/main', 'refs/tags/*'), `${head}\trefs/heads/main`);
});
test('rejects non-main and detached HEAD before changes', t => {
  const f = fixture(t); f.git('switch', '-c', 'feature'); assert.throws(() => f.run(), /main 分支/);
  f.git('checkout', '--detach'); assert.throws(() => f.run(), /main 分支/);
});
test('rejects unrelated staged and untracked files', t => {
  const f = fixture(t); f.put('unrelated', 'private work'); assert.throws(() => f.run(), /非版本文件/);
  f.git('add', 'unrelated'); assert.throws(() => f.run(), /非版本文件/);
});
test('rejects both forms of existing local and remote tags', t => {
  const f = fixture(t); f.git('tag', '1.2.3'); assert.throws(() => f.run(), /本地 Tag/);
  f.git('push', 'origin', '1.2.3'); f.git('tag', '-d', '1.2.3'); assert.throws(() => f.run(), /远程已有/);
});
test('rejects unrelated staged content even if worktree was restored to HEAD', t => {
  const f = fixture(t);
  f.put('tracked', 'original'); f.git('add', 'tracked'); f.git('commit', '-m', 'tracked');
  f.put('tracked', 'staged'); f.git('add', 'tracked'); f.put('tracked', 'original');
  assert.equal(f.git('diff', '--name-only', 'HEAD'), '');
  assert.throws(() => f.run(), /非版本文件/);
});
test('refuses release if remote main is ahead', t => {
  const f = fixture(t); const initial = f.git('rev-parse', 'HEAD');
  f.put('next', 'new'); f.git('add', 'next'); f.git('commit', '-m', 'next'); f.git('push', 'origin', 'main');
  f.git('reset', '--hard', initial); assert.throws(() => f.run(), /包含远程 main/);
});
test('commits all version files and pushes main and annotated tag together', t => {
  const f = fixture(t); f.put('version.properties', 'VERSION=2.0.0-rc.1\nBUILD_NUMBER=7\n'); f.run();
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal(f.git('cat-file', '-t', 'v2.0.0-rc.1'), 'tag');
  assert.equal(f.git('rev-parse', 'v2.0.0-rc.1^{commit}'), f.git('rev-parse', 'HEAD'));
  assert.match(f.git('ls-remote', 'origin', 'refs/heads/main'), new RegExp(f.git('rev-parse', 'HEAD')));
  assert.match(f.git('ls-remote', 'origin', 'refs/tags/v2.0.0-rc.1'), /refs\/tags\/v2.0.0-rc.1/);
});
test('already synchronized release tags HEAD without empty commit', t => {
  const f = fixture(t); const head = f.git('rev-parse', 'HEAD'); f.run();
  assert.equal(f.git('rev-parse', 'HEAD'), head);
});
test('atomic rejection keeps remote main and tags unchanged and provides recovery', t => {
  const f = fixture(t); const remoteBefore = f.git('ls-remote', 'origin', 'refs/heads/main');
  writeFileSync(join(f.remote, 'hooks/update'), '#!/bin/sh\ncase "$1" in refs/tags/*) exit 1;; esac\n', { mode: 0o755 });
  f.put('version.properties', 'VERSION=2.0.0\n');
  assert.throws(() => f.run(), /推送未确认成功/);
  assert.equal(f.git('ls-remote', 'origin', 'refs/heads/main'), remoteBefore);
  assert.equal(f.git('ls-remote', '--tags', 'origin'), '');
  assert.equal(f.git('cat-file', '-t', 'v2.0.0'), 'tag');
});
