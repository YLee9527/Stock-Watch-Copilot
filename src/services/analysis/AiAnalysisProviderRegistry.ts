import type { AiAnalysisProviderId } from "../../types/domain";
import type { StorageService } from "../storage/StorageService";
import type { AiAnalysisProvider } from "./AiAnalysisProvider";
import { OpenAiCompatibleAnalysisProvider } from "./providers/OpenAiCompatibleAnalysisProvider";

export class AiAnalysisProviderRegistry {
  private readonly providers = new Map<AiAnalysisProviderId, AiAnalysisProvider>();

  constructor(storage: StorageService, providers: AiAnalysisProvider[] = []) {
    [new OpenAiCompatibleAnalysisProvider(storage), ...providers].forEach((provider) => this.register(provider));
  }

  register(provider: AiAnalysisProvider): void {
    this.providers.set(provider.id, provider);
  }

  get(providerId: AiAnalysisProviderId): AiAnalysisProvider {
    const provider = this.providers.get(providerId);
    if (!provider) {
      throw new Error(`AI analysis provider is not registered: ${providerId}`);
    }

    return provider;
  }

  list(): AiAnalysisProvider[] {
    return Array.from(this.providers.values());
  }
}
