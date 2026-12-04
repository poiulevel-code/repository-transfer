import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { studentPhotoUrl, uploadStudentPhoto } from "./student-photo";

const storage = vi.hoisted(() => ({ upload: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/data-supabase/client", () => ({ dataSupabase: { storage } }));

const close = vi.fn();
const drawImage = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  storage.from.mockReturnValue({ upload: storage.upload });
  storage.upload.mockResolvedValue({ error: null });
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 1600, height: 800, close }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(new Blob(["small"], { type: "image/jpeg" })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("student profile photos", () => {
  it("compresses to 800px JPEG and uploads with an extensionless random name", async () => {
    const file = new File(["portrait"], "portrait.png", { type: "image/png" });
    const photo = await uploadStudentPhoto(file);
    expect(photo.storageName).toMatch(/^f_[a-z0-9]{6,40}$/);
    expect(photo).toEqual({ storageName: photo.storageName, mime: "image/jpeg" });
    expect(storage.from).toHaveBeenCalledWith("talebe-fotograflari");
    expect(storage.upload).toHaveBeenCalledWith(photo.storageName, expect.any(Blob), { contentType: "image/jpeg", upsert: false });
    expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(expect.any(Function), "image/jpeg", 0.8);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 800, 400);
    expect(close).toHaveBeenCalled();
    expect(studentPhotoUrl(photo.storageName)).toBe(`https://kffctbplkosetmbboxxv.supabase.co/storage/v1/object/public/talebe-fotograflari/${photo.storageName}`);
  });

  it("rejects files over 5 MB before compression or upload", async () => {
    const file = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "large.jpg", { type: "image/jpeg" });
    await expect(uploadStudentPhoto(file)).rejects.toThrow("Fotoğraf çok büyük");
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("does not return a student change when storage upload fails", async () => {
    storage.upload.mockResolvedValue({ error: new Error("offline") });
    const file = new File(["portrait"], "portrait.webp", { type: "image/webp" });
    await expect(uploadStudentPhoto(file)).rejects.toThrow("offline");
  });
});
