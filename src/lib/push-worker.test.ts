import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

function worker(windows: Array<{ url: string; focus: () => Promise<void> }> = []) {
  const handlers = new Map<string, (event: unknown) => void>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    URL,
    self: {
      addEventListener: (type: string, handler: (event: unknown) => void) => handlers.set(type, handler),
      location: { origin: "https://app.example.test" },
      registration: { showNotification },
      clients: { matchAll: vi.fn().mockResolvedValue(windows), openWindow },
    },
  });
  async function dispatch(type: string, fields: object) {
    const waitUntil = vi.fn();
    const handler = handlers.get(type);
    if (!handler) throw new Error(`Missing ${type} handler`);
    handler({ ...fields, waitUntil });
    const promise: unknown = waitUntil.mock.calls[0]?.[0];
    await promise;
  }
  return { handlers, showNotification, openWindow, dispatch };
}

describe("push-only worker", () => {
  it("shows the supplied title/body with the required icons and tag, without caching pages", async () => {
    const sw = worker();
    await sw.dispatch("push", { data: { json: () => ({ title: "Namaz vakti", body: "Vakit geldi" }) } });
    expect(sw.showNotification).toHaveBeenCalledWith("Namaz vakti", { body: "Vakit geldi", icon: "/icon-180.png", badge: "/icon-180.png", tag: "siec-prayer" });
    expect([...sw.handlers.keys()]).toEqual(["push", "notificationclick"]);
  });
  it("closes the notification and focuses an existing home window", async () => {
    const focus = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn();
    const sw = worker([{ url: "https://app.example.test/", focus }]);
    await sw.dispatch("notificationclick", { notification: { close } });
    expect(close).toHaveBeenCalledOnce();
    expect(focus).toHaveBeenCalledOnce();
    expect(sw.openWindow).not.toHaveBeenCalled();
  });
  it("opens home when there is no existing home window", async () => {
    const sw = worker();
    await sw.dispatch("notificationclick", { notification: { close: vi.fn() } });
    expect(sw.openWindow).toHaveBeenCalledWith("/");
  });
});