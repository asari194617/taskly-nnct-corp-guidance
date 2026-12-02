import { afterEach, describe, expect, it, vi } from "vitest";
import { registerOfflineShell } from "../lib/offline-shell";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("public offline shell registration", () => {
  it("uses a root-scoped uncached worker", async () => {
    const register = vi.fn().mockResolvedValue({});
    vi.stubGlobal("navigator", {
      serviceWorker: { register, controller: {} },
    });
    expect(await registerOfflineShell()).toBe(true);
    expect(register).toHaveBeenCalledWith("/offline-worker.js", {
      scope: "/",
      updateViaCache: "none",
    });
  });
  it("degrades when unavailable or registration is denied", async () => {
    vi.stubGlobal("navigator", undefined);
    expect(await registerOfflineShell()).toBe(false);
    vi.stubGlobal("navigator", {});
    expect(await registerOfflineShell()).toBe(false);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        register: vi.fn().mockRejectedValue(new Error("blocked")),
      },
    });
    expect(await registerOfflineShell()).toBe(false);
  });
  it("requests that an active worker take control and waits for the controller", async () => {
    const postMessage = vi.fn();
    const workers = Object.assign(new EventTarget(), {
      register: vi.fn().mockResolvedValue({}),
      ready: Promise.resolve({ active: { postMessage } }),
      controller: null as object | null,
    });
    vi.stubGlobal("navigator", { serviceWorker: workers });
    const settled = vi.fn();
    const readiness = registerOfflineShell().then(settled);
    await vi.waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith("guidance:claim-client"),
    );
    expect(settled).not.toHaveBeenCalled();
    workers.controller = {};
    workers.dispatchEvent(new Event("controllerchange"));
    await readiness;
    expect(settled).toHaveBeenCalledWith(true);
  });
  it("does not hang readiness on an incomplete first installation", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", {
      serviceWorker: Object.assign(new EventTarget(), {
        register: vi.fn().mockResolvedValue({}),
        ready: new Promise(() => {}),
      }),
    });
    const ready = registerOfflineShell();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await ready).toBe(false);
  });
});
