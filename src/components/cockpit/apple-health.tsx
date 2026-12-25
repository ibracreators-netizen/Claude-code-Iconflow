"use client";
import * as React from "react";
import { ChevronDown, KeyRound, Lock } from "lucide-react";
import { ActionMessage } from "@/app/(finance)/finance/_components/action-form";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { BTN, BTN_GHOST, BTN_LIGHT } from "@/components/marketing/kit";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { createHealthKey, cutConnection } from "@/lib/actions/cockpit";
import { MORNING_HREF } from "@/lib/cockpit/missing";
import { cn } from "@/lib/utils";
import { CopyBox } from "./connect";

const B = ({ children }: { children: React.ReactNode }) => <b className="font-semibold text-mk-strong">{children}</b>;
/** Étapes numérotées, courtes : une action par ligne, comme on les suit téléphone en main. */
function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="space-y-3.5">{React.Children.toArray(children).map((step, i) => <li key={i} className="flex gap-3"><span aria-hidden className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold tabular-nums text-accent-2">{i + 1}</span><div className="min-w-0 flex-1 space-y-2">{step}</div></li>)}</ol>;
}
/** Une façon de faire, repliée : on n'en suit qu'une. */
function Way({ title, note, open, children }: { title: string; note: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group border-t border-mk-line">
      <summary className="flex min-h-[60px] cursor-pointer list-none items-center gap-3 py-2.5 [&::-webkit-details-marker]:hidden"><span className="min-w-0 flex-1"><span className="block text-[15.5px] font-semibold text-mk-strong">{title}</span><span className="block text-[14px] leading-snug text-mk-sub">{note}</span></span><ChevronDown className="size-5 shrink-0 text-mk-icon transition-transform group-open:rotate-180" aria-hidden /></summary>
      <div className="pb-4 pt-1.5 text-[15px] leading-relaxed text-mk-text">{children}</div>
    </details>
  );
}
const Line = ({ children, className }: { children: React.ReactNode; className?: string }) => <p className={cn("rounded-lg bg-mk-chip px-3 py-2 font-medium text-mk-strong", className)}>{children}</p>;
const FIELDS = [["sommeil", "Sommeil"], ["vfc", "Variabilité de la fréquence cardiaque"], ["fc_repos", "Fréquence cardiaque au repos"], ["activite", "Minutes d'exercice"]] as const;

/**
 * Apple Santé : la clé personnelle, puis le Raccourci qui envoie les pas (c'est tout ce qu'un iPhone seul mesure). Ce que donne une
 * montre est rangé dessous, replié. La clé ne se montre qu'une fois (seule son empreinte est gardée) ;
 * en faire une nouvelle coupe l'ancienne. `url` : l'adresse où l'iPhone envoie.
 */
export function AppleHealth({ linked, mine, url: address }: { linked: boolean; /** Ce cockpit est le mien : la clé ne se crée que chez son propriétaire. */ mine: boolean; url: string }) {
  const a = useFinanceAction(), [made, setMade] = React.useState<{ key: string; url: string } | null>(null), [ask, setAsk] = React.useState<"new" | "cut" | null>(null);
  const create = () => a.run(() => createHealthKey(), { onDone: (d) => setMade(d) }), url = made?.url ?? address, value = made ? `Bearer ${made.key}` : null;
  const head = value ? <CopyBox label="la clé" text={value} /> : <p className="text-[14px] text-mk-sub">Ta clé commence par « Bearer ifs_ ». {linked ? "Elle n'est plus affichée : si tu l'as perdue, refais-en une." : "Crée-la avec le bouton ci-dessus."}</p>;
  return (
    <div>
      {made ? (
        <div className="space-y-2 rounded-xl bg-accent-soft p-4">
          <p className="text-[15px] leading-relaxed text-mk-strong"><B>Ta clé est prête.</B> Copie-la maintenant : elle ne sera plus jamais affichée.</p>
          <CopyBox label="la clé" text={value!} />
          <CopyBox label="l'adresse" text={url} />
          <Button type="button" variant="outline" className={BTN_LIGHT} onClick={() => setMade(null)}>J&apos;ai gardé ma clé</Button>
        </div>
      ) : !mine ? <p className="rounded-xl bg-mk-chip px-4 py-3 text-[14.5px] leading-relaxed text-mk-text">Ce cockpit est celui d&apos;un autre compte : la clé se crée depuis lui.</p> : (
        <div className="flex flex-wrap gap-2.5">
          {linked ? <><Button type="button" variant="outline" className={BTN_LIGHT} disabled={a.pending} onClick={() => setAsk("new")}><KeyRound />Refaire une clé</Button><Button type="button" variant="ghost" className={cn(BTN_GHOST, "text-mk-logout hover:text-mk-logout")} disabled={a.pending} onClick={() => setAsk("cut")}>Couper le lien</Button></>
            : <Button type="button" className={cn(BTN, "h-11 max-sm:w-full")} loading={a.pending} onClick={create}><KeyRound />Créer ma clé</Button>}
        </div>
      )}
      <ActionMessage action={a} className="mt-3" />

      <div className="mt-4 flex gap-3 rounded-xl bg-mk-chip px-4 py-3 text-[14.5px] leading-relaxed text-mk-text">
        <Lock className="mt-1 size-4 shrink-0 text-mk-strong" strokeWidth={2.2} aria-hidden />
        <p><B>iPhone verrouillé, Santé fermée.</B> Un envoi réglé « à 7 h » échoue si ton écran est éteint. Fais-le partir quand tu ouvres une app, chaque matin.</p>
      </div>

      <div className="mt-4">
        <Way title="Tes pas, avec un Raccourci" note="Gratuit, environ 5 minutes" open={!!made || !linked || undefined}>
          <Steps>
            <p>Ouvre l&apos;app <B>Raccourcis</B>, touche <B>+</B> et appelle-le « Cockpit ».</p>
            <p>Ajoute <B>Rechercher des échantillons de santé</B>. Type : <B>Pas</B>. Filtre : la date de début est dans les <B>2 derniers jours</B>. Puis <B>Regrouper par : jour</B>.</p>
            <>
              <p>Ajoute <B>Répéter avec chaque élément</B>. Dedans, mets une action <B>Texte</B> avec la date de début et la valeur, séparées par une barre :</p>
              <Line>Date de début | Valeur</Line>
              <p>Touche la date, choisis le format <B>ISO 8601</B> et allume <B>Inclure l&apos;heure</B>.</p>
            </>
            <p>Sous la répétition, ajoute <B>Combiner le texte</B>, avec <B>Nouvelles lignes</B>.</p>
            <>
              <p>Ajoute <B>Obtenir le contenu de l&apos;URL</B> avec cette adresse, et la méthode <B>POST</B> :</p>
              <CopyBox label="l'adresse" text={url} />
              <p>Ajoute un en-tête <B>Authorization</B>, avec ta clé :</p>
              {head}
            </>
            <p>Corps de la requête : <B>JSON</B>. Un seul champ <B>Texte</B>, nommé <B>pas</B>, rempli avec le texte combiné.</p>
            <p>Lance-le une fois à la main et <B>autorise l&apos;accès à Santé</B>. Recharge cette page : tu verras tes pas arriver.</p>
            <p>Pour que ça parte tout seul : <B>Automatisation › App</B>, choisis une app que tu ouvres chaque matin, <B>Est ouverte</B>, <B>Exécuter immédiatement</B>, puis ton raccourci « Cockpit ».</p>
          </Steps>
        </Way>
        <div className="space-y-2 border-t border-mk-line py-3.5 text-[14.5px] leading-relaxed text-mk-text">
          <p><B>Et ton sommeil ?</B> Un iPhone seul ne le mesure pas : tu le notes en dix secondes dans « Mon point du matin ». Pour qu&apos;il s&apos;ouvre au réveil : <B>Automatisation › Alarme › Est arrêtée</B>, puis <B>Ouvrir des URL</B> avec cette adresse.</p>
          <CopyBox label="l'adresse du point du matin" text={url.replace(/\/api\/cockpit\/sante$/, MORNING_HREF)} />
        </div>
        <Way title="Si tu portes une montre un jour" note="Nuits, cœur et activité, en plus des pas">
          <p>Dans le même Raccourci, refais les étapes 2 à 4 pour chaque mesure, et ajoute un champ <B>Texte</B> par mesure dans le corps de la requête :</p>
          <dl className="mt-2.5 overflow-hidden rounded-lg bg-mk-chip px-3 py-1 text-[14.5px]">{FIELDS.map(([key, name]) => <div key={key} className="flex items-baseline justify-between gap-3 border-b border-mk-line py-1.5 last:border-0"><dt className="shrink-0 select-all font-semibold text-mk-strong">{key}</dt><dd className="text-right text-mk-text">{name}</dd></div>)}</dl>
          <p className="mt-2.5">Le sommeil a aussi besoin de la date de fin, et ne se regroupe pas par jour :</p>
          <Line className="mt-2">Date de début | Date de fin | Valeur</Line>
          <p className="mb-3 mt-2.5">Pour les <B>minutes d&apos;exercice</B>, regroupe par jour comme les pas : sinon l&apos;iPhone et la montre comptent deux fois.</p>
          <Way title="Avec l'app Health Auto Export" note="3 minutes, mais l'envoi automatique est payant">
            <Steps>
              <p>Dans l&apos;app, ouvre <B>Export › Automated</B>, touche <B>New Automation</B> et choisis <B>REST API</B>, au format <B>JSON</B>.</p>
              <><p>Colle cette adresse dans <B>URL</B> :</p><CopyBox label="l'adresse" text={url} /></>
              <><p>Dans <B>HTTP Headers</B>, ajoute <B>Authorization</B>, avec ta clé comme valeur :</p>{head}</>
              <p>Dans <B>Data Type</B>, prends <B>Health Metrics</B>, puis coche Sleep Analysis, Heart Rate Variability, Resting Heart Rate, Apple Exercise Time et Step Count.</p>
              <p>Allume <B>Summarize Data</B>, groupe par jour, et prends <B>Previous 7 Days</B> comme période.</p>
              <p>Touche <B>Run Now</B> pour essayer, puis recharge cette page.</p>
            </Steps>
          </Way>
        </Way>
        <p className="border-t border-mk-line pt-3 text-[14px] leading-relaxed text-mk-sub">Les noms changent un peu selon ta version d&apos;iOS.</p>
      </div>
      <ConfirmDialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }} title={ask === "cut" ? "Couper Apple Santé ?" : "Refaire une clé ?"} description={ask === "cut" ? "Tes nuits et tes pas n'arriveront plus tout seuls. Les mesures déjà reçues restent." : "L'ancienne clé cesse de marcher tout de suite : il faudra coller la nouvelle dans ton iPhone."} confirmLabel={ask === "cut" ? "Couper" : "Refaire une clé"} danger={ask === "cut"}
        onConfirm={() => { const cut = ask === "cut"; setAsk(null); if (cut) a.run(() => cutConnection({ provider: "sante" }), { success: "Lien coupé", refresh: true, onDone: () => setMade(null) }); else create(); }} />
    </div>
  );
}
