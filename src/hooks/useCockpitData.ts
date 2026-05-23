import { useCallback, useEffect, useMemo, useState } from "react";
import { loadCockpitData, saveCockpitHolding, saveCockpitTradePlan } from "../services/cockpitService";
import type { CockpitDataState, HoldingInput, TradePlanInput } from "../services/cockpitServiceTypes";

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
  }), [refresh]);

  return {
    data: state,
    loading,
    ...actions,
  };
}
