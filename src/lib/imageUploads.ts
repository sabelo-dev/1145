import { supabase } from "@/integrations/supabase/client";

const MAX_SIDE = 1400;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

export const USER_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

type UserImageBucket = "eatery-images" | "service-listing-images";
type UserImageKind = "menu" | "logo" | "cover" | "listing";

async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 600 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.84));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  }
}

export async function uploadPublicUserImage(
  userId: string,
  file: File,
  bucket: UserImageBucket,
  kind: UserImageKind,
): Promise<string> {
  if (!ACCEPTED.includes(file.type)) throw new Error("Choose a JPEG, PNG or WebP image.");
  if (file.size > 20 * 1024 * 1024) throw new Error("That photo is too large. Choose one under 20 MB.");

  const image = await shrink(file);
  if (image.size > MAX_UPLOAD_BYTES) throw new Error("That photo is too large even after resizing. Try a smaller one.");

  const extension = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg";
  const path = `${userId}/${kind}-${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from(bucket).upload(path, image, {
    contentType: image.type || "image/jpeg",
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) {
    throw new Error(/bucket/i.test(error.message)
      ? "Photo uploads aren't switched on yet. Paste a photo link instead, or try again later."
      : `Couldn't upload the photo: ${error.message}`);
  }
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
