import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultAppState } from "../../data/defaultState";
const native = vi.hoisted(() => ({ enabled: true, invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => native.enabled, invoke: native.invoke }));
import { StorageService } from "./StorageService";

beforeEach(() => { native.enabled = true; native.invoke.mockReset(); });
describe("native bootstrap uses actual persisted business state", () => {
  it("initializes settings through the native guarded load and never displays unpersisted demo cards", async () => {
    native.invoke.mockResolvedValue({ state: null, legacyImported: false });
    const loaded = await new StorageService().loadBusinessState();
    expect(loaded.lanes).toEqual([]); expect(loaded.cards).toEqual([]);
    expect(native.invoke).toHaveBeenCalledExactlyOnceWith("load_business_state", { legacyState: null, initialSettings: createDefaultAppState().settings });
  });
  it("preserves returned real data and an explicitly empty board", async () => {
    const state = createDefaultAppState(); state.lanes = [{ ...state.lanes[0], name: "Persisted fixture" }]; state.cards = [state.cards[0]];
    native.invoke.mockResolvedValue({ state, legacyImported: false });
    const loaded = await new StorageService().loadBusinessState(); expect(loaded.lanes[0].name).toBe("Persisted fixture"); expect(loaded.cards.map(c => c.id)).toEqual(state.cards.map(c => c.id));
    native.invoke.mockResolvedValue({ state: { ...state, lanes: [], cards: [] }, legacyImported: false });
    const empty = await new StorageService().loadBusinessState(); expect(empty.lanes).toEqual([]); expect(empty.cards).toEqual([]);
  });
  it("retains browser-only demo behavior without native writes", async () => {
    native.enabled = false;
    const demo = await new StorageService().loadBusinessState(); expect(demo.cards.length).toBeGreaterThan(0); expect(native.invoke).not.toHaveBeenCalled();
  });
  it("surfaces native load failures instead of inventing a successful empty or demo state", async () => {
    native.invoke.mockRejectedValue(new Error("fixture storage failure"));
    await expect(new StorageService().loadBusinessState()).rejects.toThrow("fixture storage failure");
  });
});
