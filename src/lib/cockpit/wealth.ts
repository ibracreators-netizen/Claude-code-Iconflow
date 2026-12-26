/** L'argent personnel : soldes connus un jour donné, fortune nette, ce qui a été gagné sans compter les comptes ajoutés en route. */
import { cents } from "@/lib/data/money";
import { addDays, type Range } from "@/lib/finance/calc";
import { ACCOUNT_KINDS, LIQUID, type Account, type AccountKind, type Balance, type Point, type Wealth } from "./types";

export interface Books {
  accounts: Account[];
  /** Dernier solde connu ce jour-là, en centimes, sans regarder si le compte est fermé. */
  last(account: Account, day: string): Balance | null;
  /** Jour de son premier solde. */
  start(account: Account): string | null;
  first: { perso: string | null; pro: string | null; liquid: string | null };
}
export const openOn = (a: Account, day: string): boolean => !a.closed_on || day < a.closed_on;
export const signOf = (kind: AccountKind): 1 | -1 => (kind === "dette" ? -1 : 1);

export function books(accounts: readonly Account[], balances: readonly Balance[]): Books {
  const by = new Map<string, Balance[]>();
  for (const b of balances) { if (!Number.isFinite(b.amount)) continue; const l = by.get(b.account_id); if (l) l.push(b); else by.set(b.account_id, [b]); }
  for (const l of by.values()) l.sort((a, b) => a.day.localeCompare(b.day));
  const list = [...accounts].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at) || a.name.localeCompare(b.name, "fr"));
  const first = (keep: (k: AccountKind) => boolean) => list.filter((a) => keep(a.kind)).flatMap((a) => by.get(a.id)?.[0]?.day ?? []).sort()[0] ?? null;
  return {
    accounts: list,
    last: (a, day) => { const l = by.get(a.id) ?? []; let found: Balance | null = null; for (const b of l) { if (b.day > day) break; found = b; } return found; },
    start: (a) => by.get(a.id)?.[0]?.day ?? null,
    first: { perso: first((k) => k !== "pro"), pro: first((k) => k === "pro"), liquid: first((k) => LIQUID.includes(k)) },
  };
}

/** Somme des soldes connus un jour donné (dettes en négatif), sans les comptes `skip`. null : aucun solde connu. */
export function total(b: Books, day: string, keep: (k: AccountKind) => boolean, skip?: ReadonlySet<string>): number | null {
  const rows = b.accounts.filter((a) => keep(a.kind) && openOn(a, day) && !skip?.has(a.id)).flatMap((a) => { const x = b.last(a, day); return x ? [signOf(a.kind) * cents(x.amount)] : []; });
  return rows.length ? rows.reduce((s, n) => s + n, 0) / 100 : null;
}
export const PERSO = (k: AccountKind) => k !== "pro";
export const net = (b: Books, day: string) => total(b, day, PERSO);
export const liquid = (b: Books, day: string) => total(b, day, (k) => LIQUID.includes(k));
/** Les comptes de l'agence saisis à la main. Avec le compte relié : `till` (bank.ts). */
export const cash = (b: Books, day: string, skip?: ReadonlySet<string>) => total(b, day, (k) => k === "pro", skip);

export interface Gain { value: number | null; /** Comptes ajoutés pendant la période : pas comptés. */ added: string[]; /** Dettes ajoutées pendant la période : on ne sait plus dire ce qui est gagné et ce qui est emprunté. */ owed: string[]; /** Soldes connus au début, mais aucun mis à jour depuis. */ stale: boolean }
/**
 * Ce que la fortune a pris sur une période, sur les seuls comptes qui avaient déjà un solde au début : ajouter un vieux livret
 * n'est pas gagner. Un compte fermé en route finit à zéro (son argent est parti ailleurs, où il se compte). Une dette ajoutée en
 * route peut être un prêt reçu (l'argent est sur un compte, il n'est pas gagné) ou une vieille dette enfin notée : dans le doute,
 * la valeur reste inconnue.
 */
export function gain(b: Books, r: Range): Gain {
  let sum = 0, known = 0, fresh = false; const added: string[] = [], owed: string[] = [], eve = addDays(r.from, -1);
  for (const a of b.accounts) {
    if (a.kind === "pro" || !openOn(a, eve)) continue;
    const end = b.last(a, r.to), before = b.last(a, eve), opening = b.last(a, r.from), start = before ?? opening;
    if (!end) continue;
    if (!start) { if (openOn(a, r.to)) (a.kind === "dette" ? owed : added).push(a.name); continue; }
    known++;
    const open = openOn(a, r.to);
    if (!open || end.day > start.day) fresh = true;
    sum += signOf(a.kind) * ((open ? cents(end.amount) : 0) - cents(start.amount));
  }
  return { value: known && fresh && !owed.length ? sum / 100 || 0 : null, added, owed: known ? owed : [], stale: known > 0 && !fresh };
}

/** `byKind` : ce que tu possèdes, par type. Les dettes sont à part (`debts`). `accounts` : tous les comptes, l'agence et les fermés compris ; `replaced` : ceux que le compte relié remplace. */
export function wealth(b: Books, today: string, history: Point[], replaced?: ReadonlySet<string>): Wealth {
  const accounts = b.accounts.map((account) => { const x = b.last(account, today); return { account, amount: x?.amount ?? null, day: x?.day ?? null, ...(replaced?.has(account.id) ? { replaced: true } : {}) }; });
  const counted = accounts.filter((x) => x.account.kind !== "pro" && openOn(x.account, today) && x.amount !== null);
  const byKind = (Object.keys(ACCOUNT_KINDS) as AccountKind[]).filter((k) => k !== "pro" && k !== "dette").flatMap((kind) => { const l = counted.filter((x) => x.account.kind === kind); return l.length ? [{ kind, label: ACCOUNT_KINDS[kind], amount: l.reduce((s, x) => s + cents(x.amount!), 0) / 100 }] : []; });
  return { net: net(b, today), liquid: liquid(b, today), debts: counted.filter((x) => x.account.kind === "dette").reduce((s, x) => s + cents(x.amount!), 0) / 100, asOf: counted.map((x) => x.day!).sort().at(-1) ?? null, byKind, accounts, history };
}
export const NO_WEALTH = (history: Point[]): Wealth => ({ net: null, liquid: null, debts: 0, asOf: null, byKind: [], accounts: [], history });
