/**
 * Paiement par lien (Whop, Stripe…). Le lien d'une facture tient dans sa note, sur sa propre ligne : « Payer en ligne : https://… ». Rien de
 * plus en base, et là où la note se lit telle quelle (API, Studio), le lien se voit quand même.
 * Il se choisit à la main sur chaque facture, jamais tout seul d'après le montant : un lien peut être un abonnement, qui préleverait chaque mois.
 */
import { safeHttpsUrl } from "@/lib/safe-url";

const LABEL = "Payer en ligne", LINE = /^[^\S\n]*Payer en ligne\s*:\s*(https:\/\/\S+)[^\S\n]*$/im;
/** Le lien d'une facture et le reste de sa note. */
export function splitNote(note: string | null | undefined): { link: string | null; text: string } {
  const raw = (note ?? "").replace(/\r\n?/g, "\n"), m = LINE.exec(raw), link = m && safeHttpsUrl(m[1]);
  return m && link ? { link, text: (raw.slice(0, m.index) + raw.slice(m.index + m[0].length)).replace(/\n{3,}/g, "\n\n").trim() } : { link: null, text: raw.trim() };
}
export const joinNote = (text: string, link: string | null | undefined): string => { const url = safeHttpsUrl(link ?? ""); return [text.trim(), url ? `${LABEL} : ${url}` : ""].filter(Boolean).join("\n\n"); };
/** Un lien tapé : vide, bon, ou ce qu'il faut corriger. */
export const linkError = (v: string): string | null => (!v.trim() || safeHttpsUrl(v) ? null : "Colle le lien complet : il commence par https://");
/** « whop.com/checkout/… », sans « https:// » : ce qui s'imprime. */
export const shortLink = (url: string): string => url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "");

/** Un lien enregistré dans Marketing › Paiements, proposé sur une facture. */
export interface SavedLink { name: string; url: string; price: number | null }
