"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import type { SettingsGroup, SettingsUser } from "./frame";
import { MissingDot } from "./kit";

/** Ordinateur : les rubriques, à gauche. La rubrique ouverte est surlignée ; un point orange dit où il manque quelque chose. */
export function SettingsMenu({ groups, user, first }: { groups: SettingsGroup[]; user: SettingsUser; /** Rubrique montrée par l'adresse d'entrée. */ first: string }) {
  const pathname = usePathname(), items = groups.flatMap((g) => g.items);
  const on = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  // L'adresse la plus précise l'emporte : l'entrée des réglages contient toutes les autres.
  const active = [...items.map((i) => i.href), user.href].filter(on).sort((a, b) => b.length - a.length)[0] ?? first;
  const link = (key: string, href: string, body: React.ReactNode) => (
    <Link key={key} href={href} aria-current={active === href ? "page" : undefined}
      className={cn("flex min-h-10 items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[14px] leading-5 transition [&_svg]:size-[18px] [&_svg]:shrink-0", active === href ? "bg-accent-soft font-semibold text-accent-2 mk:text-mk-ink" : "font-medium text-fg-2 hover:bg-surface-2 hover:text-fg [&_svg]:text-muted")}>{body}</Link>
  );
  return (
    <nav aria-label="Réglages" className="rounded-xl border border-border bg-surface p-3 mk:shadow-[var(--shadow-soft)]">
      {link("compte", user.href, <><Avatar name={user.name} src={user.avatar} size={28} className={user.avatar ? undefined : "!bg-surface-3 !text-fg-2"} /><span className="min-w-0 flex-1 truncate">Mon compte</span></>)}
      {groups.map((g, n) => (
        <div key={g.title ?? n} className="mt-2 border-t border-border pt-2">
          {g.title ? <p className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium text-muted">{g.title}</p> : null}
          <div className="space-y-0.5">{g.items.map((i) => link(i.key, i.href, <>{i.icon}<span className="min-w-0 flex-1 truncate">{i.label}</span>{i.missing ? <MissingDot /> : null}</>))}</div>
        </div>
      ))}
    </nav>
  );
}
