/**
 * Montants et taux tapés dans un formulaire. Les champs gardent le TEXTE de la personne, et c'est lui qui part à l'action ; ces
 * fonctions servent à remettre en forme et à calculer un aperçu (fromTtc, paymentCheck…).
 *
 * `readAmount` suit la même règle que `parseAmount` de src/lib/finance/schemas.ts, que le serveur applique à la réception. Elle est
 * recopiée ici parce que ce module-là embarque zod : 98 Ko compressés de plus à télécharger, sur un téléphone, pour trois lignes.
 */
const fr = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** « 1 500,50 € », « 1500.5 », « 1.500,50 », « −12 » → nombre ; null si ce n'est pas un montant clair (vide, ou « 1.500 », ambigu). */
export function readAmount(text: string): number | null {
  let s = text.replace(/[\s\u00A0\u202F€]|EUR/gi, "").replace(/[\u2212\u2013]/g, "-");
  if (/^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) s = s.replace(/\./g, "");
  return /^-?\d+([.,]\d{1,2})?$/.test(s) ? Number(s.replace(",", ".")) : null;
}
/** Nombre → texte d'un champ montant : « 1 234,50 » ; "" s'il manque. */
export const amountText = (n: number | null | undefined): string => (n === null || n === undefined || !Number.isFinite(n) ? "" : fr.format(n));
export const UNREADABLE = "Ce montant n'est pas lisible : écris par exemple 1500 ou 1 500,50.";

/** « 1,5 », « 2 » → nombre, comme le lit le serveur ; null si ce n'est pas une quantité. */
export function readQuantity(text: string): number | null {
  const s = text.replace(/[\s\u00A0\u202F]/g, "").replace(",", "."), n = Number(s);
  return s && Number.isFinite(n) ? n : null;
}
/** « 5,5 », « 5.5 % » → 5.5 ; null si ce n'est pas un taux entre 0 et 100. */
export function readRate(text: string): number | null {
  const s = text.replace(/[\s\u00A0\u202F%]/g, "").replace(",", ".");
  return /^\d{1,3}(\.\d{1,2})?$/.test(s) && Number(s) <= 100 ? Number(s) : null;
}
/** Nombre → texte d'un champ de taux ou de quantité : « 5,5 » ; "" s'il manque. */
export const rateText = (n: number | null | undefined): string => (n === null || n === undefined ? "" : String(n).replace(".", ","));
