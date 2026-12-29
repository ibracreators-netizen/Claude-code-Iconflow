"use client";
import * as React from "react";
import { SaveBar, SegmentRow, SelectRow, SwitchRow } from "@/components/settings/fields";
import { SettingsCard, SettingsPage } from "@/components/settings/kit";
import { savePrefs } from "@/lib/actions/finance";
import type { FinancePrefs } from "@/lib/finance/types";
import { useFinanceAction } from "../../_components/use-action";
import { rateText } from "../../_lib/amount";
import { prefsOf } from "./checks";

const RATES = [20, 10, 5.5, 2.1, 0];

/** La TVA proposée sur chaque nouvelle facture. Celles déjà émises ne changent pas. */
export function VatForm({ saved }: { saved: FinancePrefs }) {
  const [p, setP] = React.useState(saved), a = useFinanceAction(), rates = RATES.includes(saved.default_vat_pct) ? RATES : [saved.default_vat_pct, ...RATES];
  const set = (patch: Partial<FinancePrefs>) => { setP((x) => ({ ...x, ...patch })); if (a.error) a.clear(); };
  const save = () => a.run(() => savePrefs({ ...prefsOf(p), payment_terms_days: saved.payment_terms_days }), { success: "Enregistré" });
  return (
    <SettingsPage title="TVA">
      <SettingsCard>
        <SwitchRow label="Factures sans TVA" value={p.vat_exempt} onChange={(vat_exempt) => set({ vat_exempt })} />
        {p.vat_exempt ? null : (
          <>
            <SelectRow label="Taux habituel" value={String(p.default_vat_pct)} onChange={(v) => set({ default_vat_pct: Number(v) })} options={rates.map((r) => ({ value: String(r), label: `${rateText(r)} %` }))} />
            <SegmentRow label="TVA due" tip="À l'encaissement : le cas général pour des services. À la facture : l'option pour les débits, à demander aux impôts." value={p.vat_basis} onChange={(vat_basis) => set({ vat_basis })} options={[{ value: "encaissements", label: "À l'encaissement" }, { value: "debits", label: "À la facture" }]} />
          </>
        )}
      </SettingsCard>
      <SaveBar show={p.vat_exempt !== saved.vat_exempt || p.vat_basis !== saved.vat_basis || p.default_vat_pct !== saved.default_vat_pct} pending={a.pending} error={a.error} onSave={save} onReset={() => { setP(saved); a.clear(); }} />
    </SettingsPage>
  );
}
