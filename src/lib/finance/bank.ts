/** Rattacher les virements : fonctions pures (aucun import serveur), les mêmes pour la page, la lecture automatique et les vérifications. */
import { cents } from "@/lib/data/money";
import { fmt } from "@/lib/utils";
import { daysBetween, isIssued, type InvoiceView, type Ledger } from "./calc";
import { isProvisional } from "./rules";
import { BANK_PROVIDERS, NOT_INCOME, type Bank, type BankBalance, type BankSummary, type Movement, type MovementMatch, type Suggestion } from "./bank-types";

export interface MatchInput {
  bank: Bank; ledger: Ledger; today: string;
  /** Noms qui désignent l'agence ou son propriétaire (émetteur, administrateurs). */
  owners: readonly string[]; clientName: (id: string) => string | null;
  /** Raison sociale du client (coordonnées de facturation) : c'est souvent elle que la banque écrit. */
  legalName?: (id: string) => string | null;
}
/** Un paiement saisi à la main à ce nombre de jours du virement est sans doute le même argent. */
export const SAME_MONEY_DAYS = 10;
const MAX_CHOICES = 5;
const euros = (n: number): string => (cents(n) % 100 === 0 ? fmt.eur(n) : fmt.eurCents(n));

/** Une ligne de la base (ou de la démo) avec ses rattachements. `left` : ce qui reste à expliquer. */
export function toMovement(r: Omit<Movement, "matches" | "left">, matches: MovementMatch[]): Movement {
  const used = matches.reduce((a, x) => a + cents(x.amount), 0), closed = r.reason !== null || r.status === "annule";
  return {
    id: r.id, provider: r.provider, external_id: r.external_id, status: r.status, amount: r.amount, currency: r.currency, received_on: r.received_on, payer: r.payer, reference: r.reference,
    own: r.own === true, reason: r.reason, decided_at: r.decided_at, hands_off: r.hands_off, matches, left: closed ? 0 : Math.max(0, cents(r.amount) - used) / 100,
  };
}
/** Virement en euros, crédité, qui attend encore sa facture. */
export const isWaiting = (m: Movement): boolean => m.status === "recu" && m.currency === "EUR" && m.reason === null && cents(m.left) > 0;

/* ─── Reconnaître un numéro dans un libellé ────────────────────────────── */

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[°º]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ");
/** Mots que les banques ou les clients collent devant le numéro : « FACTF20260012 », « REFF-2026-0012 ». */
const GLUED = /^(?:FACTURES?|FACT|FAC|INVOICE|INV|REF|REFERENCE|NUMERO|NUM|NO|N|VIREMENT|VIR|PAIEMENT|REGLEMENT|SOLDE|ACOMPTE)*$/;
const WORDS: Record<string, "F" | "D" | "A"> = { FACTURE: "F", FACTURES: "F", FACT: "F", FAC: "F", INVOICE: "F", INV: "F", DEVIS: "D", AVOIR: "A" };
interface Token { type: "F" | "D" | "A" | null; year: string; rank: string; /** « 001 2 » : la banque a coupé le numéro, on ne sait pas lequel c'est. */ cut: boolean; /** Rien ne laisse croire que c'est un morceau d'un autre numéro. */ clean: boolean }
/** Tout ce qui ressemble à un numéro de pièce : une année, puis un rang, avec ou sans lettre devant. */
function tokens(text: string): Token[] {
  const out: Token[] = [], found = /(?<!\d)(20\d{2})[ \-._/]{0,3}(\d{1,8})(?!\d)/g;
  for (let r = found.exec(text); r; r = found.exec(text)) {
    let before = text.slice(0, r.index).replace(/[ \-._/:#]+$/, "");
    before = before.replace(/(^|[^A-Z])(?:N|NO|NR|NUM|NUMERO)$/, "$1").replace(/[ \-._/:#]+$/, "");
    const run = /[A-Z]+$/.exec(before)?.[0] ?? "", last = run.slice(-1), after = text.slice(r.index + r[0].length);
    const type = WORDS[run] ?? ((last === "F" || last === "D" || last === "A") && GLUED.test(run.slice(0, -1)) ? last : null);
    out.push({ type, year: r[1], rank: r[2], cut: r[2].length < 4 && /^ \d/.test(after), clean: !/\d$/.test(before.slice(0, before.length - run.length)) && !/^(?:[A-Z]|[-/._]\d)/.test(after) });
    found.lastIndex = r.index + 1; // « DÉCEMBRE 2026 2026-0012 » : l'année qui précède ne doit pas cacher le numéro
  }
  return out;
}
/** Les factures citées par le libellé. `sure` : un seul numéro dans tout le libellé, écrit en entier, et c'est celui de cette facture. */
export function cited(reference: string | null, ledger: Ledger): { views: InvoiceView[]; sure: boolean } {
  const text = plain(reference ?? ""), views = new Set<InvoiceView>(), names = new Set<string>(); let clean = true;
  if (!text) return { views: [], sure: false };
  const byNumber = new Map(ledger.views.filter((v) => !isProvisional(v.invoice.number)).map((v) => [plain(v.invoice.number), v]));
  for (const t of tokens(text)) {
    const exact = byNumber.get(`${t.type ?? "F"}-${t.year}-${t.rank}`), short = t.type && t.rank.length < 4 && !t.cut ? byNumber.get(`${t.type}-${t.year}-${t.rank.padStart(4, "0")}`) : undefined, v = exact ?? short;
    if (!t.type && !v) continue; // une date, un montant : pas un numéro de pièce
    names.add(v ? v.invoice.number : `${t.type}-${t.year}-${t.rank}`);
    if (!t.type || !exact || !t.clean) clean = false;
    if (v?.invoice.type === "facture") views.add(v);
  }
  // Numéros d'une autre forme (anciennes factures) : le numéro entier, entouré de rien d'autre.
  for (const [number, v] of byNumber) {
    if (v.invoice.type !== "facture" || /^F-\d{4}-\d+$/.test(number) || (number.match(/\d/g)?.length ?? 0) < 3) continue;
    const parts = number.match(/[A-Z]+|\d+/g)!;
    if (new RegExp(`(?<![A-Z0-9])${parts.join("[ \\-._/]*")}(?![A-Z0-9]|[-/._]\\d)`).test(text)) { views.add(v); names.add(number); }
  }
  return { views: [...views], sure: clean && names.size === 1 && views.size === 1 };
}

/* ─── Reconnaître un nom ───────────────────────────────────────────────── */

const LEGAL = new Set("SAS SASU SARL EURL SA SCI SNC EI EIRL LTD LIMITED GMBH BV SRL SPRL INC LLC M MR MME MLLE MONSIEUR MADAME STE SOCIETE ETS".split(" "));
/** Seuls, ces mots ne désignent personne. */
const COMMON = new Set("FORMATION ACADEMY AGENCE AGENCY STUDIO GROUPE GROUP ATELIER MAISON CONSULTING CONSEIL SERVICES FRANCE PARIS EXEMPLE COMPANY".split(" "));
const wordsOf = (name: string): string[] => plain(name).split(/[^A-Z0-9]+/).filter((w) => w && !LEGAL.has(w));
/** « LASHEA SAS » et « Lashéa » ; « M DUPONT JEAN » et « Jean Dupont ». Un seul mot court ou courant ne suffit pas. */
export function sameName(a: string | null, b: string | null): boolean {
  const x = wordsOf(a ?? ""), y = wordsOf(b ?? ""); if (!x.length || !y.length) return false;
  if (x.join("") === y.join("")) return true;
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.every((w) => many.includes(w)) && (few.length > 1 || (few[0].length >= 5 && !COMMON.has(few[0])));
}
/** Le propriétaire de l'agence : un prénom seul ne suffit pas, il écarterait un client qui le porte aussi. */
const isOwner = (payer: string | null, owner: string): boolean => { const x = wordsOf(payer ?? ""), y = wordsOf(owner); return x.length > 1 && y.length > 1 ? sameName(payer, owner) : x.length > 0 && x.join("") === y.join(""); };

/* ─── Proposer ─────────────────────────────────────────────────────────── */

/** Ce qu'une facture peut encore recevoir sans trop-perçu : le reste dû, et la part « marquée payée » sans détail. */
const room = (v: InvoiceView): number => cents(v.due) + cents(v.undetailed);
const num = (v: InvoiceView): string => v.invoice.number;
const oldest = (a: InvoiceView, b: InvoiceView): number => a.invoice.due_date.localeCompare(b.invoice.due_date) || num(a).localeCompare(num(b));

/** La meilleure proposition pour un virement reçu qui a encore un reste. */
export function suggest(m: Movement, input: MatchInput): Suggestion {
  const none = (why: string): Suggestion => ({ kind: "aucune", why });
  if (m.reason) return none(`${NOT_INCOME[m.reason]}.`);
  if (m.status === "en_attente") return none("Ta banque le contrôle encore. Tu pourras le rattacher quand il sera crédité.");
  if (m.status === "annule") return none("Refusé ou repris par la banque.");
  if (m.currency !== "EUR") return none(`Reçu en ${m.currency} : saisis le paiement en euros à la main, sur sa facture.`);
  const left = cents(m.left); if (left <= 0) return none("Déjà rattaché en entier.");

  const { ledger } = input, open = ledger.views.filter((v) => v.invoice.type === "facture" && isIssued(v.invoice) && room(v) > 0).sort(oldest);
  const label = cited(m.reference, ledger), named = label.views.filter((v) => open.includes(v));
  const mine = m.own || input.owners.some((o) => isOwner(m.payer, o));
  if (mine && !named.length) return { kind: "moi", why: "On dirait un virement de toi à toi." };

  // Le client qui paie, d'après le nom donné par la banque.
  const isPayer = (id: string) => sameName(m.payer, input.clientName(id)) || sameName(m.payer, input.legalName?.(id) ?? null);
  const payers = new Set(m.payer ? [...new Set(ledger.views.map((v) => v.invoice.client_id))].filter(isPayer) : []);

  const same = alreadyEntered(m, input, label.views, payers); if (same) return same;

  const pay = (v: InvoiceView, kind: "certain" | "probable", why: string): Suggestion => ({ kind, invoice_id: v.invoice.id, amount: Math.min(left, room(v)) / 100, why });
  if (named.length === 1) {
    const v = named[0], due = cents(v.due), rest = room(v) - left;
    if (left === due) return pay(v, label.sure && !mine && isUntouched(m) ? "certain" : "probable", `Le libellé cite ${num(v)}, et c'est exactement ce qui reste dû.`);
    if (due === 0) return pay(v, "probable", `Le libellé cite ${num(v)}, marquée payée sans détail : ce virement l'explique.`);
    return pay(v, "probable", rest > 0 ? `Le libellé cite ${num(v)} : après ce virement, il restera ${euros(rest / 100)} à recevoir.` : `Le libellé cite ${num(v)}, où il reste ${euros(room(v) / 100)} à recevoir. Le reste du virement sera encore à rattacher.`);
  }
  if (named.length > 1) return choices(named, `Le libellé cite ${named.length} factures.`);

  const theirs = open.filter((v) => payers.has(v.invoice.client_id)), exact = open.filter((v) => cents(v.due) === left), who = m.payer ?? "Ce client";
  const theirExact = theirs.filter((v) => cents(v.due) === left);
  if (theirExact.length === 1) return pay(theirExact[0], "probable", `${who} doit exactement ce montant sur ${num(theirExact[0])}.`);
  if (theirs.length === 1) {
    const rest = room(theirs[0]) - left;
    return pay(theirs[0], "probable", `${num(theirs[0])} est la seule facture à payer de ${who}.${rest > 0 ? ` Après ce virement, il restera ${euros(rest / 100)}.` : ""}`);
  }
  if (!theirs.length && exact.length === 1) return pay(exact[0], "probable", `${num(exact[0])} est la seule facture où il reste exactement ${euros(m.left)}.`);
  if (!theirs.length && exact.length > 1) return choices(exact, `${exact.length} factures attendent exactement ${euros(m.left)}.`);
  const pair = pairOf(theirs.length ? theirs : open, left);
  if (pair) return choices([...pair, ...theirs.filter((v) => !pair.includes(v))], `${num(pair[0])} et ${num(pair[1])} font ensemble ${euros(m.left)}.`);
  if (theirs.length) return choices([...theirExact, ...theirs.filter((v) => !theirExact.includes(v))], `${who} a ${theirs.length} factures à payer.`);
  return none(`Aucune facture de ${euros(m.left)}. Crée-la, puis reviens ici.`);
}
const choices = (views: InvoiceView[], why: string): Suggestion => ({ kind: "choix", invoice_ids: views.slice(0, MAX_CHOICES).map((v) => v.invoice.id), why });
/** La règle automatique peut encore s'en occuper : personne n'y a touché. */
export const isUntouched = (m: Movement): boolean => isWaiting(m) && !m.hands_off && !m.own && !m.matches.length;
/** Deux factures d'un même client dont les restes dus font ce montant. */
function pairOf(views: InvoiceView[], left: number): [InvoiceView, InvoiceView] | null {
  for (const [n, a] of views.entries()) { const b = views.slice(n + 1).find((x) => x.invoice.client_id === a.invoice.client_id && cents(a.due) > 0 && cents(x.due) > 0 && cents(a.due) + cents(x.due) === left); if (b) return [a, b]; }
  return null;
}
/**
 * Un paiement du même montant déjà saisi à la main, à quelques jours près, qu'aucun virement n'explique. Un numéro cité ne vaut que
 * pour sa facture ; un payeur reconnu, que pour les siennes. Espèces et chèques n'arrivent pas par virement.
 */
function alreadyEntered(m: Movement, { bank, ledger }: MatchInput, named: InvoiceView[], payers: ReadonlySet<string>): Suggestion | null {
  const linked = new Set(bank.movements.flatMap((x) => x.matches.map((y) => y.payment_id))), gap = (day: string) => Math.abs(daysBetween(day, m.received_on));
  const found = ledger.receipts.filter((r) => {
    if (r.implicit || cents(r.amount) !== cents(m.left) || linked.has(r.id) || gap(r.paid_on) > SAME_MONEY_DAYS || r.method === "especes" || r.method === "cheque") return false;
    const v = ledger.byId.get(r.invoice_id); if (!v) return false;
    return named.length ? named.includes(v) : payers.size ? payers.has(v.invoice.client_id) : true;
  }).sort((a, b) => Number(b.method === "virement") - Number(a.method === "virement") || gap(a.paid_on) - gap(b.paid_on) || a.id.localeCompare(b.id))[0];
  if (!found) return null;
  return { kind: "deja_saisi", payment_id: found.id, invoice_id: found.invoice_id, amount: found.amount, why: `Un paiement de ${euros(found.amount)} du ${fmt.dateLong(`${found.paid_on}T12:00:00Z`)} est déjà saisi sur ${num(ledger.byId.get(found.invoice_id)!)}. Relie-le : il ne comptera qu'une fois.` };
}

/** Ce que la règle automatique a le droit de faire seule : les propositions « certain », un virement jamais touché. Une facture n'est payée que par le plus ancien. */
export function certain(input: MatchInput): { movement: Movement; invoice_id: string; amount: number }[] {
  const taken = new Set<string>();
  return input.bank.movements.filter(isUntouched).sort((a, b) => a.received_on.localeCompare(b.received_on) || a.id.localeCompare(b.id)).flatMap((movement) => {
    const s = suggest(movement, input);
    if (s.kind !== "certain" || taken.has(s.invoice_id)) return [];
    taken.add(s.invoice_id);
    return [{ movement, invoice_id: s.invoice_id, amount: s.amount }];
  });
}

/* ─── Résumé et soldes ─────────────────────────────────────────────────── */

/** Dernier solde lu ce jour-là ou avant, par devise. */
function lastBalances(bank: Bank, day: string): Map<string, BankBalance> {
  const out = new Map<string, BankBalance>();
  for (const b of bank.balances) if (b.day <= day && (out.get(b.currency)?.day ?? "") < b.day) out.set(b.currency, b);
  return out;
}
/** null : aucune banque reliée (rien n'a jamais été essayé). */
export function bankSummary(bank: Bank, today: string): BankSummary | null {
  if (!bank.state?.last_try_at && !bank.balances.length && !bank.movements.length) return null;
  const last = lastBalances(bank, today), eur = last.get("EUR"), waiting = bank.movements.filter(isWaiting), provider = bank.state?.provider ?? "airwallex";
  return {
    provider, label: BANK_PROVIDERS[provider], balance: eur ? { amount: eur.amount, day: eur.day } : null,
    others: [...last.values()].filter((b) => b.currency !== "EUR" && cents(b.amount) !== 0).map((b) => ({ currency: b.currency, amount: b.amount })).sort((a, b) => a.currency.localeCompare(b.currency)),
    waiting: { count: waiting.length, amount: waiting.reduce((a, m) => a + cents(m.left), 0) / 100, oldest: waiting.reduce<string | null>((a, m) => (a === null || m.received_on < a ? m.received_on : a), null) },
    taken: bank.movements.filter((m) => m.status === "annule" && m.matches.length > 0).length,
    readAt: bank.state?.last_sync_at ?? null, error: bank.state?.last_error ?? null,
  };
}
/** Solde en euros connu ce jour-là (le dernier lu ce jour ou avant). null : rien de lu encore. */
export function balanceOn(bank: Bank, day: string): number | null { return lastBalances(bank, day).get("EUR")?.amount ?? null; }
