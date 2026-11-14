// Runs only inside the signature-verified, version-pinned DSH Electron runtime.
const fs = require('node:fs');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
async function main() {
  const base = process.argv[2];
  const request = JSON.parse(process.env.STOCK_PLUGIN_REQUEST);
  const resolve = createRequire(base + '/dsh-base/package.json');
  const packages = [];
  for (const name of request.packages) {
    const manifest = JSON.parse(fs.readFileSync(base + '/' + name + '/package.json', 'utf8'));
    if (manifest.name !== '@deepseek-ai/' + name || manifest.version !== request.version) throw Error('Package version mismatch');
    await import(pathToFileURL(resolve.resolve('@deepseek-ai/' + name)).href);
    packages.push({ name: manifest.name, version: manifest.version });
  }
  if (request.mcp) {
    const { probeServer } = await import(pathToFileURL(resolve.resolve('@deepseek-ai/dsh-mcp-client')).href);
    const result = await probeServer({}, {
      serverName: 'stock', transport: 'streamable-http', url: request.mcp.url,
      headers: process.env.STOCK_MCP_TOKEN ? { Authorization: 'Bearer ' + process.env.STOCK_MCP_TOKEN } : {},
      closeTimeoutMs: 2000, expandTemplates: false,
    }, { timeoutMs: 12000, maxPages: 5, maxToolNames: 128 });
    // Never return upstream diagnostics or headers to the UI/logs.
    if (!result.ok || result.truncated || !result.closeConfirmed || result.cleanupError !== undefined) throw Error('MCP connection or bounded tool discovery failed');
    return { packages, tools: result.toolNames };
  }
  return { packages, tools: [] };
}
main().then(value => process.stdout.write(JSON.stringify(value))).catch(() => {
  process.stdout.write(JSON.stringify({ error: 'Official module validation or MCP connection failed' }));
  process.exitCode = 1;
});
