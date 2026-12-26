"use client";
import * as React from "react";
import { ChevronDown, Lock } from "lucide-react";
import { ActionMessage } from "@/app/(finance)/finance/_components/action-form";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { Pill } from "@/components/marketing/kit";
import { SETTINGS_BUTTON, SettingsCard, SettingsRow } from "@/components/settings/kit";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { createHealthKey, cutConnection } from "@/lib/actions/cockpit";
import { MORNING_HREF } from "@/lib/cockpit/missing";
import { cn } from "@/lib/utils";
import { CopyBox } from "./connect";

const B = ({ children }: { children: React.ReactNode }) => <b className="font-semibold text-mk-strong">{children}</b>;
/** Étapes numérotées, courtes : une action par ligne, comme on les suit téléphone en main. */
function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="space-y-3.5">{React.Children.toArray(children).map((step, i) => <li key={i} className="flex gap-3"><span aria-hidden className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[13px] font-semibold tabular-nums text-accent-2">{i + 1}</span><div className="min-w-0 flex-1 space-y-2">{step}</div></li>)}</ol>;
}
/** Une autre façon de faire, repliée : on n'en suit qu'une. */
function Way({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group border-t border-mk-line">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-2.5 [&::-webkit-details-marker]:hidden"><span className="min-w-0 flex-1 text-[15px] font-semibold text-mk-strong">{title}</span><ChevronDown className="size-5 shrink-0 text-mk-icon transition-transform group-open:rotate-180" aria-hidden /></summary>
      <div className="pb-4 pt-1.5">{children}</div>
    </details>
  );
}
const Line = ({ children, className }: { children: React.ReactNode; className?: string }) => <p className={cn("rounded-lg bg-mk-chip px-3 py-2 font-medium text-mk-strong", className)}>{children}</p>;
const FIELDS = [["sommeil", "Sommeil"], ["vfc", "Variabilité de la fréquence cardiaque"], ["fc_repos", "Fréquence cardiaque au repos"], ["activite", "Minutes d'exercice"]] as const;

/**
 * Apple Santé : la clé personnelle, puis le Raccourci qui envoie les pas (c'est tout ce qu'un iPhone seul mesure). La marche à suivre est dans
 * une fenêtre. La clé ne se montre qu'une fois (seule son empreinte est gardée) ; en faire une nouvelle coupe l'ancienne. `url` : l'adresse où
 * l'iPhone envoie. `received`, `refused` : le dernier envoi reçu, et ce qui a été refusé depuis.
 */
export function AppleHealth({ linked, mine, url: address, received, refused }: { linked: boolean; /** Ce cockpit est le mien : la clé ne se crée que chez son propriétaire. */ mine: boolean; url: string; received: string | null; refused: string | null }) {
  const a = useFinanceAction(), [made, setMade] = React.useState<{ key: string; url: string } | null>(null), [ask, setAsk] = React.useState<"new" | "cut" | null>(null), [guide, setGuide] = React.useState(false);
  const create = () => a.run(() => createHealthKey(), { onDone: (d) => { setMade(d); setGuide(true); } }), url = made?.url ?? address, value = made ? `Bearer ${made.key}` : null;
  const status = !linked && !made ? <Pill>À relier</Pill> : refused ? <Pill tone="warn">À corriger</Pill> : received ? <Pill tone="success">Relié</Pill> : <Pill>En attente</Pill>;
  const head = value ? <CopyBox label="la clé" text={value} /> : <Line>Bearer ifs_…</Line>;
  return (
    <SettingsCard id="sante" title="Apple Santé" status={status} action={!linked && !made && mine ? <Button type="button" className={SETTINGS_BUTTON} loading={a.pending} onClick={create}>Relier</Button> : undefined}>
      {linked || made ? <SettingsRow label="Dernier envoi">{received ?? "Rien reçu"}</SettingsRow> : null}
      {refused ? <SettingsRow label="Envoi refusé"><span className="text-warning">{refused}</span></SettingsRow> : null}
      {!mine ? <SettingsRow label="Clé">Se crée depuis le compte à qui est ce cockpit</SettingsRow> : linked || made ? (
        <SettingsRow label="Clé">
          <Button type="button" variant="ghost" className={cn(SETTINGS_BUTTON, "text-danger hover:text-danger")} disabled={a.pending} onClick={() => setAsk("cut")}>Couper</Button>
          <Button type="button" variant="outline" className={SETTINGS_BUTTON} disabled={a.pending} onClick={() => setAsk("new")}>Refaire</Button>
        </SettingsRow>
      ) : null}
      <SettingsRow label="Installation sur l'iPhone"><Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => setGuide(true)}>Voir les étapes</Button></SettingsRow>
      <ActionMessage action={a} className="px-4 pb-3 sm:px-5" />

      <Dialog open={guide} onOpenChange={setGuide}>
        <DialogContent title="Relier Apple Santé">
          <div className="space-y-5 pt-1 text-[15px] leading-relaxed text-mk-text">
            {value ? <div className="space-y-2 rounded-xl bg-accent-soft p-4"><p className="font-semibold text-mk-strong">Copie ta clé maintenant : elle ne sera plus affichée.</p><CopyBox label="la clé" text={value} /></div> : null}
            <Steps>
              <p>Ouvre l&apos;app <B>Raccourcis</B>, touche <B>+</B> et appelle-le « Cockpit ».</p>
              <p>Ajoute <B>Rechercher des échantillons de santé</B>. Type : <B>Pas</B>. Filtre : la date de début est dans les <B>2 derniers jours</B>. Puis <B>Regrouper par : jour</B>.</p>
              <>
                <p>Ajoute <B>Répéter avec chaque élément</B>. Dedans, mets une action <B>Texte</B> :</p>
                <Line>Date de début | Valeur</Line>
                <p>Touche la date : format <B>ISO 8601</B>, et <B>Inclure l&apos;heure</B>.</p>
              </>
              <p>Sous la répétition, ajoute <B>Combiner le texte</B>, avec <B>Nouvelles lignes</B>.</p>
              <>
                <p>Ajoute <B>Obtenir le contenu de l&apos;URL</B>, méthode <B>POST</B> :</p>
                <CopyBox label="l'adresse" text={url} />
                <p>Ajoute un en-tête <B>Authorization</B>, avec ta clé :</p>
                {head}
              </>
              <p>Corps de la requête : <B>JSON</B>. Un seul champ <B>Texte</B>, nommé <B>pas</B>, rempli avec le texte combiné.</p>
              <p>Lance-le une fois et <B>autorise l&apos;accès à Santé</B>.</p>
              <p><B>Automatisation › App</B> : choisis une app que tu ouvres chaque matin, <B>Est ouverte</B>, <B>Exécuter immédiatement</B>, puis « Cockpit ».</p>
            </Steps>
            <p className="flex gap-3 rounded-xl bg-mk-chip px-4 py-3 text-[14px]"><Lock className="mt-1 size-4 shrink-0 text-mk-strong" strokeWidth={2.2} aria-hidden /><span>iPhone verrouillé, l&apos;envoi échoue : c&apos;est pour ça qu&apos;il part à l&apos;ouverture d&apos;une app, pas à une heure fixe.</span></p>
            <div>
              <Way title="Noter ton sommeil au réveil">
                <div className="space-y-2.5"><p><B>Automatisation › Alarme › Est arrêtée</B>, puis <B>Ouvrir des URL</B> :</p><CopyBox label="l'adresse du point du matin" text={url.replace(/\/api\/cockpit\/sante$/, MORNING_HREF)} /></div>
              </Way>
              <Way title="Avec une montre">
                <p>Refais les étapes 2 à 4 pour chaque mesure, avec un champ <B>Texte</B> chacune :</p>
                <dl className="mt-2.5 overflow-hidden rounded-lg bg-mk-chip px-3 py-1 text-[14.5px]">{FIELDS.map(([key, name]) => <div key={key} className="flex items-baseline justify-between gap-3 border-b border-mk-line py-1.5 last:border-0"><dt className="shrink-0 select-all font-semibold text-mk-strong">{key}</dt><dd className="text-right text-mk-text">{name}</dd></div>)}</dl>
                <p className="mt-2.5">Le sommeil a aussi la date de fin, et ne se regroupe pas par jour :</p>
                <Line className="mt-2">Date de début | Date de fin | Valeur</Line>
                <p className="mt-2.5"><B>Minutes d&apos;exercice</B> : regroupe par jour, sinon elles comptent deux fois.</p>
              </Way>
              <Way title="Avec l'app Health Auto Export (payante)">
                <Steps>
                  <p><B>Export › Automated</B>, puis <B>New Automation</B>, <B>REST API</B>, format <B>JSON</B>.</p>
                  <><p>Dans <B>URL</B> :</p><CopyBox label="l'adresse" text={url} /></>
                  <><p>Dans <B>HTTP Headers</B>, ajoute <B>Authorization</B>, avec ta clé :</p>{head}</>
                  <p>Dans <B>Data Type</B>, prends <B>Health Metrics</B>, puis coche Sleep Analysis, Heart Rate Variability, Resting Heart Rate, Apple Exercise Time et Step Count.</p>
                  <p>Allume <B>Summarize Data</B>, groupe par jour, sur <B>Previous 7 Days</B>.</p>
                  <p>Touche <B>Run Now</B>.</p>
                </Steps>
              </Way>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }} title={ask === "cut" ? "Couper Apple Santé ?" : "Refaire la clé ?"} description={ask === "cut" ? "Tes pas n'arriveront plus tout seuls. Les mesures déjà reçues restent." : "L'ancienne cesse de marcher tout de suite : il faudra coller la nouvelle dans ton iPhone."} confirmLabel={ask === "cut" ? "Couper" : "Refaire la clé"} danger={ask === "cut"}
        onConfirm={() => { const cut = ask === "cut"; setAsk(null); if (cut) a.run(() => cutConnection({ provider: "sante" }), { success: "Lien coupé", refresh: true, onDone: () => setMade(null) }); else create(); }} />
    </SettingsCard>
  );
}
