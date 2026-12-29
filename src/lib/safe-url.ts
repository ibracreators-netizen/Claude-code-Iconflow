/** Textes et liens saisis, rendus sûrs avant de s'enregistrer ou de s'afficher. Module sans dépendance : il sert aussi dans le navigateur. */

/** Caractères de contrôle et d'inversion de sens retirés (les retours à la ligne sont gardés si `lines`). */
export function cleanText(v: unknown, lines = false): string {
  const s = typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  const out = s.replace(lines ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g, " ").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "");
  return (lines ? out : out.replace(/\s{2,}/g, " ")).trim();
}

/** Lien sûr : https uniquement, avec un vrai nom de domaine, sans identifiants. Renvoie le lien normalisé, ou null. */
export function safeHttpsUrl(v: unknown): string | null {
  const raw = cleanText(v);
  if (!raw || raw.length > 2000 || !/^https:\/\//i.test(raw)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    // Un vrai nom de domaine (pas d'adresse IP, pas de « localhost ») : au moins un point et une extension avec une lettre.
    if (!/^(?:[a-z0-9-]+\.)+(?=[a-z0-9-]*[a-z])[a-z0-9-]{2,}$/i.test(u.hostname)) return null;
    return u.href;
  } catch { return null; }
}
