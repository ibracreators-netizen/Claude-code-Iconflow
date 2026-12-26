import "server-only";
/**
 * Lecture de la banque, côté serveur : Airwallex → base → règle automatique. Appelée par le planificateur, par le bouton
 * « Actualiser », et en arrière-plan quand une page qui l'affiche s'ouvre. Tout s'écrit avec la clé service ; ce qu'une personne a
 * décidé sur un virement n'est jamais touché. Une panne d'Airwallex est notée dans finance_bank_state, et rien d'autre ne casse.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import { cents } from "@/lib/data/money";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { SERVER } from "./access";
import { AirwallexError, airwallexReady, missingScope, readBalances, readDeposits, type Deposit } from "./airwallex";
import { addDays, dayOf } from "./calc";
import { FINANCE_ERRORS } from "./errors";
import { matchCertain, type Ctx } from "./operations";
import { SupabaseFinance } from "./supabase-store";

export interface BankSync { ran: boolean; ok: boolean; /** Virements jamais vus. */ fresh: number; /** Rattachés tout seuls. */ matched: number; message: string | null }

const PROVIDER = "airwallex", MINUTE = 60_000, DAY = 86_400_000;
/** Relu toutes les dix minutes ; une panne attend autant avant l'essai suivant. */
const EVERY = 10 * MINUTE;
/** Place gardée pendant une lecture ; un essai coupé net la rend au bout de ce délai. Le temps d'une lecture est plus court. */
const HOLD = 2 * MINUTE, BUDGET = 45_000;
/** 30 jours par demande : Airwallex en refuse plus de 31. Au premier passage, un an en arrière. */
const SLICE = 30 * DAY, HISTORY = 365 * DAY;
/** Un virement change encore après coup : dix jours sont relus à chaque fois, et soixante une fois par jour (banque qui reprend tard). */
const REREAD = 10 * DAY, DEEP = 60 * DAY;
/** Un virement illisible reste signalé un mois. */
const TOLD_DAYS = 30;

/** Les deux variables sont-elles posées chez l'hébergeur ? (jamais leur valeur) */
export const bankConfigured = (): boolean => airwallexReady();

/** Les clés sont posées, mais sans la clé service du serveur rien ne sera jamais lu : aucune page ne doit promettre un relevé. */
export const bankKeyless = (): boolean => airwallexReady() && isSupabaseConfigured() && !createAdminClient();
/** Les clés sont posées, mais le serveur ne peut pas s'en servir : sa clé service manque, ou la base attend 0032. null : rien ne manque. */
export type BankGap = "service" | "base";
export async function bankGap(): Promise<BankGap | null> {
  if (!airwallexReady() || !isSupabaseConfigured()) return null;
  const sb = createAdminClient(); if (bankKeyless() || !sb) return "service";
  const { error } = await sb.from("finance_bank_state").select("provider").limit(1);
  return error && isMissing(error) ? "base" : null;
}

const idle = (message: string | null = null): BankSync => ({ ran: false, ok: true, fresh: 0, matched: 0, message });
const FAILED = "La lecture de la banque n'a pas abouti. Nouvel essai dans quelques minutes.";
/** Le code seulement : le détail d'une erreur de la base peut contenir la ligne refusée, donc un nom ou un montant. */
class DbError extends Error { constructor(readonly code: string) { super("base"); } }
const must = <T,>({ data, error }: { data: T; error: { code?: string } | null }): T => { if (error) throw new DbError(error.code || "DB"); return data; };
const codeOf = (e: unknown): string => String((e as { code?: string } | null)?.code ?? (e as { name?: string } | null)?.name ?? "inconnue");

interface State { last_sync_at: string | null; last_try_at: string | null; last_error: string | null; busy_until: string | null; read_from: string | null; deposits_at: string | null; deep_on: string | null; unread: Record<string, string> | null }

/** `force` : tout de suite (bouton). Sinon seulement si la dernière lecture date de plus de dix minutes. `budgetMs` : le temps qu'elle peut prendre. Ne lève jamais. */
export async function syncBank(opts: { force?: boolean; budgetMs?: number } = {}): Promise<BankSync> {
  if (!isSupabaseConfigured()) return idle();
  if (!airwallexReady()) return opts.force ? { ...idle("Airwallex n'est pas encore relié : l'administrateur suit les étapes dans Réglages, section Banque."), ok: false } : idle();
  try {
    const sb = createAdminClient(); if (!sb) return { ...idle("La banque ne peut pas être lue : la clé service n'est pas configurée sur le serveur."), ok: false };
    const state = await readState(sb); if (!state) return opts.force ? { ...idle(FINANCE_ERRORS.bank_not_ready), ok: false } : idle();
    const now = Date.now(), old = (at: string | null) => !at || now - Date.parse(at) >= EVERY;
    if (state.busy_until && Date.parse(state.busy_until) > now) return idle(opts.force ? "Une lecture est déjà en cours." : null);
    if (!opts.force && (!old(state.last_sync_at) || (state.last_error !== null && !old(state.last_try_at)))) return idle();
    const hold = await claim(sb, state, now); if (!hold) return idle(opts.force ? "Une lecture est déjà en cours." : null);
    return await run(sb, state, hold, now + Math.min(opts.budgetMs ?? BUDGET, HOLD - 20_000));
  } catch (e) {
    console.error(`[banque] lecture impossible (${codeOf(e)})`);
    return { ran: true, ok: false, fresh: 0, matched: 0, message: FAILED };
  }
}

/** À l'ouverture d'une page qui montre la banque : la page n'attend pas. Une relance par minute et par serveur au plus. */
const kick = globalThis as unknown as { __iconflowBankKick?: number };
export function refreshBankAfterResponse(): void {
  if (!airwallexReady() || !isSupabaseConfigured() || Date.now() - (kick.__iconflowBankKick ?? 0) < MINUTE) return;
  kick.__iconflowBankKick = Date.now();
  after(async () => { await syncBank(); });
}

/* ─── Une seule lecture à la fois ──────────────────────────────────────── */

const COLUMNS = "last_sync_at,last_try_at,last_error,busy_until,read_from,deposits_at,deep_on,unread";
const isMissing = (e: { code?: string }): boolean => ["42P01", "PGRST205"].includes(e.code ?? "");
/** null : la migration 0032 n'est pas passée. */
async function readState(sb: SupabaseClient): Promise<State | null> {
  const get = () => sb.from("finance_bank_state").select(COLUMNS).eq("provider", PROVIDER).maybeSingle<State>();
  const first = await get(); if (first.error && isMissing(first.error)) return null;
  const had = must(first); if (had) return had;
  must(await sb.from("finance_bank_state").upsert({ provider: PROVIDER }, { onConflict: "provider", ignoreDuplicates: true }));
  return must(await get());
}
/** Prend la place si personne ne l'a prise depuis la lecture de `seen` : l'écriture ne touche la ligne que si elle n'a pas changé. */
async function claim(sb: SupabaseClient, seen: State, now: number): Promise<string | null> {
  const hold = new Date(now + HOLD).toISOString(), q = sb.from("finance_bank_state").update({ last_try_at: new Date(now).toISOString(), busy_until: hold }).eq("provider", PROVIDER);
  const rows = must(await (seen.last_try_at === null ? q.is("last_try_at", null) : q.eq("last_try_at", seen.last_try_at)).select("provider"));
  return rows?.length ? hold : null;
}

/* ─── Lire et ranger ───────────────────────────────────────────────────── */

/**
 * Dans l'ordre de ce qui compte : le solde, les virements récents, puis l'ancien s'il reste du temps. Seuls les deux premiers font la
 * réussite d'une lecture : une banque lente ou un vieux virement en contrôle ne fige ni le solde ni l'heure du relevé.
 */
async function run(sb: SupabaseClient, state: State, hold: string, until: number): Promise<BankSync> {
  const end = Date.now(), today = dayOf(end), out: BankSync = { ran: true, ok: true, fresh: 0, matched: 0, message: null }, missing: string[] = [];
  let skipped = 0, readFrom = state.read_from, depositsAt = state.deposits_at, deepOn = state.deep_on, error: string | null = null;
  const unread = new Map(Object.entries(state.unread ?? {}).filter(([, day]) => day > addDays(today, -TOLD_DAYS)));
  /** Du plus récent au plus ancien, 30 jours à la fois. */
  const read = async (from: number, to: number) => {
    for (let t = to; t > from; t -= SLICE) {
      const start = Math.max(from, t - SLICE), { rows, skipped: lost } = await readDeposits(start, t, today, until), saved = await save(sb, rows), bad = [...lost, ...saved.refused];
      out.fresh += saved.fresh; skipped += bad.length;
      for (const r of rows) unread.delete(r.external_id);
      for (const id of bad) if (unread.size < 50 && !unread.has(id)) unread.set(id, today);
      const day = dayOf(start); if (!readFrom || day < readFrom) readFrom = day;
    }
  };
  /** Une panne ou une permission absente n'empêche pas l'autre lecture ; une clé refusée, si. */
  const part = async (work: () => Promise<void>): Promise<boolean> => {
    try { await work(); return true; } catch (e) {
      const known = e instanceof AirwallexError; if (!known) console.error(`[banque] lecture interrompue (${codeOf(e)})`);
      if (known && e.scope) missing.push(e.scope); else error ??= known ? e.message : FAILED;
      return !(known && e.refused);
    }
  };
  if (await part(() => saveBalances(sb, today, until))) await part(async () => {
    // Le point de départ est la dernière fois où les virements ont tous été lus, pas celle où le solde l'a été aussi : rien ne tombe entre deux.
    const floor = end - HISTORY, last = depositsAt ? Date.parse(depositsAt) : null, back = Math.max(floor, last === null ? end - SLICE : last - REREAD);
    await read(back, end); depositsAt = new Date(end).toISOString();
    try {
      const waiting = await oldestPending(sb); if (waiting !== null && waiting < back) await read(Math.max(waiting, end - DEEP), back);
      // L'historique se remplit en remontant. S'il manque de temps ou de réponse, la suite viendra au prochain passage.
      while (readFrom! > dayOf(floor) && until - Date.now() > 12_000) { const to = Date.parse(`${readFrom!}T00:00:00Z`) + DAY; await read(Math.max(floor, to - SLICE), to); }
      if (last === null) deepOn = today; // tout vient d'être lu
      else if (deepOn !== today && until - Date.now() > 5_000) { await read(Math.max(floor, Math.min(waiting ?? end, end - DEEP)), back); deepOn = today; }
    } catch (e) { if (!(e instanceof AirwallexError)) throw e; }
  });
  if (!error && missing.length) error = missingScope([...missing].sort());
  // Rattacher même après une lecture en partie ratée : ce qui est rangé est juste.
  try { out.matched = await matchCertain(new SupabaseFinance(sb, SERVER), { today, journal: journal(sb) }, await admins(sb)); }
  catch (e) { console.error(`[banque] règle automatique (${codeOf(e)})`); }
  // `busy_until` : la place n'est rendue que si c'est encore la nôtre.
  must(await sb.from("finance_bank_state").update({ busy_until: null, last_error: error, read_from: readFrom, deposits_at: depositsAt, deep_on: deepOn, unread: Object.fromEntries(unread), ...(error ? {} : { last_sync_at: new Date().toISOString() }) }).eq("provider", PROVIDER).eq("busy_until", hold));
  if (skipped) console.warn(`[banque] ${skipped} virement(s) illisible(s) laissé(s) de côté`);
  return { ...out, ok: !error, message: error ?? (skipped ? `${skipped > 1 ? `${skipped} virements illisibles ont été laissés` : "Un virement illisible a été laissé"} de côté.` : null) };
}

/** Un virement encore en contrôle est relu jusqu'à sa réponse : la lecture repart de la veille du plus ancien. */
async function oldestPending(sb: SupabaseClient): Promise<number | null> {
  const [row] = must(await sb.from("finance_bank_movements").select("received_on").eq("provider", PROVIDER).eq("status", "en_attente").order("received_on").limit(1)) as { received_on: string }[];
  return row ? Date.parse(`${row.received_on}T00:00:00Z`) - DAY : null;
}

const FIELDS = ["status", "currency", "received_on", "arrived_on", "payer", "reference", "own"] as const;
/** Range les virements : seules les lignes neuves ou changées s'écrivent. `fresh` : jamais vues. `refused` : la base n'en veut pas, elles seules sont laissées de côté. */
async function save(sb: SupabaseClient, rows: Deposit[]): Promise<{ fresh: number; refused: string[] }> {
  const refused: string[] = []; let fresh = 0;
  const put = async (list: Deposit[]) => sb.from("finance_bank_movements").upsert(list.map((r) => ({ ...r, provider: PROVIDER })), { onConflict: "provider,external_id" });
  for (let n = 0; n < rows.length; n += 100) {
    const part = rows.slice(n, n + 100);
    const known = new Map((must(await sb.from("finance_bank_movements").select(`external_id,amount,${FIELDS.join(",")}`).eq("provider", PROVIDER).in("external_id", part.map((r) => r.external_id))) as unknown as Deposit[]).map((k) => [k.external_id, k]));
    const write = part.flatMap((r) => {
      const k = known.get(r.external_id); if (!k) return [r];
      const next = { ...r, payer: r.payer ?? k.payer, reference: r.reference ?? k.reference }; // un nom déjà connu ne s'efface pas
      return cents(Number(k.amount)) !== cents(next.amount) || FIELDS.some((f) => k[f] !== next[f]) ? [next] : [];
    });
    if (!write.length) continue;
    const { error } = await put(write), bad = new Set<string>();
    // Une seule ligne impossible ferait refuser tout le paquet, à chaque passage et sans fin : les lignes repassent alors une par une.
    if (error && !unfit(error)) must({ data: null, error });
    if (error) for (const r of write) { const alone = await put([r]); if (alone.error && unfit(alone.error)) bad.add(r.external_id); else must(alone); }
    fresh += write.filter((r) => !known.has(r.external_id) && !bad.has(r.external_id)).length; refused.push(...bad);
  }
  return { fresh, refused };
}
/** La base refuse la valeur elle-même (classes 22 et 23 de PostgreSQL), pas la connexion ni le droit. */
const unfit = (e: { code?: string }): boolean => /^2[23]/.test(e.code ?? "");

async function saveBalances(sb: SupabaseClient, today: string, until: number): Promise<void> {
  const lines = await readBalances(until), listed = new Set(lines.map((l) => l.currency)), last = new Map<string, number>();
  for (const r of must(await sb.from("finance_bank_balances").select("currency,amount").eq("provider", PROVIDER).neq("currency", "EUR").order("day", { ascending: false }).limit(200)) as { currency: string; amount: number }[]) if (!last.has(r.currency)) last.set(r.currency, Number(r.amount));
  // Une devise vidée depuis hier s'écrit à zéro une fois, sinon son ancien solde resterait affiché.
  for (const [currency, amount] of last) if (amount !== 0 && !listed.has(currency)) lines.push({ currency, amount: 0 });
  const read_at = new Date().toISOString();
  must(await sb.from("finance_bank_balances").upsert(lines.map((l) => ({ ...l, provider: PROVIDER, day: today, read_at })), { onConflict: "provider,currency,day" }));
}

/** Noms des administrateurs : un virement de l'un d'eux n'est pas rattaché tout seul. */
async function admins(sb: SupabaseClient): Promise<string[]> {
  const rows = must(await sb.from("profiles").select("display_name").eq("role", "agency").is("permissions", null).is("disabled_at", null)) as { display_name: string | null }[];
  return rows.flatMap((r) => r.display_name?.trim() || []);
}
/** Le journal de Studio raconte aussi une facture payée toute seule, sans auteur. Un journal en panne n'annule rien. */
const journal = (sb: SupabaseClient): NonNullable<Ctx["journal"]> => async (kind, i) => {
  const { error } = await sb.from("activity_log").insert({ kind, actor_id: null, client_id: i.client_id, entity_id: i.id, summary: `${i.number} payée` });
  if (error) console.error(`[banque] journal non écrit (${error.code})`);
};
