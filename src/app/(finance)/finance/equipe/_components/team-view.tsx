"use client";
import * as React from "react";
import { Ban, Calculator, Link2, MoreHorizontal, RotateCcw, RotateCw, SquarePen, Trash2, UserPlus } from "lucide-react";
import { MkFab } from "@/components/marketing/chrome";
import { MkConfirm } from "@/components/marketing/confirm";
import { BTN, BTN_ICON, BTN_LIGHT, EmptyBlock, MemberAvatar, Panel, Pill, TABLE, TableScroll, TD, TH, THEAD, TR } from "@/components/marketing/kit";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { PageHeader } from "@/components/ui/misc";
import { deleteFinanceMemberAction, updateFinanceMemberAction } from "@/lib/actions/finance-team";
import type { FinanceAdmin } from "@/lib/finance/team";
import { pagesSummary } from "@/lib/finance/team-errors";
import { useAction } from "@/lib/hooks/use-action";
import { cn } from "@/lib/utils";
import { EditDialog, InviteDialog, ResendDialog } from "./member-dialogs";

export interface TeamRow { id: string; name: string; email: string | null; avatar: string | null; pages: string[]; disabled: boolean; /** Jamais connecté depuis son invitation. */ pending: boolean; seen: { label: string; title?: string } }
type Open = { kind: "inviter" } | { kind: "modifier" | "renvoyer" | "couper" | "supprimer"; member: TeamRow } | null;

/** Les comptables : leurs pages, leur dernière connexion, et ce que l'administrateur peut faire. Une seule fenêtre ouverte à la fois. */
export function TeamView({ members, admins, me, demo }: { members: TeamRow[]; admins: FinanceAdmin[]; me: string; demo: boolean }) {
  const { exec, pending } = useAction();
  const [open, setOpen] = React.useState<Open>(null);
  const close = () => setOpen(null);
  const of = (kind: Exclude<Open, null>["kind"]) => (open && open.kind === kind && open.kind !== "inviter" ? open.member : null);
  const invite = () => setOpen({ kind: "inviter" });
  const cut = of("couper"), gone = of("supprimer");

  const who = (m: Pick<TeamRow, "id" | "name" | "email" | "avatar">) => (
    <span className="flex min-w-0 items-center gap-3">
      <MemberAvatar name={m.name} src={m.avatar} size={40} />
      <span className="min-w-0"><span className="block truncate text-[15px] font-semibold text-mk-strong lg:text-[14px]">{m.name}{m.id === me ? " (toi)" : ""}</span><span className="block truncate text-[13px] text-mk-sub">{m.email ?? "sans e-mail"}</span></span>
    </span>
  );
  const state = (m: TeamRow) => (m.disabled ? <Pill tone="danger">Accès coupé</Pill> : m.pending ? <Pill tone="warn" title="Ne s'est pas encore connecté depuis son invitation">Invitation en attente</Pill> : <Pill tone="success">Actif</Pill>);
  const actions = (m: TeamRow) => (
    <span className="flex items-center gap-2 lg:justify-end">
      <Button variant="outline" className={cn(BTN_LIGHT, "max-lg:flex-1")} disabled={pending} onClick={() => setOpen({ kind: "modifier", member: m })}><SquarePen />Modifier</Button>
      <Dropdown>
        <DropdownTrigger asChild><Button variant="outline" size="icon-sm" className={cn(BTN_ICON, "border-mk-input lg:size-9")} disabled={pending} aria-label={`Autres actions pour ${m.name}`}><MoreHorizontal /></Button></DropdownTrigger>
        <DropdownContent className="min-w-[236px]">
          {m.disabled ? <MenuItem onSelect={() => void exec(() => updateFinanceMemberAction(m.id, { disabled: false }), { success: "Accès rétabli." })}><RotateCcw />Rétablir l&apos;accès</MenuItem> : (
            <>
              <MenuItem onSelect={() => setOpen({ kind: "renvoyer", member: m })}>{m.pending ? <><RotateCw />Renvoyer l&apos;invitation</> : <><Link2 />Envoyer un lien de connexion</>}</MenuItem>
              <MenuItem onSelect={() => setOpen({ kind: "couper", member: m })}><Ban />Couper l&apos;accès</MenuItem>
            </>
          )}
          <DropdownSeparator />
          <MenuItem danger onSelect={() => setOpen({ kind: "supprimer", member: m })}><Trash2 />Supprimer le compte</MenuItem>
        </DropdownContent>
      </Dropdown>
    </span>
  );

  return (
    <>
      {/* Téléphone : le titre est dans l'en-tête du cadre, et le bouton + invite. */}
      <PageHeader title="Équipe et accès" className="max-lg:!mb-0" actions={<Button className={cn(BTN, "max-lg:hidden")} onClick={invite}><UserPlus />Inviter un comptable</Button>} />
      <MkFab onClick={invite} label="Inviter un comptable" />

      <div className="space-y-4 max-lg:pb-20 lg:space-y-6">
        <Panel flush={members.length > 0} title="Comptables">
          {members.length === 0 ? (
            <EmptyBlock icon={Calculator} title="Aucun comptable pour l'instant" className="py-8" description="Invite ton comptable : il choisit son mot de passe et n'ouvre que Finance, avec les pages que tu coches."
              action={<Button className={BTN} onClick={invite}><UserPlus />Inviter un comptable</Button>} />
          ) : (
            <>
              <TableScroll className="hidden lg:block">
                <table className={cn(TABLE, "min-w-[820px]")}>
                  <thead className={THEAD}><tr><th scope="col" className={TH}>Nom</th><th scope="col" className={TH}>Pages</th><th scope="col" className={TH}>Dernière connexion</th><th scope="col" className={TH}>État</th><th scope="col" className={TH}><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {members.map((m) => (
                      <tr key={m.id} className={TR}>
                        <td className={cn(TD, "max-w-[280px]")}>{who(m)}</td>
                        <td className={cn(TD, "max-w-[300px] text-pretty")}>{pagesSummary(m.pages)}</td>
                        <td className={cn(TD, "whitespace-nowrap")}><span title={m.seen.title}>{m.seen.label}</span></td>
                        <td className={TD}>{state(m)}</td>
                        <td className={cn(TD, "whitespace-nowrap")}>{actions(m)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroll>
              <ul className="lg:hidden">
                {members.map((m) => (
                  <li key={m.id} className="space-y-3 border-b border-mk-line p-4 last:border-b-0">
                    {who(m)}
                    {state(m)}
                    <dl className="space-y-1.5 text-[14px] leading-snug">
                      <div><dt className="inline text-mk-sub">Pages&nbsp;: </dt><dd className="inline text-mk-text">{pagesSummary(m.pages)}</dd></div>
                      <div><dt className="inline text-mk-sub">Dernière connexion&nbsp;: </dt><dd className="inline text-mk-text">{m.seen.label}</dd></div>
                    </dl>
                    {actions(m)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        <Panel flush title={admins.length > 1 ? "Administrateurs" : "Administrateur"} description={admins.length > 1 ? "Ils ouvrent aussi Finance, avec leur compte Studio." : "Ouvre aussi Finance, avec son compte Studio."}>
          <ul>{admins.map((a) => <li key={a.id} className="border-b border-mk-line px-4 py-3 last:border-b-0 sm:px-5">{who(a)}</li>)}</ul>
        </Panel>
      </div>

      <InviteDialog open={open?.kind === "inviter"} onClose={close} demo={demo} />
      <EditDialog key={`modifier-${of("modifier")?.id ?? ""}`} member={of("modifier")} onClose={close} />
      <ResendDialog member={of("renvoyer")} onClose={close} />
      <MkConfirm open={!!cut} onOpenChange={(o) => !o && close()} danger loading={pending} title={`Couper l'accès de ${cut?.name ?? ""} ?`}
        description="Cette personne ne pourra plus se connecter ni rien lire. Ce qu'elle a saisi reste en place, et tu peux rétablir son accès quand tu veux."
        confirmLabel="Couper l'accès" onConfirm={() => { if (cut) void exec(() => updateFinanceMemberAction(cut.id, { disabled: true }), { success: "Accès coupé.", onSuccess: close }); }} />
      <MkConfirm open={!!gone} onOpenChange={(o) => !o && close()} danger loading={pending} title={`Supprimer le compte de ${gone?.name ?? ""} ?`}
        description="Cette personne n'ouvrira plus Finance et son adresse e-mail sera libérée. Les factures, les paiements et les dépenses qu'elle a saisis restent. C'est définitif."
        confirmLabel="Supprimer" onConfirm={() => { if (gone) void exec(() => deleteFinanceMemberAction(gone.id), { success: "Compte supprimé.", onSuccess: close }); }} />
    </>
  );
}

/** Ligne du menu, assez haute pour le pouce sur téléphone. */
const MenuItem = (p: React.ComponentProps<typeof DropdownItem>) => <DropdownItem {...p} className="min-h-11 gap-2.5 px-3 text-[14px] lg:min-h-9" />;
