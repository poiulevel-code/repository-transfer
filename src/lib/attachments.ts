// Tutanak attachments (photo evidence, signed document) live in IndexedDB, not localStorage,
// because localStorage only holds ~5 MB and photos would fill it quickly.
const DB = "kuran-kursu-files";
const STORE = "files";

export type StoredFile = { name: string; type: string; blob: Blob; source?: { name: string; type: string; blob: Blob } };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const putFile = (id: string, f: StoredFile) => tx("readwrite", (s) => s.put(f, id));
const getLocal = (id: string) => tx<StoredFile | undefined>("readonly", (s) => s.get(id));
/** Local copy, falling back to the uploaded copy in storage. */
export const getFile = (id: string): Promise<StoredFile | undefined> => getFileAny(id);
export const deleteFile = (id: string) => tx("readwrite", (s) => s.delete(id)).catch(() => undefined);
export const listFileIds = () => tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys());

export const newFileId = () => `f_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Shrinks photos to max 1600px JPEG so many tutanaks fit on the phone. Non-images pass through. */
export async function prepareFile(file: File): Promise<StoredFile> {
  if (!file.type.startsWith("image/") || file.type === "image/gif") return { name: file.name, type: file.type, blob: file };
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.8));
    if (!blob) throw new Error("toBlob failed");
    return { name: file.name.replace(/\.\w+$/, "") + ".jpg", type: "image/jpeg", blob, source: { name: file.name, type: file.type, blob: file } };
  } catch {
    return { name: file.name, type: file.type, blob: file };
  }
}

const toDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

/** For backups: every stored file as a data URL. */
export async function exportFiles(ids: string[]) {
  const out: Record<string, { name: string; type: string; data: string }> = {};
  for (const id of ids) {
    const f = await getFile(id).catch(() => undefined);
    if (f) out[id] = { name: f.name, type: f.type, data: await toDataUrl(f.blob) };
  }
  return out;
}

export async function importFiles(files: Record<string, { name: string; type: string; data: string }> | undefined) {
  if (!files) return;
  for (const [id, f] of Object.entries(files)) {
    const blob = await (await fetch(f.data)).blob();
    await putFile(id, { name: f.name, type: f.type, blob });
  }
}

// ---- Cloud storage (shared data project) ----
// Files are uploaded to the "tutanak-dosyalari" bucket; the tutanak keeps { id, storageName, name, mime, size }.
// The local IndexedDB copy is kept as a cache and as the fallback when an upload fails.
export type FileRef = { id: string; storageName: string; name: string; mime: string; size: number };

export const BUCKET = "tutanak-dosyalari";
export const STORAGE_BASE = "https://kffctbplkosetmbboxxv.supabase.co/storage/v1/object/public/tutanak-dosyalari/";
export const publicFileUrl = (storageName: string) => STORAGE_BASE + storageName;

const NAME_RE = /^f_[a-z0-9]{6,40}$/;
export const isValidStorageName = (n: string) => NAME_RE.test(n);

/** "f_" + 24 random lowercase letters/digits, no extension (the storage policy only accepts this shape). */
export function newStorageName(rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  return "f_" + Array.from(rand(24), (b) => abc[b % abc.length]).join("");
}

/** Remote references known to this device, so getFile can fall back to the stored copy. */
const remote = new Map<string, FileRef>();
export function registerRefs(refs: FileRef[]) {
  remote.clear();
  for (const r of refs) remote.set(r.id, r);
}
export const getFileRef = (id: string) => remote.get(id);

/** Local copy first, then the uploaded copy. */
export async function getFileAny(id: string): Promise<StoredFile | undefined> {
  const local = await getLocal(id).catch(() => undefined);
  if (local) return local;
  const ref = remote.get(id);
  if (!ref) return undefined;
  const res = await fetch(publicFileUrl(ref.storageName));
  if (!res.ok) return undefined;
  const blob = await res.blob();
  return { name: ref.name, type: ref.mime, blob: new Blob([blob], { type: ref.mime }) };
}

// Small per-file status for the UI ("Yükleniyor…" / error), never blocking.
export type UploadStatus = "uploading" | "error";
const status = new Map<string, UploadStatus>();
const listeners = new Set<() => void>();
const setStatus = (id: string, s: UploadStatus | null) => {
  if (s) status.set(id, s); else status.delete(id);
  listeners.forEach((l) => l());
};
export const getUploadStatus = (id: string) => status.get(id);
export const subscribeUploads = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const inFlight = new Map<string, Promise<FileRef | null>>();

/** Uploads one locally stored file. Returns the reference, or null on failure (local copy is never removed). */
export function uploadLocalFile(id: string): Promise<FileRef | null> {
  const existing = inFlight.get(id);
  if (existing) return existing;
  const task = performUpload(id).finally(() => { inFlight.delete(id); });
  inFlight.set(id, task);
  return task;
}

async function performUpload(id: string): Promise<FileRef | null> {
  const f = await getLocal(id).catch(() => undefined);
  if (!f) return null;
  setStatus(id, "uploading");
  try {
    const { dataSupabase } = await import("@/integrations/data-supabase/client");
    const storageName = newStorageName();
    const source = f.source ?? f;
    const mime = source.type || source.blob.type || "application/octet-stream";
    const { error } = await dataSupabase.storage.from(BUCKET).upload(storageName, source.blob, { contentType: mime, upsert: false });
    if (error) throw error;
    setStatus(id, null);
    return { id, storageName, name: source.name, mime, size: source.blob.size };
  } catch (e) {
    console.warn("Dosya yüklenemedi, daha sonra tekrar denenecek", e);
    setStatus(id, "error");
    return null;
  }
}

type WithFiles = { id: string; photoId?: string | undefined; docId?: string | undefined; studentPhotoId?: string | undefined; files?: Record<string, FileRef> | undefined };

/** Attachment ids of a tutanak that have no storage reference yet. */
export function pendingFileIds(t: WithFiles): string[] {
  return [...new Set([t.photoId, t.docId, t.studentPhotoId].filter((x): x is string => typeof x === "string" && Boolean(x) && !t.files?.[x]))];
}

export const MIGRATED_KEY = "kuran-kursu-files-migrated-v1";

/** Uploads every attachment that exists only locally; safe to run repeatedly (retries failed ones). */
export async function syncAttachments(tutanaklar: WithFiles[], save: (tutanakId: string, ref: FileRef) => void) {
  let failed = false;
  for (const t of tutanaklar) {
    for (const id of pendingFileIds(t)) {
      const local = await getLocal(id).catch(() => undefined);
      if (!local) continue; // lives on another device
      const ref = await uploadLocalFile(id);
      if (ref) save(t.id, ref); else failed = true;
    }
  }
  return !failed;
}

/** Completed migration is skipped on later starts; failed files remain eligible for retry. */
export async function migrateAttachments(tutanaklar: WithFiles[], save: (tutanakId: string, ref: FileRef) => void) {
  if (localStorage.getItem(MIGRATED_KEY) === "1") return;
  if (await syncAttachments(tutanaklar, save)) {
    try { localStorage.setItem(MIGRATED_KEY, "1"); } catch { /* keep local data */ }
  }
}
