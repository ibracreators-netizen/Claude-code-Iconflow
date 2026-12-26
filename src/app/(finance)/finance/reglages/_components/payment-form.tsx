"use client";
import * as React from "react";
import { defaultTerms } from "@/app/(print)/print/factures/[id]/document";
import { SaveBar, SegmentRow, TextRow } from "@/components/settings/fields";
import { SettingsCard, SettingsLink, SettingsPage } from "@/components/settings/kit";
import { saveIssuer, savePrefs } from "@/lib/actions/finance";
import { checkBic, checkIban } from "@/lib/finance/identifiers";
import { paysByLink, type FinancePrefs, type Issuer } from "@/lib/finance/types";
import { useFinanceAction } from "../../_components/use-action";
import { plural } from "../../_lib/format";
import { changed, fields, PAYMENT, prefsOf, shown, useChecked } from "./checks";

const daysOf = (t: string): number | null => (/^\d{1,3}$/.test(t.trim()) && Number(t) <= 365 ? Number(t) : null);

/** Comment les clients paient, en combien de jours, et le texte en bas des factures. `links` : liens de Marketing › Paiements ; null, pas le droit de les voir. */
export function PaymentForm({ saved, prefs, links }: { saved: Issuer; prefs: FinancePrefs; links: number | null }) {
  const [i, setI] = React.useState(() => shown(saved)), [days, setDays] = React.useState(String(prefs.payment_terms_days)), a = useFinanceAction(), c = useChecked();
  const byLink = paysByLink(i), iban = checkIban(byLink ? "" : i.iban), bic = checkBic(byLink ? "" : i.bic), n = daysOf(days), late = n !== null && n !== prefs.payment_terms_days, mine = changed(i, saved, PAYMENT);
  const on = (k: (typeof PAYMENT)[number]) => ({ value: i[k], onChange: (v: string) => { setI((x) => ({ ...x, [k]: v })); if (a.error) a.clear(); } });
  const save = () => {
    c.all("iban", "bic"); if (!iban.ok) return a.fail(iban.error); if (!bic.ok) return a.fail(bic.error); if (n === null) return a.fail("Le délai de paiement est entre 0 et 365 jours.");
    a.run<unknown>(async () => {
      // Payé par lien : l'IBAN déjà enregistré reste, il ne s'imprime simplement plus.
      if (mine) { const r = await saveIssuer({ pay_by: byLink ? "lien" : "virement", terms: i.terms, ...(byLink ? {} : fields(i, ["iban", "bic", "bank"])) }); if (!r.ok || !late) return r; }
      return savePrefs({ ...prefsOf(prefs), payment_terms_days: n });
    }, { success: "Enregistré" });
  };
  return (
    <SettingsPage title="Paiement">
      <SettingsCard>
        <SegmentRow label="Tes clients paient" value={byLink ? "lien" : "virement"} onChange={on("pay_by").onChange} options={[{ value: "lien", label: "Par lien" }, { value: "virement", label: "Par virement" }]} />
        {byLink ? links === null ? null : <SettingsLink label="Tes liens de paiement" value={links ? plural(links, "lien") : "Aucun"} href="/marketing/paiements" external /> : (
          <>
            <TextRow label="IBAN" {...on("iban")} missing={!i.iban.trim()} autoCapitalize="characters" autoComplete="off" onBlur={c.leave("iban")} error={c.error("iban", iban)} />
            <TextRow label="BIC" {...on("bic")} autoCapitalize="characters" autoComplete="off" onBlur={c.leave("bic")} error={c.error("bic", bic)} />
            <TextRow label="Banque" {...on("bank")} maxLength={120} autoComplete="off" />
          </>
        )}
      </SettingsCard>
      <SettingsCard>
        <TextRow label="Délai de paiement" value={days} onChange={setDays} inputMode="numeric" maxLength={3} suffix="jours" autoComplete="off" error={days.trim() && n === null ? "Entre 0 et 365 jours." : null} />
        <TextRow label="Conditions" tip="En bas de tes factures. Vide : le texte gris s'imprime." {...on("terms")} rows={5} maxLength={2000} placeholder={defaultTerms(i)} />
      </SettingsCard>
      <SaveBar show={mine || days.trim() !== String(prefs.payment_terms_days)} pending={a.pending} error={a.error} onSave={save} onReset={() => { setI(shown(saved)); setDays(String(prefs.payment_terms_days)); a.clear(); }} />
    </SettingsPage>
  );
}
