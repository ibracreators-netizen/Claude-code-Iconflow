import { isSupabaseConfigured } from "@/lib/supabase/env";

/* Photo : recadrée en carré et compressée dans le navigateur, puis envoyée comme sur la page Studio
   (bucket « avatars », dossier du membre ; image intégrée quand l'app tourne sans base). */
const MAX_BYTES = 8 * 1024 * 1024, SIDE = 320;
export const PHOTO_TYPES = "image/jpeg,image/png,image/webp";
/** Ce qui empêche d'envoyer ce fichier, ou null. */
export const photoError = (file: File): string | null => (!PHOTO_TYPES.split(",").includes(file.type) || file.size > MAX_BYTES ? "Il faut une image JPG, PNG ou WebP de 8 Mo au maximum." : null);
async function squareJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Cette image est illisible."); });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas"); canvas.width = SIDE; canvas.height = SIDE;
  const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Impossible de préparer l'image.");
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIDE, SIDE); bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Impossible de préparer l'image."))), "image/jpeg", 0.86));
}
function storageMessage(message: string): string {
  if (/bucket not found/i.test(message)) return "Le stockage des photos n'est pas encore installé (migration 0003_avatars.sql).";
  if (/row-level security|permission denied|unauthorized|not allowed/i.test(message)) return "Le stockage des photos refuse l'envoi (migration 0003_avatars.sql à appliquer).";
  if (/payload too large|exceeded the maximum allowed size/i.test(message)) return "Image trop lourde (5 Mo au maximum après recadrage).";
  return message;
}
const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(new Error("Lecture impossible.")); r.readAsDataURL(blob); });
export async function uploadPhoto(userId: string, file: File): Promise<string> {
  const blob = await squareJpeg(file);
  if (!isSupabaseConfigured()) return toDataUrl(blob);
  const { createClient } = await import("@/lib/supabase/client");
  const sb = createClient(), path = `${userId}/${Date.now()}.jpg`;
  const { error } = await sb.storage.from("avatars").upload(path, blob, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(storageMessage(error.message));
  return sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}
