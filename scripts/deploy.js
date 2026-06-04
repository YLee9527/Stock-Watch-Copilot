#!/usr/bin/env node

import { execSync } from "child_process";
import { readFileSync } from "fs";
import { createInterface } from "readline/promises";
import { stdin as input, stdout as output } from "process";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");

const colors = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  blue: "\x1b[34m",
  cyan: "\x1b[36m"
};

function log(message, color = "reset") {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function exec(command) {
  try {
    return execSync(command, {
      cwd: rootDir,
      encoding: "utf-8",
      stdio: "pipe"
    });
  } catch (error) {
    throw new Error(`Command failed: ${command}\n${error.message}`);
  }
}

async function confirm(message) {
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(`${message} (y/n): `);
    return answer === "y" || answer === "Y";
  } finally {
    rl.close();
  }
}

async function main() {
  log("\nStep 1: Read release version", "cyan");
  const versionPropertiesPath = join(rootDir, "version.properties");
  const versionProperties = readFileSync(versionPropertiesPath, "utf-8");
  const versionMatch = versionProperties.match(/^VERSION=(.+)$/m);

  if (!versionMatch) {
    log("Missing VERSION in version.properties", "red");
    process.exit(1);
  }

  const version = versionMatch[1].trim();
  log(`Version: v${version}`, "green");

  log("\nStep 2: Sync version files", "cyan");
  try {
    exec("pnpm sync-version");
    log("Version sync complete", "green");
  } catch (error) {
    log("Version sync failed", "red");
    log(error.message, "red");
    process.exit(1);
  }

  log("\nStep 3: Check git status", "cyan");
  try {
    const status = exec("git status --porcelain");
    if (status.trim()) {
      log("Files pending commit:", "yellow");
      log(status, "yellow");
    } else {
      log("No pending changes", "green");
    }
  } catch {
    log("Unable to read git status. Make sure this is a git repository.", "red");
    process.exit(1);
  }

  log("\nStep 4: Check branch", "cyan");
  const currentBranch = exec("git branch --show-current").trim();
  log(`Current branch: ${currentBranch || "(detached)"}`, "blue");

  if (currentBranch !== "main") {
    log("Warning: releases are expected to run from main.", "yellow");
    if (!(await confirm("Continue anyway?"))) {
      log("Deploy cancelled", "red");
      process.exit(1);
    }
  }

  log("\nStep 5: Check release tag", "cyan");
  try {
    const tagExists = exec(`git tag -l v${version}`).trim();
    if (tagExists) {
      log(`Tag v${version} already exists. Use another version or delete the existing tag.`, "red");
      process.exit(1);
    }
    log(`Tag v${version} is available`, "green");
  } catch {
    log("Unable to check tags. Make sure the git repository is healthy.", "red");
    process.exit(1);
  }

  log("\nStep 6: Commit release version files", "cyan");
  try {
    exec("git add version.properties package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock");
    exec(`git commit -m "chore: release version ${version}"`);
    log(`Commit created: chore: release version ${version}`, "green");
  } catch (error) {
    if (error.message.includes("nothing to commit")) {
      log("No release file changes to commit", "yellow");
    } else {
      log("Commit failed", "red");
      log(error.message, "red");
      process.exit(1);
    }
  }

  log("\nStep 7: Push branch", "cyan");
  try {
    exec("git push");
    log("Branch push complete", "green");
  } catch (error) {
    log("Branch push failed", "red");
    log(error.message, "red");
    process.exit(1);
  }

  log("\nStep 8: Create release tag", "cyan");
  try {
    exec(`git tag -a v${version} -m "Release version ${version}"`);
    log(`Tag created: v${version}`, "green");
  } catch (error) {
    log("Tag creation failed", "red");
    log(error.message, "red");
    process.exit(1);
  }

  log("\nStep 9: Push release tag", "cyan");
  try {
    exec(`git push origin v${version}`);
    log(`Tag pushed: v${version}`, "green");
    log("\nDeploy complete.", "green");
    log(`Version: v${version}`, "blue");
    log(`Branch: ${currentBranch || "(detached)"}`, "blue");
    log(`Tag: v${version}`, "blue");
  } catch (error) {
    log("Tag push failed", "red");
    log(error.message, "red");
    log(`Tag was created locally. You can push it manually with: git push origin v${version}`, "yellow");
    process.exit(1);
  }
}

main().catch((error) => {
  log(`\nDeploy failed: ${error.message}`, "red");
  process.exit(1);
});
