"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Info } from "lucide-react";
import { InviteLabel as Label, InviteProblemNotice, InviteResult, inviteOutcome, useInviteFix } from "@/components/marketing/invite-result";
import { BTN, BTN_GHOST, INPUT, Notice } from "@/components/marketing/kit";
import { PageChoices } from "@/components/marketing/page-choices";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { inviteFinanceMemberAction, resendFinanceInviteAction, updateFinanceMemberAction } from "@/lib/actions/finance-team";
import { FINANCE_PAGE_CHOICES, MAX_MESSAGE, MAX_NAME, NO_FINANCE_PAGE, type FinanceInviteOutcome } from "@/lib/finance/team-errors";
import { useAction } from "@/lib/hooks/use-action";
import { firstName } from "@/lib/marketing/invite-errors";
import { FINANCE_DEFAULT_MODULES } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import type { TeamRow } from "./team-view";

/* Fenêtres de « Équipe et accès » : inviter, modifier le nom et les pages, renvoyer un lien. */

const DEFAULTS: string[] = [...FINANCE_DEFAULT_MODULES];
const FIX = { resend: resendFinanceInviteAction, restore: (id: string) => updateFinanceMemberAction(id, { disabled: false }) };
/** Pied collé en bas de la fenêtre (par-dessus la marge du cadre qui défile) : le bouton reste visible pendant qu'on coche. */
const FOOT = "sticky -bottom-6 z-10 -mx-6 -mb-6 mt-0 flex-wrap rounded-b-xl border-t border-mk-line bg-surface px-6 py-3";

const Pages = ({ value, onChange, disabled }: { value: string[]; onChange: (pages: string[]) => void; disabled?: boolean }) => (
  <PageChoices choices={FINANCE_PAGE_CHOICES} value={value} onChange={onChange} disabled={disabled} defaults={DEFAULTS} defaultsLabel="Pages habituelles" empty={NO_FINANCE_PAGE} />
);

const EMPTY = { name: "", email: "", pages: DEFAULTS, message: "" };

/** « Inviter un comptable » : nom, e-mail, pages cochées, un mot facultatif. Le résultat s'affiche dans la fenêtre. */
export function InviteDialog({ open, onClose, demo }: { open: boolean; onClose: () => void; demo: boolean }) {
  const router = useRouter();
  const [f, setF] = React.useState(EMPTY);
  const [outcome, setOutcome] = React.useState<FinanceInviteOutcome | null>(null);
  const [sending, start] = React.useTransition();
  const send = (reuse = false) => inviteFinanceMemberAction({ ...f, reuse });
  const submit = () => start(async () => { const o = inviteOutcome(await send()); setOutcome(o); if (o.status !== "erreur") router.refresh(); });
  const { fix, busy } = useInviteFix<FinanceInviteOutcome>(setOutcome, { ...FIX, retry: () => send(true) });
  const reset = () => { setF(EMPTY); setOutcome(null); };
  /** Modifier un champ efface l'erreur affichée : elle concernait la saisie d'avant. */
  const edit = (patch: Partial<typeof EMPTY>) => { setF((v) => ({ ...v, ...patch })); setOutcome((o) => (o?.status === "erreur" ? null : o)); };
  const done = outcome && outcome.status !== "erreur" ? outcome : null, problem = outcome?.status === "erreur" ? outcome.problem : null;
  const ready = !!f.name.trim() && !!f.email.trim() && f.pages.length > 0;
  const id = React.useId();
  // Sur téléphone, l'erreur s'affiche sous les cases, hors de vue : on l'amène au milieu de la fenêtre.
  const errorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { if (problem) errorRef.current?.scrollIntoView({ block: "center" }); }, [problem]);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) { onClose(); reset(); } }}>
      <DialogContent title="Inviter un comptable" description={done ? undefined : "Il choisit son mot de passe et n'ouvre que Finance."} className="max-w-xl">
        {done ? (
          <>
            <InviteResult outcome={done} kind={done.kind} />
            <DialogFooter className="mt-6 flex-wrap"><Button variant="ghost" className={BTN_GHOST} onClick={reset}>Inviter quelqu&apos;un d&apos;autre</Button><Button className={BTN} onClick={() => { onClose(); reset(); }}>Fermer</Button></DialogFooter>
          </>
        ) : (
          <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (ready && !sending) submit(); }}>
            {demo ? <Notice icon={Info} title="Mode démo">Tu peux remplir la fenêtre pour la voir : aucun compte n&apos;est créé.</Notice> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-1.5"><Label htmlFor={`${id}-nom`}>Nom</Label><Input id={`${id}-nom`} value={f.name} onChange={(e) => edit({ name: e.target.value })} autoFocus required maxLength={MAX_NAME} autoComplete="off" placeholder="Prénom Nom" className={INPUT} /></div>
              <div className="flex min-w-0 flex-col gap-1.5"><Label htmlFor={`${id}-email`}>E-mail</Label><Input id={`${id}-email`} type="email" value={f.email} onChange={(e) => edit({ email: e.target.value })} required maxLength={254} autoComplete="off" inputMode="email" placeholder="prenom@cabinet.fr" className={INPUT} /></div>
            </div>
            <Pages value={f.pages} onChange={(pages) => edit({ pages })} />
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${id}-mot`} optional>Ton message <span className="font-normal text-mk-sub">(facultatif)</span></Label>
              <Textarea id={`${id}-mot`} value={f.message} onChange={(e) => edit({ message: e.target.value })} rows={3} maxLength={MAX_MESSAGE} placeholder="Il apparaît dans l'e-mail d'invitation." className={cn(INPUT, "h-auto min-h-[88px] py-3 lg:h-auto lg:py-2.5")} />
            </div>
            {problem ? <div ref={errorRef}><InviteProblemNotice problem={problem} busy={busy} onFix={fix} /></div> : null}
            <DialogFooter className={FOOT}>
              {!f.pages.length ? <p className="basis-full text-[13px] font-medium text-mk-danger sm:mr-auto sm:basis-auto">{NO_FINANCE_PAGE.title}</p> : null}
              <Button type="button" variant="ghost" className={BTN_GHOST} onClick={() => { onClose(); reset(); }}>Annuler</Button>
              <Button type="submit" className={BTN} loading={sending} disabled={!ready || busy}>Inviter</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** « Modifier » : le nom et les pages. À monter avec une `key` par personne : la saisie repart de ses valeurs. */
export function EditDialog({ member, onClose }: { member: TeamRow | null; onClose: () => void }) {
  const { exec, pending } = useAction();
  const [name, setName] = React.useState(member?.name ?? ""), [pages, setPages] = React.useState(member?.pages ?? []);
  const id = React.useId();
  const ready = !!name.trim() && pages.length > 0;
  const save = () => { if (member && ready) void exec(() => updateFinanceMemberAction(member.id, { name, pages }), { success: "Modifications enregistrées.", onSuccess: onClose }); };
  return (
    <Dialog open={!!member} onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <DialogContent title={`Modifier ${member?.name ?? ""}`} className="max-w-xl">
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <div className="flex min-w-0 flex-col gap-1.5"><Label htmlFor={`${id}-nom`}>Nom</Label><Input id={`${id}-nom`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={MAX_NAME} autoComplete="off" className={INPUT} /></div>
          <Pages value={pages} onChange={setPages} disabled={pending} />
          <DialogFooter className={FOOT}>
            <Button type="button" variant="ghost" className={BTN_GHOST} disabled={pending} onClick={onClose}>Annuler</Button>
            <Button type="submit" className={BTN} loading={pending} disabled={!ready}>Enregistrer</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** « Renvoyer l'invitation » (jamais connecté) ou « Envoyer un lien de connexion ». */
export function ResendDialog({ member, onClose }: { member: TeamRow | null; onClose: () => void }) {
  const router = useRouter();
  const [outcome, setOutcome] = React.useState<FinanceInviteOutcome | null>(null);
  const [sending, start] = React.useTransition();
  const { fix, busy } = useInviteFix<FinanceInviteOutcome>(setOutcome, FIX);
  const close = () => { onClose(); setOutcome(null); };
  const send = () => start(async () => { if (!member) return; const o = inviteOutcome(await resendFinanceInviteAction(member.id)); setOutcome(o); if (o.status !== "erreur") router.refresh(); });
  const done = outcome && outcome.status !== "erreur" ? outcome : null, name = member?.name ?? "", invite = !!member?.pending;
  return (
    <Dialog open={!!member} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent title={invite ? `Renvoyer l'invitation à ${name}` : `Envoyer un lien de connexion à ${name}`} className="max-w-xl">
        {done ? <InviteResult outcome={done.status === "demo" ? { ...done, name: done.name || name } : done} kind={done.kind} />
          : outcome?.status === "erreur" ? <InviteProblemNotice problem={outcome.problem} busy={busy} onFix={fix} />
            : <p className="text-[14px] leading-relaxed text-mk-text">{invite ? `${firstName(name)} ne s'est pas encore connecté. Un nouveau lien est créé ; l'ancien ne sert plus.` : `${firstName(name)} se connectera d'un clic, sans mot de passe. Le lien est valable une heure et ne sert qu'une fois.`}</p>}
        <DialogFooter className="mt-6">
          {done ? <Button className={BTN} onClick={close}>Fermer</Button> : (
            <><Button variant="ghost" className={BTN_GHOST} onClick={close}>Annuler</Button><Button className={BTN} loading={sending} onClick={send}>{outcome ? "Réessayer" : invite ? "Renvoyer" : "Envoyer"}</Button></>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
