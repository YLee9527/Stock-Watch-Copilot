// Prefer a real security name over legacy market/code placeholders.
export function researchStockName(...candidates: (string | undefined)[]): string {
  const names = candidates.map(name => name?.trim()).filter((name): name is string => Boolean(name));
  return names.find(name => !/^(?:(?:CN:)?(?:SH|SZ|BJ)[\s:]*)?\d{6}$/i.test(name)) ?? names[0] ?? "";
}
