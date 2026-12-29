import "server-only";
/**
 * Whop côté serveur : la dernière lecture est gardée en mémoire et refaite toutes les dix minutes. Une page n'attend que la toute première,
 * juste après un redémarrage. Une panne garde ce qui était déjà lu, et se dit. Rien ne s'écrit en base : le rattachement d'une vente à une
 * facture est un paiement normal (whop-bank.ts).
 */
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { readWhop, WhopError, whopSlots, type WhopAccount, type WhopSlot } from "./whop";
import type { WhopRead } from "./whop-bank";

const MINUTE = 60_000, EVERY = 10 * MINUTE, /** Après une panne, on n'attend pas aussi longtemps. */ RETRY = 2 * MINUTE, BUDGET = 40_000;
interface Memory { accounts: Map<WhopSlot, { account: WhopAccount | null; readAt: string | null; error: string | null }>; triedAt: number; busy: Promise<void> | null }
const memory = (): Memory => { const g = globalThis as unknown as { __iconflowWhop?: Memory }; return (g.__iconflowWhop ??= { accounts: new Map(), triedAt: 0, busy: null }); };

/** Au moins une clé est posée chez l'hébergeur (jamais sa valeur). */
export const whopConfigured = (): boolean => whopSlots().length > 0;

/** Une panne, même partielle, se retente plus vite. */
const failing = (m: Memory): boolean => [...m.accounts.values()].some((a) => a.error || a.account?.late);
/** Relit tous les comptes. Une seule lecture à la fois ; ne lève jamais. */
function refresh(m: Memory, budgetMs: number): Promise<void> {
  return (m.busy ??= (async () => {
    m.triedAt = Date.now(); const until = Date.now() + budgetMs, slots = whopSlots();
    await Promise.all(slots.map(async (slot) => {
      try {
        const account = await readWhop(slot, until), before = m.accounts.get(slot)?.account;
        if (account.late && before?.id === account.id) account.payouts = before.payouts;
        m.accounts.set(slot, { account, readAt: new Date().toISOString(), error: null });
      } catch (e) {
        // Le texte d'une erreur inattendue peut contenir une donnée : seul son nom est noté.
        if (!(e instanceof WhopError)) console.error(`[whop] lecture impossible (${(e as Error | null)?.name ?? "inconnue"})`);
        const known = m.accounts.get(slot); m.accounts.set(slot, { account: known?.account ?? null, readAt: known?.readAt ?? null, error: e instanceof WhopError ? e.message : "La lecture de Whop n'a pas abouti. Nouvel essai dans quelques minutes." });
      }
    }));
    for (const slot of m.accounts.keys()) if (!slots.includes(slot)) m.accounts.delete(slot);
  })().finally(() => { m.busy = null; }));
}

/** Ce qu'on sait de Whop, ou null s'il n'est pas relié. `force` : relire maintenant (bouton « Actualiser »). `waitMs` : le temps que la page peut attendre la toute première lecture. */
export async function whopRead({ force = false, waitMs = 6_000 }: { force?: boolean; waitMs?: number } = {}): Promise<WhopRead | null> {
  if (!isSupabaseConfigured() || !whopConfigured()) return null;
  const m = memory(), slots = whopSlots(), unread = () => slots.some((n) => !m.accounts.has(n)), old = Date.now() - m.triedAt >= (failing(m) ? RETRY : EVERY);
  if (force || old || m.busy) {
    const run = refresh(m, BUDGET);
    // Deux comptes ne répondent pas en même temps : la page attend les deux, ou dit que la lecture est en cours. Jamais un total à moitié.
    if (force) await run; else if (unread()) await Promise.race([run, new Promise((done) => setTimeout(done, waitMs))]);
  }
  return snapshot(m, slots);
}
/** Appelée par le planificateur : garde la lecture à jour même quand personne n'ouvre l'application. */
export async function keepWhop(): Promise<void> { await whopRead({ waitMs: 20_000 }); }

function snapshot(m: Memory, slots: WhopSlot[]): WhopRead {
  const seen = new Set<string>();
  const accounts = slots.flatMap((slot) => {
    const { account, readAt, error } = m.accounts.get(slot) ?? { account: null, readAt: null, error: null };
    if (account && seen.has(account.id)) return []; // les deux clés ouvrent le même compte : une seule fois
    if (account) seen.add(account.id);
    return [{ ...(account ?? { id: `cle-${slot}`, name: `Whop ${slot}`, named: false, payments: [], payouts: null, late: false, cut: false }), slot, readAt, error }];
  });
  return { accounts };
}
