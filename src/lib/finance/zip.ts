/**
 * Petit fabricant d'archives ZIP pour les justificatifs : fichiers rangés tels quels (des PDF et des photos, déjà
 * compressés), contrôle CRC32, noms sûrs et uniques. Module pur, sans dépendance, relu par scripts/finance-selfcheck.ts.
 *
 * L'archive se fabrique au fur et à mesure (`zipParts`) : un seul fichier est en mémoire à la fois, même pour une année
 * entière de justificatifs. Format ZIP d'origine, sans ZIP64 : 65 534 fichiers et 4 Go au plus (`ZIP_MAX_BYTES`).
 */
export interface ZipEntry { name: string; data: Uint8Array; /** Date du fichier, AAAA-MM-JJ. */ day?: string }
/** Au-delà, l'appelant arrête d'ajouter des fichiers et le dit : une marge est gardée pour la table des fichiers. */
export const ZIP_MAX_BYTES = 0xffffffff - 64 * 1024 * 1024;
const MAX_FILES = 0xfffe;

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Nom accepté par tous les ordinateurs : lettres sans accent, chiffres, « . _ - ». Jamais un chemin, un fichier caché ou un nom réservé de Windows. */
export function safeName(text: string, max = 100): string {
  const plain = text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[œŒ]/g, "oe").replace(/[æÆ]/g, "ae").replace(/ß/g, "ss");
  const name = plain.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/\.{2,}/g, ".").replace(/^[-.]+/, "").slice(0, max).replace(/[-.]+$/, "") || "fichier";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name) ? `_${name}` : name;
}
/** Le nom, avec un rang s'il est déjà pris (majuscules et minuscules confondues, comme sur Windows et Mac). `taken` retient ce qui est donné. */
export function uniqueName(name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf("."), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
  let out = name;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${stem}-${n}${ext}`;
  taken.add(out.toLowerCase());
  return out;
}

/** Date et heure au format MS-DOS du ZIP ; midi, faute d'heure. */
function dosDate(day: string | undefined): number {
  const [y, m, d] = (/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") ? day! : "1980-01-01").split("-").map(Number);
  return ((((Math.min(Math.max(y, 1980), 2107) - 1980) << 9) | (m << 5) | d) << 16 | (12 << 11)) >>> 0;
}
/** Champs du format, en petit-boutiste : [valeur, nombre d'octets]. */
function fields(list: [number, 2 | 4][], tail: Uint8Array = new Uint8Array()): Uint8Array<ArrayBuffer> {
  const size = list.reduce((a, [, n]) => a + n, 0), out = new Uint8Array(size + tail.length), view = new DataView(out.buffer);
  let at = 0;
  for (const [value, n] of list) { if (n === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true); at += n; }
  out.set(tail, size);
  return out;
}
const VERSION = 20, UTF8 = 0x0800, STORED = 0;

/** Les morceaux de l'archive, dans l'ordre. Lève une erreur si la limite du format est dépassée (à prévenir avec ZIP_MAX_BYTES). */
export async function* zipParts(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): AsyncGenerator<Uint8Array> {
  const taken = new Set<string>(), directory: Uint8Array[] = [];
  let offset = 0;
  for await (const { name, data, day } of entries) {
    if (directory.length >= MAX_FILES || offset + data.length > 0xffffffff - 0xffffff) throw new Error("Archive trop grande : choisis une période plus courte.");
    const label = new TextEncoder().encode(uniqueName(safeName(name), taken)), crc = crc32(data), stamp = dosDate(day);
    const common: [number, 2 | 4][] = [[VERSION, 2], [UTF8, 2], [STORED, 2], [stamp, 4], [crc, 4], [data.length, 4], [data.length, 4], [label.length, 2], [0, 2]];
    const head = fields([[0x04034b50, 4], ...common], label);
    directory.push(fields([[0x02014b50, 4], [VERSION, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]], label));
    yield head; yield data;
    offset += head.length + data.length;
  }
  const size = directory.reduce((a, x) => a + x.length, 0);
  yield* directory;
  yield fields([[0x06054b50, 4], [0, 2], [0, 2], [directory.length, 2], [directory.length, 2], [size, 4], [offset, 4], [0, 2]]);
}
/** L'archive entière en mémoire, pour quelques petits fichiers. */
export async function zip(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  for await (const p of zipParts(entries)) parts.push(p);
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** L'archive envoyée au navigateur pendant qu'elle se fabrique ; un téléchargement annulé arrête la fabrication. */
export function zipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>): ReadableStream<Uint8Array> {
  const parts = zipParts(entries);
  return new ReadableStream<Uint8Array>({
    async pull(controller) { const { value, done } = await parts.next(); if (done) controller.close(); else controller.enqueue(value); },
    async cancel() { await parts.return(undefined); },
  });
}
