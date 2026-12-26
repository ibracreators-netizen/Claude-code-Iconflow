"use client";
import * as React from "react";
import Link from "next/link";
import { SwitchRow } from "@/components/settings/fields";
import { SETTINGS_BUTTON, SettingsCard, SettingsRow } from "@/components/settings/kit";
import { buttonVariants } from "@/components/ui/button";
import { saveGoogleCallsSettingAction } from "@/lib/actions/marketing-google";
import { useAction } from "@/lib/hooks/use-action";
import type { GoogleAccountView } from "@/lib/marketing/google/sync";
import { cn } from "@/lib/utils";
import { Pill, type Tone } from "../kit";

export interface GoogleInfo {
  /** Google est configuré sur l'hébergeur (clés et base reliée). */
  ready: boolean;
  /** Le compte Google du membre connecté (jamais le jeton). */
  account: GoogleAccountView;
  lastSync: string | null;
  /** Administrateur : les variables qui manquent chez l'hébergeur. */
  missing: string[];
  /** Le membre peut ouvrir le Calendrier (c'est là qu'il relie son agenda). */
  canOpen: boolean;
  /** « Un prospect par appel » : son état, qui peut le changer, et le dernier import. */
  calls: { enabled: boolean; canEdit: boolean; help: string; lastRun: string | null };
}

/** Google Agenda : chacun relie le sien dans Calendrier, en lecture seule. */
export function GoogleCard({ info }: { info: GoogleInfo }) {
  const { account, calls } = info, { exec, pending } = useAction(), [on, setOn] = React.useState(calls.enabled);
  const [state, tone]: [string, Tone] = !info.ready ? ["À configurer", "warn"] : !account.connected ? ["À relier", "neutral"] : account.status === "invalide" ? ["À reconnecter", "warn"] : ["Relié", "success"];
  const change = (v: boolean) => { setOn(v); void exec(() => saveGoogleCallsSettingAction(v), { success: v ? "Les appels de l'agenda Google deviennent des prospects." : "Plus aucun prospect ne sera créé depuis l'agenda Google." }).then((r) => { if (!r.ok) setOn(!v); }); };
  return (
    <SettingsCard title="Google Agenda" status={<Pill tone={tone}>{state}</Pill>} action={info.ready && info.canOpen ? <Link href="/marketing/calendrier" className={cn(buttonVariants({ variant: account.connected ? "outline" : "primary" }), SETTINGS_BUTTON)}>{account.connected ? "Ouvrir le calendrier" : "Relier mon agenda"}</Link> : undefined}>
      {info.missing.length ? <SettingsRow label="À ajouter chez ton hébergeur"><span translate="no" className="font-medium text-warning">{info.missing.join(", ")}</span></SettingsRow> : null}
      {account.connected ? <SettingsRow label="Compte">{account.email ?? "Google"}</SettingsRow> : null}
      {account.connected ? <SettingsRow label="Dernière lecture">{account.lastError ? <span className="text-warning">{account.lastError}</span> : info.lastSync ?? "Aucune"}</SettingsRow> : null}
      <SwitchRow label="Un prospect par appel" tip={calls.help} value={on} disabled={!calls.canEdit || pending} onChange={change} />
      {calls.lastRun ? <SettingsRow label="Dernier import">{calls.lastRun}</SettingsRow> : null}
    </SettingsCard>
  );
}
