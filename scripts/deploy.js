#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realpathSync } from 'node:fs';
import { versionFiles, versionPlan, writeVersionPlan } from './release/version-files.mjs';

function checkRustFormatting(cwd) {
  const result = spawnSync('cargo', ['fmt', '--manifest-path', 'src-tauri/Cargo.toml', '--', '--check'], { cwd, stdio: 'inherit' });
  if (result.error) throw new Error(`无法运行 Rust 格式检查：${result.error.message}`);
  if (result.status !== 0) {
    throw new Error('Rust 格式检查未通过。请运行 cargo fmt --manifest-path src-tauri/Cargo.toml 并提交修复后再发布。');
  }
}

export function deploy({ cwd, dryRun = false, log = console.log, checkFormatting = checkRustFormatting }) {
  const gitRaw = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const git = (...args) => gitRaw(...args).trim();
  const head = git('rev-parse', 'HEAD');
  if (git('branch', '--show-current') !== 'main') throw new Error('只允许从 main 分支发布；请先合并并切换到 main。');
  if (realpathSync(git('rev-parse', '--show-toplevel')) !== realpathSync(cwd)) throw new Error('发布目录必须为仓库根目录。');
  const checkChanges = () => {
    const tracked = gitRaw('diff', '--name-only', '-z', 'HEAD').split('\0');
    const staged = gitRaw('diff', '--cached', '--name-only', '-z').split('\0');
    const untracked = gitRaw('ls-files', '--others', '--exclude-standard', '-z').split('\0');
    const unrelated = [...tracked, ...staged, ...untracked].filter(path => path && !versionFiles.includes(path));
    if (unrelated.length) throw new Error(`请先提交或整理非版本文件：\n${[...new Set(unrelated)].join('\n')}`);
    if (untracked.some(path => path && versionFiles.includes(path))) throw new Error('版本文件必须已被 Git 跟踪。');
  };
  checkChanges();
  const plan = versionPlan(cwd);
  const tag = `v${plan.version}`;
  const refs = [`refs/tags/${tag}`, `refs/tags/${plan.version}`];
  for (const ref of refs) if (git('tag', '--list', ref.slice(10))) throw new Error(`本地 Tag 已存在：${ref}；不会覆盖或删除。`);
  const pushUrls = git('remote', 'get-url', '--push', '--all', 'origin').split('\n');
  const fetchUrls = git('remote', 'get-url', '--all', 'origin').split('\n');
  if (pushUrls.length !== 1 || fetchUrls.length !== 1 || pushUrls[0] !== fetchUrls[0]) {
    throw new Error('origin 必须使用同一个唯一 fetch/push 地址，避免校验和发布到不同仓库。');
  }
  if (git('ls-remote', '--tags', 'origin', ...refs)) throw new Error(`远程已有版本 ${plan.version} 的 Tag；不会重复发布。`);
  const remoteMain = git('ls-remote', '--heads', 'origin', 'refs/heads/main').split(/\s+/)[0];
  if (!remoteMain) throw new Error('origin/main 不存在，无法验证发布基线。');
  if (!dryRun) git('fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  const ancestor = spawnSync('git', ['merge-base', '--is-ancestor', remoteMain, head], { cwd, encoding: 'utf8' });
  if (ancestor.status !== 0) throw new Error('无法确认本地 main 包含远程 main；请 git fetch origin 并合并最新 main 后重试。');
  log(`发布计划：${tag}，main → origin/main，附注 Tag 与分支原子推送。`);
  for (const file of plan.files.filter(file => file.before !== file.after)) log(`同步：${file.path}`);
  if (dryRun) { log('预演完成：未同步、提交、创建 Tag 或推送；已只读查询远程。'); return; }
  checkFormatting(cwd);
  checkChanges();
  const checkedPlan = versionPlan(cwd);
  if (git('rev-parse', 'HEAD') !== head || git('branch', '--show-current') !== 'main' || checkedPlan.version !== plan.version) {
    throw new Error('检查期间分支、HEAD 或发布版本变化，请重新运行。');
  }
  writeVersionPlan(cwd, checkedPlan);
  checkChanges();
  if (git('rev-parse', 'HEAD') !== head) throw new Error('检查期间 HEAD 变化，请重新运行。');
  if (git('diff', '--name-only', 'HEAD', '--', ...versionFiles)) {
    git('add', '--', ...versionFiles);
    git('commit', '-m', `chore: release version ${plan.version}`, '--', ...versionFiles);
  }
  const commit = git('rev-parse', 'HEAD');
  if (git('status', '--porcelain')) throw new Error('提交后工作区不干净，请检查提交钩子或并发修改后重试。');
  const committedPlan = versionPlan(cwd);
  if (committedPlan.version !== plan.version || committedPlan.files.some(file => file.before !== file.after)) throw new Error('提交后版本不一致，未创建 Tag。');
  if (git('branch', '--show-current') !== 'main') throw new Error('检查期间分支变化，未创建 Tag。');
  git('tag', '-a', tag, commit, '-m', `Release version ${plan.version}`);
  try {
    git('-c', 'push.followTags=false', 'push', '--atomic', 'origin', `${commit}:refs/heads/main`, `${refs[0]}:${refs[0]}`);
  } catch {
    throw new Error(`推送未确认成功。保留本地提交 ${commit} 和 ${tag}；不会自动删 Tag 或回滚。\n请先 git ls-remote origin refs/heads/main ${refs[0]} 核对远程；若未发布，排除权限/分支保护等问题后执行：\ngit -c push.followTags=false push --atomic origin ${commit}:refs/heads/main ${refs[0]}:${refs[0]}`);
  }
  log(`${tag} 已推送。安装包构建和发布状态请查看现有 GitHub Actions，本地脚本不代表构建成功。`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2);
    if (args.includes('--help')) console.log('用法：pnpm deploy [--dry-run]\n先在 version.properties 设置 VERSION（可选 BUILD_NUMBER）。仅从 main 发布。');
    else {
      if (args.some(arg => arg !== '--dry-run')) throw new Error('仅支持 --dry-run 和 --help。');
      deploy({ cwd: resolve(dirname(fileURLToPath(import.meta.url)), '..'), dryRun: args.includes('--dry-run') });
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
