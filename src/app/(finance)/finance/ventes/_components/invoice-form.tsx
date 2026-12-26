"use client";
import * as React from "react";
import { BTN } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { createSaleInvoices } from "@/lib/actions/finance";
import { addDays, fromHt, instalments, tally } from "@/lib/finance/calc";
import { amountText, rateText, readAmount, readRate, UNREADABLE } from "../../_lib/amount";
import { dateFr, euros, plural } from "../../_lib/format";
import { AmountField, ClientField, DateField, SegmentField, SelectField, TextField, VatField } from "../../_components/fields";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";

/** Taux et délai proposés pour un client (ses coordonnées de facturation, sinon les réglages), préparés sur le serveur. */
export interface Terms { vat_pct: number; terms: number }
export interface SaleToInvoice { prospect_id: string; name: string; client_id: string | null; client_name: string | null; left: number }
interface Props { sale: SaleToInvoice; today: string; clients: { id: string; name: string; contact_email: string | null }[]; base: Terms; byClient: Record<string, Terms> }

/** « Créer la facture » d'une vente : en une fois, ou en échéances mensuelles qu'on relit au centime avant de valider. */
export function CreateInvoices(props: Props) {
  const [open, setOpen] = React.useState(false);
  return <><Button className={BTN} onClick={() => setOpen(true)}>Créer la facture</Button>{open ? <InvoiceForm {...props} onClose={() => setOpen(false)} /> : null}</>;
}

const PARTS = Array.from({ length: 11 }, (_, i) => ({ value: String(i + 2), label: `${i + 2} factures, une par mois` }));
function InvoiceForm({ sale, today, clients, base, byClient, onClose }: Props & { onClose: () => void }) {
  const a = useFinanceAction();
  const [mode, setMode] = React.useState<"une" | "plusieurs">("une"), [parts, setParts] = React.useState("3"), [client, setClient] = React.useState(sale.client_id), [first, setFirst] = React.useState(today), [label, setLabel] = React.useState("Prestation");
  // Tant qu'on n'y a pas touché, le taux suit le client choisi.
  const [ownRate, setRate] = React.useState<string | null>(null), [total, setTotal] = React.useState(amountText(sale.left));
  const terms = (client && byClient[client]) || base, rate = ownRate ?? rateText(terms.vat_pct), pct = readRate(rate), ht = readAmount(total), count = mode === "une" ? 1 : Number(parts) || 2;
  const over = ht !== null && ht > sale.left, plan = ht !== null && ht > 0 && !over && pct !== null && first ? instalments(ht, count, first).map((x) => ({ ...x, due: addDays(x.day, terms.terms), ttc: fromHt(x.amount, pct).ttc })) : null;

  const send = () => {
    if (!client) return a.fail("Choisis le client à facturer.");
    if (ht === null || ht <= 0) return a.fail(total.trim() && ht === null ? UNREADABLE : "Saisis le montant HT à facturer.");
    if (over) return a.fail(`Il reste ${euros(sale.left)} HT à facturer sur cette vente : baisse le montant.`);
    if (pct === null) return a.fail("Choisis le taux de TVA.");
    if (!first) return a.fail("Choisis la date de la première facture.");
    a.run(() => createSaleInvoices({ id: a.id, prospect_id: sale.prospect_id, client_id: client, parts: count, first_date: first, total_ht: ht, label, vat_pct: pct, seen_left: sale.left }),
      { success: (d) => (d.pieces.length > 1 ? `${d.pieces.length} brouillons créés` : "Brouillon créé"), onDone: onClose });
  };
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} title="Créer la facture" description={sale.client_name ? `${sale.name} · au nom de ${sale.client_name}` : sale.name} action={a} submitLabel={count > 1 ? `Créer ${count} brouillons` : "Créer le brouillon"} onSubmit={send}>
      {sale.client_id ? null : <ClientField label="Client à facturer" clients={clients} value={client} onChange={(v) => { a.clear(); setClient(v); }} />}
      <SegmentField label="Règlement" value={mode} onChange={setMode} options={[{ value: "une", label: "En une fois" }, { value: "plusieurs", label: "En plusieurs fois" }]} />
      {mode === "plusieurs" ? <SelectField label="Nombre d'échéances" value={parts} onChange={(v) => setParts(v || "2")} options={PARTS} /> : null}
      <div className="grid grid-cols-2 items-start gap-3">
        <AmountField label="Total HT" value={total} onChange={(v) => { a.clear(); setTotal(v); }} hint={`Reste ${euros(sale.left)}`} error={over ? `Plus que le reste : ${euros(sale.left)}` : null} />
        <VatField value={rate} onChange={setRate} />
      </div>
      <TextField label="Désignation" value={label} onChange={setLabel} autoComplete="off" maxLength={300} />
      <DateField label={count > 1 ? "Date de la première facture" : "Date de la facture"} value={first} onChange={setFirst} />
      {plan ? (
        <section aria-label="Aperçu" className="rounded-[10px] border border-mk-line bg-surface-2">
          <ol className="divide-y divide-mk-line">
            {plan.map((x) => (
              <li key={x.rank} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[14px] tabular-nums">
                <span className="min-w-0"><span className="block font-medium text-mk-strong">{count > 1 ? `${x.rank}/${count} · ` : ""}{dateFr(x.day)}</span><span className="block text-[13px] text-mk-sub">Échéance le {dateFr(x.due)}</span></span>
                <span className="shrink-0 text-right"><span className="block font-medium text-mk-strong">{euros(x.amount)} HT</span><span className="block text-[13px] text-mk-sub">{euros(x.ttc)} TTC</span></span>
              </li>
            ))}
          </ol>
          <p className="flex items-baseline justify-between gap-3 border-t border-mk-input px-3.5 py-2.5 text-[14px] font-semibold text-mk-strong tabular-nums"><span>{plural(count, "facture")}</span><span className="text-right">{euros(tally(plan, (x) => x.amount).amount)} HT · {euros(tally(plan, (x) => x.ttc).amount)} TTC</span></p>
        </section>
      ) : null}
    </FormSheet>
  );
}
