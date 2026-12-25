"use client";
import * as React from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { ActionMessage, ActionForm } from "@/app/(finance)/finance/_components/action-form";
import { AmountField, DateField, SegmentField, TextField } from "@/app/(finance)/finance/_components/fields";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { BTN, BTN_GHOST, BTN_LIGHT } from "@/components/marketing/kit";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { acceptCockpit, createHealthKey, cutCockpitLink, cutConnection, openCockpitTo, saveCockpitPrefs, saveMeasure } from "@/lib/actions/cockpit";
import type { MeasureKey } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { NumField } from "./fields";

/** Texte à copier d'un appui (clé, adresse, phrase pour Claude). Sans presse-papiers, le texte se sélectionne à la main. */
export function CopyBox({ text, label }: { text: string; label: string }) {
  const [done, setDone] = React.useState(false);
  React.useEffect(() => { if (!done) return; const t = window.setTimeout(() => setDone(false), 1800); return () => window.clearTimeout(t); }, [done]);
  return (
    <div className="flex items-center gap-2 rounded-xl bg-mk-chip py-1.5 pl-3.5 pr-1.5">
      <span className="min-w-0 flex-1 select-all py-1 text-[14.5px] leading-snug text-mk-strong [overflow-wrap:anywhere]">{text}</span>
      <Button type="button" variant="ghost" aria-label={`Copier ${label}`} className={cn(BTN_GHOST, "shrink-0 bg-surface")} onClick={() => navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}>{done ? <Check /> : <Copy />}<span aria-live="polite">{done ? "Copié" : "Copier"}</span></Button>
    </div>
  );
}

/** Claude lit-il aussi la santé et l'argent ? Non par défaut. */
export function ClaudePrivate({ value }: { value: boolean }) {
  const a = useFinanceAction();
  return (
    <div>
      <label className="flex min-h-12 items-center justify-between gap-4"><span className="min-w-0"><span className="block text-[15px] font-medium text-mk-strong">Claude peut lire ma santé et mon argent perso</span><span className="mt-0.5 block text-[14px] leading-snug text-mk-sub">{value ? "Il lit tout, et peut relier les deux dans sa lecture du jour." : "Il lit seulement les chiffres de l'agence."}</span></span>
        <Switch checked={value} disabled={a.pending} onCheckedChange={(on) => a.run(() => saveCockpitPrefs({ claude_private: on }), { success: on ? "Claude peut tout lire" : "Claude ne lit plus que l'agence", refresh: true })} />
      </label>
      <ActionMessage action={a} className="mt-1" />
    </div>
  );
}

/** Lien santé : la clé personnelle ne se montre qu'une fois ; en faire une nouvelle coupe l'ancienne. */
export function HealthLink({ linked }: { linked: boolean }) {
  const a = useFinanceAction(), [made, setMade] = React.useState<{ key: string; url: string } | null>(null), [ask, setAsk] = React.useState<"new" | "cut" | null>(null);
  const create = () => a.run(() => createHealthKey(), { onDone: (d) => setMade(d) });
  if (made) return (
    <div className="space-y-4">
      <ol className="space-y-4 text-[15px] leading-relaxed text-mk-text">
        <li><p className="mb-1.5"><b className="font-semibold text-mk-strong">1.</b> Garde ta clé maintenant : elle ne sera plus jamais affichée.</p><CopyBox text={made.key} label="la clé" /></li>
        <li><p className="mb-1.5"><b className="font-semibold text-mk-strong">2.</b> Dans l&apos;app Health Auto Export, crée une automatisation « REST API » vers cette adresse.</p><CopyBox text={made.url} label="l'adresse" /></li>
        <li><p className="mb-1.5"><b className="font-semibold text-mk-strong">3.</b> Ajoute un en-tête nommé <b className="font-semibold text-mk-strong">x-cle</b>, avec ta clé comme valeur. Choisis le sommeil, la VFC, le cœur au repos et l&apos;exercice, une fois par jour.</p></li>
      </ol>
      <Button type="button" variant="outline" className={BTN_LIGHT} onClick={() => setMade(null)}>J&apos;ai gardé ma clé</Button>
    </div>
  );
  return (
    <div>
      <div className="flex flex-wrap gap-2.5">
        {linked ? <><Button type="button" variant="outline" className={BTN_LIGHT} disabled={a.pending} onClick={() => setAsk("new")}><KeyRound />Refaire une clé</Button><Button type="button" variant="ghost" className={cn(BTN_GHOST, "text-mk-logout hover:text-mk-logout")} disabled={a.pending} onClick={() => setAsk("cut")}>Couper le lien</Button></>
          : <Button type="button" className={cn(BTN, "h-11 max-sm:w-full")} loading={a.pending} onClick={create}><KeyRound />Relier Apple Santé</Button>}
      </div>
      <ActionMessage action={a} className="mt-3" />
      <ConfirmDialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }} title={ask === "cut" ? "Couper Apple Santé ?" : "Refaire une clé ?"} description={ask === "cut" ? "Tes nuits n'arriveront plus toutes seules. Les mesures déjà reçues restent." : "L'ancienne clé cesse de marcher tout de suite : il faudra coller la nouvelle dans ton iPhone."} confirmLabel={ask === "cut" ? "Couper" : "Refaire une clé"} danger={ask === "cut"}
        onConfirm={() => { const cut = ask === "cut"; setAsk(null); if (cut) a.run(() => cutConnection({ provider: "sante" }), { success: "Lien coupé", refresh: true }); else create(); }} />
    </div>
  );
}

type Hand = "ig_vues" | "ig_abonnes" | "pub_depense";
const HANDS: { value: Hand; label: string }[] = [{ value: "ig_vues", label: "Vues" }, { value: "ig_abonnes", label: "Abonnés" }, { value: "pub_depense", label: "Budget pub" }];
/** Un chiffre Instagram ou publicité, à la main : pour dépanner, sans attendre Claude. */
export function HandMeasure({ today, channels }: { today: string; channels: string[] }) {
  const a = useFinanceAction(), [key, setKey] = React.useState<Hand>("ig_vues"), [value, setValue] = React.useState(""), [day, setDay] = React.useState(today), [account, setAccount] = React.useState(channels[0] ?? ""), list = React.useId();
  return (
    <ActionForm action={a} submitLabel="Noter" disabled={!value.trim()} onSubmit={() => a.run(() => saveMeasure({ key: key as MeasureKey, day, value, ...(account.trim() ? { account: account.trim() } : {}) }), { success: "C'est noté", refresh: true, onDone: () => setValue("") })}>
      <SegmentField label="Quel chiffre" value={key} onChange={setKey} options={HANDS} />
      <div className="grid grid-cols-2 gap-3">
        {key === "pub_depense" ? <AmountField label="Dépensé ce jour-là" value={value} onChange={setValue} /> : <NumField label={key === "ig_vues" ? "Vues ce jour-là" : "Abonnés ce jour-là"} value={value} onChange={setValue} />}
        <DateField label="Jour" value={day} max={today} onChange={setDay} />
      </div>
      <TextField label="Compte" optional value={account} onChange={setAccount} placeholder={key === "pub_depense" ? "Ex. Iconflow PUB" : "Ex. @iconflow.fr"} maxLength={80} list={list} autoCapitalize="none" />
      <datalist id={list}>{channels.map((c) => <option key={c} value={c} />)}</datalist>
    </ActionForm>
  );
}
/** Comptes Instagram et publicitaires suivis : éteindre celui d'un client ou un vieux compte. */
export function Channels({ all, off }: { all: string[]; off: string[] }) {
  const a = useFinanceAction();
  return (
    <div>
      <ul className="divide-y divide-mk-line">{all.map((c) => <li key={c}><label className="flex min-h-12 items-center justify-between gap-4 text-[15px] text-mk-strong"><span className="min-w-0 [overflow-wrap:anywhere]">{c}</span><Switch checked={!off.includes(c)} disabled={a.pending} onCheckedChange={(on) => a.run(() => saveCockpitPrefs({ accounts_off: on ? off.filter((x) => x !== c) : [...off, c] }), { success: on ? "Ce compte est suivi" : "Ce compte n'est plus compté", refresh: true })} /></label></li>)}</ul>
      <ActionMessage action={a} className="mt-1" />
    </div>
  );
}

interface Who { id: string; name: string; email: string | null }
/** Ouvrir son cockpit à son second compte, l'accepter depuis ce compte, couper le lien d'un côté ou de l'autre. */
export function Sharing({ others, opened, from }: { others: Who[]; opened: (Who & { accepted: boolean })[]; from: (Who & { accepted: boolean }) | null }) {
  const a = useFinanceAction(), [ask, setAsk] = React.useState<Who | null>(null);
  const row = (w: Who, note: string, button: React.ReactNode) => <li key={w.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3"><span className="min-w-0"><span className="block text-[15px] font-medium text-mk-strong">{w.name}</span><span className="block text-[13.5px] text-mk-sub [overflow-wrap:anywhere]">{note}</span></span>{button}</li>;
  const cut = (w: Who, word: string) => <Button type="button" variant="ghost" className={cn(BTN_GHOST, "-mr-3 text-mk-logout hover:text-mk-logout")} disabled={a.pending} onClick={() => a.run(() => cutCockpitLink({ profile_id: w.id }), { success: "Lien coupé", refresh: true })}>{word}</Button>;
  return (
    <div>
      <ul className="divide-y divide-mk-line">
        {from ? row(from, from.accepted ? "Tu regardes son cockpit. Tes saisies y vont aussi." : "Ce compte t'ouvre son cockpit.", from.accepted ? cut(from, "Revenir au mien") : <span className="flex items-center gap-2">{cut(from, "Refuser")}<Button type="button" className={BTN} loading={a.pending} onClick={() => a.run(() => acceptCockpit(), { success: "Tu vois maintenant ce cockpit", refresh: true })}>Accepter</Button></span>) : null}
        {opened.map((w) => row(w, w.accepted ? "Voit ce cockpit" : "En attente : accepte depuis ce compte, sur cette même page", cut(w, "Couper")))}
        {others.map((w) => row(w, w.email ?? "Administrateur", <Button type="button" variant="outline" className={BTN_LIGHT} disabled={a.pending} onClick={() => setAsk(w)}>Lui ouvrir</Button>))}
      </ul>
      <ActionMessage action={a} className="mt-2" />
      <ConfirmDialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }} title="Ouvrir ton cockpit à ce compte ?" description={`${ask?.name ?? ""} verra ta santé et ton argent perso, et pourra les modifier. Ne le fais que si ce compte est aussi le tien.`} confirmLabel="Ouvrir"
        onConfirm={() => { const w = ask!; setAsk(null); a.run(() => openCockpitTo({ profile_id: w.id }), { success: "C'est ouvert. Accepte depuis l'autre compte.", refresh: true }); }} />
    </div>
  );
}
