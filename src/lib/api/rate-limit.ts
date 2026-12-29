/**
 * Limiteurs de débit de l'API du cockpit (/api/v1 et /api/mcp) : en mémoire, par instance du serveur, et BORNÉS.
 *
 * Chaque limiteur garde au plus `maxKeys` clés (les moins récemment vues partent en premier) et, par clé, au plus
 * `max + 1` instants : une requête coûte O(1) en mémoire et O(max) en calcul, quel que soit le nombre de clés envoyées
 * par un attaquant. Ils sont séparés du limiteur des pages publiques (src/lib/marketing/public.ts) : un flot de faux
 * jetons ne peut ni le remplir ni le ralentir.
 *
 * Sans dépendance serveur : vérifiable hors ligne (scripts/cockpit-api-selfcheck.ts).
 */

/** Vrai si la clé a dépassé `max` appels sur la fenêtre (l'appel est compté). */
export type Limiter = ((key: string, max: number, windowMs: number) => boolean) & { size: () => number };

export function boundedLimiter(maxKeys = 1000, clock: () => number = Date.now): Limiter {
  const hits = new Map<string, number[]>();
  const limited = (key: string, max: number, windowMs: number): boolean => {
    const now = clock();
    const prev = hits.get(key);
    // Réinsérée à la fin : l'ordre de la Map suit la dernière utilisation.
    if (prev) hits.delete(key);
    const arr = (prev ?? []).filter((t) => now - t < windowMs);
    arr.push(now);
    if (arr.length > max + 1) arr.splice(0, arr.length - (max + 1));
    hits.set(key, arr);
    while (hits.size > maxKeys) {
      const oldest = hits.keys().next().value;
      if (oldest === undefined) break;
      hits.delete(oldest);
    }
    return arr.length > max;
  };
  return Object.assign(limited, { size: () => hits.size });
}

/** Les deux limiteurs de l'API : par jeton (seulement les jetons signés par ce serveur) et par adresse IP (échecs). */
export interface CockpitLimits { token: Limiter; failures: Limiter }

/** Une seule paire par instance, partagée par /api/v1 et /api/mcp (même après un rechargement du module en développement). */
export function cockpitLimits(): CockpitLimits {
  const g = globalThis as { __iconflowCockpitLimits?: CockpitLimits };
  return (g.__iconflowCockpitLimits ??= { token: boundedLimiter(200), failures: boundedLimiter(2000) });
}
