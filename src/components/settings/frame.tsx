import * as React from "react";
import Link from "next/link";
import { ChevronRight, LogOut } from "lucide-react";
import { SettingsBackdrop } from "@/components/marketing/settings-rows";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { SettingsMenu } from "./menu";

/** Une rubrique. `value` : où elle en est, en deux mots (« Par lien », « Relié ») ; `missing` : il y manque quelque chose. */
export interface SettingsItem { key: string; href: string; label: string; icon: React.ReactNode; value?: string | null; missing?: boolean }
export interface SettingsGroup { title?: string; items: SettingsItem[] }
/** Le compte connecté, en tête du menu ; `href` : sa rubrique « Mon compte ». */
export interface SettingsUser { name: string; email: string; avatar: string | null; href: string; role?: string | null }

/** Ordinateur : le menu des rubriques reste à gauche, la rubrique ouverte à droite. Téléphone : la rubrique seule, « ← » ramène à la liste. */
export function SettingsFrame({ groups, user, first, children }: { groups: SettingsGroup[]; user: SettingsUser; first: string; children: React.ReactNode }) {
  return (
    <div className="lg:grid lg:grid-cols-[236px_minmax(0,1fr)] lg:items-start lg:gap-8">
      <aside className="hidden lg:sticky lg:top-[84px] lg:block"><SettingsMenu groups={groups} user={user} first={first} /></aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Téléphone : la liste des rubriques, avec leur valeur. `desktop` : la rubrique montrée sur ordinateur, à côté du menu. */
export function SettingsIndex({ groups, user, desktop }: { groups: SettingsGroup[]; user: SettingsUser; desktop: React.ReactNode }) {
  const row = "flex min-h-[60px] w-full items-center gap-3.5 px-4 py-2.5 text-left transition active:bg-surface-2";
  return (
    <>
      <div className="mx-auto w-full max-w-[640px] space-y-5 pb-4 lg:hidden">
        <SettingsBackdrop />
        <h1 className="sr-only">Réglages</h1>
        <Box><Link href={user.href} className={cn(row, "min-h-[76px]")}>
          <Avatar name={user.name} src={user.avatar} size={48} className={user.avatar ? undefined : "!bg-surface-3 !text-fg-2"} />
          <span className="min-w-0 flex-1"><span className="block truncate text-[17px] font-semibold text-fg">{user.name}</span><span className="block truncate text-[14px] text-muted">{user.role ?? user.email}</span></span>
          <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
        </Link></Box>
        {groups.map((g, n) => (
          <section key={g.title ?? n}>
            {g.title ? <h2 className="mb-2 px-1 text-[15px] font-semibold text-fg">{g.title}</h2> : null}
            <Box>{g.items.map((i) => (
              <Link key={i.key} href={i.href} className={row}>
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-3 text-fg-2 [&_svg]:size-[18px]">{i.icon}</span>
                <span className="min-w-0 flex-1 truncate text-[16px] font-medium text-fg">{i.label}</span>
                <span className={cn("max-w-[45%] truncate text-[15px]", i.missing ? "font-medium text-warning" : "text-muted")}>{i.missing ? "À compléter" : i.value}</span>
                <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
              </Link>
            ))}</Box>
          </section>
        ))}
        <Box><form action="/auth/signout" method="post"><button type="submit" className={row}><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-3 text-danger"><LogOut className="size-[18px]" aria-hidden /></span><span className="text-[16px] font-medium text-danger">Se déconnecter</span></button></form></Box>
      </div>
      <div className="hidden lg:block">{desktop}</div>
    </>
  );
}
const Box = ({ children }: { children: React.ReactNode }) => <div className="overflow-hidden rounded-2xl border border-border bg-surface mk:border-0 [&>*+*]:border-t [&>*+*]:border-border">{children}</div>;
