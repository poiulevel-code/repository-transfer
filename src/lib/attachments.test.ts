import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFile, getUploadStatus, MIGRATED_KEY, migrateAttachments, prepareFile, registerRefs, syncAttachments, uploadLocalFile, type StoredFile } from "./attachments";

const storage = vi.hoisted(() => ({ upload: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/data-supabase/client", () => ({ dataSupabase: { storage } }));

const local = new Map<string, StoredFile>();
function request(result: unknown) {
  const req = { result, onsuccess: null as (() => void) | null };
  queueMicrotask(() => req.onsuccess?.());
  return req;
}

beforeEach(() => {
  vi.clearAllMocks();
  local.clear();
  localStorage.clear();
  registerRefs([]);
  storage.from.mockReturnValue({ upload: storage.upload });
  storage.upload.mockResolvedValue({ error: null });
  vi.stubGlobal("indexedDB", { open: () => request({ transaction: () => ({ objectStore: () => ({ get: (id: string) => request(local.get(id)) }) }) }) });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const photo = () => ({ name: "original.png", type: "image/png", blob: new Blob(["photo"], { type: "image/png" }) });

describe("tutanak storage upload and migration", () => {
  it("uploads to the existing bucket with a random extensionless name and all metadata", async () => {
    local.set("photo", photo());
    const ref = await uploadLocalFile("photo");
    expect(storage.from).toHaveBeenCalledWith("tutanak-dosyalari");
    expect(storage.upload).toHaveBeenCalledWith(expect.stringMatching(/^f_[a-z0-9]{6,40}$/), local.get("photo")?.blob, { contentType: "image/png", upsert: false });
    expect(ref).toEqual({ id: "photo", storageName: expect.stringMatching(/^f_[a-z0-9]{6,40}$/), name: "original.png", mime: "image/png", size: 5 });
    expect(await getFile("photo")).toEqual(photo());
  });

  it("retains the original file and metadata when local export preparation shrinks a photo", async () => {
    const original = new File(["original-image"], "original.webp", { type: "image/webp" });
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 2000, height: 1000 }));
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["small"], { type: "image/jpeg" })));
    local.set("prepared", await prepareFile(original));
    const ref = await uploadLocalFile("prepared");
    expect(storage.upload).toHaveBeenCalledWith(expect.any(String), original, { contentType: "image/webp", upsert: false });
    expect(ref).toMatchObject({ name: "original.webp", mime: "image/webp", size: 14 });
    expect(local.get("prepared")?.type).toBe("image/jpeg");
  });

  it("keeps local data and an error status on failure, then retries successfully", async () => {
    local.set("retry", photo());
    storage.upload.mockResolvedValueOnce({ error: new Error("offline") });
    expect(await uploadLocalFile("retry")).toBeNull();
    expect(getUploadStatus("retry")).toBe("error");
    expect(await getFile("retry")).toEqual(photo());
    expect(await uploadLocalFile("retry")).toMatchObject({ id: "retry", name: "original.png" });
    expect(getUploadStatus("retry")).toBeUndefined();
    expect(local.has("retry")).toBe(true);
  });

  it("shows uploading while the request is pending and shares concurrent uploads", async () => {
    local.set("pending", photo());
    let finish: ((value: { error: null }) => void) | undefined;
    storage.upload.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const first = uploadLocalFile("pending");
    const second = uploadLocalFile("pending");
    expect(second).toBe(first);
    await vi.waitFor(() => expect(getUploadStatus("pending")).toBe("uploading"));
    finish?.({ error: null });
    await first;
    expect(storage.upload).toHaveBeenCalledTimes(1);
  });

  it("migrates each local-only attachment once and skips completed migration", async () => {
    local.set("old", photo());
    const save = vi.fn();
    await migrateAttachments([{ id: "t", photoId: "old" }], save);
    expect(save).toHaveBeenCalledWith("t", expect.objectContaining({ id: "old", name: "original.png" }));
    expect(localStorage.getItem(MIGRATED_KEY)).toBe("1");
    await migrateAttachments([{ id: "t", photoId: "old" }], save);
    expect(storage.upload).toHaveBeenCalledTimes(1);
  });

  it("does not mark a failed migration complete and preserves its pending reference", async () => {
    local.set("failed", photo());
    storage.upload.mockResolvedValue({ error: new Error("offline") });
    const save = vi.fn();
    await migrateAttachments([{ id: "t", docId: "failed" }], save);
    expect(localStorage.getItem(MIGRATED_KEY)).toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(local.has("failed")).toBe(true);
  });

  it("never uploads an attachment that already has a storage reference", async () => {
    local.set("done", photo());
    const ref = { id: "done", storageName: "f_abcdef", name: "original.png", mime: "image/png", size: 5 };
    await syncAttachments([{ id: "t", photoId: "done", files: { done: ref } }], vi.fn());
    expect(storage.upload).not.toHaveBeenCalled();
  });
});