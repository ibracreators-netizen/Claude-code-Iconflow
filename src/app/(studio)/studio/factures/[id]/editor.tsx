"use client";
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, ArrowUpRight, Ban, CheckCircle2, Lock, PencilLine, Plus, Printer, Save, Send, Trash2, Undo2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { InfoTip } from "@/components/shared/info-tip";
import { InvoiceState } from "@/components/shared/invoice-state";
import { updateInvoice } from "@/lib/actions/invoices";
import type { PieceActions, PieceState } from "@/lib/data/invoices";
import { lineHt } from "@/lib/data/money";
import { INVOICE_TYPE, invoiceTotals, type Client, type Invoice, type InvoiceLine, type InvoiceType } from "@/lib/data/types";
import { changedFields, displayNumber, isProvisional } from "@/lib/finance/rules";
import { cn, fmt, uid } from "@/lib/utils";
import { ACTION_WORDS, InvoiceMenu, TOUCH, otherwise, usePiece } from "../_components/invoice-actions";

type State = { key: PieceState; label: string };
/** Ce qui est payé et ce qui reste, pour une facture émise. */
interface Money { ttc: number; credited: number; due: number; refund: number; receipts: { id: string; amount: number; paid_on: string; label: string }[] }
interface LinkedPiece { id: string; name: string; ttc: number; state: State }

const blank = (): InvoiceLine => ({ id: uid("il"), label: "", qty: 1, unit_price: 0, vat_pct: 20 });
/** Une ligne sans nom ni montant n'est que l'emplacement de la prochaine. */
const filled = (l: InvoiceLine) => !!l.label.trim() || l.unit_price !== 0;
const BTN = "h-10 sm:h-8", GRID = "sm:grid-cols-[minmax(0,1fr)_64px_108px_64px_100px]", EDIT_GRID = "sm:grid-cols-[minmax(0,1fr)_64px_108px_64px_100px_32px]";
const day = (d: string) => fmt.date(d, { day: "numeric", month: "short", year: "numeric" });

export function InvoiceEditor({ invoice, client, state, can, money, links, finance, creditable, sale }: { /** On peut encore faire un avoir, dans Finance. */ creditable: boolean; /** Vente signée reliée, si ce compte peut l'ouvrir. */ sale: string | null; invoice: Invoice; client: Client | null; state: State; can: PieceActions; money: Money | null; links: LinkedPiece[]; finance: boolean }) {
  const { move, setAsk, dialog, pending, exec } = usePiece(invoice), words = ACTION_WORDS[invoice.type], { back } = can;
  const [lines, setLines] = React.useState<InvoiceLine[]>(invoice.lines.length ? invoice.lines : [blank()]);
  const [issue, setIssue] = React.useState(invoice.issue_date);
  const [due, setDue] = React.useState(invoice.due_date);
  const [notes, setNotes] = React.useState(invoice.notes ?? "");
  const totals = invoiceTotals({ lines }), quote = invoice.type === "devis", provisional = isProvisional(invoice.number);
  // Une pièce émise n'envoie que ce qui se modifie encore : les notes et l'échéance.
  const free = { due_date: due, notes: notes.trim() ? notes : null }, patch = can.edit ? { ...free, lines: lines.filter(filled), issue_date: issue } : free;
  const dirty = changedFields({ ...invoice, lines: invoice.lines.filter(filled) }, patch).length > 0;
  const ready = () => {
    const missing = !issue || !due ? "Choisis une date d'émission et une échéance." : lines.some((l) => filled(l) && !l.label.trim()) ? "Donne une désignation à chaque ligne qui a un montant." : null;
    if (missing) toast.error(missing);
    return !missing;
  };
  const save = () => { if (ready()) exec(() => updateInvoice(invoice.id, patch), { success: "Pièce enregistrée" }); };
  // Enregistre et envoie d'un seul geste : si l'un est refusé, l'autre ne passe pas non plus.
  const send = () => { if (ready()) move("envoyee", dirty ? patch : undefined); };
  const upd = (id: string, p: Partial<InvoiceLine>) => setLines(lines.map((l) => l.id === id ? { ...l, ...p } : l));

  return (
    <div className="mx-auto max-w-[1000px]">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Link href="/studio/factures" className="inline-flex min-h-10 w-full items-center gap-1 text-[13px] text-muted hover:text-fg sm:mr-auto sm:w-auto"><ArrowLeft className="size-4" />Facturation</Link>
        {dirty ? <Button className={BTN} size="sm" loading={pending} onClick={save}><Save />Enregistrer</Button> : null}
        {can.edit ? <Button className={BTN} size="sm" variant="secondary" disabled={pending} onClick={send}><Send />{words.send}</Button> : null}
        {can.settle ? <Button className={BTN} size="sm" variant="secondary" disabled={pending} onClick={() => move("payee")}><CheckCircle2 />{words.settle}</Button> : null}
        {can.cancel && quote ? <Button className={BTN} size="sm" variant="secondary" disabled={pending} onClick={() => move("annulee")}><Ban />{words.cancel}</Button> : null}
        {back ? <Button className={BTN} size="sm" variant="secondary" disabled={pending} onClick={() => move(back)}><Undo2 />{back === "brouillon" ? "Reprendre le brouillon" : words.back}</Button> : null}
        <Button className={BTN} size="sm" variant="secondary" onClick={() => window.open(`/print/factures/${invoice.id}`, "_blank")}><Printer />Aperçu PDF</Button>
        {/* Finance est une autre application : un vrai chargement de page. */}
        {finance ? <a href={`/finance/factures/${invoice.id}`} className={cn(buttonVariants({ size: "sm", variant: "secondary" }), BTN)}><ArrowUpRight />Ouvrir dans Finance</a> : null}
        <InvoiceMenu invoice={invoice} can={can} />
      </div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2"><Badge>{INVOICE_TYPE[invoice.type]}</Badge>{provisional && can.edit ? null : <InvoiceState state={state} />}</div>
          <h1 className="mt-2 text-[28px] font-semibold tracking-[-0.02em] tabular">{displayNumber(invoice)}</h1>
          <p className="text-[13px] text-muted">{invoice.type === "facture" ? "Créée" : "Créé"} le {fmt.dateLong(invoice.created_at)}{provisional && can.edit ? " · le numéro définitif est donné à l'envoi" : ""}</p>
        </div>
        <div className="sm:text-right"><p className="text-[12px] text-muted">Total TTC</p><p className="text-[30px] font-semibold tracking-[-0.03em] tabular">{fmt.eurCents(totals.ttc)}</p></div>
      </div>

      {can.edit ? null : <LockNote invoice={invoice} can={can} finance={finance} creditable={creditable} onReopen={() => setAsk("reopen")} busy={pending} />}

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Lignes" action={can.edit ? <Button className={BTN} variant="ghost" size="sm" onClick={() => setLines([...lines, blank()])}><Plus />Ligne</Button> : null} />
            <CardBody className="space-y-2">
              <div className={`hidden gap-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted sm:grid ${can.edit ? EDIT_GRID : GRID}`}><span>Désignation</span><span>Qté</span><span>PU HT</span><span>TVA %</span><span className="text-right">Total HT</span></div>
              {can.edit ? lines.map((l) => (
                <div key={l.id} className={`grid grid-cols-3 gap-2 rounded-lg border border-border p-2.5 sm:items-center sm:border-0 sm:p-0 ${EDIT_GRID}`}>
                  <Input className={`col-span-3 sm:col-span-1 ${TOUCH}`} value={l.label} onChange={(e) => upd(l.id, { label: e.target.value })} placeholder="Retainer Scale · novembre" aria-label="Désignation" />
                  <Cell caption="Qté"><Input className={TOUCH} type="number" min={0} step="0.5" value={l.qty} onChange={(e) => upd(l.id, { qty: Number(e.target.value) })} aria-label="Quantité" /></Cell>
                  <Cell caption="PU HT"><Input className={TOUCH} type="number" min={0} step="0.01" value={l.unit_price} onChange={(e) => upd(l.id, { unit_price: Number(e.target.value) })} aria-label="Prix unitaire HT" /></Cell>
                  <Cell caption="TVA %"><Input className={TOUCH} type="number" min={0} max={100} value={l.vat_pct} onChange={(e) => upd(l.id, { vat_pct: Number(e.target.value) })} aria-label="TVA" /></Cell>
                  <span className="col-span-2 self-center text-[13.5px] font-medium tabular sm:col-span-1 sm:text-right">{fmt.eurCents(lineHt(l))}<span className="font-normal text-muted sm:hidden"> HT</span></span>
                  <Button variant="ghost" size="icon-sm" className="size-10 justify-self-end sm:size-8" onClick={() => setLines(lines.filter((x) => x.id !== l.id))} aria-label="Supprimer la ligne"><Trash2 /></Button>
                </div>
              )) : invoice.lines.length ? invoice.lines.map((l) => (
                <div key={l.id} className={`grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-b border-border px-1 py-2.5 text-[13.5px] last:border-0 sm:gap-2 ${GRID}`}>
                  <span className="min-w-0 break-words font-medium sm:font-normal">{l.label || "—"}</span>
                  <span className="order-last col-span-2 text-[12.5px] text-muted tabular sm:hidden">{fmt.num(l.qty)} × {fmt.eurCents(l.unit_price)} · TVA {fmt.num(l.vat_pct)} %</span>
                  <span className="hidden tabular sm:block">{fmt.num(l.qty)}</span><span className="hidden tabular sm:block">{fmt.eurCents(l.unit_price)}</span><span className="hidden tabular sm:block">{fmt.num(l.vat_pct)} %</span>
                  <span className="text-right font-medium tabular">{fmt.eurCents(lineHt(l))}</span>
                </div>
              )) : <p className="px-1 py-3 text-[13.5px] text-muted">Aucune ligne.</p>}
              <div className="ml-auto mt-4 w-full max-w-[280px] space-y-1 text-[13.5px]">
                <div className="flex justify-between text-muted"><span>Total HT</span><span className="tabular">{fmt.eurCents(totals.ht)}</span></div>
                <div className="flex justify-between text-muted"><span>TVA</span><span className="tabular">{fmt.eurCents(totals.tva)}</span></div>
                <div className="flex justify-between border-t border-border pt-1.5 text-[15px] font-semibold"><span>Total TTC</span><span className="tabular">{fmt.eurCents(totals.ttc)}</span></div>
              </div>
            </CardBody>
          </Card>
          <Card><CardHeader title="Notes" description="Conditions de paiement, mentions, remerciements." /><CardBody><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Paiement à 30 jours par virement. Merci pour votre confiance." aria-label="Notes" /></CardBody></Card>
        </div>
        <div className="space-y-5">
          {money ? <MoneyCard money={money} finance={finance} /> : null}
          <Card>
            <CardHeader title="Client" action={client ? <Link href={`/studio/clients/${client.id}`} className="text-[12.5px] text-accent-2 hover:underline">Voir la fiche</Link> : null} />
            <CardBody className="text-[13.5px]">
              {client ? (<><p className="font-semibold">{client.name}</p>{client.sector ? <p className="text-muted">{client.sector}</p> : null}{client.contact_email ? <p className="mt-2 break-words text-fg-2">{client.contact_email}</p> : null}{client.city ? <p className="text-muted">{client.city}</p> : null}</>) : <p className="text-muted">Client introuvable</p>}
              {sale ? <a href={`/finance/ventes/${sale}`} className="mt-1 inline-flex min-h-10 items-center gap-1 font-medium text-accent-2 hover:underline">Voir la vente dans Finance<ArrowUpRight className="size-3.5" /></a> : null}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Dates" />
            <CardBody className="grid gap-3">
              {can.edit ? <Field label="Émission"><Input className={TOUCH} type="date" value={issue} onChange={(e) => setIssue(e.target.value)} /></Field> : <Fact label="Émission">{day(invoice.issue_date)}</Fact>}
              {/* Un avoir n'a pas d'échéance : il se déduit. */}
              {invoice.type === "avoir" ? null : <Field label={quote ? "Valable jusqu'au" : "Échéance"}><Input className={TOUCH} type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>}
            </CardBody>
          </Card>
          {links.length ? (
            <Card>
              <CardHeader title="Pièces liées" />
              <CardBody className="space-y-1">
                {links.map((l) => <Link key={l.id} href={`/studio/factures/${l.id}`} className="-mx-2 flex min-h-10 items-center gap-2 rounded-md px-2 py-1.5 text-[13.5px] transition hover:bg-surface-2"><span className="min-w-0 flex-1 truncate font-medium">{l.name}</span><InvoiceState state={l.state} /><span className="shrink-0 tabular">{fmt.eurCents(l.ttc)}</span></Link>)}
              </CardBody>
            </Card>
          ) : null}
          {dirty ? <Button className="h-11 w-full sm:h-9" loading={pending} onClick={save}><Save />Enregistrer les modifications</Button> : null}
        </div>
      </div>
      {dialog}
    </div>
  );
}

const Cell = ({ caption, children }: { caption: string; children: React.ReactNode }) => <label className="min-w-0"><span className="mb-1 block text-[11px] text-muted sm:hidden">{caption}</span>{children}</label>;
const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="flex items-baseline justify-between gap-3 text-[13.5px]"><span className="text-muted">{label}</span><span className="font-medium">{children}</span></div>;

function MoneyCard({ money, finance }: { money: Money; finance: boolean }) {
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-1.5">Règlement{finance && money.due ? <InfoTip label="Un acompte ou un paiement en plusieurs fois se saisit dans Finance : le reste dû se met à jour ici." /> : null}</span>} />
      <CardBody className="space-y-2">
        <Fact label="Total TTC"><span className="tabular">{fmt.eurCents(money.ttc)}</span></Fact>
        {money.credited ? <Fact label="Avoir"><span className="tabular">{fmt.eurCents(-money.credited)}</span></Fact> : null}
        {money.receipts.map((r) => <Fact key={r.id} label={`${r.label} · ${day(r.paid_on)}`}><span className="tabular">{fmt.eurCents(-r.amount)}</span></Fact>)}
        <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2 text-[15px] font-semibold"><span>{money.refund ? "À rembourser" : "Reste dû"}</span><span className="tabular">{fmt.eurCents(money.refund || money.due)}</span></div>
      </CardBody>
    </Card>
  );
}

const NOUN: Record<InvoiceType, { piece: string; sent: string; settled: string; off: string; it: string; le: string }> = {
  facture: { piece: "Cette facture est", sent: "émise", settled: "payée", off: "annulée", it: "elle", le: "la" },
  devis: { piece: "Ce devis est", sent: "envoyé", settled: "accepté", off: "refusé", it: "il", le: "le" },
  avoir: { piece: "Cet avoir est", sent: "émis", settled: "réglé", off: "annulé", it: "il", le: "le" },
};
/** Pourquoi le contenu ne se modifie plus, et quoi faire à la place. */
function LockNote({ invoice, can, finance, creditable, onReopen, busy }: { creditable: boolean; invoice: Invoice; can: PieceActions; finance: boolean; onReopen: () => void; busy: boolean }) {
  const { type, status } = invoice, w = NOUN[type], open = status === "envoyee" || status === "en_retard";
  const why = `${w.piece} ${open ? w.sent : status === "payee" ? w.settled : w.off} : ses lignes et sa date ne changent plus.`;
  const next = can.reopen ? `Une erreur ? Repasse-${w.le} en brouillon tant que ton client ne l'a pas : ${w.it} garde son numéro et disparaît de son espace le temps de la correction. Sinon, ${otherwise(type)}.`
    : open && can.payments ? "Un paiement y est rattaché : pour la corriger, fais un avoir."
    : open && can.credits ? "Un avoir a déjà été fait dessus : elle ne repasse plus en brouillon."
    : status === "payee" && can.payments ? "Une erreur ? Corrige les paiements, ou fais un avoir."
    : can.back ? `Une erreur ? Choisis «\u00a0${can.back === "brouillon" ? "Reprendre le brouillon" : ACTION_WORDS[type].back}\u00a0».` : null;
  return (
    <div className="card mb-5 flex flex-wrap items-start gap-3 p-4 sm:flex-nowrap sm:items-center">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted"><Lock className="size-4" /></span>
      <div className="min-w-0 flex-1 basis-[220px] text-[13.5px] leading-relaxed">
        <p className="font-medium">{why}</p>
        {next ? <p className="text-muted">{next}</p> : null}
        {finance && type === "avoir" && !invoice.origin_id ? <p className="text-muted">Il n&apos;est relié à aucune facture : aucun reste dû ne baisse. Pour qu&apos;un avoir soit déduit, fais-le dans Finance, depuis la facture.</p> : null}
      </div>
      {can.reopen || creditable ? (
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto">
          {can.reopen ? <Button variant="secondary" className="h-11 sm:h-9" disabled={busy} onClick={onReopen}><PencilLine />Repasser en brouillon</Button> : null}
          {creditable ? <a href={`/finance/factures/${invoice.id}`} className={cn(buttonVariants({ variant: "secondary" }), "h-11 sm:h-9")}><ArrowUpRight />Faire un avoir dans Finance</a> : null}
        </div>
      ) : null}
    </div>
  );
}
