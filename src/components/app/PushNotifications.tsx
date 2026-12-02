import { useState } from "react";
import { Button } from "@/components/ui/button";
import { enablePushNotifications } from "@/lib/push-notifications";

export function PushNotifications() {
  const [status, setStatus] = useState("Bildirimler kapalı");
  const [pending, setPending] = useState(false);

  async function enable() {
    setPending(true);
    setStatus("İzin bekleniyor…");
    try {
      setStatus(await enablePushNotifications());
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="notifications-title">
      <h3 id="notifications-title" className="font-serif text-lg font-bold">Bildirimler</h3>
      <Button className="mt-3" disabled={pending} onClick={() => void enable()}>Bildirimleri aç</Button>
      <p role="status" className="mt-2 text-sm text-muted-foreground">{status}</p>
    </section>
  );
}