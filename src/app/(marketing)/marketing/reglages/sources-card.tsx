"use client";
import { RefreshCw } from "lucide-react";
import { SETTINGS_BUTTON, SettingsCard, SettingsRow } from "@/components/settings/kit";
import { Button } from "@/components/ui/button";
import { syncBookingsNow } from "@/lib/actions/marketing";
import { useAction } from "@/lib/hooks/use-action";
import { Pill } from "./kit";

export interface SourceInfo { label: string; webhookUrl: string | null; lastRun: string | null; lastOk: boolean | null; lastError: string | null; loading: boolean; /** Ce que le dernier passage utile a changé. */ summary: string | null }

/** L'outil de réservation : relu toutes les cinq minutes, d'où viennent les rendez-vous et leur résultat. */
export function SourcesCard({ info }: { info: SourceInfo }) {
  const { exec, pending } = useAction();
  const [state, tone] = info.lastOk === false ? ["En erreur", "warn" as const] : info.loading || !info.lastRun ? ["Premier chargement en cours", "neutral" as const] : ["Relié", "success" as const];
  return (
    <SettingsCard title={info.label} status={<Pill tone={tone}>{state}</Pill>} action={<Button variant="outline" className={SETTINGS_BUTTON} loading={pending} onClick={() => void exec(() => syncBookingsNow(), { success: "Rendez-vous relus." })}><RefreshCw aria-hidden />Actualiser</Button>}>
      <SettingsRow label="Dernière lecture">{info.lastError ? <span className="text-warning">{info.lastError}</span> : info.lastRun ?? "Aucune"}</SettingsRow>
      {info.summary ? <SettingsRow label="Dernier changement">{info.summary}</SettingsRow> : null}
      {info.webhookUrl ? <SettingsRow label="Adresse des notifications" tip={`À donner à ${info.label}, suivie de la valeur de ICLOSED_WEBHOOK_SECRET.`}><span className="select-all">{info.webhookUrl}</span></SettingsRow> : null}
    </SettingsCard>
  );
}
