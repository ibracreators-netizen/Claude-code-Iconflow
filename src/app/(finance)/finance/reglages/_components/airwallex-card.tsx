import { ExternalLink, TriangleAlert } from "lucide-react";
import { Notice, Pill } from "@/components/marketing/kit";
import { ConnectButton, CopyCommand } from "@/components/settings/connect";
import { SettingsCard, SettingsRow } from "@/components/settings/kit";
import type { BankGap } from "@/lib/finance/bank-server";
import { BANK_MIGRATION } from "@/lib/finance/bank-types";
import { dateFr, euros } from "../../_lib/format";
import type { BankView } from "../../_lib/load";
import type { Part } from "../../_lib/part";
import { money, readMoment } from "../../_lib/transfers";
import { ReadError } from "../../_components/read-error";
import { RefreshBankButton } from "../../encaissements/_components/transfer-actions";
import { terminal } from "./terminal";

const B = ({ children }: { children: React.ReactNode }) => <b translate="no" className="font-semibold text-fg">{children}</b>;

/** Airwallex : relié ou non, et ce qui en vient. Lecture seule : la clé ne peut pas envoyer d'argent. */
export function AirwallexCard({ part, gap }: { part: Part<BankView>; /** Ce qui manque au serveur pour se servir des clés. */ gap: BankGap | null }) {
  const view = part.ok ? part.data : null, on = !!view?.configured, state = view?.bank?.state ?? null, error = view?.summary?.error ?? state?.last_error ?? null, ready = on && !!view?.bank && !gap, read = view?.bank ? state?.last_sync_at ?? null : null;
  const status = !view ? null : !on ? <Pill>{view.shown ? "Coupé" : "À relier"}</Pill> : !ready || error ? <Pill tone="warn">À corriger</Pill> : read ? <Pill tone="success">Relié</Pill> : <Pill>Premier relevé en cours</Pill>;
  const s = view?.summary, n = view?.bank?.movements.length ?? 0, from = state?.read_from, at = s?.readAt ?? read;
  const guide = (
    <ConnectButton label={on ? "Changer la clé" : "Relier"} title="Relier Airwallex" primary={!on} note="Pour couper la liaison, supprime cette clé dans Airwallex.">
      <div className="space-y-2.5"><p>Dans Airwallex, ouvre <B>Settings › Developer › API keys</B>, puis <B>New scoped API key</B>.</p><a href="https://www.airwallex.com/app/" target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 font-medium text-accent-2 underline-offset-4 hover:underline lg:min-h-0">Ouvrir Airwallex<ExternalLink className="size-4" aria-hidden /></a></div>
      <p>Coche <B>Balances : Read</B> et <B>Deposits : Read</B>, rien d&apos;autre, puis <B>Create</B>.</p>
      <div className="space-y-2.5"><p>Dans <B>Hostinger › VPS › Terminal</B>, colle :</p><CopyCommand text={terminal("airwallex")} /></div>
      <p>Colle le <B>Client ID</B>, puis la <B>clé</B>, quand il les demande.</p>
    </ConnectButton>
  );
  return (
    <SettingsCard id="banque" title="Airwallex" status={status} action={ready ? <RefreshBankButton>{read ? "Actualiser" : "Lire maintenant"}</RefreshBankButton> : on ? undefined : guide}>
      {!part.ok ? <div className="p-4 sm:p-5"><ReadError message={part.message} /></div> : null}
      {on && !ready && part.ok ? <div className="p-4 sm:p-5"><Notice tone="warn" icon={TriangleAlert} title="Il manque une étape">{gap === "service" ? <>Ajoute <B>SUPABASE_SERVICE_ROLE_KEY</B> chez ton hébergeur, puis redéploie.</> : <>La base attend une mise à jour : <B>{BANK_MIGRATION}</B>.</>}</Notice></div> : null}
      {ready && error ? <div className="p-4 sm:p-5"><Notice tone="warn" icon={TriangleAlert} title="Le dernier relevé n'est pas passé">{error}</Notice></div> : null}
      {view?.bank && (read || !ready) && view.shown ? (
        <>
          <SettingsRow label="Solde"><span className="font-medium text-fg tabular-nums">{euros(s?.balance?.amount)}{s?.others.map((o) => ` + ${money(o.amount, o.currency)}`).join("")}</span></SettingsRow>
          <SettingsRow label="Dernier relevé">{at ? readMoment(at) : "Aucun"}</SettingsRow>
          <SettingsRow label="Virements lus">{n || "Aucun"}{from ? ` depuis le ${dateFr(from)}` : ""}</SettingsRow>
        </>
      ) : null}
      {on ? <SettingsRow label="Clé">{guide}</SettingsRow> : null}
    </SettingsCard>
  );
}
