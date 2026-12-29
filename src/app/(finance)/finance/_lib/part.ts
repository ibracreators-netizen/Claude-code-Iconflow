/**
 * Une partie de page lue en base : ses données, ou la phrase à montrer à sa place. Module pur, partagé par la lecture
 * (_lib/load.ts) et par les composants : une panne se voit là où elle est, elle ne passe jamais pour 0 ni pour « rien ».
 */
export type Part<T> =
  | { ok: true; data: T }
  /** `forbidden` : le compte n'a pas le droit de lire cette partie. Rien n'est en panne : la page cache le bloc. */
  | { ok: false; message: string; forbidden: boolean };

/** Plusieurs parties dont un même bloc a besoin : toutes les données, dans l'ordre, ou la première qui manque. */
export function together<T extends readonly unknown[]>(...parts: { [K in keyof T]: Part<T[K]> }): Part<T> {
  const missing = parts.find((p) => !p.ok);
  if (missing && !missing.ok) return missing;
  return { ok: true, data: parts.map((p) => (p as { data: unknown }).data) as unknown as T };
}

/** Ce qu'on tire d'une partie quand elle est lue ; la panne passe telle quelle. */
export const mapPart = <T, R>(part: Part<T>, read: (data: T) => R): Part<R> => (part.ok ? { ok: true, data: read(part.data) } : part);

/** La phrase d'erreur à donner à une liste (`error`), ou null : lue sans souci, ou interdite au compte (bloc à cacher). */
export const problem = (part: Part<unknown>): string | null => (part.ok || part.forbidden ? null : part.message);

/** Ce qu'attend une carte de chiffre : `<StatCard label="Encaissé" {...figure(pieces, (l) => collected(l, p).ttc)} />`. */
export type Figure = { amount: number | null } | { error: string } | { hidden: true };
export const figure = <T,>(part: Part<T>, read: (data: T) => number | null): Figure =>
  (part.ok ? { amount: read(part.data) } : part.forbidden ? { hidden: true } : { error: part.message });
