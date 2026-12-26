/**
 * Contrôle de saisie des identifiants d'une entreprise : SIREN, SIRET, n° de TVA, IBAN, BIC. Module pur.
 *
 * Le but est d'arrêter une faute de frappe avant qu'elle s'imprime sur une facture, rien de plus : un numéro « bien formé »
 * n'est pas un numéro vérifié auprès de l'administration ou de la banque, et l'écran ne doit pas le laisser croire.
 * Chaque contrôle rend la valeur propre à enregistrer (sans espace ni point), ou un message simple. Vide = accepté, vide.
 */
export type Check = { ok: true; value: string } | { ok: false; error: string };
const good = (value: string): Check => ({ ok: true, value });
const bad = (error: string): Check => ({ ok: false, error });

/** Enlève ce qu'on tape pour se relire : espaces (insécables compris), points, tirets, barres. */
const compact = (raw: string | null | undefined): string => (raw ?? "").replace(/[\s\u00A0\u202F.\-_/]/g, "").toUpperCase();

/** Clé de Luhn : un chiffre sur deux doublé en partant de la droite, total multiple de 10. */
export function luhn(digits: string): boolean {
  let total = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    total += n;
  }
  return digits.length > 0 && total % 10 === 0;
}

/** SIREN : 9 chiffres et la clé de Luhn. */
export function checkSiren(raw: string | null | undefined): Check {
  const v = compact(raw);
  if (!v) return good("");
  if (!/^\d+$/.test(v)) return bad("Le SIREN ne contient que des chiffres.");
  if (v.length !== 9) return bad(`Le SIREN a 9 chiffres (tu en as saisi ${v.length}).`);
  return luhn(v) ? good(v) : bad("Ce SIREN n'est pas valide : vérifie les chiffres.");
}

/** SIREN de La Poste : ses établissements ne suivent pas la clé de Luhn. */
const LA_POSTE = "356000000";
/**
 * SIRET : 14 chiffres (SIREN + 5 chiffres d'établissement) et la clé de Luhn. Exception officielle, La Poste : ses
 * établissements ont des SIRET qui ne passent pas Luhn ; pour eux, la somme simple des 14 chiffres est un multiple de 5
 * (le siège, lui, passe aussi Luhn).
 */
export function checkSiret(raw: string | null | undefined): Check {
  const v = compact(raw);
  if (!v) return good("");
  if (!/^\d+$/.test(v)) return bad("Le SIRET ne contient que des chiffres.");
  if (v.length !== 14) return bad(`Le SIRET a 14 chiffres (tu en as saisi ${v.length}).`);
  if (v.startsWith(LA_POSTE) && [...v].reduce((a, c) => a + Number(c), 0) % 5 === 0) return good(v);
  return luhn(v) && luhn(v.slice(0, 9)) ? good(v) : bad("Ce SIRET n'est pas valide : vérifie les chiffres.");
}

/** Numéro d'entreprise d'un client : SIREN (9 chiffres) ou SIRET (14). Une entreprise étrangère n'en a pas : la case reste vide. */
export function checkCompany(raw: string | null | undefined): Check {
  const v = compact(raw);
  if (!v) return good("");
  if (!/^\d+$/.test(v)) return bad("Le SIREN ne contient que des chiffres. Entreprise étrangère : laisse cette case vide et remplis le numéro de TVA.");
  if (v.length === 9) return checkSiren(v);
  if (v.length === 14) return checkSiret(v);
  return bad(`Un SIREN a 9 chiffres, un SIRET 14 (tu en as saisi ${v.length}).`);
}

/** N° de TVA français calculé à partir du SIREN : « FR » + clé (12 + 3 × (SIREN modulo 97), modulo 97) + SIREN. */
export function frenchVat(siren: string): string {
  const s = compact(siren).slice(0, 9);
  return `FR${String((12 + 3 * (Number(s) % 97)) % 97).padStart(2, "0")}${s}`;
}

/**
 * N° de TVA intracommunautaire. Français : clé et SIREN contrôlés, et le SIREN doit être celui de l'entreprise s'il est
 * connu (`company` : SIREN ou SIRET). Deux cas gardés sans calcul : une clé avec des lettres (nouvelle forme), et Monaco,
 * dont les numéros commencent aussi par FR sans contenir de SIREN (les 9 chiffres y commencent par 000).
 * Étranger : accepté sans contrôle de clé, seule la forme compte (code du pays, puis chiffres et lettres).
 */
export function checkVat(raw: string | null | undefined, company?: string | null): Check {
  const v = compact(raw);
  if (!v) return good("");
  if (!/^[A-Z]{2}/.test(v)) return bad("Le numéro de TVA commence par le code du pays (FR pour la France), par exemple FR12345678901.");
  if (!v.startsWith("FR")) return /^[A-Z]{2}[0-9A-Z+*]{2,18}$/.test(v) && /\d/.test(v) ? good(v) : bad("Ce numéro de TVA n'a pas la bonne forme : le code du pays, puis des chiffres et des lettres.");
  if (!/^FR[0-9A-Z]{2}\d{9}$/.test(v)) return bad("Un numéro de TVA français s'écrit FR, 2 caractères de clé, puis les 9 chiffres du SIREN.");
  const siren = v.slice(4), known = compact(company).slice(0, 9);
  if (/^\d{9}$/.test(known) && known !== siren) return bad("Ce numéro de TVA ne correspond pas au SIREN de l'entreprise : ses 9 derniers chiffres doivent être les mêmes.");
  if (!siren.startsWith("000") && !luhn(siren)) return bad("Ce numéro de TVA n'est pas valide : vérifie les 9 derniers chiffres (le SIREN).");
  if (/^\d{2}$/.test(v.slice(2, 4)) && frenchVat(siren) !== v) return bad("Ce numéro de TVA n'est pas valide : vérifie les 2 chiffres après FR.");
  return good(v);
}

/** Longueur d'un IBAN dans les pays courants : un chiffre oublié se dit plus clairement. */
const IBAN_LENGTH: Record<string, number> = { FR: 27, MC: 27, BE: 16, LU: 20, CH: 21, DE: 22, ES: 24, IT: 27, PT: 25, NL: 18, GB: 22, IE: 22, AT: 20, MA: 28, TN: 24, LT: 20 };
/** IBAN : la clé (modulo 97) est la même règle dans tous les pays, elle est donc toujours vérifiée. */
export function checkIban(raw: string | null | undefined): Check {
  const v = compact(raw);
  if (!v) return good("");
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(v)) return bad("Un IBAN commence par 2 lettres et 2 chiffres, par exemple FR76.");
  const size = IBAN_LENGTH[v.slice(0, 2)];
  if (size ? v.length !== size : v.length < 15 || v.length > 34) return bad(size ? `Cet IBAN doit avoir ${size} caractères (tu en as saisi ${v.length}).` : "Cet IBAN n'a pas la bonne longueur.");
  // Modulo 97 chiffre à chiffre : le nombre complet dépasse ce qu'un nombre JavaScript garde exactement.
  let rest = 0;
  for (const c of v.slice(4) + v.slice(0, 4)) for (const d of /\d/.test(c) ? c : String(c.charCodeAt(0) - 55)) rest = (rest * 10 + Number(d)) % 97;
  return rest === 1 ? good(v) : bad("Cet IBAN n'est pas valide : vérifie les chiffres et les lettres.");
}

/** BIC (ou SWIFT) : 4 lettres de banque, 2 de pays, 2 caractères de lieu, et 3 d'agence facultatifs. */
export function checkBic(raw: string | null | undefined): Check {
  const v = compact(raw);
  if (!v) return good("");
  return /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(v) ? good(v) : bad("Un BIC a 8 ou 11 caractères, par exemple ABCDFRPP.");
}

/* ─── Affichage ────────────────────────────────────────────────────────── */

const groups = (v: string, n: number) => v.replace(new RegExp(`(.{${n}})(?=.)`, "g"), "$1 ");
/** « 732 829 320 » ou « 732 829 320 00074 ». Une valeur d'une autre forme est rendue telle quelle. */
export function formatCompany(raw: string | null | undefined): string {
  const v = compact(raw);
  return /^\d{9}$|^\d{14}$/.test(v) ? `${groups(v.slice(0, 9), 3)}${v.length === 14 ? ` ${v.slice(9)}` : ""}` : (raw ?? "").trim();
}
/** IBAN par groupes de 4, comme sur un relevé d'identité bancaire. */
export const formatIban = (raw: string | null | undefined): string => groups(compact(raw), 4);
