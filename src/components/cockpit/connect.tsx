"use client";
import * as React from "react";
import { Check, Copy } from "lucide-react";
import { ActionMessage, ActionForm } from "@/app/(finance)/finance/_components/action-form";
import { AmountField, DateField, SegmentField, TextField } from "@/app/(finance)/finance/_components/fields";
import { useFinanceAction } from "@/app/(finance)/finance/_components/use-action";
import { BTN, BTN_GHOST, BTN_LIGHT } from "@/components/marketing/kit";
import { SwitchRow } from "@/components/settings/fields";
import { SETTINGS_BUTTON, SettingsCard, SettingsLink, SettingsRow } from "@/components/settings/kit";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { acceptCockpit, cutCockpitLink, openCockpitTo, saveCockpitPrefs, saveMeasure } from "@/lib/actions/cockpit";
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

/** Claude : ce qu'on lui demande, le jeton qu'il lui faut, et s'il lit aussi la santé et l'argent (non par défaut). */
export function ClaudeCard({ ask, access }: { ask: string; access: boolean }) {
  const a = useFinanceAction(), [open, setOpen] = React.useState(false);
  return (
    <SettingsCard id="claude" title="Claude">
      <SettingsRow label="Instagram et publicité"><Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => setOpen(true)}>Mettre à jour</Button></SettingsRow>
      <SettingsLink label="Jeton" value="Dans Studio" href="/studio/parametres/api" external />
      <SwitchRow label="Lire ma santé et mon argent" tip="Éteint : Claude lit seulement les chiffres de l'agence." value={access} disabled={a.pending} onChange={(on) => a.run(() => saveCockpitPrefs({ claude_private: on }), { success: on ? "Claude peut tout lire" : "Claude ne lit plus que l'agence", refresh: true })} />
      <ActionMessage action={a} className="px-4 pb-3 sm:px-5" />
      <Dialog open={open} onOpenChange={setOpen}><DialogContent title="Demande à Claude"><CopyBox label="la phrase" text={ask} /></DialogContent></Dialog>
    </SettingsCard>
  );
}

type Hand = "ig_vues" | "ig_abonnes" | "pub_depense";
const HANDS: { value: Hand; label: string }[] = [{ value: "ig_vues", label: "Vues" }, { value: "ig_abonnes", label: "Abonnés" }, { value: "pub_depense", label: "Budget pub" }];
/** Un chiffre Instagram ou publicité, à la main : pour dépanner, sans attendre Claude. */
function HandMeasure({ today, channels, onDone }: { today: string; channels: string[]; onDone: () => void }) {
  const a = useFinanceAction(), [key, setKey] = React.useState<Hand>("ig_vues"), [value, setValue] = React.useState(""), [day, setDay] = React.useState(today), [account, setAccount] = React.useState(channels[0] ?? ""), list = React.useId();
  return (
    <ActionForm action={a} submitLabel="Noter" disabled={!value.trim()} onSubmit={() => a.run(() => saveMeasure({ key: key as MeasureKey, day, value, ...(account.trim() ? { account: account.trim() } : {}) }), { success: "C'est noté", refresh: true, onDone })}>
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
/** Comptes Instagram et publicitaires : éteindre celui d'un client ou un vieux compte, ou noter un chiffre soi-même. */
export function ChannelsCard({ all, off, today }: { all: string[]; off: string[]; today: string }) {
  const a = useFinanceAction(), [note, setNote] = React.useState(false);
  return (
    <SettingsCard title="Comptes suivis" action={<Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => setNote(true)}>Noter un chiffre</Button>}>
      {all.length ? all.map((c) => <SwitchRow key={c} label={c} value={!off.includes(c)} disabled={a.pending} onChange={(on) => a.run(() => saveCockpitPrefs({ accounts_off: on ? off.filter((x) => x !== c) : [...off, c] }), { success: on ? "Ce compte est suivi" : "Ce compte n'est plus compté", refresh: true })} />) : <SettingsRow label="Instagram et publicité">Aucun compte</SettingsRow>}
      <ActionMessage action={a} className="px-4 pb-3 sm:px-5" />
      <Dialog open={note} onOpenChange={setNote}><DialogContent title="Noter un chiffre"><HandMeasure today={today} channels={all} onDone={() => setNote(false)} /></DialogContent></Dialog>
    </SettingsCard>
  );
}

/** En haut de chaque page, tant qu'on regarde le cockpit d'un autre compte : chez qui vont les saisies, et la sortie. */
export function Elsewhere({ id, name, email }: { id: string; name: string; email: string | null }) {
  const a = useFinanceAction();
  return (
    <div role="status" data-zone="orange" className="mb-4 rounded-2xl bg-(--z-soft) px-4 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 flex-1 basis-64 text-[14px] leading-relaxed text-mk-strong [overflow-wrap:anywhere]"><b className="font-semibold">Tu regardes le cockpit de {name}{email ? ` (${email})` : ""}.</b> Ce que tu notes y va aussi.</p>
        <Button type="button" variant="ghost" className={cn(BTN_GHOST, "-mx-3 shrink-0")} loading={a.pending} onClick={() => a.run(() => cutCockpitLink({ profile_id: id }), { success: "Tu es revenu sur ton cockpit", refresh: true })}>Revenir au mien</Button>
      </div>
      <ActionMessage action={a} className="mt-1" />
    </div>
  );
}

interface Who { id: string; name: string; email: string | null }
/** Ouvrir son cockpit à son second compte, l'accepter depuis ce compte, couper le lien d'un côté ou de l'autre. */
export function Sharing({ others, opened, from }: { others: Who[]; opened: (Who & { accepted: boolean })[]; from: (Who & { accepted: boolean }) | null }) {
  const a = useFinanceAction(), [ask, setAsk] = React.useState<Who | null>(null), [join, setJoin] = React.useState<Who | null>(null), named = (w: Who | null) => (w ? `${w.name}${w.email ? ` (${w.email})` : ""}` : "");
  const row = (w: Who, note: string, button: React.ReactNode) => <li key={w.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5"><span className="min-w-0"><span className="block text-[15px] font-medium text-mk-strong">{w.name}</span><span className="block text-[13.5px] text-mk-sub [overflow-wrap:anywhere]">{note}</span></span>{button}</li>;
  const cut = (w: Who, word: string) => <Button type="button" variant="ghost" className={cn(BTN_GHOST, "-mr-3 text-mk-logout hover:text-mk-logout")} disabled={a.pending} onClick={() => a.run(() => cutCockpitLink({ profile_id: w.id }), { success: "Lien coupé", refresh: true })}>{word}</Button>;
  return (
    <SettingsCard title="Second compte">
      <ul className="divide-y divide-mk-line">
        {/* Le nom affiché se change librement : l'adresse, elle, dit vraiment qui c'est. */}
        {from ? row(from, `${from.email ? `${from.email}. ` : ""}${from.accepted ? "Tu regardes son cockpit. Tes saisies y vont aussi." : "Ce compte t'ouvre son cockpit."}`, from.accepted ? cut(from, "Revenir au mien") : <span className="flex items-center gap-2">{cut(from, "Refuser")}<Button type="button" className={BTN} loading={a.pending} onClick={() => setJoin(from)}>Accepter</Button></span>) : null}
        {opened.map((w) => row(w, w.accepted ? "Voit ce cockpit" : "En attente : accepte depuis ce compte, sur cette même page", cut(w, "Couper")))}
        {others.map((w) => row(w, w.email ?? "Administrateur", <Button type="button" variant="outline" className={BTN_LIGHT} disabled={a.pending} onClick={() => setAsk(w)}>Lui ouvrir</Button>))}
      </ul>
      <ActionMessage action={a} className="px-4 pb-3 sm:px-5" />
      <ConfirmDialog open={join !== null} onOpenChange={(o) => { if (!o) setJoin(null); }} title="Regarder ce cockpit à la place du tien ?" description={`À partir de maintenant, ta santé, tes soldes et ce que Claude note iront dans le cockpit de ${named(join)}, qui les verra. Ce qui y est noté y reste, même si tu reviens au tien. N'accepte que si ce compte est aussi le tien.`} confirmLabel="Accepter"
        onConfirm={() => { const w = join!; setJoin(null); a.run(() => acceptCockpit({ profile_id: w.id }), { success: "Tu vois maintenant ce cockpit", refresh: true }); }} />
      <ConfirmDialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }} title="Ouvrir ton cockpit à ce compte ?" description={`${named(ask)} verra ta santé et ton argent perso, et pourra les modifier. Ne le fais que si ce compte est aussi le tien.`} confirmLabel="Ouvrir"
        onConfirm={() => { const w = ask!; setAsk(null); a.run(() => openCockpitTo({ profile_id: w.id }), { success: "C'est ouvert. Accepte depuis l'autre compte.", refresh: true }); }} />
    </SettingsCard>
  );
}
