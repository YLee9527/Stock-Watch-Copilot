// App policy is enforced by DSH's execution guard, including child-agent calls.
export const name = 'stock-research-policy';
export const inject = ['tools'];
export async function apply(ctx, config) {
  const allowed = new Set(config.allowed);
  const deadline = Date.now() + 16000;
  while ((config.mcpTools ?? []).some(name => !ctx.tools.get(name))) {
    if (Date.now() >= deadline) throw Error('Configured MCP tools did not become ready');
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  let delegations = 0;
  let workflows = 0;
  ctx.tools.guard(exec => {
    if (!allowed.has(exec.name)) return 'This tool is not enabled for this research run.';
    if (['subagent', 'subagent_fork'].includes(exec.name) && ++delegations > 6) return 'Research delegation limit reached (6).';
    if (exec.name === 'workflow' && ++workflows > 1) return 'Research workflow limit reached (1).';
  });
  // Headless cannot submit a model request until the execution policy is ready.
  ctx.provide('stockResearchPolicy', true);
}
