import { uploadPublicUserImage } from "@/lib/imageUploads";

/** For the file picker. Phone cameras that save HEIC are converted to JPEG by the browser when picked. */
export const EATERY_IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";

/**
 * Uploads a photo for an eatery (menu item, logo or cover) and returns its public address.
 * Files go in the signed-in user's own folder; the storage rules allow nothing else.
 */
export async function uploadEateryImage(userId: string, file: File, kind: "menu" | "logo" | "cover"): Promise<string> {
  return uploadPublicUserImage(userId, file, "eatery-images", kind);
}
