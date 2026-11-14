import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const versionFiles = [
  'version.properties', 'package.json', 'src-tauri/tauri.conf.json',
  'src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', 'src-tauri/macos/project.yml'
];
export function parseVersion(text) {
  const matches = [...text.matchAll(/^VERSION=([^\r\n]*)/gm)];
  const version = matches.length === 1 ? matches[0][1].trim() : '';
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(version)
    || version.split('-').slice(1).join('-').split('.').some(id => /^\d+$/.test(id) && id.length > 1 && id.startsWith('0'))) {
    throw new Error('version.properties 必须包含唯一合法 VERSION（如 1.2.3 或 1.2.3-rc.1，不支持 +metadata）。');
  }
  return version;
}
export function versionPlan(root) {
  const read = path => readFileSync(join(root, path), 'utf8');
  const properties = read('version.properties');
  const version = parseVersion(properties);
  const files = [];
  const edit = (path, transform) => {
    const before = read(path);
    files.push({ path, before, after: transform(before) });
  };
  const replace = (text, regex, value, label) => {
    if (!regex.test(text)) throw new Error(`缺少版本字段：${label}`);
    return text.replace(regex, value);
  };
  edit('package.json', text => JSON.parse(text).version === version ? text : `${JSON.stringify({ ...JSON.parse(text), version }, null, 2)}\n`);
  edit('src-tauri/tauri.conf.json', text => JSON.parse(text).version === version ? text : `${JSON.stringify({ ...JSON.parse(text), version }, null, 2)}\n`);
  const cargo = read('src-tauri/Cargo.toml');
  const section = cargo.match(/^\[package\]\r?\n[\s\S]*?(?=^\[|$(?![\s\S]))/m)?.[0];
  const name = section?.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
  if (!name) throw new Error('Cargo.toml 缺少 [package].name。');
  edit('src-tauri/Cargo.toml', text => text.replace(section,
    replace(section, /^version\s*=\s*"[^"]+"/m, `version = "${version}"`, 'Cargo.toml')));
  edit('src-tauri/Cargo.lock', text => {
    let count = 0;
    const result = text.replace(/^\[\[package\]\]\r?\n[\s\S]*?(?=^\[\[package\]\]|$(?![\s\S]))/gm, block => {
      if (block.match(/^name = "([^"]+)"/m)?.[1] !== name) return block;
      count++;
      return replace(block, /^version = "[^"]+"/m, `version = "${version}"`, 'Cargo.lock');
    });
    if (count !== 1) throw new Error(`Cargo.lock 中必须有唯一 ${name} 根包。`);
    return result;
  });
  const builds = [...properties.matchAll(/^BUILD_NUMBER=([^\r\n]*)/gm)];
  if (builds.length > 1) throw new Error('BUILD_NUMBER 重复。');
  const build = builds[0]?.[1].trim();
  if (build && !/^[1-9]\d*$/.test(build)) throw new Error('BUILD_NUMBER 必须为空或正整数。');
  edit('src-tauri/macos/project.yml', text => {
    let next = replace(text, /^(\s*MARKETING_VERSION:)\s*[^\r\n]+/m,
      `$1 ${version.split('-')[0]}`, 'MARKETING_VERSION');
    if (build) next = replace(next, /^(\s*CURRENT_PROJECT_VERSION:)\s*[^\r\n]+/m, `$1 ${build}`, 'CURRENT_PROJECT_VERSION');
    return next;
  });
  return { version, files };
}
export function writeVersionPlan(root, plan) {
  // Validate/read all files before writing. Only the root Cargo package changes.
  for (const file of plan.files) if (file.before !== file.after) writeFileSync(join(root, file.path), file.after);
}
