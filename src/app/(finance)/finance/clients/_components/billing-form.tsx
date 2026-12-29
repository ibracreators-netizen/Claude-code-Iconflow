"use client";
import * as React from "react";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { saveClientBilling } from "@/lib/actions/finance";
import { checkCompany, checkVat, formatCompany, frenchVat } from "@/lib/finance/identifiers";
import type { ClientBilling } from "@/lib/finance/types";
import { rateText, readRate } from "../../_lib/amount";
import { rate } from "../../_lib/format";
import { NoteField, SelectField, TextField } from "../../_components/fields";
import { FormSheet } from "../../_components/sheet";
import { useFinanceAction } from "../../_components/use-action";
import { isAbroad } from "../_lib/billing";

interface Props { clientId: string; name: string; billing: ClientBilling | null; defaults: { pct: number; terms: number } }
export function EditBilling({ primary, ...props }: Props & { primary?: boolean }) {
  const [open, setOpen] = React.useState(false);
  return <><Button type="button" variant={primary ? "primary" : "outline"} className={primary ? BTN : BTN_LIGHT} onClick={() => setOpen(true)}>{primary ? "Compléter" : "Modifier"}</Button>{open ? <BillingForm {...props} onClose={() => setOpen(false)} /> : null}</>;
}

const RATES = [20, 10, 5.5, 2.1, 0];
const said = (check: { ok: true } | { ok: false; error: string }): string | null => (check.ok ? null : check.error);
/** Coordonnées imprimées sur les factures du client. Un numéro mal recopié se voit en quittant sa case, avant d'enregistrer. */
function BillingForm({ clientId, name, billing: b, defaults, onClose }: Props & { onClose: () => void }) {
  const a = useFinanceAction();
  const [v, setV] = React.useState(() => ({
    legal_name: b?.legal_name ?? "", address: b?.address ?? "", postal_code: b?.postal_code ?? "", city: b?.city ?? "", country: b?.country ?? "France", siren: formatCompany(b?.siren), vat_number: b?.vat_number ?? "", email: b?.email ?? "",
    pct: b?.default_vat_pct === null || b?.default_vat_pct === undefined ? "" : rateText(b.default_vat_pct), terms: b?.payment_terms_days === null || b?.payment_terms_days === undefined ? "" : String(b.payment_terms_days), vat_note: b?.vat_note ?? "", note: b?.note ?? "",
  }));
  const [seen, setSeen] = React.useState({ siren: false, vat: false });
  const set = (k: keyof typeof v) => (value: string) => setV((x) => ({ ...x, [k]: value }));
  const company = checkCompany(v.siren), vat = checkVat(v.vat_number, company.ok ? company.value : null), abroad = isAbroad(v.country);
  const guess = company.ok && company.value && !v.vat_number.trim() && !abroad ? frenchVat(company.value) : null, own = readRate(v.pct);
  const send = () => {
    setSeen({ siren: true, vat: true });
    if (!company.ok) return a.fail(company.error);
    if (!vat.ok) return a.fail(vat.error);
    const terms = v.terms.trim() ? Number(v.terms.trim()) : null;
    if (terms !== null && !Number.isInteger(terms)) return a.fail("Le délai de paiement est un nombre de jours.");
    const { pct, terms: days, ...rest } = v; void pct; void days;
    a.run(() => saveClientBilling({ client_id: clientId, ...rest, default_vat_pct: v.pct ? own : null, payment_terms_days: terms }), { success: "Coordonnées enregistrées", onDone: onClose });
  };
  return (
    <FormSheet open onOpenChange={(o) => { if (!o) onClose(); }} wide title="Coordonnées de facturation" description={name} action={a} submitLabel="Enregistrer" onSubmit={send}>
      <TextField label="Raison sociale" value={v.legal_name} onChange={set("legal_name")} maxLength={200} placeholder="Nom officiel de l'entreprise" autoComplete="off" />
      <NoteField label="Adresse" optional={false} value={v.address} onChange={set("address")} />
      <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3">
        <TextField label="Code postal" value={v.postal_code} onChange={set("postal_code")} maxLength={20} autoComplete="off" />
        <TextField label="Ville" value={v.city} onChange={set("city")} maxLength={120} autoComplete="off" />
      </div>
      <TextField label="Pays" value={v.country} onChange={set("country")} maxLength={80} autoComplete="off" />
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start lg:gap-3">
        <div onBlur={() => setSeen((s) => ({ ...s, siren: true }))}>
          <TextField label="SIREN ou SIRET" optional={abroad} inputMode="numeric" value={v.siren} onChange={(x) => { set("siren")(x); setSeen((s) => ({ ...s, siren: false })); }} autoComplete="off" placeholder="9 ou 14 chiffres" error={seen.siren ? said(company) : null} />
        </div>
        <div onBlur={() => setSeen((s) => ({ ...s, vat: true }))}>
          <TextField label="N° de TVA" optional={!abroad} value={v.vat_number} onChange={(x) => { set("vat_number")(x); setSeen((s) => ({ ...s, vat: false })); }} autoComplete="off" autoCapitalize="characters" placeholder={abroad ? "BE0123456789" : "FR + 11 chiffres"} error={seen.vat ? said(vat) : null} />
          {guess ? <button type="button" onClick={() => set("vat_number")(guess)} className="mt-1 inline-flex min-h-10 items-center text-left text-[14px] font-medium text-accent-2 underline-offset-4 hover:underline">Utiliser {guess}, calculé d&apos;après le SIREN</button> : null}
        </div>
      </div>
      <TextField label="E-mail pour les factures" optional type="email" inputMode="email" autoCapitalize="none" value={v.email} onChange={set("email")} maxLength={254} autoComplete="off" />
      <div className="grid grid-cols-2 items-start gap-3">
        <SelectField label="TVA de ses factures" value={v.pct} empty={`Réglages (${rate(defaults.pct)})`} onChange={set("pct")} options={[...new Set([...RATES, ...(own !== null ? [own] : [])])].sort((x, y) => y - x).map((n) => ({ value: rateText(n), label: rate(n) }))} />
        <TextField label="Délai de paiement" inputMode="numeric" value={v.terms} onChange={set("terms")} maxLength={3} autoComplete="off" placeholder={`Réglages : ${defaults.terms}`} hint="En jours" />
      </div>
      <TextField label="Mention de TVA" optional value={v.vat_note} onChange={set("vat_note")} maxLength={300} autoComplete="off" hint={`Imprimée en bas de ses factures. Client hors de France : ton comptable te donne la phrase, souvent « Autoliquidation ».`} />
      <NoteField value={v.note} onChange={set("note")} label="Note interne" />
    </FormSheet>
  );
}
