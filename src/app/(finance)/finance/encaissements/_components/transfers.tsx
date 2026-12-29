import Link from "next/link";
import { CircleCheck, Landmark, TriangleAlert } from "lucide-react";
import { CARD, EmptyBlock, Pill } from "@/components/marketing/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { cents } from "@/lib/data/money";
import { isShort } from "@/lib/finance/bank";
import type { Movement, Suggestion } from "@/lib/finance/bank-types";
import { whopRef, worded } from "@/lib/finance/whop-bank";
import { cn } from "@/lib/utils";
import { FilterBar, SearchFilter, ShowMore } from "../../_components/filters";
import { DataList } from "../../_components/list";
import { THUMB } from "../../_components/thumb";
import { dateFr, euros, NONE } from "../../_lib/format";
import type { BankView } from "../../_lib/load";
import { matches } from "../../_lib/params";
import type { Payable } from "../../_lib/payable";
import { exactPair, money, payerName, readMoment, reasonLabel, sumLeft, type TransferGroups } from "../../_lib/transfers";
import { ButtonLink } from "../../factures/_components/button-link";
import { AgainButton, BackDoneButton, ForeignButton, ForeignDoneButton, LowerButton, MineButton, NotIncomeButton, OverpaidButton, PickButton, RefreshBankButton, SamePaymentButton, TakenButton, Transfers, UndoMatchButton, UndoReasonButton, YesButton, type Transfer } from "./transfer-actions";

export interface TransfersProps {
  /** Le compte en tête, et ce qui s'affiche quand il n'y a rien. */
  head: React.ReactNode; nothing: React.ReactNode;
  /** Des ventes Whop : les mots changent, et « Pas un revenu » demande le droit aux Réglages (`file`). */
  whop?: boolean; file?: boolean;
  /** Ce virement est un versement de Whop, sûr ou sans doute : c'est ainsi qu'il s'appelle une fois rangé. */
  payout?: (m: Movement) => boolean;
  groups: TransferGroups; propose: (m: Movement) => Suggestion;
  /** Toutes les factures par identifiant, et celles qui attendent un paiement. */
  byId: ReadonlyMap<string, Payable>; open: Payable[];
  today: string; q: string; shown: number;
  /** Lien d'une facture, null si le compte n'ouvre pas les factures. `create` : il peut en faire une. */
  href: (invoice_id: string) => string | null; create: boolean;
}

/** Encaissements › Virements : le solde, ce qui attend un geste, puis ce qui est en route et ce qui est rangé. */
export function TransfersView(p: TransfersProps) {
  const { groups: g } = p, waiting = [...g.open, ...g.own, ...g.foreign], cards = waiting.slice(0, p.shown), any = g.taken.length + waiting.length + g.pending.length + g.filed.length > 0;
  return (
    <Transfers invoices={p.open} today={p.today} whop={p.whop}>
      <div className="flex flex-col gap-4 lg:gap-5">
        {p.head}
        {g.taken.length ? <ul aria-label={p.whop ? "Ventes remboursées" : "Virements repris ou corrigés par la banque"} className="flex flex-col gap-3">{g.taken.map((m) => <li key={m.id}><Card m={m} p={p} /></li>)}</ul> : null}
        {waiting.length ? (
          <section aria-labelledby="a-rattacher">
            <Heading id="a-rattacher" title={g.open.length ? "À rattacher" : "À ranger"} aside={g.open.length ? euros(sumLeft(g.open)) : undefined} />
            <ul className="flex flex-col gap-3">{cards.map((m) => <li key={m.id}><Card m={m} p={p} /></li>)}</ul>
            {waiting.length > p.shown ? <div className={cn(CARD, "mt-3 overflow-hidden [&>a]:border-t-0")}><ShowMore shown={p.shown} total={waiting.length} /></div> : null}
          </section>
        ) : g.taken.length ? null : any ? <p className={cn(CARD, "flex items-center gap-2.5 px-4 py-4 text-[15px] font-medium text-mk-strong sm:px-5")}><CircleCheck className="size-5 shrink-0 text-mk-success" aria-hidden />Tout est rangé, rien ne t&apos;attend ici.</p> : p.nothing}
        {g.pending.length ? (
          <DataList label="En attente de la banque" title={<span className="inline-flex items-center gap-2">En attente de la banque<InfoTip label={p.whop ? "La banque du client n'a pas encore confirmé. Tu pourras les rattacher juste après." : "Airwallex vérifie ces virements avant de les créditer. Tu pourras les rattacher juste après."} className="text-mk-sub" /></span>} rows={g.pending} rowKey={(m) => m.id} empty={{ title: "Rien" }}
            columns={[{ key: "payeur", head: "Payeur", cell: payerName }, { key: "date", head: "Arrivé le", cell: (m) => dateFr(m.received_on), className: "whitespace-nowrap" }, { key: "libelle", head: "Libellé", cell: (m) => m.reference ?? NONE, className: "[overflow-wrap:anywhere]" }, { key: "montant", head: "Montant", align: "right", cell: (m) => <b className="font-semibold text-mk-strong">{money(m.amount, m.currency)}</b> }]}
            phone={(m) => ({ title: payerName(m), sub: <>{dateFr(m.received_on)}{m.reference ? <><br />{m.reference}</> : null}</>, value: money(m.amount, m.currency) })} />
        ) : null}
        {g.filed.length ? <Filed p={p} /> : null}
      </div>
    </Transfers>
  );
}

const Heading = ({ id, title, aside }: { id: string; title: string; aside?: string }) => (
  <div className="mb-2.5 flex items-baseline justify-between gap-3 px-1"><h2 id={id} className="text-[17px] font-semibold tracking-[-0.01em] text-mk-strong">{title}</h2>{aside ? <span className="text-[15px] font-semibold text-mk-strong tabular-nums">{aside}</span> : null}</div>
);

/** Le solde lu, son heure, et « Actualiser ». Une panne se dit ici, sans cacher ce qui est déjà lu. */
export function Balance({ view: { summary: s, bank, configured, keyless }, admin }: { view: BankView; admin: boolean }) {
  const unread = bank?.state?.unread ?? 0, readAt = s?.readAt ?? bank?.state?.last_sync_at ?? null, error = s?.error ?? bank?.state?.last_error ?? null, name = s?.label ?? "Airwallex";
  return (
    <section aria-label={`Compte ${name}`} className={cn(CARD, "overflow-hidden")}>
      <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium leading-5 text-mk-sub">Solde {name}</p>
          <p className={cn("mt-0.5 text-[24px] font-semibold leading-8 tracking-[-0.01em] tabular-nums lg:text-[28px] lg:leading-9", s?.balance ? "text-mk-strong" : "text-mk-sub")}>{euros(s?.balance?.amount)}</p>
          {s?.others.length ? <p className="text-[14px] font-medium leading-5 text-mk-text tabular-nums">et {s.others.map((o) => money(o.amount, o.currency)).join(", ")}</p> : null}
          <p className="mt-0.5 text-[13px] leading-5 text-mk-sub">{readAt ? `Relevé ${readMoment(readAt)}` : "Pas encore de relevé"}{configured ? "" : ", puis la liaison a été coupée"}</p>
        </div>
        {configured && !keyless ? <RefreshBankButton /> : null}
      </div>
      {error ? (
        <div role="status" className="flex items-start gap-2.5 border-t border-mk-line bg-mk-warn-soft/60 px-4 py-3 text-[14px] leading-relaxed text-mk-warn-strong sm:px-5">
          <TriangleAlert className="mt-[3px] size-4 shrink-0" aria-hidden />
          <p className="min-w-0">Le dernier relevé n&apos;est pas passé. {admin ? <Link href="/finance/reglages/connexions" className="font-semibold underline underline-offset-4">Voir pourquoi</Link> : "Préviens l'administrateur si ça dure."}</p>
        </div>
      ) : null}
      {unread ? (
        <p className="flex items-start gap-2.5 border-t border-mk-line px-4 py-3 text-[14px] leading-relaxed text-mk-text sm:px-5"><TriangleAlert className="mt-[3px] size-4 shrink-0 text-mk-warn-strong" aria-hidden />
          <span className="min-w-0">{unread > 1 ? `${unread} virements n'ont pas pu être lus, ils ne sont pas dans cette liste. Regarde-les` : "Un virement n'a pas pu être lu, il n'est pas dans cette liste. Regarde-le"} dans {name}, puis saisis {unread > 1 ? "leurs paiements" : "son paiement"} à la main.</span></p>
      ) : null}
    </section>
  );
}

export function Nothing({ view, admin }: { view: BankView; admin: boolean }) {
  const read = !!(view.summary?.readAt ?? view.bank?.state?.last_sync_at), failed = !!(view.summary?.error ?? view.bank?.state?.last_error);
  return (
    <div className={CARD}>
      {view.keyless ? <EmptyBlock icon={Landmark} title="Il reste une étape" description={`Tes clés Airwallex sont en place, mais rien ne peut encore être lu. ${admin ? "Réglages te dit ce qui manque." : "Préviens l'administrateur : Réglages lui dit ce qui manque."}`} action={admin ? <ButtonLink href="/finance/reglages/connexions">Voir l&apos;étape</ButtonLink> : undefined} />
        : read ? <EmptyBlock icon={Landmark} title="Aucun virement pour l'instant" description="Dès qu'un client te paie sur Airwallex, son virement arrive ici. S'il met le numéro de la facture dans le libellé, elle passe à « Payée » toute seule." />
        : failed ? <EmptyBlock icon={Landmark} title="Rien n'est encore lu" description="Tes virements arriveront ici dès qu'un relevé passera." />
        : <EmptyBlock icon={Landmark} title="Premier relevé à venir" description="Airwallex est relié. Tes virements arrivent d'ici quelques minutes : touche « Actualiser » pour les lire tout de suite." />}
    </div>
  );
}

/* ─── Un virement qui attend un geste ──────────────────────────────────── */

const transferOf = (m: Movement): Transfer => ({ id: m.id, left: m.left, title: `${money(m.left || m.amount, m.currency)} · ${payerName(m)} · ${dateFr(m.received_on)}`, paid_on: m.received_on, note: m.provider === "whop" ? `${whopRef(m.external_id)} : ${money(m.amount, m.currency)}` : `Virement de ${money(m.amount, m.currency)} reçu le ${dateFr(m.received_on)}` });
/** Ce que l'application a compris : vert quand il suffit de dire oui, gris quand il faut choisir, rouge quand l'argent est reparti. */
function Hint({ tone, title, aside, children }: { tone: "yes" | "ask" | "danger"; title?: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className={cn("rounded-[10px] px-3.5 py-3 text-[14px] leading-snug", tone === "yes" ? "bg-accent-soft/55 text-mk-text" : tone === "danger" ? "bg-mk-danger/10 text-mk-text" : "bg-mk-chip text-mk-text")}>
      {title ? <p className="mb-1 flex items-baseline justify-between gap-3 text-[15px] font-semibold text-mk-strong"><span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>{aside ? <span className="shrink-0 tabular-nums">{aside}</span> : null}</p> : null}
      {children}
    </div>
  );
}

/** « F-2026-0012 » et « Relie-le » ne se coupent pas en fin de ligne. */
const whole = (text: string): string => text.replace(/(?<=\S)-(?=\S)/g, "\u2011");

function Card({ m, p }: { m: Movement; p: TransfersProps }) {
  const { hint, main, quiet } = advice(m, p), used = m.matches.length && m.status === "recu" && !isShort(m) ? m.matches : [];
  return (
    <article aria-label={`${money(m.amount, m.currency)}, ${payerName(m)}`} className={cn(CARD, "grid gap-2.5 px-4 pt-3.5 sm:px-5 lg:py-3.5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_248px] lg:items-center lg:gap-6", quiet ? "pb-2" : "pb-4")}>
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3 lg:flex-col-reverse lg:items-start lg:gap-0.5">
          <h3 className="min-w-0 text-[15px] font-medium leading-snug text-mk-strong [overflow-wrap:anywhere]">{payerName(m)}</h3>
          <span className={cn("shrink-0 text-[20px] font-semibold leading-7 tracking-[-0.01em] tabular-nums", m.status === "annule" ? "text-mk-sub line-through" : "text-mk-strong")}>{money(m.left || m.amount, m.currency)}</span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-[14px] leading-snug text-mk-sub [overflow-wrap:anywhere]">{dateFr(m.received_on)}{m.reference ? ` · ${m.reference}` : ""}{m.fee ? ` · ${money(m.fee, m.currency)} de frais` : ""}{m.dispute ? <span className="font-medium text-mk-warn-strong"> · contesté</span> : null}</p>
        {used.length ? <div className="mt-1 flex items-center justify-between gap-x-2 text-[14px] leading-snug text-mk-sub"><span>Sur {money(m.amount, m.currency)}, {euros(used.reduce((a, x) => a + x.amount, 0))} déjà pour {whole(names(used.map((x) => x.invoice_id), p))}</span><UndoMatchButton matches={used} what={names(used.map((x) => x.invoice_id), p)} bare /></div> : null}
      </div>
      {hint}
      <div className="flex flex-col gap-1">{main}{quiet ? <div className="flex flex-wrap justify-around gap-x-1 lg:-mx-2 lg:-mb-1.5">{quiet}</div> : null}</div>
    </article>
  );
}
const names = (ids: readonly string[], p: TransfersProps): string => ids.map((id) => p.byId.get(id)?.number ?? "une facture").join(" et ");

/** Une phrase, un bouton principal, deux autres choix discrets. */
function advice(m: Movement, p: TransfersProps): { hint: React.ReactNode; main: React.ReactNode; quiet?: React.ReactNode } {
  const t = transferOf(m), income = p.whop && !p.file ? null : <NotIncomeButton transfer={t} />, w = (text: string) => worded(text, p.whop === true);
  if (m.status === "annule" && !m.matches.length) return {
    hint: <Hint tone="danger" title={p.whop ? "Whop a remboursé ce client" : "La banque a repris cet argent"}><p>Tu l&apos;avais saisi en euros à la main. Retire ce paiement, puis touche « C&apos;est retiré ».</p></Hint>,
    main: <ButtonLink href={`/finance/encaissements?vue=recus&p=${m.received_on.slice(0, 7)}`} className={THUMB}>Voir les paiements reçus</ButtonLink>, quiet: <BackDoneButton id={m.id} />,
  };
  if (m.lowered) return {
    hint: <Hint tone="danger" title="Une partie a été remboursée"><p>Il reste {money(m.amount, m.currency)}. Tu l&apos;avais saisi en euros à la main : corrige ce paiement, puis touche « C&apos;est corrigé ».</p></Hint>,
    main: <ButtonLink href={`/finance/encaissements?vue=recus&p=${m.received_on.slice(0, 7)}`} className={THUMB}>Voir les paiements reçus</ButtonLink>, quiet: p.file ? <ForeignDoneButton transfer={t} fixed /> : null,
  };
  if (isShort(m)) {
    const what = names(m.matches.map((x) => x.invoice_id), p), counted = m.matches.reduce((a, x) => a + cents(x.amount), 0) / 100;
    const said = <>{money(m.amount, m.currency)} reçus, mais {euros(counted)} comptés pour {whole(what)}.</>;
    if (p.whop) return { hint: <Hint tone="danger" title="Une partie a été remboursée"><p>{said}</p></Hint>, main: <LowerButton id={m.id} amount={m.amount} /> };
    return { hint: <Hint tone="danger" title="La banque a baissé ce montant"><p>{said} Défais, puis rattache-le de nouveau.</p></Hint>, main: <UndoMatchButton wide matches={m.matches} what={what} /> };
  }
  if (m.status === "annule") {
    const what = names(m.matches.map((x) => x.invoice_id), p), many = m.matches.length > 1;
    return { hint: <Hint tone="danger" title={p.whop ? "Whop a remboursé ce client" : "La banque a repris cet argent"}><p>{what} {many ? "sont encore comptées comme payées" : "le compte encore comme reçu"}. Retire le paiement pour {many ? "les" : "la"} remettre à encaisser.</p></Hint>, main: <TakenButton payments={m.matches.map((x) => x.payment_id)} what={`${what} ${many ? "sont" : "est"}`} /> };
  }
  const s = p.propose(m), other = (first?: string[], label = "Autre facture") => (p.open.length ? <PickButton transfer={t} first={first}>{label}</PickButton> : null);
  if (m.currency !== "EUR" && s.kind !== "moi") return { hint: <Hint tone="ask"><p>{w("Finance compte en euros. Saisis ce que ce virement vaut une fois converti.")}</p></Hint>, main: p.whop && !p.file ? null : <ForeignButton transfer={t} />, quiet: p.whop && !p.file ? null : <><ForeignDoneButton transfer={t} />{income}</> };
  if (s.kind === "certain" || s.kind === "probable") {
    const i = p.byId.get(s.invoice_id);
    if (i) return {
      hint: <Hint tone="yes" title={i.client ?? i.number} aside={i.due > 0 ? `${euros(i.due)} dus` : undefined}><p>{whole(w(s.why))}</p></Hint>,
      main: <YesButton transfer={t} rows={[{ invoice_id: i.id, amount: s.amount }]}>Oui, c&apos;est {i.number}</YesButton>, quiet: <>{other()}{income}</>,
    };
  }
  if (s.kind === "deja_saisi") {
    const i = p.byId.get(s.invoice_id);
    return {
      hint: <Hint tone={s.sure ? "yes" : "ask"} title={i?.client ?? "Déjà saisi"} aside={euros(s.amount)}><p>{whole(w(s.why))}</p></Hint>, main: <SamePaymentButton transfer={t} payment_id={s.payment_id} />,
      quiet: s.sure || !s.cited ? <>{other()}{income}</> : <><AgainButton transfer={t} invoice_id={s.invoice_id} amount={i && i.due > 0 ? Math.min(i.due, m.left) : m.left} />{income}</>,
    };
  }
  if (s.kind === "trop_percu") {
    const i = p.byId.get(s.invoice_id);
    return { hint: <Hint tone="ask" title={i?.client ?? undefined}><p>{whole(w(s.why))}</p></Hint>, main: <OverpaidButton transfer={t} invoice_id={s.invoice_id} amount={s.amount} />, quiet: <>{other()}{income}</> };
  }
  if (s.kind === "choix") {
    const pair = exactPair(s, m.left, p.byId), picks = s.invoice_ids.filter((id) => p.byId.has(id));
    if (pair) return {
      hint: <Hint tone="yes" title={pair[0].client} aside={`${euros(m.left)} dus`}><p>Deux factures font exactement ce montant.</p><ul className="mt-1.5 space-y-0.5">{pair.map((i) => <li key={i.id} className="flex justify-between gap-3"><span className="font-medium text-mk-strong">{i.number}</span><span className="tabular-nums">{euros(i.due)}</span></li>)}</ul></Hint>,
      main: <YesButton transfer={t} rows={pair.map((i) => ({ invoice_id: i.id, amount: i.due }))}>Oui, les deux factures</YesButton>, quiet: <>{other(picks)}{income}</>,
    };
    return { hint: <Hint tone="ask"><p>{whole(w(s.why))}</p></Hint>, main: <PickButton main transfer={t} first={picks}>Choisir la facture</PickButton>, quiet: income };
  }
  if (s.kind === "moi") return { hint: <Hint tone="ask"><p>{whole(w(s.why))}</p></Hint>, main: <MineButton transfer={t} payout={s.payout} />, quiet: <>{p.open.length ? <PickButton transfer={t}>C&apos;est un client</PickButton> : null}<NotIncomeButton transfer={t}>Autre raison</NotIncomeButton></> };
  // Le bouton suit la phrase : créer la facture seulement s'il n'en existe aucune qui puisse être celle-là. Sans le droit d'en faire, sans ce conseil.
  const draft = s.kind === "aucune" && s.draft_id ? p.href(s.draft_id) : null, create = s.kind === "aucune" && !!s.create, advised = create || (s.kind === "aucune" && !!s.draft_id);
  const blank = `/finance/factures/nouvelle${s.kind === "aucune" && s.client_id ? `?client=${s.client_id}` : ""}`;
  if (p.create) return { hint: <Hint tone="ask"><p>{whole(w(s.why))}</p></Hint>, main: draft ? <ButtonLink primary href={draft} className={THUMB}>Ouvrir le brouillon</ButtonLink> : <ButtonLink primary={create} href={blank} className={THUMB}>{create ? "Créer la facture" : "Créer une autre facture"}</ButtonLink>, quiet: <>{other(undefined, "En choisir une")}{income}</> };
  return { hint: <Hint tone="ask"><p>{advised ? `Aucune facture de ${euros(m.left)} n'attend de paiement.` : whole(w(s.why))}</p></Hint>, main: p.open.length ? <PickButton main transfer={t}>Choisir une facture</PickButton> : null, quiet: income };
}

/* ─── Ce qui est rangé ─────────────────────────────────────────────────── */

function Filed({ p }: { p: TransfersProps }) {
  const all = p.groups.filed, clients = (m: Movement) => [...new Set(m.matches.map((x) => p.byId.get(x.invoice_id)?.client).filter(Boolean))].join(", ");
  const label = (m: Movement) => reasonLabel(m, p.payout?.(m)), disputed = (m: Movement) => m.dispute === true && m.status === "recu";
  const where = (m: Movement) => (m.matches.length ? names(m.matches.map((x) => x.invoice_id), p) : label(m));
  const rows = all.filter((m) => matches(p.q, payerName(m), m.reference, money(m.amount, m.currency), where(m), clients(m))).sort((a, b) => Number(disputed(b)) - Number(disputed(a))); // un client qui conteste passe devant
  const pill = (m: Movement) => (disputed(m) ? <Pill tone="warn">Contesté</Pill> : m.matches.length ? <Pill tone="success" className="text-accent-2">{m.matches.some((x) => x.auto) ? "Rattaché tout seul" : "Rattaché"}</Pill> : <Pill>{label(m)}</Pill>);
  const undo = (m: Movement, bare = false) => (m.matches.length ? <UndoMatchButton bare={bare} matches={m.matches} what={names(m.matches.map((x) => x.invoice_id), p)} /> : m.reason && (!p.whop || p.file) ? <UndoReasonButton bare={bare} id={m.id} /> : null);
  return (
    <section aria-labelledby="ranges">
      <Heading id="ranges" title="Déjà rangés" />
      {all.length > 8 || p.q ? <FilterBar className="mb-3"><SearchFilter placeholder="Payeur, facture, montant…" /></FilterBar> : null}
      <DataList label={p.whop ? "Paiements rangés" : "Virements rangés"} rows={rows} rowKey={(m) => m.id} shown={p.shown} filters={p.q ? ["q"] : []} empty={{ title: "Rien de rangé" }} href={(m) => (m.matches.length === 1 ? p.href(m.matches[0].invoice_id) : null)}
        columns={[
          { key: "payeur", head: "Payeur", cell: payerName }, { key: "date", head: "Date", cell: (m) => dateFr(m.received_on), className: "whitespace-nowrap" },
          { key: "libelle", head: p.whop ? "Produit" : "Libellé", wide: true, cell: (m) => m.reference ?? NONE, className: "[overflow-wrap:anywhere]" },
          { key: "facture", head: "Facture", cell: (m) => (m.matches.length ? <>{names(m.matches.map((x) => x.invoice_id), p)}<span className="block text-[13px] text-mk-sub">{clients(m)}</span></> : NONE) },
          { key: "etat", head: "Rangé", cell: pill }, { key: "montant", head: "Montant", align: "right", cell: (m) => <b className={cn("font-semibold", m.status === "annule" ? "text-mk-sub line-through" : "text-mk-strong")}>{money(m.amount, m.currency)}</b> },
        ]}
        phone={(m) => ({ title: payerName(m), sub: <>{dateFr(m.received_on)}{m.matches.length ? <><br />{names(m.matches.map((x) => x.invoice_id), p)}{clients(m) ? ` · ${clients(m)}` : ""}</> : null}</>, value: m.status === "annule" ? <s className="text-mk-sub">{money(m.amount, m.currency)}</s> : money(m.amount, m.currency), note: <>{pill(m)}{undo(m, true)}</> })}
        action={(m) => undo(m)} deskAction />
    </section>
  );
}
