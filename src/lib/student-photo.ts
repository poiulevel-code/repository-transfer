import { newStorageName } from "./attachments";

export type StudentPhoto = { storageName: string; mime: string };

export const STUDENT_PHOTO_BUCKET = "talebe-fotograflari";
export const STUDENT_PHOTO_MAX_SIZE = 5 * 1024 * 1024;
const STORAGE_BASE = "https://kffctbplkosetmbboxxv.supabase.co/storage/v1/object/public/talebe-fotograflari/";
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export const studentPhotoUrl = (storageName: string) => STORAGE_BASE + storageName;

async function compressPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
    if (!blob) throw new Error("Photo compression failed");
    return blob;
  } finally {
    bitmap.close();
  }
}

/** Compresses and uploads a profile photo; the caller changes the student only after this resolves. */
export async function uploadStudentPhoto(file: File): Promise<StudentPhoto> {
  if (file.size > STUDENT_PHOTO_MAX_SIZE) throw new Error("Fotoğraf çok büyük");
  if (!IMAGE_TYPES.has(file.type)) throw new Error("Yalnızca JPG, PNG veya WebP");
  const blob = await compressPhoto(file);
  const storageName = newStorageName();
  const { dataSupabase } = await import("@/integrations/data-supabase/client");
  const { error } = await dataSupabase.storage.from(STUDENT_PHOTO_BUCKET).upload(storageName, blob, {
    contentType: "image/jpeg",
    upsert: false,
  });
  if (error) throw error;
  return { storageName, mime: "image/jpeg" };
}
