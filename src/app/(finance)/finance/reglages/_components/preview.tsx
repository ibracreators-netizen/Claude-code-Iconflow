"use client";
import * as React from "react";
import Image from "next/image";
import { CARD } from "@/components/marketing/kit";
import { pieceDocument, type DocLine } from "@/app/(print)/print/factures/[id]/document";
import { addDays, buildLedger } from "@/lib/finance/calc";
import type { FinanceInvoice, FinancePrefs, Issuer } from "@/lib/finance/types";
import { cn } from "@/lib/utils";

/**
 * Ce que verra le client, avec la saisie en cours : même contenu que la page imprimée (pieceDocument), en réduit. La pièce est
 * inventée et le dit : elle n'existe nulle part ailleurs qu'ici.
 */
export function InvoicePreview({ issuer, prefs, today, number, className }: { issuer: Issuer; prefs: FinancePrefs; today: string; number: string; className?: string }) {
  const doc = React.useMemo(() => {
    const invoice: FinanceInvoice = {
      id: "apercu", number, client_id: "apercu", type: "facture", status: "envoyee", issue_date: today, due_date: addDays(today, prefs.payment_terms_days), paid_at: null, notes: "", paid_from_payments: false, prospect_id: null, origin_id: null,
      lines: [{ id: "1", label: "Ta prestation", qty: 1, unit_price: 1000, vat_pct: prefs.vat_exempt ? 0 : prefs.default_vat_pct }], created_at: `${today}T10:00:00.000Z`, updated_at: `${today}T10:00:00.000Z`,
    } as FinanceInvoice;
    const ledger = buildLedger([invoice], [], today);
    return pieceDocument({ view: ledger.byId.get("apercu")!, ledger, issuer, prefs, billing: null, client: { name: "Nom de ton client", city: "", email: "" }, hints: false });
  }, [issuer, prefs, today, number]);
  return (
    <section aria-label="Aperçu d'une facture" className={className}>
      {/* Une feuille de papier : blanche en clair comme en sombre. */}
      <div className={cn(CARD, "relative overflow-hidden bg-white px-5 py-5 text-[12px] leading-normal text-[#111814]")}>
        <p className="mb-3 inline-flex rounded-full bg-black/[0.06] px-2.5 py-1 text-[12px] font-medium text-black/65">Exemple, avec des montants inventés</p>
        <header className="flex items-start justify-between gap-4 border-b border-black/10 pb-3">
          <div className="flex items-center gap-2"><Image src="/brand/studio-icon-192.png" alt="" width={30} height={30} className="rounded-lg" /><p className="text-[14px] font-semibold">icon-flow</p></div>
          <div className="text-right"><p className="text-black/60">{doc.kind}</p><p className="whitespace-nowrap text-[15px] font-semibold">{doc.number}</p></div>
        </header>
        <div className="mt-3 grid grid-cols-2 gap-4"><Party title="Émetteur" {...doc.issuer} /><Party title="Client" {...doc.client} /></div>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 rounded-md bg-black/[0.035] px-3 py-2">{doc.facts.map((f) => <div key={f.label}><dt className="text-black/60">{f.label}</dt><dd className="font-medium">{f.value}</dd></div>)}</dl>
        <div className="mt-3 border-y border-black/10 py-2">{doc.rows.map((r) => <p key={r.id} className="flex justify-between gap-3"><span>{r.label}{doc.exempt ? null : <span className="text-black/60"> · TVA {r.vat}</span>}</span><span className="whitespace-nowrap font-medium tabular-nums">{r.ht}</span></p>)}</div>
        <dl className="mt-2 ml-auto w-3/5 space-y-0.5">{[...doc.totals, doc.total].map((r, i, all) => <div key={r.label} className={cn("flex justify-between gap-3", i === all.length - 1 && "border-t border-black/15 pt-1 text-[14px] font-semibold")}><dt>{r.label}</dt><dd className="whitespace-nowrap tabular-nums">{r.value}</dd></div>)}</dl>
        {doc.bank?.rows.length ? <div className="mt-3"><p className="font-semibold">Règlement par virement</p><dl className="mt-0.5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">{doc.bank.rows.map((r) => <div key={r.label} className="contents"><dt className="text-black/60">{r.label}</dt><dd className="font-medium tabular-nums [overflow-wrap:anywhere]">{r.value}</dd></div>)}</dl></div> : null}
        {doc.online ? <div className="mt-3"><p className="font-semibold">Payer en ligne</p><p className="mt-0.5 text-black/60">Le lien choisi sur la facture</p></div> : null}
        <footer className="mt-3 space-y-0.5 border-t border-black/10 pt-2 text-black/65 [overflow-wrap:anywhere]"><p>{doc.mentions.join(" · ")}</p><Lines lines={doc.terms} /></footer>
      </div>
    </section>
  );
}
const Lines = ({ lines }: { lines: DocLine[] }) => <>{lines.map((l, i) => <p key={i}>{l.text}</p>)}</>;
const Party = ({ title, name, lines }: { title: string; name: string; lines: DocLine[] }) => <div className="min-w-0 [overflow-wrap:anywhere]"><p className="text-black/60">{title}</p><p className="font-semibold">{name}</p><Lines lines={lines} /></div>;
