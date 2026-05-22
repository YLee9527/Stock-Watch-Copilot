import { disclaimer, events, focusItems, holdings, quotes } from "../mocks/marketMock";
import { providerRegistry } from "../providers/providerRegistry";

export function getCockpitSnapshot() {
  return {
    disclaimer,
    events,
    focusItems,
    holdings,
    quotes,
    providers: providerRegistry.all().map((provider) => ({
      id: provider.id,
      displayName: provider.displayName,
      capabilities: provider.capabilities,
    })),
  };
}
