#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { versionPlan, writeVersionPlan } from './release/version-files.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
try {
  const args = process.argv.slice(2);
  if (args.some(arg => !['--check', '--dry-run'].includes(arg))) throw new Error('Usage: pnpm sync-version [--check | --dry-run]');
  const plan = versionPlan(root);
  const changed = plan.files.filter(file => file.before !== file.after);
  console.log(`版本：${plan.version}`);
  for (const file of changed) console.log(`待同步：${file.path}`);
  if (args.includes('--check') && changed.length) throw new Error('版本不一致，请执行 pnpm sync-version。');
  if (!args.length) writeVersionPlan(root, plan);
  console.log(args.includes('--dry-run') ? '预演完成，未写入文件。' : '版本同步/检查完成。');
} catch (error) { console.error(error.message); process.exitCode = 1; }
