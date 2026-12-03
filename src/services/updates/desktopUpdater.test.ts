import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  invoke: vi.fn(),
  relaunch: vi.fn()
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: mocks.invoke }));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "2.1.0" }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: mocks.relaunch }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: mocks.check }));

beforeEach(() => { vi.resetModules(); vi.resetAllMocks(); });

describe("desktop updater", () => {
  it("checks once and downloads before the separately requested install", async () => {
    mocks.invoke.mockResolvedValue(true);
    const candidate = { version: "2.1.1", download: vi.fn(), install: vi.fn(), close: vi.fn().mockResolvedValue(undefined) };
    mocks.check.mockResolvedValue(candidate);
    const updater = await import("./desktopUpdater");
    expect(await Promise.all([updater.checkDesktopUpdateOnStartup(), updater.checkDesktopUpdateOnStartup()])).toEqual([true, true]);
    expect(mocks.check).toHaveBeenCalledTimes(1);
    await updater.installDesktopUpdate();
    expect(candidate.install).not.toHaveBeenCalled();
    await updater.downloadDesktopUpdate();
    expect(candidate.download).toHaveBeenCalledTimes(1);
    expect(candidate.install).not.toHaveBeenCalled();
    await updater.installDesktopUpdate();
    expect(candidate.install).toHaveBeenCalledTimes(1);
    expect(mocks.relaunch).toHaveBeenCalledTimes(1);
  });

  it("skips background checks in unsigned builds and suppresses prereleases", async () => {
    mocks.invoke.mockResolvedValue(false);
    const updater = await import("./desktopUpdater");
    expect(await updater.checkDesktopUpdateOnStartup()).toBe(false);
    expect(mocks.check).not.toHaveBeenCalled();
    const close = vi.fn();
    mocks.check.mockResolvedValue({ version: "2.2.0-rc.1", close });
    expect(await updater.checkDesktopUpdate()).toBe(false);
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps a rejected download away from the installer and allows retry", async () => {
    const candidate = {
      version: "2.1.1", download: vi.fn().mockRejectedValueOnce(new Error("Bad signature")),
      install: vi.fn(), close: vi.fn().mockResolvedValue(undefined)
    };
    mocks.check.mockResolvedValue(candidate);
    const updater = await import("./desktopUpdater");
    await updater.checkDesktopUpdate();
    await updater.downloadDesktopUpdate();
    await updater.installDesktopUpdate();
    expect(candidate.install).not.toHaveBeenCalled();
    await updater.downloadDesktopUpdate();
    await updater.installDesktopUpdate();
    expect(candidate.install).toHaveBeenCalledOnce();
  });
});
