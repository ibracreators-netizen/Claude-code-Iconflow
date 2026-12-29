"use client";
import * as React from "react";
import { ArrowLeftRight, Check, CircleHelp, HandCoins, RotateCw, Search, Undo2, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BTN, BTN_GHOST, BTN_LIGHT, INPUT } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { removePayment } from "@/lib/actions/finance";
import { linkTransfer, lowerSale, matchTransfer, refreshBank, refreshWhop, setNotIncome, undoMatch } from "@/lib/actions/finance-bank";
import type { ActionResult } from "@/lib/actions/result";
import { cents } from "@/lib/data/money";
import type { BankSync } from "@/lib/finance/bank-server";
import { NOT_INCOME, type MovementMatch, type NotIncome } from "@/lib/finance/bank-types";
import { paymentCheck } from "@/lib/finance/calc";
import type { Confirmable, PaidState } from "@/lib/finance/operations";
import { cn } from "@/lib/utils";
import { amountText, readAmount, UNREADABLE } from "../../_lib/amount";
import { euros, plural } from "../../_lib/format";
import { worded } from "@/lib/finance/whop-bank";
import { matches } from "../../_lib/params";
import type { Payable } from "../../_lib/payable";
import { ActionButton } from "../../_components/action-button";
import { ActionMessage } from "../../_components/action-form";
import { AmountField } from "../../_components/fields";
import { PaymentSheet, said } from "../../_components/payment-sheet";
import { FormSheet, Sheet } from "../../_components/sheet";
import { THUMB } from "../../_components/thumb";
import { useFinanceAction } from "../../_components/use-action";

/**
 * Ce que les boutons savent d'un virement. `title` : « 1 200,00 € · Nom du payeur · 24 déc. 2026 », en tête des fenêtres. `note` : ce
 * qu'un paiement saisi à la main en garde, sans le nom ni le libellé (d'autres comptes lisent les paiements, pas la banque).
 */
export interface Transfer { id: string; left: number; title: string; paid_on: string; note: string }
interface Shared { invoices: readonly Payable[]; today: string; /** Des ventes Whop, pas des virements : les mots changent. */ whop?: boolean }
const Ctx = React.createContext<Shared>({ invoices: [], today: "" });
const useWord = (): ((text: string) => string) => { const { whop } = React.useContext(Ctx); return (text) => worded(text, whop === true); };
/** Les factures encore ouvertes, une fois pour toute la page. */
export function Transfers({ children, ...shared }: Shared & { children: React.ReactNode }) { return <Ctx.Provider value={shared}>{children}</Ctx.Provider>; }

type Matched = Confirmable<PaidState & { count: number }>;
interface Row { id: string; invoice_id: string; amount: number }
/**
 * Un virement, une ou plusieurs factures : l'une après l'autre, chacune avec son identifiant. Une coupure au milieu ne compte rien deux
 * fois, le nouvel essai rend ce qui est déjà fait et continue.
 */
async function matchAll(movement_id: string, rows: readonly Row[], confirm: boolean): Promise<ActionResult<Matched>> {
  let last: ActionResult<Matched> = { ok: false, error: "Choisis la facture payée." };
  for (const r of rows) {
    const done = await matchTransfer({ ...r, movement_id, confirm });
    if (!done.ok) return done;
    if (!done.data.done) return { ok: true, data: done.data };
    last = { ok: true, data: { ...done.data, count: rows.length } };
  }
  return last;
}
const matchedText = (w: (text: string) => string) => (d: PaidState & { count: number }): string => w(d.count > 1 ? `Virement rattaché à ${d.count} factures` : said("Virement rattaché", d));

/** Les choix discrets, sous le bouton principal. */
const QUIET = cn(BTN_GHOST, "h-11 px-3 text-accent-2 hover:text-accent-2 lg:h-9");
/** Le bouton principal : tout le conseil est juste, un seul appui. */
export function YesButton({ transfer, rows, children }: { transfer: Transfer; rows: readonly { invoice_id: string; amount: number }[]; children: React.ReactNode }) {
  // Un identifiant par paiement proposé : la carte reste en place quand sa proposition change (il restait de l'argent à rattacher), et un identifiant déjà servi serait refusé.
  const ids = React.useRef(new Map<string, string>()), w = useWord();
  const idOf = (r: { invoice_id: string; amount: number }) => { const key = `${r.invoice_id}:${r.amount}`, id = ids.current.get(key) ?? crypto.randomUUID(); ids.current.set(key, id); return id; };
  return <ActionButton variant="primary" className={THUMB} success={matchedText(w)} run={(confirm) => matchAll(transfer.id, rows.map((r) => ({ ...r, id: idOf(r) })), confirm)}>{children}</ActionButton>;
}
/** « Oui, c'est ce paiement » : déjà saisi à la main, on le relie sans rien compter de plus. */
export function SamePaymentButton({ transfer, payment_id }: { transfer: Transfer; payment_id: string }) {
  const w = useWord();
  return <ActionButton variant="primary" className={THUMB} success={w("Virement relié à ton paiement")} run={() => linkTransfer({ movement_id: transfer.id, payment_id })}>Oui, c&apos;est ce paiement</ActionButton>;
}
/** « C'est un autre paiement » : le même montant est déjà noté sur cette facture, mais ce virement s'y ajoute. Le serveur demande encore une fois. */
export function AgainButton({ transfer, invoice_id, amount }: { transfer: Transfer; invoice_id: string; amount: number }) {
  const w = useWord();
  return <ActionButton variant="ghost" className={QUIET} success={matchedText(w)} run={(confirm, id) => matchAll(transfer.id, [{ id, invoice_id, amount }], confirm)}>C&apos;est un autre paiement</ActionButton>;
}
/** Le client a payé deux fois : le virement va sur sa facture, et la somme s'affiche « à rembourser ». */
export function OverpaidButton({ transfer, invoice_id, amount }: { transfer: Transfer; invoice_id: string; amount: number }) {
  const w = useWord();
  return <ActionButton variant="primary" className={THUMB} success={matchedText(w)} run={(confirm, id) => matchAll(transfer.id, [{ id, invoice_id, amount }], confirm)}>Oui, il a payé deux fois</ActionButton>;
}
export function MineButton({ transfer, payout }: { transfer: Transfer; /** Un versement de Whop vers la banque. */ payout?: boolean }) {
  const w = useWord();
  return <ActionButton variant="primary" className={THUMB} success={payout ? "Rangé : versement de Whop" : w("Rangé : virement de toi à toi")} run={() => setNotIncome({ movement_id: transfer.id, reason: "moi" })}>{payout ? "Oui, range-le" : <>Oui, c&apos;est moi</>}</ActionButton>;
}

/* ─── Choisir la facture ───────────────────────────────────────────────── */

/** « Choisir la facture ». `first` : les plus vraisemblables, montrées en tête. */
export function PickButton({ transfer, first = [], main, children }: { transfer: Transfer; first?: readonly string[]; main?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button type="button" variant={main ? "primary" : "ghost"} className={main ? cn(BTN, THUMB) : QUIET} onClick={() => setOpen(true)}>{children}</Button>
      {open ? <PickSheet transfer={transfer} first={first} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

interface Picked { id: string; invoice_id: string; amount: string }
/**
 * La fiche de choix. Un appui choisit une facture ; un autre appui la remplace, sauf s'il reste de l'argent à répartir : alors il en
 * ajoute une. Le montant proposé est celui du virement, jamais plus que ce qui reste dû.
 */
function PickSheet({ transfer: t, first, onClose }: { transfer: Transfer; first: readonly string[]; onClose: () => void }) {
  const shared = React.useContext(Ctx), w = useWord(), action = useFinanceAction(), [q, setQ] = React.useState("");
  // Photo prise à l'ouverture : la page se met à jour pendant l'envoi, la liste sous le doigt ne bouge pas.
  const [invoices] = React.useState(() => shared.invoices), [picked, setPicked] = React.useState<Picked[]>([]);
  const room = (i: Payable) => i.due || i.undetailed;
  const used = picked.reduce((a, p) => a + cents(readAmount(p.amount) ?? 0), 0), rest = cents(t.left) - used;

  const toggle = (i: Payable) => {
    action.clear();
    setPicked((list) => {
      if (list.some((p) => p.invoice_id === i.id)) return list.filter((p) => p.invoice_id !== i.id);
      const free = cents(t.left) - list.reduce((a, p) => a + cents(readAmount(p.amount) ?? 0), 0), keep = free > 0 ? list : [], money = keep.length ? free : cents(t.left);
      return [...keep, { id: crypto.randomUUID(), invoice_id: i.id, amount: amountText(Math.min(money, cents(room(i))) / 100) }];
    });
  };
  const send = () => {
    const rows = picked.map((p) => ({ ...p, amount: readAmount(p.amount) }));
    if (rows.some((r) => r.amount === null)) return action.fail(UNREADABLE);
    if (rows.some((r) => r.amount! <= 0)) return action.fail("Le montant doit être plus grand que zéro.");
    if (rest < 0) return action.fail(w(`Ce virement est de ${euros(t.left)} : tu en répartis ${euros(used / 100)}.`));
    action.run((confirm) => matchAll(t.id, rows as Row[], confirm), { success: matchedText(w), onDone: onClose });
  };

  const found = invoices.filter((i) => matches(q, i.number, i.client, euros(i.due), euros(i.ttc))), likely = first.flatMap((id) => found.filter((i) => i.id === id));
  // Ensuite, un reste dû égal au virement passe devant ; le reste garde l'ordre des échéances.
  const others = found.filter((i) => !first.includes(i.id)).sort((a, b) => Number(cents(b.due) === cents(t.left)) - Number(cents(a.due) === cents(t.left)));
  const group = (title: string, list: Payable[]) => (list.length ? (
    <section aria-label={title}>
      <h3 className="mb-2 text-[14px] font-medium text-mk-sub">{title}</h3>
      <ul className="space-y-2">{list.map((i) => <Choice key={i.id} invoice={i} picked={picked.find((p) => p.invoice_id === i.id) ?? null} rest={picked.at(-1)?.invoice_id === i.id ? rest / 100 : 0} onToggle={() => toggle(i)} onAmount={(amount) => { action.clear(); setPicked((l) => l.map((p) => (p.invoice_id === i.id ? { ...p, amount } : p))); }} />)}</ul>
    </section>
  ) : null);
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title="Choisir la facture" description={t.title} action={action} onSubmit={send} disabled={!picked.length} submitLabel={picked.length ? `Rattacher ${euros(used / 100)}` : "Rattacher"}>
      {invoices.length > 6 ? (
        <span className="relative block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-mk-sub" aria-hidden />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} placeholder="Client, numéro, montant…" aria-label="Chercher une facture" autoComplete="off" enterKeyHint="search" className={cn(INPUT, "pl-10 lg:pl-10")} />
        </span>
      ) : null}
      {group("Les plus probables", likely)}
      {group(likely.length ? "Les autres factures à encaisser" : "Factures à encaisser", others)}
      {found.length ? null : <p className="py-6 text-center text-[15px] text-mk-sub">{invoices.length ? "Aucune facture ne correspond." : "Aucune facture n'attend de paiement."}</p>}
    </FormSheet>
  );
}

function Choice({ invoice: i, picked, rest, onToggle, onAmount }: { invoice: Payable; picked: Picked | null; /** Ce qui reste du virement, dit sous la dernière facture choisie. */ rest: number; onToggle: () => void; onAmount: (amount: string) => void }) {
  const w = useWord();
  const typed = picked ? readAmount(picked.amount) : null, check = typed ? paymentCheck(i, typed) : null, after = typed ? cents(i.due) - cents(typed) : 0;
  return (
    <li className={cn("rounded-[10px] border transition", picked ? "border-accent bg-accent-soft/60" : "border-mk-line bg-surface")}>
      <button type="button" role="checkbox" aria-checked={!!picked} onClick={onToggle} className="flex min-h-[60px] w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent">
        <span aria-hidden className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border-2", picked ? "border-accent bg-accent text-accent-fg" : "border-mk-input")}>{picked ? <Check className="size-3.5" strokeWidth={3} /> : null}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold leading-snug text-mk-strong [overflow-wrap:anywhere]">{i.client ?? "Client inconnu"}</span>
          <span className="block text-[14px] leading-snug text-mk-sub">{i.number}{i.lateDays > 0 ? <span className="text-mk-logout"> · en retard</span> : null}</span>
        </span>
        <span className="shrink-0 text-right"><span className="block text-[15px] font-semibold leading-snug text-mk-strong tabular-nums">{euros(i.due || i.undetailed)}</span><span className="block text-[13px] leading-snug text-mk-sub">{i.due > 0 ? "reste dû" : "sans détail"}</span></span>
      </button>
      {picked ? <div className="px-3 pb-3"><AmountField label="Montant pour cette facture" value={picked.amount} onChange={onAmount} error={check?.error} hint={check?.confirm ?? (after > 0 ? `Il restera ${euros(after / 100)} à recevoir sur cette facture.` : undefined)} />
        {rest > 0 ? <p className="mt-2 text-[14px] leading-snug text-mk-text">Reste <b className="font-semibold text-mk-strong tabular-nums">{euros(rest)}</b> {w("du virement")} : touche une autre facture, ou rattache-le plus tard.</p> : null}
      </div> : null}
    </li>
  );
}

/* ─── Ce n'est pas un revenu ───────────────────────────────────────────── */

const WHY: Record<NotIncome, { icon: LucideIcon; hint: string }> = {
  moi: { icon: ArrowLeftRight, hint: "Tu as déplacé ton propre argent." }, remboursement: { icon: Undo2, hint: "Un fournisseur ou un service te rend de l'argent." },
  pret: { icon: HandCoins, hint: "De l'argent à rendre un jour." }, autre: { icon: CircleHelp, hint: "Ce n'est pas un client qui paie." },
};
/** « Pas un revenu » : quatre raisons, l'appui sur l'une d'elles suffit. */
export function NotIncomeButton({ transfer, children = "Pas un revenu" }: { transfer: Transfer; children?: React.ReactNode }) {
  const { whop } = React.useContext(Ctx), a = useFinanceAction(), [open, setOpen] = React.useState(false), [sent, setSent] = React.useState<NotIncome | null>(null);
  const choose = (reason: NotIncome) => { setSent(reason); a.run(() => setNotIncome({ movement_id: transfer.id, reason }), { success: `Rangé : ${NOT_INCOME[reason].toLowerCase()}`, onDone: () => setOpen(false) }); };
  return (
    <>
      <Button type="button" variant="ghost" className={QUIET} onClick={() => setOpen(true)}>{children}</Button>
      <Sheet open={open} onOpenChange={(o) => { if (a.pending) return; if (!o) a.clear(); setOpen(o); }} title="Ce n'est pas un revenu" description={transfer.title} keep={() => a.pending}>
        <ul className="-mx-2">
          {(Object.keys(NOT_INCOME) as NotIncome[]).filter((k) => !whop || k === "autre" || k === "remboursement").map((k) => { const { icon: Icon, hint } = WHY[k]; return (
            <li key={k}><button type="button" disabled={a.pending || a.resting} aria-busy={a.pending && sent === k} onClick={() => choose(k)} className={cn("flex min-h-16 w-full items-center gap-3.5 rounded-[10px] px-2 py-2 text-left transition hover:bg-mk-chip active:bg-mk-chip focus-visible:outline-2 focus-visible:outline-accent", a.pending && (sent === k ? "animate-pulse" : "opacity-50"))}>
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-mk-chip text-mk-icon"><Icon className="size-5" strokeWidth={1.8} aria-hidden /></span>
              <span className="min-w-0"><span className="block text-[16px] font-semibold leading-snug text-mk-strong">{NOT_INCOME[k]}</span><span className="block text-[14px] leading-snug text-mk-sub">{hint}</span></span>
            </button></li>
          ); })}
        </ul>
        <ActionMessage action={a} className="mt-3" />
      </Sheet>
    </>
  );
}

/* ─── Défaire, corriger ────────────────────────────────────────────────── */

const FRAMED = "text-mk-text max-lg:border max-lg:border-mk-input", BARE = "relative z-10 -mr-3 -my-2 shrink-0 text-accent-2";
async function removeAll(ids: readonly string[]) {
  let last = await removePayment({ id: ids[0] });
  for (const id of ids.slice(1)) { if (!last.ok) return last; last = await removePayment({ id }); }
  return last;
}
async function undoAll(ids: readonly string[]) {
  let last = await undoMatch({ payment_id: ids[0] });
  for (const id of ids.slice(1)) { if (!last.ok) return last; last = await undoMatch({ payment_id: id }); }
  return last;
}
/**
 * « Défaire » un rattachement : le virement revient dans la liste. Le paiement né du virement est retiré et la facture se rouvre ; celui
 * que quelqu'un avait saisi à la main avant reste.
 */
export function UndoMatchButton({ matches, what, bare, wide, whop, className }: { /** Une vente Whop, hors de son onglet. */ whop?: boolean; matches: readonly Pick<MovementMatch, "payment_id" | "linked">[]; /** « F-2026-0012 », « F-2026-0012 et F-2026-0013 ». */ what: string; /** Sous une pastille : le mot seul, sans cadre. */ bare?: boolean; /** Le geste principal de la carte. */ wide?: boolean; className?: string }) {
  const word = useWord(), w = (text: string) => (whop ? worded(text, true) : word(text)), kept = matches.every((x) => x.linked), some = !kept && matches.some((x) => x.linked);
  const effect = kept ? `Le paiement que tu avais saisi sur ${what} reste.` : some ? `Les paiements nés de cet argent seront retirés de ${what}. Ceux que tu avais saisis à la main restent.` : `Le paiement sera retiré de ${what}.`;
  return <ActionButton variant={wide ? "outline" : "ghost"} className={cn(wide ? THUMB : bare ? BARE : FRAMED, className)} danger={!kept} success={w("C'est défait : le virement est de nouveau à rattacher")} run={() => undoAll(matches.map((x) => x.payment_id))}
    ask={{ title: "Défaire ce rattachement ?", description: w(`${effect} Le virement reviendra dans «\u00a0À rattacher\u00a0».`), confirmLabel: "Défaire" }}>Défaire</ActionButton>;
}
/** Whop a remboursé une partie : le paiement redescend à ce qui a été reçu, et la facture attend le reste. */
export function LowerButton({ id, amount, small }: { id: string; amount: number; /** Dans une ligne de liste. */ small?: boolean }) {
  return <ActionButton variant="outline" className={small ? "shrink-0" : THUMB} success={`Paiement ramené à ${euros(amount)}`} run={() => lowerSale({ movement_id: id })}>{small ? "Corriger" : `Ramener à ${euros(amount)}`}</ActionButton>;
}
/** La banque a repris l'argent : la facture n'est plus payée. */
export function TakenButton({ payments, what, small }: { payments: readonly string[]; /** « F-2026-0012 est ». */ what: string; /** Dans une ligne de liste. */ small?: boolean }) {
  return <ActionButton variant="outline" className={cn(small ? "shrink-0" : THUMB, "border-mk-danger/40 text-mk-logout hover:bg-mk-danger/10")} danger success={`Paiement retiré : ${what} de nouveau à encaisser`} run={() => removeAll(payments)}
    ask={{ title: "Retirer le paiement ?", description: `L'argent est reparti : ${what} de nouveau à encaisser.`, confirmLabel: "Retirer" }}>{small ? "Retirer" : "Retirer le paiement"}</ActionButton>;
}
/** Un virement en devise repris par la banque : son paiement en euros se retire à la main, ce bouton range ensuite le virement. */
export function BackDoneButton({ id }: { id: string }) {
  const w = useWord();
  return <ActionButton variant="ghost" className={QUIET} success={w("Virement rangé")} run={() => setNotIncome({ movement_id: id, reason: null })}>C&apos;est retiré</ActionButton>;
}
/** Revenir sur « Pas un revenu ». */
export function UndoReasonButton({ id, bare }: { id: string; bare?: boolean }) {
  const w = useWord();
  return <ActionButton variant="ghost" className={bare ? BARE : FRAMED} success={w("Le virement est de nouveau à rattacher")} run={() => setNotIncome({ movement_id: id, reason: null })}>Défaire</ActionButton>;
}

/* ─── Autre devise ─────────────────────────────────────────────────────── */

/** « Saisir en euros » : la fenêtre de paiement habituelle, date et note déjà remplies ; le virement se range dès que c'est enregistré. */
export function ForeignButton({ transfer: t }: { transfer: Transfer }) {
  const { invoices, today } = React.useContext(Ctx), w = useWord(), router = useRouter(), [open, setOpen] = React.useState(false);
  const file = async () => { const r = await setNotIncome({ movement_id: t.id, reason: "saisi" }).catch(() => null); if (r?.ok) router.refresh(); else toast.error(w("Le paiement est enregistré, mais le virement n'a pas pu être rangé : touche « C'est déjà saisi ».")); };
  return (
    <>
      <Button type="button" className={cn(BTN, THUMB)} onClick={() => setOpen(true)}>Saisir le montant en euros</Button>
      <PaymentSheet open={open} onOpenChange={setOpen} invoices={invoices} today={today} preset={{ paid_on: t.paid_on, note: t.note }} onDone={() => { void file(); }} />
    </>
  );
}
export function ForeignDoneButton({ transfer, fixed }: { transfer: Transfer; /** Après un remboursement : le paiement en euros vient d'être corrigé. */ fixed?: boolean }) {
  const w = useWord();
  return <ActionButton variant="ghost" className={QUIET} success={w("Virement rangé")} run={() => setNotIncome({ movement_id: transfer.id, reason: "saisi" })}>{fixed ? <>C&apos;est corrigé</> : <>C&apos;est déjà saisi</>}</ActionButton>;
}

/* ─── Relire la banque ─────────────────────────────────────────────────── */

function news(d: BankSync): string {
  if (!d.ran) return d.message ?? "Une lecture est déjà en cours : reviens dans un instant.";
  // Un virement rattaché peut être arrivé plus tôt : il était en attente, ou sa facture n'existait pas encore. Donc jamais « dont ».
  const done = d.matched ? plural(d.matched, "virement rattaché tout seul", "virements rattachés tout seuls") : "";
  const text = d.fresh ? `${plural(d.fresh, "nouveau virement", "nouveaux virements")}${done && `, ${done}`}` : done || "Rien de nouveau";
  return d.message ? `${text}. ${d.message}` : text; // le message : un virement illisible laissé de côté
}
/** « Actualiser » : lit la banque maintenant, puis dit ce qui est arrivé. */
export function RefreshBankButton({ children = "Actualiser", className }: { children?: React.ReactNode; className?: string }) {
  const a = useFinanceAction(), busy = a.pending;
  React.useEffect(() => { if (a.error) toast.error(a.error); }, [a.error]);
  return <Button type="button" variant="outline" className={cn(BTN_LIGHT, "shrink-0", className)} disabled={busy || a.resting} aria-busy={busy} onClick={() => a.run(() => refreshBank(), { refresh: true, onDone: (d) => (d.ok ? toast.success(news(d)) : toast.error(d.message ?? "Airwallex n'a pas répondu.")) })}><RotateCw className={cn(busy && "animate-spin")} aria-hidden />{children}</Button>;
}
/** « Actualiser » : relit Whop maintenant. */
export function RefreshWhopButton({ className }: { className?: string }) {
  const a = useFinanceAction(), busy = a.pending;
  React.useEffect(() => { if (a.error) toast.error(a.error); }, [a.error]);
  return <Button type="button" variant="outline" className={cn(BTN_LIGHT, "shrink-0", className)} disabled={busy || a.resting} aria-busy={busy} onClick={() => a.run(() => refreshWhop(), { refresh: true, onDone: (d) => toast.success(d.message) })}><RotateCw className={cn(busy && "animate-spin")} aria-hidden />Actualiser</Button>;
}
