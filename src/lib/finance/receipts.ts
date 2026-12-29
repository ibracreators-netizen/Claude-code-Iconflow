/**
 * Justificatifs de dépenses : ce qui est accepté, où c'est rangé, sous quel nom. Module pur, utilisable aussi dans le navigateur.
 * Le type annoncé par un navigateur ne prouve rien : le serveur relit les premiers octets du fichier avant de l'accepter.
 */
export const RECEIPT_BUCKET = "finance";
export const RECEIPT_MAX_BYTES = 15 * 1024 * 1024;
export type ReceiptExt = "pdf" | "jpg" | "png" | "webp" | "heic" | "heif";
/** Extension → type envoyé au stockage (la liste du bucket « finance », migration 0030). */
export const RECEIPT_TYPES: Record<ReceiptExt, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" };
/** Pour l'attribut `accept` d'un champ fichier. */
export const RECEIPT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.heif";
export const RECEIPT_REFUSED = "Ce fichier n'est pas accepté : dépose un PDF ou une photo (JPEG, PNG, WebP, HEIC).";
export const RECEIPT_TOO_BIG = "Ce fichier dépasse 15 Mo : réduis-le avant de le déposer.";

/** Extension retenue d'après le type annoncé, ou le nom si le navigateur ne connaît pas le type (photos HEIC sur ordinateur). */
export function receiptExt(file: { name: string; type?: string | null }): ReceiptExt | null {
  const type = (file.type ?? "").split(";")[0].trim().toLowerCase(), byType = (Object.keys(RECEIPT_TYPES) as ReceiptExt[]).find((e) => RECEIPT_TYPES[e] === type);
  if (byType) return byType;
  if (type && type !== "application/octet-stream") return null;
  const ext = /\.([a-z0-9]{2,5})$/i.exec(file.name.trim())?.[1].toLowerCase();
  return ext === "jpeg" || ext === "jpg" ? "jpg" : ext && ext in RECEIPT_TYPES ? (ext as ReceiptExt) : null;
}
/** Ce que le fichier est vraiment, d'après ses premiers octets ; null si ce n'est aucun des formats acceptés. */
export function sniffReceipt(bytes: Uint8Array): ReceiptExt | null {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (text(0, 1024).includes("%PDF-")) return "pdf"; // l'en-tête peut suivre quelques octets parasites
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (text(0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "webp";
  if (text(4, 8) === "ftyp") {
    const brand = text(8, 12);
    if (/^(heic|heix|hevc|hevx|heim|heis|hevm|hevs)$/.test(brand)) return "heic";
    if (/^(mif1|msf1|heif)$/.test(brand)) return "heif";
  }
  return null;
}
/** Même famille : une photo d'iPhone est annoncée tantôt HEIC, tantôt HEIF. */
export const sameKind = (a: ReceiptExt, b: ReceiptExt): boolean => a === b || (/^hei[cf]$/.test(a) && /^hei[cf]$/.test(b));

/** Pourquoi ce fichier est refusé avant même d'être envoyé ; null s'il peut l'être. */
export function receiptProblem(file: { name: string; type?: string | null; size: number }): string | null {
  if (!file.size) return "Ce fichier est vide.";
  if (file.size > RECEIPT_MAX_BYTES) return RECEIPT_TOO_BIG;
  return receiptExt(file) ? null : RECEIPT_REFUSED;
}

/** Nom d'origine, gardé pour l'affichage : sans chemin, sans caractère invisible ni réservé, 120 caractères au plus. */
export function cleanReceiptName(name: string, ext: ReceiptExt): string {
  const base = name.normalize("NFC").split(/[\\/]/).pop()!.replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, " ").replace(/\s+/g, " ").trim();
  const stem = base.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/^\.+/, "").trim().slice(0, 110).trim() || "justificatif";
  return `${stem}.${ext}`;
}
/** Chemin dans le bucket : le nom d'origine n'y figure pas, il ne peut donc ni être deviné ni en cacher un autre. */
export const receiptPath = (year: string | number, id: string, ext: ReceiptExt): string => `receipts/${year}/${id}.${ext}`;
const PATH = /^receipts\/\d{4}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png|webp|heic|heif)$/;
/** Un chemin reçu du navigateur doit avoir exactement cette forme, jamais un autre endroit du stockage. */
export const isReceiptPath = (path: string): boolean => PATH.test(path);
export const pathExt = (path: string): ReceiptExt => PATH.exec(path)?.[1] as ReceiptExt;
