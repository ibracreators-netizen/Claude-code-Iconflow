/** Rattacher les virements : fonctions pures (aucun import serveur), les mêmes pour la page, la lecture automatique et les vérifications. */
import { cents } from "@/lib/data/money";
import { fmt } from "@/lib/utils";
import { daysBetween, isIssued, type InvoiceView, type Ledger, type Receipt } from "./calc";
import { isProvisional } from "./rules";
import { PAYMENT_METHODS } from "./types";
import { BANK_PROVIDERS, FILED, type Bank, type BankBalance, type BankSummary, type Movement, type MovementMatch, type Suggestion } from "./bank-types";

export interface MatchInput {
  bank: Pick<Bank, "movements">; ledger: Ledger; today: string;
  /** Noms qui désignent l'agence ou son propriétaire (émetteur, administrateurs). */
  owners: readonly string[]; clientName: (id: string) => string | null;
  /** Raison sociale du client (coordonnées de facturation) : c'est souvent elle que la banque écrit. */
  legalName?: (id: string) => string | null;
  /** Tous les clients de Studio : celui qui paie n'a peut-être encore aucune facture. Absent : ceux qui en ont une. */
  clients?: readonly string[];
  /** Les e-mails d'un client, en minuscules : une vente Whop donne celui du payeur. */
  emails?: (id: string) => readonly string[];
  /** Ce virement est un versement de Whop : ses ventes sont déjà comptées. */
  isPayout?: (m: Movement) => boolean;
  /** Whop a versé ce montant-là ces jours-ci : le jour de ce versement, ou null. Un indice, pas une preuve. */
  sameAsPayout?: (m: Movement) => string | null;
}
/** Un paiement saisi à la main à ce nombre de jours du virement est sans doute le même argent. */
export const SAME_MONEY_DAYS = 10;
const MAX_CHOICES = 5;
const euros = (n: number): string => (cents(n) % 100 === 0 ? fmt.eur(n) : fmt.eurCents(n));

/** Une ligne de la base (ou de la démo) avec ses rattachements. `left` : ce qui reste à expliquer. */
export function toMovement(r: Omit<Movement, "matches" | "left">, matches: MovementMatch[], sale: Pick<Movement, "email" | "fee" | "refunded" | "dispute" | "lowered"> = {}): Movement {
  const used = matches.reduce((a, x) => a + cents(x.amount), 0), closed = r.reason !== null || r.status === "annule";
  return {
    id: r.id, provider: r.provider, external_id: r.external_id, status: r.status, amount: r.amount, currency: r.currency, received_on: r.received_on, arrived_on: r.arrived_on ?? null, payer: r.payer, reference: r.reference,
    ...sale, own: r.own === true, reason: r.reason, decided_at: r.decided_at, hands_off: r.hands_off, matches, left: closed ? 0 : Math.max(0, cents(r.amount) - used) / 100,
  };
}
/** Virement en euros, crédité, qui attend encore sa facture. */
export const isWaiting = (m: Movement): boolean => m.status === "recu" && m.currency === "EUR" && m.reason === null && cents(m.left) > 0;
/** Reçu dans une autre devise, pas encore saisi en euros. */
export const isForeign = (m: Movement): boolean => m.status === "recu" && m.currency !== "EUR" && m.reason === null;
/** L'argent est reparti alors qu'un paiement le compte encore : rattaché, ou saisi en euros à la main. */
export const isTaken = (m: Movement): boolean => m.status === "annule" && (m.matches.length > 0 || m.reason === "saisi");
/** La banque a baissé le montant après coup : les paiements comptent plus que ce qui est arrivé. */
export const isShort = (m: Movement): boolean => m.status === "recu" && (m.lowered === true || m.matches.reduce((a, x) => a + cents(x.amount), 0) > cents(m.amount));

/* ─── Reconnaître un numéro dans un libellé ────────────────────────────── */

const plain = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[°º]/g, " ").replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\s+/g, " ");
/** Mots que les banques ou les clients collent devant le numéro : « FACTF20260012 », « REFF-2026-0012 ». */
const GLUED = /^(?:FACTURES?|FACT|FAC|INVOICE|INV|REF|REFERENCE|NUMERO|NUM|NO|N|VIREMENT|VIR|PAIEMENT|REGLEMENT|SOLDE|ACOMPTE)*$/;
const WORDS: Record<string, "F" | "D" | "A"> = { FACTURE: "F", FACTURES: "F", FACT: "F", FAC: "F", INVOICE: "F", INV: "F", DEVIS: "D", AVOIR: "A" };
interface Token { type: "F" | "D" | "A" | null; year: string; rank: string; /** « 001 2 » : la banque a coupé le numéro, on ne sait pas lequel c'est. */ cut: boolean; /** Rien ne laisse croire que c'est un morceau d'un autre numéro. */ clean: boolean; /** Écrit comme un numéro, sans doute possible : « Facture 2026 1200 EUR » n'en est pas un. */ tight: boolean; /** Ce qui suit. */ after: string }
/** Une date entière (« 2026-12-25 ») n'est pas un numéro suivi d'autre chose. */
const DATE = /^20\d{2}([-/. ])(?:0?[1-9]|1[0-2])\1(?:0?[1-9]|[12]\d|3[01])(?!\d)/;
/** Tout ce qui ressemble à un numéro de pièce : une année, puis un rang, avec ou sans lettre devant. */
function tokens(text: string): Token[] {
  const out: Token[] = [], found = /(?<!\d)(20\d{2})[ \-._/]{0,3}(\d{1,8})(?!\d)/g;
  for (let r = found.exec(text); r; r = found.exec(text)) {
    if (DATE.test(text.slice(r.index))) { found.lastIndex = r.index + r[0].length; continue; }
    let before = text.slice(0, r.index).replace(/[ \-._/:#]+$/, "");
    before = before.replace(/(^|[^A-Z])(?:N|NO|NR|NUM|NUMERO)$/, "$1").replace(/[ \-._/:#]+$/, "");
    const run = /[A-Z]+$/.exec(before)?.[0] ?? "", last = run.slice(-1), after = text.slice(r.index + r[0].length);
    const type = WORDS[run] ?? ((last === "F" || last === "D" || last === "A") && GLUED.test(run.slice(0, -1)) ? last : null);
    out.push({ type, year: r[1], rank: r[2], cut: r[2].length < 4 && /^ \d/.test(after), clean: !/\d$/.test(before.slice(0, before.length - run.length)) && !/^(?:[A-Z]|[-/._]\d)/.test(after),
      tight: r[2].length > 2 && (WORDS[run] === undefined || /[-/._]/.test(r[0])) && !/^[.,]?\d{0,2} ?(?:EUR|€)/.test(after), after });
    found.lastIndex = r.index + 1; // « DÉCEMBRE 2026 2026-0012 » : l'année qui précède ne doit pas cacher le numéro
  }
  return out;
}
/** « F-2026-0012 et 0013 », « + 13 », « , 0013 », « à 0014 » : la suite du libellé cite d'autres pièces en abrégé. Une date ou un montant n'en sont pas. */
function* others(after: string, find: (rank: string) => InvoiceView | undefined): Generator<InvoiceView> {
  for (let rest = after; ;) {
    const r = /^ ?(?:ET|AU?|[+&,;/-])? ?(?:F ?-? ?)?(\d{1,8})(?!\d|[/.-]\d|[.,]\d| ?(?:EUR|€|%))/.exec(rest), v = r ? find(r[1]) ?? find(r[1].padStart(4, "0")) : undefined;
    if (!r || !v) return;
    yield v; rest = rest.slice(r[0].length);
  }
}
/** Ce que le libellé cite. `views` : des factures. `quotes` : des devis. `stray` : un numéro que Finance ne connaît pas, ou un avoir. `sure` : un seul numéro dans tout le libellé, écrit en entier, et c'est celui d'une facture. */
export function cited(reference: string | null, ledger: Ledger): { views: InvoiceView[]; quotes: InvoiceView[]; stray: string | null; sure: boolean } {
  const text = plain(reference ?? ""), views = new Set<InvoiceView>(), quotes = new Set<InvoiceView>(), names = new Set<string>(); let clean = true, stray: string | null = null;
  if (!text) return { views: [], quotes: [], stray, sure: false };
  const byNumber = new Map(ledger.views.filter((v) => !isProvisional(v.invoice.number)).map((v) => [plain(v.invoice.number), v]));
  for (const t of tokens(text)) {
    const exact = byNumber.get(`${t.type ?? "F"}-${t.year}-${t.rank}`), short = t.type && t.rank.length < 4 && !t.cut ? byNumber.get(`${t.type}-${t.year}-${t.rank.padStart(4, "0")}`) : undefined, v = exact ?? short;
    if (!t.type && !v) continue; // une date, un montant : pas un numéro de pièce
    names.add(v ? v.invoice.number : `${t.type}-${t.year}-${t.rank}`);
    if (!t.type || !exact || !t.clean || /^ ?(?:ET|AU?|[+&,;/-])? ?(?:F ?-? ?)?0\d{2,7}(?!\d)/.test(t.after)) clean = false; // « et 0099 » : une autre pièce, même inconnue
    if (v?.invoice.type === "facture") views.add(v); else if (v?.invoice.type === "devis") quotes.add(v); else if (v || (t.tight && !t.cut)) stray ??= v ? v.invoice.number : `${t.type}-${t.year}-${t.rank}`;
    if (v?.invoice.type === "facture") for (const o of others(t.after, (rank) => byNumber.get(`F-${t.year}-${rank}`))) { views.add(o); names.add(o.invoice.number); }
  }
  // Numéros d'une autre forme (anciennes factures) : le numéro entier, entouré de rien d'autre.
  for (const [number, v] of byNumber) {
    if (v.invoice.type !== "facture" || /^F-\d{4}-\d+$/.test(number) || (number.match(/\d/g)?.length ?? 0) < 3) continue;
    const parts = number.match(/[A-Z]+|\d+/g)!;
    if (new RegExp(`(?<![A-Z0-9])${parts.join("[ \\-._/]*")}(?![A-Z0-9]|[-/._]\\d)`).test(text)) { views.add(v); names.add(number); }
  }
  return { views: [...views], quotes: [...quotes], stray, sure: clean && names.size === 1 && views.size === 1 };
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
const isOpen = (v: InvoiceView): boolean => v.invoice.type === "facture" && isIssued(v.invoice) && room(v) > 0;

/** L'agence se verse de l'argent à elle-même, et aucune facture à payer n'est citée. */
export const looksOwn = (m: Movement, { ledger, owners, isPayout }: Pick<MatchInput, "ledger" | "owners" | "isPayout">): boolean => (m.own === true || isPayout?.(m) === true || owners.some((o) => isOwner(m.payer, o))) && !cited(m.reference, ledger).views.some(isOpen);

/** Les clients que ce payeur peut être, d'après le nom donné par la banque ou l'e-mail donné par Whop. */
function payersOf(m: Movement, input: MatchInput): Set<string> {
  if (!m.payer && !m.email) return new Set();
  const isPayer = (id: string) => (!!m.email && !!input.emails?.(id).includes(m.email)) || sameName(m.payer, input.clientName(id)) || sameName(m.payer, input.legalName?.(id) ?? null);
  return new Set([...new Set([...(input.clients ?? []), ...input.ledger.views.map((v) => v.invoice.client_id)])].filter(isPayer));
}
/** La meilleure proposition pour un virement reçu qui a encore un reste. */
export function suggest(m: Movement, input: MatchInput): Suggestion {
  const best = propose(m, input), sent = best.kind === "aucune" && m.status === "recu" && !m.reason && cents(m.left) > 0 ? input.sameAsPayout?.(m) : null;
  // Le même montant qu'un versement de Whop ne se dit que si rien d'autre n'explique ce virement : ni une facture, ni un client connu.
  if (!sent || payersOf(m, input).size) return best;
  return { kind: "moi", payout: true, why: `Whop t'a versé ce montant le ${fmt.date(`${sent}T12:00:00Z`, { day: "numeric", month: "long" })}. Si c'est ce versement, range-le : ses ventes sont déjà comptées.` };
}
function propose(m: Movement, input: MatchInput): Suggestion {
  const none = (why: string, more: { create?: boolean; client_id?: string; draft_id?: string } = {}): Suggestion => ({ kind: "aucune", why, ...more });
  if (m.reason) return none(`${FILED[m.reason]}.`);
  if (m.status === "en_attente") return none("Ta banque le contrôle encore. Tu pourras le rattacher quand il sera crédité.");
  if (m.status === "annule") return none("Refusé ou repris par la banque.");
  const left = cents(m.left); if (left <= 0) return none("Déjà rattaché en entier.");

  const { ledger } = input, open = ledger.views.filter(isOpen).sort(oldest), read = cited(m.reference, ledger);
  // Une facture citée que ce virement vient de payer ne dit plus rien de son reste.
  const label = { ...read, views: read.views.filter((v) => !m.matches.some((x) => x.invoice_id === v.invoice.id) || room(v) > 0) }, named = label.views.filter((v) => open.includes(v));
  if (!named.length && input.isPayout?.(m)) return { kind: "moi", payout: true, why: "C'est un versement de Whop : tes ventes y sont déjà comptées." };
  const mine = m.own === true || input.owners.some((o) => isOwner(m.payer, o));
  if (mine && !named.length) return { kind: "moi", why: "On dirait un virement de toi à toi." };
  // Après « de toi à toi » : un versement en dollars n'est pas le paiement d'un client.
  if (m.currency !== "EUR") return none(`Reçu en ${m.currency} : saisis le paiement en euros à la main, sur sa facture.`);

  const payers = payersOf(m, input), client_id = payers.size === 1 ? [...payers][0] : undefined, who = m.payer ?? "Ce client";

  const same = alreadyEntered(m, input, label.views, payers); if (same) return same;

  const pay = (v: InvoiceView, kind: "certain" | "probable", why: string): Suggestion => ({ kind, invoice_id: v.invoice.id, amount: Math.min(left, room(v)) / 100, why });
  /** Ce que ce virement laisse derrière lui, sur la facture ou sur lui-même. */
  const then = (v: InvoiceView): string => (left > room(v) ? " Le reste du virement sera encore à rattacher." : left < cents(v.due) ? ` Après ce virement, il restera ${euros((cents(v.due) - left) / 100)} à recevoir.` : "");
  if (named.length === 1) {
    const v = named[0], due = cents(v.due);
    if (left === due) return pay(v, label.sure && !mine && isUntouched(m) ? "certain" : "probable", `Le libellé cite ${num(v)}, et c'est exactement ce qui reste dû.`);
    if (due === 0) return pay(v, "probable", `Le libellé cite ${num(v)}, marquée payée sans détail : ce virement l'explique.${then(v)}`);
    return pay(v, "probable", left < room(v) ? `Le libellé cite ${num(v)} : après ce virement, il restera ${euros((room(v) - left) / 100)} à recevoir.` : `Le libellé cite ${num(v)}, où il reste ${euros(room(v) / 100)} à recevoir.${then(v)}`);
  }
  if (named.length > 1) return choices(named, `Le libellé cite ${named.length} factures.`, named.length === 2 && adds(named[0], named[1], left));
  // Le client a cité le devis : sa facture est celle qu'on a faite à partir de lui.
  const billed = label.quotes.length === 1 ? open.filter((v) => v.invoice.origin_id === label.quotes[0].invoice.id) : [];
  if (billed.length === 1) return pay(billed[0], "probable", `Le libellé cite le devis ${num(label.quotes[0])}, facturé par ${num(billed[0])}.${then(billed[0])}`);
  if (billed.length > 1) return choices(billed, `Le libellé cite le devis ${num(label.quotes[0])}, facturé en ${billed.length} fois.`);

  const best = guess(m, left, { open, ledger, payers, who, pay, then, none });
  // Le virement cite autre chose, ou vient d'un client qui n'a rien à payer : une facture trouvée par son seul montant n'est plus une réponse, c'est une question.
  const [closed] = label.views, [quote] = label.quotes, paid = closed && isIssued(closed.invoice);
  const doubt = paid ? `Le libellé cite ${num(closed)}, déjà ${closed.state === "creditee" ? "annulée par un avoir" : "payée"}.`
    : closed ? `Le libellé cite ${num(closed)}, ${closed.invoice.status === "brouillon" ? "encore en brouillon" : "qui est annulée"}.`
    : quote ? `Le libellé cite le devis ${num(quote)}, ${ledger.views.some((v) => v.invoice.origin_id === quote.invoice.id && isIssued(v.invoice)) ? "déjà facturé et payé" : "pas encore facturé"}.`
    : label.stray ? `Le libellé cite ${label.stray}, ${ledger.views.some((v) => num(v) === label.stray) ? "un avoir" : "un numéro que Finance ne connaît pas"}.`
    : payers.size && !open.some((v) => payers.has(v.invoice.client_id)) ? `${who} n'a aucune facture à payer.` : null;
  if (!doubt) return best;
  const views = (best.kind === "probable" ? [best.invoice_id] : best.kind === "choix" ? best.invoice_ids : []).flatMap((id) => ledger.byId.get(id) ?? []).filter((v) => !paid || v.invoice.client_id === closed.invoice.client_id);
  if (paid && !views.length) return { kind: "trop_percu", invoice_id: closed.invoice.id, amount: left / 100, why: `${doubt} Si ce client a payé deux fois, c'est un trop-perçu à lui rendre.` };
  // Le payeur et le montant exact disent la même chose : le numéro est sans doute mal recopié.
  if (!closed && !quote && best.kind === "probable" && payers.has(views[0].invoice.client_id) && cents(views[0].due) === left) return { ...best, why: `${best.why} ${doubt}` };
  if (views.length) return choices(views, `${doubt} ${views.length > 1 ? "D'autres factures pourraient" : `${num(views[0])} pourrait`} correspondre : à toi de vérifier.`);
  if (closed) return none(doubt, closed.invoice.status === "brouillon" ? { draft_id: closed.invoice.id } : {});
  return best.kind === "aucune" && best.create ? none(`${doubt} Crée la ${payers.size && !quote && !label.stray ? "sienne" : "facture"}, puis reviens ici.`, { create: true, ...(quote ? { client_id: quote.invoice.client_id } : client_id ? { client_id } : {}) }) : best;
}

interface Clues { open: InvoiceView[]; ledger: Ledger; payers: ReadonlySet<string>; who: string; pay: (v: InvoiceView, kind: "probable", why: string) => Suggestion; then: (v: InvoiceView) => string; none: (why: string, more?: { create?: boolean; draft_id?: string }) => Suggestion }
/** Rien d'utile dans le libellé : le payeur, puis le montant. */
function guess(m: Movement, left: number, { open, ledger, payers, who, pay, then, none }: Clues): Suggestion {
  const theirs = open.filter((v) => payers.has(v.invoice.client_id)), owing = theirs.filter((v) => v.due > 0), sum = euros(m.left);
  const due = (list: InvoiceView[]) => list.filter((v) => cents(v.due) === left), marked = (list: InvoiceView[]) => list.filter((v) => v.due === 0 && cents(v.undetailed) === left);
  if (theirs.length) {
    const exact = due(theirs), vague = marked(theirs);
    if (exact.length === 1) return pay(exact[0], "probable", `${who} doit exactement ce montant sur ${num(exact[0])}.`);
    if (!exact.length && vague.length === 1) return pay(vague[0], "probable", `${num(vague[0])}, de ${who}, est marquée payée sans détail : ce virement l'explique.`);
    if (!exact.length && owing.length === 1) return pay(owing[0], "probable", `${num(owing[0])} est la seule facture à payer de ${who}.${then(owing[0])}`);
    if (theirs.length === 1) return pay(theirs[0], "probable", `${num(theirs[0])}, de ${who}, est marquée payée sans détail : ce virement l'explique${left < room(theirs[0]) ? " en partie" : ""}.${then(theirs[0])}`);
    const pair = pairOf(theirs, left); if (pair) return choices([...pair, ...theirs.filter((v) => !pair.includes(v))], `${num(pair[0])} et ${num(pair[1])} font ensemble ${sum}.`, true);
    const list = [...new Set([...exact, ...vague, ...owing, ...theirs])];
    return choices(list, owing.length ? `${who} a ${owing.length} factures à payer.` : `${theirs.length} factures de ${who} sont marquées payées sans détail.`);
  }
  const exact = due(open), vague = marked(open), pair = pairOf(open, left);
  if (exact.length === 1) return pay(exact[0], "probable", `${num(exact[0])} est la seule facture où il reste exactement ${sum}.`);
  if (exact.length) return choices(exact, `${exact.length} factures attendent exactement ${sum}.`);
  if (vague.length === 1) return pay(vague[0], "probable", `${num(vague[0])} est déjà marquée payée, sans détail : c'est sans doute ce virement.`);
  if (pair) return choices(pair, `${num(pair[0])} et ${num(pair[1])} font ensemble ${sum}.`, true);
  if (vague.length) return choices(vague, `${vague.length} factures de ${sum} sont marquées payées sans détail.`);
  // Rien à payer de ce montant. Avant de conseiller d'en créer une : existe-t-elle déjà, en brouillon ou soldée ? Deux factures pour le même travail feraient trop de chiffre d'affaires et de TVA.
  const like = ledger.views.filter((v) => v.invoice.type === "facture" && cents(v.ttc) === left && (!payers.size || payers.has(v.invoice.client_id))), draft = like.find((v) => v.invoice.status === "brouillon"), partly = like.filter((v) => v.due > 0), done = like.filter((v) => isIssued(v.invoice) && v.state === "payee").sort((a, b) => oldest(b, a));
  if (partly.length) return choices(partly, partly.length > 1 ? `${partly.length} factures font ${sum}, mais elles sont déjà payées en partie.` : `${num(partly[0])} fait ${sum}, mais il n'y reste que ${euros(partly[0].due)} à payer.`);
  if (draft) return none(`Une facture de ${sum} est encore en brouillon. Émets-la, puis reviens ici.`, { draft_id: draft.invoice.id });
  if (done.length) return none(`Aucune facture à payer de ${sum}. ${done.length > 1 ? `${done.length} factures font ce montant, mais elles sont déjà payées` : `${num(done[0])} fait ce montant, mais elle est déjà payée`}.`);
  return none(`Aucune facture de ${sum}. Crée-la, puis reviens ici.`, { create: true });
}
const choices = (views: InvoiceView[], why: string, pair = false): Suggestion => ({ kind: "choix", invoice_ids: views.slice(0, MAX_CHOICES).map((v) => v.invoice.id), why, pair });
/** La règle automatique peut encore s'en occuper : personne n'y a touché. */
export const isUntouched = (m: Movement): boolean => isWaiting(m) && !m.hands_off && !m.own && !m.matches.length;
/** Deux factures d'un même client dont les restes dus font ce montant. */
const adds = (a: InvoiceView, b: InvoiceView, left: number): boolean => a.invoice.client_id === b.invoice.client_id && a.due > 0 && b.due > 0 && cents(a.due) + cents(b.due) === left;
function pairOf(views: InvoiceView[], left: number): [InvoiceView, InvoiceView] | null {
  for (const [n, a] of views.entries()) { const b = views.slice(n + 1).find((x) => adds(a, x, left)); if (b) return [a, b]; }
  return null;
}

/** Jours entre un paiement saisi à la main et le virement. Entre son arrivée et son crédit, zéro : la banque garde parfois un virement deux semaines en contrôle. */
export function daysApart(day: string, m: Pick<Movement, "received_on" | "arrived_on">): number {
  const from = m.arrived_on && m.arrived_on < m.received_on ? m.arrived_on : m.received_on;
  return day < from ? daysBetween(day, from) : day > m.received_on ? daysBetween(m.received_on, day) : 0;
}
/** Paiements de ce montant saisis à la main, qu'aucun virement n'explique : ce virement peut être le même argent. Espèces et chèques n'arrivent pas par virement. */
export function typedPayments(bank: Pick<Bank, "movements">, receipts: readonly Receipt[], amount: number): Receipt[] {
  const linked = new Set(bank.movements.flatMap((x) => x.matches.map((y) => y.payment_id)));
  return receipts.filter((r) => !r.implicit && cents(r.amount) === cents(amount) && !linked.has(r.id) && r.method !== "especes" && r.method !== "cheque");
}
/**
 * Un paiement du même montant déjà saisi à la main. Un payeur reconnu ne vaut que pour ses factures, et à quelques jours près. Un numéro
 * cité ne vaut que pour sa facture, mais sans limite de date : payer une seconde fois ce que quelqu'un a déjà noté se demande toujours.
 */
function alreadyEntered(m: Movement, { bank, ledger }: MatchInput, named: InvoiceView[], payers: ReadonlySet<string>): Suggestion | null {
  const gap = (r: Receipt) => daysApart(r.paid_on, m);
  const [found] = typedPayments(bank, ledger.receipts, m.left).filter((r) => {
    const v = ledger.byId.get(r.invoice_id); if (!v) return false;
    return named.length ? named.includes(v) : gap(r) <= SAME_MONEY_DAYS && (!payers.size || payers.has(v.invoice.client_id));
  }).sort((a, b) => Number(b.method === "virement") - Number(a.method === "virement") || gap(a) - gap(b) || a.id.localeCompare(b.id));
  if (!found) return null;
  // Un paiement noté « carte » n'est ce virement que si le libellé ou le payeur le dit aussi : le montant seul est une question.
  const near = gap(found) <= SAME_MONEY_DAYS, sure = near && (named.length > 0 || payers.size > 0 || found.method === "virement" || !found.method), what = `Un paiement de ${euros(found.amount)} du ${fmt.dateLong(`${found.paid_on}T12:00:00Z`)} est déjà saisi${found.method && !["virement", "autre"].includes(found.method) ? ` (${PAYMENT_METHODS[found.method].toLowerCase()})` : ""} sur ${num(ledger.byId.get(found.invoice_id)!)}.`;
  return { kind: "deja_saisi", payment_id: found.id, invoice_id: found.invoice_id, amount: found.amount, sure, cited: named.length > 0, why: `${what} ${sure ? "Relie-le : il ne comptera qu'une fois." : near ? "Est-ce ce virement ?" : "Est-ce ce virement, arrivé plus tard ?"}` };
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
/** null : aucune banque reliée (rien n'a jamais été essayé). `isOwn` : les virements de l'agence à elle-même ; sans les noms, ceux qu'elle a tirés d'un autre compte. */
export function bankSummary(bank: Bank, today: string, isOwn: (m: Movement) => boolean = (m) => m.own === true): BankSummary | null {
  if (!bank.state?.last_try_at && !bank.balances.length && !bank.movements.length) return null;
  const last = lastBalances(bank, today), eur = last.get("EUR"), loose = bank.movements.filter((m) => isWaiting(m) || isForeign(m)), rest = loose.filter((m) => !isOwn(m)), waiting = rest.filter(isWaiting), own = loose.filter(isOwn), provider = bank.state?.provider ?? "airwallex";
  const sum = (list: Movement[]) => list.reduce((a, m) => a + cents(m.left), 0) / 100;
  return {
    provider, label: BANK_PROVIDERS[provider], balance: eur ? { amount: eur.amount, day: eur.day } : null,
    others: [...last.values()].filter((b) => b.currency !== "EUR" && cents(b.amount) !== 0).map((b) => ({ currency: b.currency, amount: b.amount })).sort((a, b) => a.currency.localeCompare(b.currency)),
    waiting: { count: waiting.length, amount: sum(waiting), oldest: waiting.reduce<string | null>((a, m) => (a === null || m.received_on < a ? m.received_on : a), null) },
    own: { count: own.length, amount: sum(own.filter(isWaiting)) }, foreign: rest.filter(isForeign).length, taken: bank.movements.filter(isTaken).length, changed: bank.movements.filter(isShort).length, unread: bank.state?.unread ?? 0,
    readAt: bank.state?.last_sync_at ?? null, error: bank.state?.last_error ?? null,
  };
}
/** Solde en euros connu ce jour-là (le dernier lu ce jour ou avant). null : rien de lu encore. */
export function balanceOn(bank: Bank, day: string): number | null { return lastBalances(bank, day).get("EUR")?.amount ?? null; }
