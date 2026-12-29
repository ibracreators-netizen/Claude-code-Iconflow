"use client";
import * as React from "react";
import { ExternalLink } from "lucide-react";
import { Pill } from "@/components/marketing/kit";
import { ConnectButton, CopyCommand } from "@/components/settings/connect";
import { SwitchRow } from "@/components/settings/fields";
import { SettingsCard, SettingsRow } from "@/components/settings/kit";
import { setWhopAccount } from "@/lib/actions/finance-bank";
import type { WhopLine } from "@/lib/finance/whop-bank";
import { ActionMessage } from "../../_components/action-form";
import { useFinanceAction } from "../../_components/use-action";
import { plural } from "../../_lib/format";
import { RefreshWhopButton } from "../../encaissements/_components/transfer-actions";
import { terminal } from "./terminal";

const B = ({ children }: { children: React.ReactNode }) => <b translate="no" className="font-semibold text-fg">{children}</b>;

/** Le nom du compte, ses ventes, l'e-mail du client, ses versements vers la banque. */
const RIGHTS = ["company:basic:read", "payment:basic:read", "member:email:read", "payout:withdrawal:read"];
/** Whop : relié ou non, et les comptes qui comptent dans IconFlow. Lecture seule : la clé ne peut ni rembourser ni déplacer d'argent. */
export function WhopCard({ configured, accounts, month, readAt }: { configured: boolean; accounts: WhopLine[]; /** Payé ce mois-ci, déjà écrit. */ month: string | null; readAt: string | null }) {
  const a = useFinanceAction(), on = accounts.filter((x) => !x.off), failing = on.some((x) => x.error), off = accounts.length > 0 && !on.length;
  const guide = (
    <ConnectButton label={configured ? "Changer les clés" : "Relier"} title="Relier Whop" primary={!configured} note="Pour couper un compte : éteins-le ici, puis supprime sa clé dans Whop.">
      <div className="space-y-2.5"><p>Dans Whop, ouvre <B>Developer › API keys</B>, puis crée une clé.</p><a href="https://whop.com/dashboard/developer" target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 font-medium text-accent-2 underline-offset-4 hover:underline lg:min-h-0">Ouvrir Whop<ExternalLink className="size-4" aria-hidden /></a></div>
      <div className="space-y-1.5"><p>Donne-lui quatre droits, rien d&apos;autre :</p><ul className="space-y-1">{RIGHTS.map((r) => <li key={r}><B>{r}</B></li>)}</ul></div>
      <div className="space-y-2.5"><p>Dans <B>Hostinger › VPS › Terminal</B>, colle :</p><CopyCommand text={terminal("whop")} /></div>
      <p>Colle la clé quand il la demande. Un deuxième compte ? Colle sa clé ensuite.</p>
    </ConnectButton>
  );
  return (
    <SettingsCard id="whop" title="Whop" status={!configured ? <Pill>À relier</Pill> : off ? <Pill>Éteint</Pill> : failing ? <Pill tone="warn">À corriger</Pill> : readAt ? <Pill tone="success">Relié</Pill> : <Pill>Première lecture en cours</Pill>} action={configured ? <RefreshWhopButton /> : guide}>
      {accounts.map((x) => (
        <SwitchRow key={x.slot} label={<>{x.name}<span className="ml-2 font-normal text-muted">{plural(x.sales, "vente")}{x.cut ? " et plus" : ""}</span>{x.error && !x.off ? <span className="block text-[13px] font-normal text-warning">{x.error}</span> : null}</>}
          tip={x.named || x.error ? "Éteint : ses ventes n'entrent ni dans Finance, ni dans le Cockpit." : "Pour voir son nom, ajoute le droit company:basic:read à sa clé, dans Whop."} value={!x.off} disabled={a.pending}
          onChange={(on) => a.run(() => setWhopAccount({ slot: x.slot, on }), { success: on ? `${x.name} est compté` : `${x.name} n'est plus compté`, refresh: true })} />
      ))}
      {month && readAt ? <SettingsRow label="Payé ce mois-ci"><span className="font-medium text-fg tabular-nums">{month}</span></SettingsRow> : null}
      {readAt ? <SettingsRow label="Dernière lecture">{readAt}</SettingsRow> : null}
      {configured ? <SettingsRow label="Clés">{guide}</SettingsRow> : null}
      <ActionMessage action={a} className="px-4 pb-3 sm:px-5" />
    </SettingsCard>
  );
}
