import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addCockpitWatchItem,
  archiveCockpitTradePlan,
  loadCockpitData,
  removeCockpitHolding,
  removeCockpitWatchCondition,
  removeCockpitWatchItem,
  saveCockpitFeedback,
  saveCockpitHolding,
  saveCockpitTradePlan,
  saveCockpitWatchCondition,
  saveCockpitWatchGroup,
  updateCockpitProviderSettings,
} from "../services/cockpitService";
import type { ProviderSettings } from "../domain/types";
import { testAiProvider } from "../services/aiService";
import type { CockpitDataState, HoldingInput, TradePlanInput, WatchConditionInput, WatchGroupInput, WatchItemInput } from "../services/cockpitServiceTypes";

export function useCockpitData() {
  const [selectedSymbol, setSelectedSymbol] = useState("sz002463");
  const [state, setState] = useState<CockpitDataState | undefined>();
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    const next = await loadCockpitData(selectedSymbol);
    setState(next);
    setLoading(false);
  }, [selectedSymbol]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadCockpitData(selectedSymbol)
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSymbol]);

  const actions = useMemo(() => ({
    refresh,
    selectSymbol: setSelectedSymbol,
    saveHolding: async (input: HoldingInput) => {
      await saveCockpitHolding(input);
      await refresh();
    },
    saveTradePlan: async (input: TradePlanInput) => {
      await saveCockpitTradePlan(input);
      await refresh();
    },
    archiveTradePlan: async (id: string) => {
      await archiveCockpitTradePlan(id);
      await refresh();
    },
    deleteHolding: async (id: string) => {
      await removeCockpitHolding(id);
      await refresh();
    },
    addWatchItem: async (input: WatchItemInput) => {
      await addCockpitWatchItem(input);
      await refresh();
    },
    removeWatchItem: async (id: string) => {
      await removeCockpitWatchItem(id);
      await refresh();
    },
    saveWatchGroup: async (input: WatchGroupInput) => {
      await saveCockpitWatchGroup(input);
      await refresh();
    },
    saveWatchCondition: async (input: WatchConditionInput) => {
      await saveCockpitWatchCondition(input);
      await refresh();
    },
    removeWatchCondition: async (id: string) => {
      await removeCockpitWatchCondition(id);
      await refresh();
    },
    updateProviderSettings: async (settings: ProviderSettings) => {
      await updateCockpitProviderSettings(settings);
      await refresh();
    },
    testAiProvider: async (settings: ProviderSettings) => testAiProvider(settings),
    saveFeedback: async (targetType: string, targetId: string, feedbackType: string, note?: string) => {
      await saveCockpitFeedback(targetType, targetId, feedbackType, note);
      await refresh();
    },
  }), [refresh]);

  return {
    data: state,
    loading,
    ...actions,
  };
}
