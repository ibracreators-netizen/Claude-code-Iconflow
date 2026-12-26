import { StoreError } from "./store";

/**
 * PostgREST rend 1 000 lignes au plus par appel (réglage max_rows par défaut) : une liste lue d'un seul appel est
 * tronquée en silence au-delà. Les listes du magasin Studio sont donc lues page par page, avec un ordre complet
 * (départage par id) pour qu'aucune ligne ne soit sautée ni lue deux fois. Même règle que SupabaseDb.list (Marketing).
 * Sans dépendance serveur : vérifiable hors ligne.
 */
export const PAGE_ROWS = 1000;
/** Garde-fou : au-delà, la lecture échoue (erreur journalisée) plutôt que de rendre une liste tronquée. */
export const MAX_ROWS = 100_000;
type PageResult<T> = { data: T[] | null; error: { message: string; code?: string } | null };

/**
 * Toutes les lignes, de `page(0, 999)` en `page(1000, 1999)`… jusqu'à une page incomplète. Jamais une liste partielle :
 * une erreur sur une page remonte, et une liste de plus de `max` lignes est refusée (code « too_many_rows »).
 */
export async function allPages<T>(page: (from: number, to: number) => PromiseLike<PageResult<T>>, max = MAX_ROWS): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE_ROWS) {
    if (from > max) throw new StoreError(`Liste trop longue pour être lue en entier (plus de ${max} lignes).`, "too_many_rows");
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw new StoreError(error.message, error.code);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < PAGE_ROWS) return out;
  }
}
