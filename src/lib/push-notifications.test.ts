import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { base64UrlToUint8Array, enablePushNotifications, VAPID_PUBLIC_KEY } from "./push-notifications";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/data-supabase/client", () => ({ dataSupabase: { rpc } }));

const requestPermission = vi.fn();
const subscribe = vi.fn();
const getSubscription = vi.fn();
const register = vi.fn();
const subscription = { endpoint: "https://push.example.test/subscription", toJSON: () => ({ keys: { p256dh: "public-key", auth: "auth-key" } }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("Notification", { requestPermission });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("navigator", { serviceWorker: { register, ready: Promise.resolve({ pushManager: { subscribe, getSubscription } }) } });
  requestPermission.mockResolvedValue("granted");
  register.mockResolvedValue({});
  getSubscription.mockResolvedValue(null);
  subscribe.mockResolvedValue(subscription);
  rpc.mockResolvedValue({ error: null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("notification opt-in", () => {
  it("decodes the exact supplied VAPID key", () => {
    const key = "BMsxB2Dv5vl1vyr3HShIOo9tD6ABCSsotcw9HLMF88JEpzthj9TCMEcQJJMnL-EIe1bonRH1zWLjHbMD6kb5tfI";
    expect(VAPID_PUBLIC_KEY).toBe(key);
    const bytes = base64UrlToUint8Array(key);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.length).toBe(65);
    expect(btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")).toBe(key);
  });
  it("subscribes and saves only endpoint and subscription keys through the external client", async () => {
    await enablePushNotifications();
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(register).toHaveBeenCalledWith("/sw.js");
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: base64UrlToUint8Array(VAPID_PUBLIC_KEY) });
    expect(rpc).toHaveBeenCalledWith("push_subscribe", { p_endpoint: subscription.endpoint, p_p256dh: "public-key", p_auth: "auth-key" });
  });
  it("reuses an existing subscription", async () => {
    getSubscription.mockResolvedValue(subscription);
    await enablePushNotifications();
    expect(subscribe).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledOnce();
  });
  it("never registers or saves when permission is denied", async () => {
    requestPermission.mockResolvedValue("denied");
    await enablePushNotifications();
    expect(register).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it.each(["serviceWorker", "PushManager"])("never requests permission when %s is unsupported", async (missing) => {
    if (missing === "serviceWorker") vi.stubGlobal("navigator", {});
    else Reflect.deleteProperty(window, "PushManager");
    await enablePushNotifications();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("warns on RPC failure and reuses the subscription when retrying", async () => {
    const error = { message: "save failed" };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    rpc.mockResolvedValueOnce({ error });
    getSubscription.mockResolvedValue(subscription);
    await enablePushNotifications();
    expect(warn).toHaveBeenCalledWith(error);
    await enablePushNotifications();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(subscribe).not.toHaveBeenCalled();
  });
});