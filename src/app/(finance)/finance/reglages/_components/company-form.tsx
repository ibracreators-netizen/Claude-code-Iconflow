"use client";
import * as React from "react";
import { Eye } from "lucide-react";
import { SaveBar, TextRow } from "@/components/settings/fields";
import { SETTINGS_BUTTON, SettingsCard, SettingsPage } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { saveIssuer } from "@/lib/actions/finance";
import { checkSiret, checkVat, frenchVat } from "@/lib/finance/identifiers";
import { isAbroad, type FinancePrefs, type Issuer } from "@/lib/finance/types";
import { useFinanceAction } from "../../_components/use-action";
import { changed, COMPANY, fields, shown, useChecked } from "./checks";
import { InvoicePreview } from "./preview";

/** L'entreprise qui facture, telle qu'elle s'imprime en haut de chaque facture. */
export function CompanyForm({ saved, prefs, today, number }: { saved: Issuer; prefs: FinancePrefs; today: string; number: string }) {
  const [i, setI] = React.useState(() => shown(saved)), [preview, setPreview] = React.useState(false), a = useFinanceAction(), c = useChecked();
  const abroad = isAbroad(i.country), siret = checkSiret(abroad ? "" : i.siret), vat = checkVat(i.vat_number, siret.ok ? siret.value : null);
  const guess = !abroad && siret.ok && siret.value && !i.vat_number.trim() ? frenchVat(siret.value) : null;
  const on = (k: (typeof COMPANY)[number]) => ({ value: i[k], onChange: (v: string) => { setI((x) => ({ ...x, [k]: v })); if (a.error) a.clear(); } });
  const lacks = (k: keyof Issuer) => !i[k].trim();
  const save = () => { c.all("siret", "vat"); if (!siret.ok) return a.fail(siret.error); if (!vat.ok) return a.fail(vat.error); a.run(() => saveIssuer({ ...fields(i, COMPANY), ...(abroad ? { siret: "" } : {}) }), { success: "Enregistré" }); };
  return (
    <SettingsPage title="Entreprise" action={<Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => setPreview(true)}><Eye aria-hidden />Aperçu</Button>}>
      <SettingsCard>
        <TextRow label="Raison sociale" {...on("legal_name")} missing={lacks("legal_name")} maxLength={200} autoComplete="organization" />
        <TextRow label="Forme juridique" {...on("legal_form")} maxLength={80} autoComplete="off" />
        {abroad ? null : <TextRow label="Capital" {...on("capital")} maxLength={80} autoComplete="off" />}
      </SettingsCard>
      <SettingsCard>
        <TextRow label="Adresse" {...on("address")} missing={lacks("address")} rows={2} maxLength={400} className="!min-h-[72px]" />
        <TextRow label="Code postal" {...on("postal_code")} missing={lacks("postal_code")} maxLength={20} autoComplete="postal-code" />
        <TextRow label="Ville" {...on("city")} missing={lacks("city")} maxLength={120} autoComplete="off" />
        <TextRow label="Pays" {...on("country")} maxLength={80} autoComplete="off" />
      </SettingsCard>
      <SettingsCard>
        {abroad ? <TextRow label="N° d'enregistrement" {...on("rcs")} missing={lacks("rcs")} maxLength={120} autoComplete="off" /> : <TextRow label="SIRET" {...on("siret")} missing={lacks("siret")} inputMode="numeric" autoComplete="off" onBlur={c.leave("siret")} error={c.error("siret", siret)} />}
        {abroad ? <TextRow label="EIN" tip="Le numéro fiscal américain. Il s'imprime sur tes factures une fois rempli." {...on("tax_id")} maxLength={40} autoComplete="off" /> : <TextRow label="RCS" {...on("rcs")} maxLength={120} placeholder="Paris B 123 456 782" autoComplete="off" />}
        {abroad && prefs.vat_exempt && !saved.vat_number ? null : <TextRow label="N° de TVA" {...on("vat_number")} missing={!prefs.vat_exempt && lacks("vat_number")} autoCapitalize="characters" autoComplete="off" onBlur={c.leave("vat")} error={c.error("vat", vat)}
          after={guess ? <button type="button" onClick={() => on("vat_number").onChange(guess)} className="mt-1 inline-flex min-h-10 items-center text-[14px] font-medium text-accent-2 underline-offset-4 hover:underline lg:min-h-8">Utiliser {guess}</button> : null} />}
      </SettingsCard>
      <SettingsCard>
        <TextRow label="E-mail" {...on("email")} type="email" inputMode="email" autoCapitalize="none" maxLength={254} autoComplete="off" />
        <TextRow label="Téléphone" {...on("phone")} type="tel" inputMode="tel" maxLength={40} autoComplete="off" />
      </SettingsCard>
      <SaveBar show={changed(i, saved, COMPANY)} pending={a.pending} error={a.error} onSave={save} onReset={() => { setI(shown(saved)); a.clear(); }} />
      <Dialog open={preview} onOpenChange={setPreview}><DialogContent title="Aperçu d'une facture" className="max-w-[460px]"><InvoicePreview issuer={i} prefs={prefs} today={today} number={number} /></DialogContent></Dialog>
    </SettingsPage>
  );
}
