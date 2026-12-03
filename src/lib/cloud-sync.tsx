import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { dataSupabase } from "@/integrations/data-supabase/client";
import { useStore, type State } from "./store";
import { isEmptySnapshot, mergeSnapshots, sameSnapshot, toSnapshot, type Snapshot } from "./cloud-data";

const SYNCED_FLAG = "shared-data-joined-v2";
const LAST_KNOWN_KEY = "shared-data-last-known-v1";
// The existing store intentionally holds only records. Keep sync metadata here,
// including tombstones, so it survives reopening without changing that store.
const recordsOnly = ({ deletedIds: _deletedIds, ...records }: Snapshot): Snapshot => records;

const load = async (): Promise<{ snapshot: Snapshot; updatedAt: string } | null> => {
  const { data, error } = await dataSupabase.rpc("shared_get", { p_pin: null });
  if (error) throw error;
  if (data === null) return null;
  if (!data || typeof data.updated_at !== "string" || !data.data ||
    !["students", "tutanaklar", "attendance", "takrirler"].every((key) => Array.isArray(data.data[key]))) {
    throw new Error("Invalid shared snapshot");
  }
  return { snapshot: toSnapshot(data.data), updatedAt: data.updated_at };
};

/**
 * Keeps every device on one shared copy of the data, no sign-in needed.
 * Each save merges remote changes with edits since this device's last known copy.
 */
export function CloudSyncProvider({ children }: { children: ReactNode }) {
  const { all, replaceAll, ready } = useStore();
  const snapshot = useMemo(() => toSnapshot(all), [all]);
  const last = useRef<Snapshot | null>(null); // what the shared copy holds as far as we know
  const updatedAt = useRef<string | null>(null);
  const started = useRef(false);
  const pending = useRef(false);
  const saving = useRef(false);
  const current = useRef(snapshot);
  current.current = snapshot;
  const channel = useRef<ReturnType<typeof dataSupabase.channel> | null>(null);

  const apply = useCallback(
    (s: Snapshot, accepted = s) => {
      last.current = accepted;
      try { localStorage.setItem(LAST_KNOWN_KEY, JSON.stringify(accepted)); }
      catch (e) { console.warn("Paylaşılan veri geçmişi kaydedilemedi", e); }
      current.current = recordsOnly(s);
      replaceAll(s as unknown as State);
    },
    [replaceAll],
  );

  const save = useCallback(async (known: Snapshot | null = last.current) => {
    if (saving.current) return;
    saving.current = true;
    pending.current = true;
    try {
      // A failed fetch aborts the save: never write a stale whole-device copy.
      const res = await load();
      const local = current.current;
      const merged = mergeSnapshots(res?.snapshot ?? toSnapshot(null), local, known);
      const { data: version, error } = await dataSupabase.rpc("shared_save", { p_data: merged, p_pin: null });
      if (error) throw error;
      if (typeof version !== "string") throw new Error("Invalid shared save version");
      updatedAt.current = version;
      // Edits made while the RPC was running remain pending, rather than being
      // overwritten by its response. They use the saved result as their baseline.
      const next = sameSnapshot(current.current, local)
        ? merged : mergeSnapshots(merged, current.current, local);
      apply(next, merged);
      void channel.current?.send({ type: "broadcast", event: "changed", payload: {} })
        .then((status) => { if (status !== "ok") console.warn("Paylaşılan veri bildirimi gönderilemedi", status); })
        .catch((e) => console.warn("Paylaşılan veri bildirimi gönderilemedi", e));
    } finally {
      saving.current = false;
      pending.current = false;
    }
  }, [apply]);

  const pull = useCallback(async (checkVersion = false) => {
    if (pending.current) return;
    try {
      if (checkVersion) {
        const { data: version, error } = await dataSupabase.rpc("shared_version", { p_pin: null });
        if (error) throw error;
        if (version !== null && typeof version !== "string") throw new Error("Invalid shared version");
        if (version === updatedAt.current || pending.current) return;
      }
      const res = await load();
      if (!res || pending.current) return;
      const remote = res.snapshot;
      updatedAt.current = res.updatedAt;
      if (!sameSnapshot(remote, last.current)) apply(remote);
    } catch (e) {
      console.warn("Paylaşılan veriler alınamadı", e);
    }
  }, [apply]);

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    (async () => {
      try {
        const cached = localStorage.getItem(LAST_KNOWN_KEY);
        if (cached) {
          try { last.current = toSnapshot(JSON.parse(cached)); }
          catch (e) { console.warn("Paylaşılan veri geçmişi okunamadı", e); }
        }
        const res = await load();
        const local = current.current;
        const joined = localStorage.getItem(SYNCED_FLAG) === "1";
        if (!res) {
          if (!isEmptySnapshot(local) || last.current?.deletedIds) await save(last.current ?? toSnapshot(null));
          else last.current = local;
        } else {
          const remote = res.snapshot;
          updatedAt.current = res.updatedAt;
          const known = last.current;
          const next = joined && !known ? remote
            : mergeSnapshots(remote, local, known ?? toSnapshot(null));
          if (!sameSnapshot(next, remote)) await save(known ?? toSnapshot(null));
          else apply(remote);
        }
        localStorage.setItem(SYNCED_FLAG, "1");
      } catch (e) {
        console.warn("Paylaşılan veriler yüklenemedi", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Push local changes shortly after they happen.
  useEffect(() => {
    if (!ready || !last.current || sameSnapshot(snapshot, recordsOnly(last.current))) return;
    pending.current = true;
    const t = setTimeout(async () => {
      try {
        await save();
      } catch (e) {
        console.warn("Paylaşılan veriler kaydedilemedi", e);
      } finally {
        pending.current = saving.current || (!!last.current && !sameSnapshot(current.current, recordsOnly(last.current)));
      }
    }, 250);
    return () => clearTimeout(t);
  }, [snapshot, ready, save]);

  // Pick up other devices' changes.
  useEffect(() => {
    if (!ready) return;
    const ch = dataSupabase
      .channel("shared-data")
      .on("broadcast", { event: "changed" }, () => void pull())
      .subscribe();
    channel.current = ch;
    const visible = () => document.visibilityState === "visible";
    // Periodic check is a fallback only: once a minute, and only while the page is shown.
    const id = setInterval(() => {
      if (visible()) void pull(true);
    }, 60000);
    const onFocus = () => void pull(true);
    const onVisibility = () => {
      if (visible()) void pull(true);
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(id);
      channel.current = null;
      void dataSupabase.removeChannel(ch).catch((e) => console.warn("Paylaşılan veri kanalı kapatılamadı", e));
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [ready, pull]);

  return <>{children}</>;
}
