import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createUpdaterManifest, releaseUpdaterConfig } from "./updater.mjs";

const options = { repository: "owner/repo", version: "2.1.1", tag: "v2.1.1", notes: "Release notes" };
const assets = [
  "Guanyan-Desk_2.1.1_macos-arm64.app.tar.gz",
  "Guanyan-Desk_2.1.1_macos-x64.app.tar.gz",
  "Guanyan Desk_2.1.1_x64-setup.exe",
  "Guanyan Desk_2.1.1_x64_en-US.msi"
];
test("publishes per-architecture and per-installer update URLs only with matching signatures", t => {
  const dir = mkdtempSync(join(tmpdir(), "tauri-feed-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const asset of assets) writeFileSync(join(dir, asset), asset);
  assert.throws(() => createUpdaterManifest(dir, options), /Missing signature/);
  for (const asset of assets) writeFileSync(join(dir, asset + ".sig"), Buffer.from("untrusted comment: test fixture").toString("base64"));
  const manifest = createUpdaterManifest(dir, options);
  assert.match(manifest.platforms["darwin-aarch64"].url, /macos-arm64\.app\.tar\.gz$/);
  assert.match(manifest.platforms["darwin-x86_64"].url, /macos-x64\.app\.tar\.gz$/);
  assert.match(manifest.platforms["windows-x86_64-nsis"].url, /Guanyan%20Desk_2\.1\.1_x64-setup\.exe$/);
  assert.match(manifest.platforms["windows-x86_64-msi"].url, /\.msi$/);
  assert.throws(() => createUpdaterManifest(dir, { ...options, tag: "v2.1.0" }), /Invalid/);
  writeFileSync(join(dir, assets[2] + ".sig"), "invalid");
  assert.throws(() => createUpdaterManifest(dir, options), /Invalid Tauri signature file/);
});

test("release config enables artifact generation only with a public key", () => {
  const pubkey = Buffer.from("example").toString("base64");
  assert.throws(() => releaseUpdaterConfig("owner/repo", ""), /PUBLIC_KEY/);
  const config = releaseUpdaterConfig("owner/repo", pubkey);
  assert.equal(config.bundle.createUpdaterArtifacts, true);
  assert.equal(config.plugins.updater.pubkey, pubkey);
  assert.deepEqual(config.plugins.updater.endpoints, ["https://github.com/owner/repo/releases/latest/download/latest.json"]);
});
