"use client";
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, CheckCircle2, Copy, Info, Link2, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionResult } from "@/lib/actions/result";
import { firstName, type InviteOutcome, type InviteProblem } from "@/lib/marketing/invite-errors";
import { cn } from "@/lib/utils";
import { BTN_LIGHT, INPUT, Notice } from "./kit";

/*
 * Ce que montre la fenêtre d'invitation une fois l'envoi tenté, dans Marketing comme dans Finance : e-mail parti, lien à
 * transmettre avec « Copier », ou erreur expliquée avec le geste qui la règle.
 */

/** Une action d'invitation renvoie toujours un résultat lisible, même quand l'appel lui-même échoue. */
export const inviteOutcome = <O extends InviteOutcome>(r: ActionResult<O>): O | Extract<InviteOutcome, { status: "erreur" }> =>
  r.ok ? r.data : { status: "erreur", problem: { code: "inconnu", title: "L'invitation n'a pas abouti.", help: "Réessaie dans un instant. Si l'erreur revient, transmets le détail ci-dessous.", technical: r.error } };

/** Gestes proposés par une erreur, avec les actions de l'application : renvoyer l'invitation, rétablir l'accès, reprendre un compte inactif (`retry`). */
export function useInviteFix<O extends InviteOutcome>(setOutcome: (o: O | Extract<InviteOutcome, { status: "erreur" }> | null) => void, act: {
  resend: (id: string) => Promise<ActionResult<O>>; restore: (id: string) => Promise<ActionResult<unknown>>; retry?: () => Promise<ActionResult<O>>;
}) {
  const router = useRouter();
  const [busy, start] = React.useTransition();
  const fix = (p: InviteProblem) => start(async () => {
    if (p.fix === "renvoyer" && p.memberId) { setOutcome(inviteOutcome(await act.resend(p.memberId))); router.refresh(); return; }
    if (p.fix === "reprendre" && act.retry) { setOutcome(inviteOutcome(await act.retry())); router.refresh(); return; }
    if (p.fix === "retablir" && p.memberId) {
      const r = await act.restore(p.memberId);
      if (!r.ok) { toast.error(r.error); return; }
      // Accès rétabli : s'il ne s'est jamais connecté, « Renvoyer l'invitation » apparaît dans la liste.
      toast.success("Accès rétabli.");
      setOutcome(null);
      router.refresh();
    }
  });
  return { fix, busy };
}

/** Libellé d'un champ obligatoire de la fenêtre. */
export function InviteLabel({ children, htmlFor, optional }: { children: React.ReactNode; htmlFor?: string; optional?: boolean }) {
  return <label htmlFor={htmlFor} className="text-[14px] font-medium text-mk-text">{children}{optional ? null : <span className="ml-0.5 text-mk-required" aria-hidden>*</span>}</label>;
}

/** Lien à transmettre, avec « Copier ». Sans lien (démo), le cadre reste vide et le bouton inactif. */
function CopyLink({ link, label }: { link: string | null; label: string }) {
  const ref = React.useRef<HTMLInputElement>(null);
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    if (!link) return;
    try { await navigator.clipboard.writeText(link); }
    catch { ref.current?.select(); document.execCommand("copy"); }
    setCopied(true); toast.success("Lien copié.");
    window.setTimeout(() => setCopied(false), 2500);
  };
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Input ref={ref} readOnly value={link ?? ""} placeholder={`Le ${label.toLowerCase()} apparaît ici`} aria-label={label} onFocus={(e) => e.currentTarget.select()} className={cn(INPUT, "w-full min-w-0 text-[14px] text-mk-text sm:flex-1 lg:text-[13px]")} />
      <Button type="button" variant="outline" className={cn(BTN_LIGHT, "shrink-0")} disabled={!link} onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? "Copié" : "Copier"}</Button>
    </div>
  );
}

/** Erreur expliquée : quoi, quoi faire, le geste utile, et le détail technique en petit. `memberHref` : la fiche d'un membre, quand l'application en a une. */
export function InviteProblemNotice({ problem, busy, onFix, memberHref }: { problem: InviteProblem; busy: boolean; onFix: (p: InviteProblem) => void; memberHref?: (id: string) => string }) {
  const fixLabel = problem.fix === "renvoyer" ? "Renvoyer l'invitation" : problem.fix === "retablir" ? "Rétablir l'accès" : problem.fix === "reprendre" ? "Reprendre ce compte et l'inviter" : null;
  const fiche = problem.fix === "fiche" && problem.memberId && memberHref ? memberHref(problem.memberId) : null;
  return (
    <Notice tone="danger" icon={AlertTriangle} role="alert" title={problem.title}>
      <p className="text-mk-text">{problem.help}</p>
      {fixLabel || fiche ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {fixLabel ? <Button type="button" variant="outline" className={BTN_LIGHT} loading={busy} onClick={() => onFix(problem)}>{fixLabel}</Button> : null}
          {fiche ? <Link href={fiche} className={cn(buttonVariants({ variant: "outline" }), BTN_LIGHT)}>Voir sa fiche</Link> : null}
        </div>
      ) : null}
      {problem.technical ? <p className="mt-2 text-[12px] leading-snug text-mk-sub [overflow-wrap:anywhere]">Détail technique : {problem.technical}</p> : null}
    </Notice>
  );
}

/** Résultat réussi (ou démo) : e-mail parti, ou lien à transmettre. `kind` : une invitation (mot de passe à créer) ou un simple lien de connexion. */
export function InviteResult({ outcome, kind = "invitation" }: { outcome: Extract<InviteOutcome, { status: "envoye" | "lien" | "demo" }>; kind?: "invitation" | "connexion" }) {
  const first = firstName(outcome.name, outcome.email), invite = kind === "invitation";
  if (outcome.status === "envoye") return (
    <div className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-2"><MailCheck className="size-5" aria-hidden /></span>
      <div className="min-w-0 text-[14px] leading-relaxed text-mk-text">
        <p className="text-[16px] font-semibold text-mk-strong">{invite ? "Invitation envoyée" : "Lien de connexion envoyé"}</p>
        <p className="mt-1">{first} reçoit un e-mail à <span className="font-medium text-mk-strong [overflow-wrap:anywhere]">{outcome.email}</span> {invite ? "pour créer son mot de passe." : "pour se connecter d'un clic."}</p>
        <p className="mt-2 text-[13px] text-mk-sub">{invite ? <>Rien reçu ? Pense aux indésirables, puis utilise « Renvoyer l&apos;invitation » dans la liste de l&apos;équipe.</> : <>Rien reçu ? Pense aux indésirables. Le lien est valable une heure.</>}</p>
      </div>
    </div>
  );
  const demo = outcome.status === "demo", label = invite ? "Lien d'invitation" : "Lien de connexion";
  return (
    <div className="space-y-4 text-[14px] leading-relaxed text-mk-text">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-2">{demo ? <Info className="size-5" aria-hidden /> : <CheckCircle2 className="size-5" aria-hidden />}</span>
        <div className="min-w-0">
          <p className="text-[16px] font-semibold text-mk-strong">{demo ? "Mode démo : rien n'est créé" : invite ? `Le compte de ${first} est prêt` : `Le lien de ${first} est prêt`}</p>
          <p className="mt-1">{demo
            ? `Aucun compte n'est créé et aucun lien n'est généré. Avec la base reliée, tu verrais ici soit « ${invite ? "Invitation envoyée" : "Lien de connexion envoyé"} », soit le lien à transmettre à ${first}.`
            : outcome.reason === "pas_d_envoi" ? "L'envoi d'e-mails de l'app n'est pas configuré : transmets-lui le lien toi-même." : `L'e-mail ${invite ? "d'invitation" : "de connexion"} n'est pas parti : transmets-lui le lien toi-même.`}</p>
          {!demo && outcome.reason === "envoi_echoue" && outcome.detail ? <p className="mt-1 text-[12px] text-mk-sub [overflow-wrap:anywhere]">Détail : {outcome.detail}</p> : null}
        </div>
      </div>
      <div className="rounded-[10px] border border-mk-line bg-surface-2 p-3.5 sm:p-4">
        <p className="mb-2.5 flex items-center gap-2 font-medium text-mk-strong"><Link2 className="size-4 text-mk-icon" aria-hidden />{label}</p>
        <CopyLink link={demo ? null : outcome.link} label={label} />
        <p className="mt-2.5">Envoie ce lien à {first} : il lui permet {invite ? "de créer son mot de passe." : "de se connecter d'un clic."}</p>
        <p className="mt-1 text-[13px] text-mk-sub">Il ne sert qu&apos;une fois. {invite ? <>S&apos;il ne marche plus, utilise « Renvoyer l&apos;invitation » dans la liste de l&apos;équipe.</> : <>Il est valable une heure.</>}</p>
      </div>
    </div>
  );
}
