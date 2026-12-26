"use client";
import { RefreshCw } from "lucide-react";
import { SelectRow } from "@/components/settings/fields";
import { SETTINGS_BUTTON, SettingsCard, SettingsLink, SettingsRow } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { setAgencyAdAccountAction, syncAgencyAdsAction } from "@/lib/actions/marketing";
import { useAction } from "@/lib/hooks/use-action";
import { Pill } from "./kit";

export interface AdsInfo { demo: boolean; choices: Array<{ integration_id: string; label: string }>; current: string | null; lastSync: string | null; lastError: string | null }

/** Administrateur : le compte Meta Ads de l'agence, choisi parmi ceux reliés dans Studio. Sa dépense se lit toutes les six heures. */
export function AdsCard({ info }: { info: AdsInfo }) {
  const { exec, pending } = useAction(), on = !!info.current;
  const [state, tone] = !on ? ["À relier", "neutral" as const] : info.lastError ? ["En erreur", "warn" as const] : info.lastSync ? ["Relié", "success" as const] : ["Première lecture en cours", "neutral" as const];
  const choose = (v: string) => void exec(() => setAgencyAdAccountAction(v || null), { success: v ? "Compte enregistré. Première lecture lancée." : "Compte retiré." });
  return (
    <SettingsCard id="publicite" title="Meta Ads" status={<Pill tone={tone}>{state}</Pill>} action={on ? <Button variant="outline" className={SETTINGS_BUTTON} loading={pending} onClick={() => void exec(() => syncAgencyAdsAction(), { success: "Dépenses relues." })}><RefreshCw aria-hidden />Actualiser</Button> : undefined}>
      {info.choices.length ? <SelectRow label="Compte publicitaire" value={info.current ?? ""} disabled={pending || info.demo} onChange={choose} options={[{ value: "", label: "Aucun" }, ...info.choices.map((c) => ({ value: c.integration_id, label: c.label }))]} />
        : <SettingsLink label="Compte publicitaire" value="Relier dans Studio" href="/studio" external />}
      {on ? <SettingsRow label="Dernière lecture">{info.lastError ? <span className="text-warning">{info.lastError}</span> : info.lastSync ?? "Aucune"}</SettingsRow> : null}
    </SettingsCard>
  );
}
