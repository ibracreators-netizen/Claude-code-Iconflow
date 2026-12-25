"use client";
import * as React from "react";
import { ArrowUpRight } from "lucide-react";
import { Sheet } from "@/app/(finance)/finance/_components/sheet";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { ActionMessage } from "@/app/(finance)/finance/_components/action-form";
import { BTN, BTN_GHOST } from "@/components/marketing/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { saveCockpitPrefs, saveTargets } from "@/lib/actions/cockpit";
import { METRICS } from "@/lib/cockpit/catalogue";
import type { Metric, MetricKey, Targets } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { AppLink, BigValue, ZonePill } from "./bits";
import { Courbe } from "./courbe";
import { NumField } from "./fields";
import { useMorning } from "./morning-link";
import { ago, fieldText, readNumber, tidy, UNIT_SUFFIX, valueText } from "./format";

const Open = React.createContext<(key: MetricKey) => void>(() => {});

/** `off` : les chiffres que tu as choisi de ne pas compter, tels que réglés. Tient la fiche ouverte pour toute la page : un chiffre touché, où qu'il soit, ouvre la même fenêtre. */
export function FicheProvider({ metrics, targets, off, children }: { metrics: Record<MetricKey, Metric>; targets: Targets; off: MetricKey[]; children: React.ReactNode }) {
  const [key, setKey] = React.useState<MetricKey | null>(null), [open, setOpen] = React.useState(false);
  const show = React.useCallback((k: MetricKey) => { setKey(k); setOpen(true); }, []);
  useMorning(() => setOpen(false));
  const m = key ? metrics[key] : null;
  return (
    <Open.Provider value={show}>
      {children}
      {m ? <Sheet open={open} onOpenChange={setOpen} title={m.label}><Fiche key={m.key} m={m} target={targets[m.key] ?? null} off={off} /></Sheet> : null}
    </Open.Provider>
  );
}
/** Zone qui ouvre la fiche d'un chiffre. Son contenu est du texte : il se lit tel quel par un lecteur d'écran. */
export function FicheButton({ id, className, children }: { id: MetricKey; className?: string; children: React.ReactNode }) {
  const show = React.useContext(Open);
  return <button type="button" aria-haspopup="dialog" onClick={() => show(id)} className={className}>{children}</button>;
}

/** À quoi le pourcentage compare la valeur, en clair. */
function basisText(m: Metric): string | null {
  const why = METRICS[m.key].reference?.why;
  if (m.pct === null) return m.value === null ? null : METRICS[m.key].better === null ? "Une information : ce chiffre n'est jamais noté." : "Pas encore de pourcentage.";
  if (m.basis === "objectif") return "Le pourcentage compare à ton objectif.";
  if (m.basis === "repere") return `Le pourcentage compare au repère${why ? ` : ${why}` : ""}.`;
  if (m.basis === "normale") return "Le pourcentage compare à ce que tu fais d'habitude : comme d'habitude, c'est 67 %.";
  return "Ce chiffre est déjà un pourcentage.";
}

function Fiche({ m, target, off }: { m: Metric; target: number | null; off: MetricKey[] }) {
  const def = METRICS[m.key], ref = m.target !== null && m.basis !== "normale" ? { value: m.target, label: m.basis === "repere" ? "Repère" : "Objectif" } : m.usual !== null ? { value: m.usual, label: "D'habitude" } : null;
  const rows = [["Maintenant", m.value], ["Avant", m.before], ["D'habitude", m.usual], [m.basis === "repere" ? "Repère" : "Objectif", m.target]] as const;
  const how = basisText(m);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="flex items-start justify-between gap-3"><BigValue m={m} className="text-[36px] leading-[44px]" /><ZonePill pct={m.pct} zone={m.zone} counted={m.counted} className="mt-2 h-8 text-[15px]" /></div>
        {m.detail ? <p className="text-[14px] text-mk-sub">{tidy(m.detail)}</p> : null}
        <p className="mt-2 text-[16px] leading-relaxed text-mk-strong">{tidy(m.missing?.text ?? m.says)}</p>
        {m.missing ? <AppLink href={m.missing.href} className={cn("mt-3 inline-flex items-center justify-center bg-accent text-accent-fg", BTN)}>{m.missing.label}</AppLink> : null}
      </div>
      {m.value !== null || m.history.some((p) => p.value !== null) ? <Courbe points={m.history} unit={m.unit} label={m.label} line={ref} /> : null}
      <dl className="grid grid-cols-2 gap-x-6 border-y border-mk-line py-1.5 sm:grid-cols-4 sm:gap-x-3">
        {rows.map(([label, v]) => <div key={label} className="flex items-baseline justify-between gap-2 py-1.5 sm:block"><dt className="text-[13px] text-mk-sub">{label}</dt><dd className="whitespace-nowrap text-[15px] font-semibold text-mk-strong tabular-nums">{valueText(v, m.unit)}</dd></div>)}
      </dl>
      <p className="flex items-start gap-2 text-[14px] leading-relaxed text-mk-text"><span className="min-w-0">{how ?? "Comment ce chiffre est calculé"}</span><InfoTip label={m.rule} className="mt-[3px]" /></p>
      {def.target ? <TargetForm m={m} target={target} label={def.target} /> : null}
      {def.better !== null ? <CountSwitch m={m} off={off} /> : null}
      {m.source.label ? (
        <p className="flex flex-wrap items-center justify-between gap-x-4 border-t border-mk-line pt-3 text-[13px] text-mk-sub">
          <span>Source&nbsp;: {m.source.label}{m.source.at ? `, ${ago(m.source.at)}` : ""}</span>
          {m.source.href ? <AppLink href={m.source.href} className="inline-flex min-h-10 items-center gap-1 text-[14px] font-semibold text-accent-2">Voir d&apos;où il vient<ArrowUpRight className="size-4" aria-hidden /></AppLink> : null}
        </p>
      ) : null}
    </div>
  );
}

function TargetForm({ m, target, label }: { m: Metric; target: number | null; label: string }) {
  const a = useFinanceAction(), [text, setText] = React.useState(fieldText(target)), ref = METRICS[m.key].reference;
  const send = (value: string | null) => a.run(() => saveTargets({ targets: { [m.key]: value } }), { success: value === null ? "Objectif retiré" : "Objectif enregistré", refresh: true, onDone: () => { if (value === null) setText(""); } });
  return (
    <form noValidate className="rounded-xl bg-mk-chip p-4" onSubmit={(e) => { e.preventDefault(); if (readNumber(text) === null) a.fail("Écris un nombre, par exemple 7,5 ou 12 000."); else send(text); }}>
      <div className="flex items-end gap-2.5">
        <NumField className="flex-1" label={target === null ? `Fixer un objectif : ${label.charAt(0).toLowerCase()}${label.slice(1)}` : label} value={text} onChange={setText} suffix={UNIT_SUFFIX[m.unit]} placeholder={ref ? fieldText(ref.value) : m.usual !== null ? fieldText(Math.round(m.usual * 10) / 10) : ""} enterKeyHint="done" />
        <Button type="submit" className={cn(BTN, "h-12 lg:h-10")} loading={a.pending} disabled={a.resting || !text.trim() || (target !== null && readNumber(text) === target)}>Enregistrer</Button>
      </div>
      <ActionMessage action={a} className="mt-3" />
      {target !== null ? <Button type="button" variant="ghost" className={cn(BTN_GHOST, "-mb-2 -ml-3 mt-1")} disabled={a.pending} onClick={() => send(null)}>{ref ? "Revenir au repère" : "Retirer mon objectif"}</Button> : null}
    </form>
  );
}
/** Déjà contenu dans un autre chiffre du même pilier : il s'affiche, sans peser deux fois. */
const TWICE: Partial<Record<MetricKey, string>> = {
  vfc: "Ta récupération en tient déjà compte : ce chiffre s'affiche sans peser deux fois.", fc_repos: "Ta récupération en tient déjà compte : ce chiffre s'affiche sans peser deux fois.",
  pas: "Ton activité compte déjà dans ton score : tes pas s'affichent sans peser deux fois.", activite: "Tes pas comptent déjà dans ton score, en attendant des minutes d'activité.",
};
function CountSwitch({ m, off }: { m: Metric; off: MetricKey[] }) {
  const a = useFinanceAction(), mine = !off.includes(m.key);
  if (mine && !m.counted && TWICE[m.key]) return <p className="text-[14px] leading-relaxed text-mk-sub">{TWICE[m.key]}</p>;
  return (
    <div>
      <label className="flex min-h-11 items-center justify-between gap-4"><span className="text-[15px] font-medium text-mk-text">Compte dans mon score</span>
        <Switch checked={mine} disabled={a.pending} onCheckedChange={(on) => a.run(() => saveCockpitPrefs({ off: on ? off.filter((k) => k !== m.key) : [...off, m.key] }), { success: on ? "Ce chiffre compte dans ton score" : "Ce chiffre ne compte plus", refresh: true })} />
      </label>
      <ActionMessage action={a} className="mt-1" />
    </div>
  );
}
