import * as React from "react";
import { ExternalLink, Lock, TriangleAlert } from "lucide-react";
import { Notice, Panel, Pill } from "@/components/marketing/kit";
import type { BankGap } from "@/lib/finance/bank-server";
import { BANK_MIGRATION } from "@/lib/finance/bank-types";
import { dateFr, euros } from "../../_lib/format";
import type { BankView } from "../../_lib/load";
import type { Part } from "../../_lib/part";
import { money, readMoment } from "../../_lib/transfers";
import { ReadError } from "../../_components/read-error";
import { RefreshBankButton } from "../../encaissements/_components/transfer-actions";
import { ButtonLink } from "../../factures/_components/button-link";
import { CheckButton, CopyName, Fold } from "./bank-client";

const B = ({ children }: { children: React.ReactNode }) => <b className="font-semibold text-mk-strong">{children}</b>;
const Path = ({ steps }: { steps: string[] }) => <span translate="no"><B>{steps.join(" › ")}</B></span>;

/** Réglages › Banque : où en est la liaison avec Airwallex, ou comment la faire. Pour l'administrateur seulement (la page le vérifie). */
export function BankSection({ part, gap }: { part: Part<BankView>; /** Ce qui manque au serveur pour se servir des clés. */ gap: BankGap | null }) {
  const view = part.ok ? part.data : null, on = !!view?.configured, state = view?.bank?.state ?? null, error = view?.summary?.error ?? state?.last_error ?? null, ready = on && !!view?.bank && !gap, read = view?.bank ? state?.last_sync_at ?? null : null;
  const pill = !view ? null : !on ? <Pill>{view.shown ? "Coupé" : "À relier"}</Pill> : !ready || error ? <Pill tone="warn" className="text-mk-warn-strong">À corriger</Pill> : read ? <Pill tone="success" className="text-accent-2">Relié</Pill> : <Pill>Premier relevé à venir</Pill>;
  return (
    <div id="banque" className="scroll-mt-20">
      <Panel flush title={<>Banque{pill}</>} description={on ? "Tes virements reçus sur Airwallex arrivent tout seuls dans Encaissements." : "Relie Airwallex : tes virements reçus arrivent tout seuls, et tes factures passent à « Payée »."} action={ready ? <RefreshBankButton>{read ? "Actualiser" : "Lire maintenant"}</RefreshBankButton> : undefined}>
        {!part.ok ? <div className="p-4 sm:p-5"><ReadError message={part.message} /></div> : null}
        {on && !ready && part.ok ? <div className="p-4 sm:p-5"><Notice tone="warn" icon={TriangleAlert} title="Tes clés sont en place" className="text-mk-warn-strong">{gap === "service" ? <>Il manque la clé service du site : ajoute <span className="font-semibold [overflow-wrap:anywhere]">SUPABASE_SERVICE_ROLE_KEY</span> chez ton hébergeur, puis redéploie. Sans elle, rien ne peut être lu.</> : <>Il manque une mise à jour de la base : <span className="font-semibold [overflow-wrap:anywhere]">{BANK_MIGRATION}</span>.</>}</Notice></div> : null}
        {ready && error ? <div className="px-4 pt-4 sm:px-5 sm:pt-5"><Notice tone="warn" icon={TriangleAlert} title="Le dernier relevé n'est pas passé" className="text-mk-warn-strong">{error}</Notice></div> : null}
        {view?.bank && (read || !ready) && view.shown ? <Facts view={view} /> : null}
        {ready && !read && !error ? <p className="px-4 py-4 text-[15px] leading-relaxed text-mk-text sm:px-5">Tes clés sont en place. Le premier relevé arrive d&apos;ici quelques minutes.</p> : null}
        {part.ok ? on ? <Fold title={error || !ready ? "Revoir les étapes" : "Changer de clé"} note="Le guide, étape par étape"><Guide /></Fold> : <Fold title="Relier Airwallex" note="Environ 5 minutes, une seule fois" hash="banque"><Guide /></Fold> : null}
        {on ? <Fold title="Couper la liaison"><Cut /></Fold> : null}
      </Panel>
    </div>
  );
}

function Facts({ view: { summary: s, bank } }: { view: BankView }) {
  const at = s?.readAt ?? bank?.state?.last_sync_at, from = bank?.state?.read_from, n = bank?.movements.length ?? 0;
  const rows: [string, React.ReactNode][] = [["Solde", <>{euros(s?.balance?.amount)}{s?.others.map((o) => ` + ${money(o.amount, o.currency)}`).join("")}</>], ["Dernier relevé", at ? readMoment(at) : "aucun"], ["Virements lus", `${n || "aucun"}${from ? ` depuis le ${dateFr(from)}` : ""}`]];
  return <dl className="space-y-2 px-4 py-4 text-[15px] sm:px-5 lg:text-[14px]">{rows.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-4"><dt className="shrink-0 text-mk-sub">{k}</dt><dd className="text-right font-medium text-mk-strong tabular-nums">{v}</dd></div>)}</dl>;
}

/** Étapes numérotées, une action par ligne : elles se suivent téléphone en main, sur deux listes qui s'enchaînent. */
function Steps({ title, from, children }: { title: string; from: number; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-3.5 text-[15px] font-semibold text-mk-strong">{title}</h3>
      <ol start={from} className="space-y-4">{React.Children.toArray(children).map((step, i) => <li key={i} className="flex gap-3"><span aria-hidden className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold tabular-nums text-accent-2">{from + i}</span><div className="min-w-0 flex-1 space-y-2">{step}</div></li>)}</ol>
    </section>
  );
}

function Guide() {
  return (
    <>
      <div className="flex gap-3 rounded-[10px] bg-accent-soft px-4 py-3">
        <Lock className="mt-1 size-4 shrink-0 text-accent-2" strokeWidth={2.2} aria-hidden />
        <p className="text-mk-strong"><B>Cette clé peut lire, jamais envoyer d&apos;argent.</B> Elle reste chez ton hébergeur : ne la colle ni ici, ni dans un message.</p>
      </div>
      <Steps title="Dans Airwallex" from={1}>
        <><p>Ouvre Airwallex, puis <Path steps={["Settings", "Developer", "API keys"]} />.</p><ButtonLink external href="https://www.airwallex.com/app/" target="_blank" rel="noreferrer">Ouvrir Airwallex<ExternalLink aria-hidden /></ButtonLink></>
        <><p>Touche <Path steps={["New scoped API key"]} />, et donne-lui ce nom :</p><CopyName text="IconFlow Finance" /></>
        <p>Dans <Path steps={["Account-level permissions"]} />, choisis ton compte. Un seul.</p>
        <>
          <p>Dans <Path steps={["Resources"]} />, coche ces deux lignes, et rien d&apos;autre :</p>
          <ul translate="no" className="overflow-hidden rounded-[10px] bg-mk-chip px-3.5">{["Balances", "Deposits"].map((r) => <li key={r} className="flex items-center justify-between gap-3 border-b border-mk-line py-2.5 last:border-0"><B>{r}</B><Pill tone="success" className="text-accent-2">Read</Pill></li>)}</ul>
        </>
        <p>Touche <Path steps={["Create"]} />. <B>Garde cette page ouverte</B> : la clé ne s&apos;affiche qu&apos;une fois.</p>
      </Steps>
      <Steps title="Chez ton hébergeur" from={6}>
        <p>Dans un autre onglet, ouvre les <B>variables d&apos;environnement</B> du site.</p>
        <><p>Ajoute celle-ci, et colle le <span translate="no"><B>Client ID</B></span> d&apos;Airwallex comme valeur :</p><CopyName text="AIRWALLEX_CLIENT_ID" /></>
        <><p>Ajoute celle-ci, et colle la <B>clé</B> (<span translate="no">API key</span>) comme valeur :</p><CopyName text="AIRWALLEX_API_KEY" /></>
        <p>Enregistre, puis <B>redéploie</B> le site.</p>
        <><p>Attends la fin du déploiement, puis touche ce bouton :</p><CheckButton /></>
      </Steps>
      <div className="mt-6 space-y-2 border-t border-mk-line pt-4 text-[14px]">
        <p><B>Pas de bouton pour créer la clé ?</B> Il faut être <span translate="no">Owner, Admin ou Developer</span> dans Airwallex.</p>
        <p><B>Ta clé couvre plusieurs comptes ?</B> Ajoute aussi l&apos;identifiant du bon compte, écrit dans <Path steps={["Settings", "Account details"]} /> :</p>
        <CopyName text="AIRWALLEX_ACCOUNT_ID" />
      </div>
    </>
  );
}

function Cut() {
  return (
    <>
      <ol className="list-decimal space-y-2 pl-5 marker:font-semibold marker:text-mk-sub">
        <li>Chez ton hébergeur, retire <B>AIRWALLEX_CLIENT_ID</B> et <B>AIRWALLEX_API_KEY</B>, puis redéploie.</li>
        <li>Dans Airwallex, supprime la clé : <Path steps={["Settings", "Developer", "API keys"]} />.</li>
      </ol>
      <p className="mt-3">Les virements déjà lus et leurs factures restent ici.</p>
    </>
  );
}
