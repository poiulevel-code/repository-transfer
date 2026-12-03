import { dataSupabase } from "@/integrations/data-supabase/client";

export const VAPID_PUBLIC_KEY = "BMsxB2Dv5vl1vyr3HShIOo9tD6ABCSsotcw9HLMF88JEpzthj9TCMEcQJJMnL-EIe1bonRH1zWLjHbMD6kb5tfI";

export function base64UrlToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const decoded = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

// Push-only worker: no page caching, installability, or automatic registration.
export async function getPushNotificationStatus(): Promise<string> {
  try {
    if (!("Notification" in window)) return "Bildirimler kapalı";
    if (Notification.permission === "denied") return "İzin verilmedi";
    if (Notification.permission !== "granted" || !("serviceWorker" in navigator)) {
      return "Bildirimler kapalı";
    }
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return subscription ? "Bildirimler açık" : "Bildirimler kapalı";
  } catch (error) {
    console.warn(error);
    return "Bildirimler kapalı";
  }
}

export async function enablePushNotifications(): Promise<string> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return "Bu telefon bildirimi desteklemiyor";
  }
  try {
    if (await Notification.requestPermission() !== "granted") return "İzin verilmedi";
    await navigator.serviceWorker.register("/sw.js");
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription()
      ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToUint8Array(VAPID_PUBLIC_KEY),
      });
    const keys = subscription.toJSON().keys;
    const p256dh = keys?.["p256dh"];
    const auth = keys?.["auth"];
    if (!p256dh || !auth) throw new Error("Push subscription keys missing");
    const { error } = await dataSupabase.rpc("push_subscribe", {
      p_endpoint: subscription.endpoint,
      p_p256dh: p256dh,
      p_auth: auth,
    });
    if (error) {
      console.warn(error);
      return "Kaydedilemedi, tekrar deneyin";
    }
    return "Bildirimler açık";
  } catch (error) {
    console.warn(error);
    return "Kaydedilemedi, tekrar deneyin";
  }
}