#!/usr/bin/env node

import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");

const versionPropertiesPath = join(rootDir, "version.properties");
const versionProperties = readFileSync(versionPropertiesPath, "utf-8");
const versionMatch = versionProperties.match(/^VERSION=(.+)$/m);

if (!versionMatch) {
  console.error("Missing VERSION in version.properties");
  process.exit(1);
}

const version = versionMatch[1].trim();
if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`Invalid semantic version: ${version}`);
  process.exit(1);
}

console.log(`Version source: ${version}`);

syncPackageJson(version);
syncTauriConfig(version);
syncCargoToml(version);

console.log("Version sync complete.");

function syncPackageJson(version) {
  const packageJsonPath = join(rootDir, "package.json");
  const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
  const previous = packageJson.version;

  packageJson.version = version;
  writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, "utf-8");
  console.log(`package.json: ${previous} -> ${version}`);
}

function syncTauriConfig(version) {
  const tauriConfigPath = join(rootDir, "src-tauri", "tauri.conf.json");
  const tauriConfig = JSON.parse(readFileSync(tauriConfigPath, "utf-8"));
  const previous = tauriConfig.version;

  tauriConfig.version = version;
  writeFileSync(tauriConfigPath, `${JSON.stringify(tauriConfig, null, 2)}\n`, "utf-8");
  console.log(`src-tauri/tauri.conf.json: ${previous} -> ${version}`);
}

function syncCargoToml(version) {
  const cargoTomlPath = join(rootDir, "src-tauri", "Cargo.toml");
  const cargoToml = readFileSync(cargoTomlPath, "utf-8");
  const previousMatch = cargoToml.match(/^version = "([^"]+)"/m);

  if (!previousMatch) {
    console.error("Missing package version in src-tauri/Cargo.toml");
    process.exit(1);
  }

  const nextCargoToml = cargoToml.replace(/^version = "[^"]+"/m, `version = "${version}"`);
  writeFileSync(cargoTomlPath, nextCargoToml, "utf-8");
  console.log(`src-tauri/Cargo.toml: ${previousMatch[1]} -> ${version}`);
}
