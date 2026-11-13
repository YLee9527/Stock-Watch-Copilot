import { expect, it, vi } from "vitest";
import { connectFloatingSnapshots, floatingVisibilityGate } from "./floatingConnection";

it("requests the first snapshot only after the listener is registered", async () => {
  let register!: (handler: () => void) => void;
  const pending = new Promise<() => void>(resolve => { register = resolve; });
  const request = vi.fn(async () => {}), unlisten = vi.fn();
  const disconnect = connectFloatingSnapshots(() => pending, request, vi.fn());
  expect(request).not.toHaveBeenCalled();
  register(unlisten);
  await pending;
  expect(request).toHaveBeenCalledOnce();
  disconnect();
  expect(unlisten).toHaveBeenCalledOnce();
});
it("disposes late registration without sending a request after unmount", async () => {
  let register!: (handler: () => void) => void;
  const pending = new Promise<() => void>(resolve => { register = resolve; });
  const request = vi.fn(async () => {}), unlisten = vi.fn();
  connectFloatingSnapshots(() => pending, request, vi.fn())();
  register(unlisten);
  await pending;
  expect(request).not.toHaveBeenCalled();
  expect(unlisten).toHaveBeenCalledOnce();
});
it("keeps live expanded state when an older query resolves as hidden", () => {
  const set = vi.fn(), gate = floatingVisibilityGate(set);
  gate.event(true);
  gate.initial(false);
  expect(set.mock.calls).toEqual([[true]]);
  gate.dispose();
  gate.event(false);
  expect(set).toHaveBeenCalledOnce();
});
