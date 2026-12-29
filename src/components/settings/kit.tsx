import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { InfoTip } from "@/components/shared/info-tip";
import { cn } from "@/lib/utils";

/*
 * Réglages : les mêmes dans toutes les applications. Une rubrique par page, des cartes de lignes « nom · réglage ». Le nom se suffit : pas de
 * phrase d'explication sous un titre ou un champ. Ce qui ne se devine pas tient dans une info-bulle (`tip`), et ce qui manque se voit sur sa
 * ligne. Couleurs communes à Studio, à l'espace client, à Marketing, à Finance et au Cockpit.
 */

/** Une rubrique : son titre, son action éventuelle, ses cartes. Sur téléphone, l'en-tête de l'application donne déjà le titre. */
export function SettingsPage({ title, action, fab, wide, back, children }: { title: string; action?: React.ReactNode; /** Téléphone : le bouton + flottant remplace l'action. */ fab?: boolean; /** Un tableau : toute la largeur. */ wide?: boolean; /** Téléphone, hors Marketing, Finance et Cockpit (leur en-tête l'a déjà) : retour à la liste. */ back?: string; children: React.ReactNode }) {
  return (
    <div className={cn("w-full", !wide && "max-w-[760px]")}>
      <div className={cn("mb-4 flex min-h-10 items-center justify-between gap-4 lg:mb-5", (!action || fab) && "mk:max-lg:mb-0 mk:max-lg:min-h-0")}>
        {back ? <Link href={back} aria-label="Réglages" className="-ml-2 -mr-2 inline-flex size-10 shrink-0 items-center justify-center rounded-full text-fg-2 transition hover:bg-surface-2 mk:hidden lg:hidden"><ArrowLeft className="size-5" aria-hidden /></Link> : null}
        <h1 className="min-w-0 flex-1 text-[22px] font-semibold tracking-[-0.01em] text-fg mk:max-lg:sr-only">{title}</h1>
        {action ? <div className={cn("flex shrink-0 items-center gap-2 max-lg:ml-auto", fab && "max-lg:hidden")}>{action}</div> : null}
      </div>
      <div className="space-y-4 lg:space-y-5">{children}</div>
    </div>
  );
}

/** Carte de lignes. `title` : seulement quand une rubrique en a plusieurs. */
export function SettingsCard({ title, status, action, children, className, id }: { title?: React.ReactNode; status?: React.ReactNode; action?: React.ReactNode; children?: React.ReactNode; className?: string; id?: string }) {
  const filled = React.Children.toArray(children).length > 0;
  return (
    <section id={id} className={cn("scroll-mt-20 rounded-xl border border-border bg-surface mk:shadow-[var(--shadow-soft)]", className)}>
      {title || action ? (
        <div className={cn("flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 sm:px-5", filled && "border-b border-border")}>
          <h2 className="flex min-w-0 flex-wrap items-center gap-2.5 text-[15px] font-semibold text-fg">{title}{status}</h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const ROW = "border-t border-border px-4 first:border-t-0 sm:px-5";
/**
 * Une ligne. Par défaut, le réglage reste à droite du nom (valeur, interrupteur, bouton). `field` : un champ, en face du nom sur ordinateur et
 * dessous sur téléphone. `missing` : à remplir.
 */
export function SettingsRow({ label, tip, missing, field, htmlFor, children, className }: { label: React.ReactNode; tip?: string; missing?: boolean; field?: boolean; htmlFor?: string; children?: React.ReactNode; className?: string }) {
  const Name = htmlFor ? "label" : "span";
  return (
    <div className={cn(ROW, field ? "py-3.5 sm:grid sm:grid-cols-[176px_minmax(0,1fr)] sm:items-center sm:gap-6 lg:py-2.5" : "flex min-h-14 items-center justify-between gap-4 py-2.5", className)}>
      <span className="flex min-w-0 items-center gap-2 text-[15px] font-medium text-fg lg:text-[14px]">
        <Name {...(htmlFor ? { htmlFor } : {})} className="min-w-0">{label}</Name>
        {tip ? <InfoTip label={tip} /> : null}
        {missing ? <MissingDot /> : null}
      </span>
      {field ? <div className="mt-2 min-w-0 sm:mt-0">{children}</div> : <div className="flex min-w-0 items-center justify-end gap-2 text-right text-[15px] text-muted [overflow-wrap:anywhere] lg:text-[14px]">{children}</div>}
    </div>
  );
}
/** « À compléter » : un point orange, dit en toutes lettres à qui ne le voit pas. */
export function MissingDot() { return <span title="À compléter" className="size-2 shrink-0 rounded-full bg-warning"><span className="sr-only">À compléter</span></span>; }

/** Ligne qui mène ailleurs, avec sa valeur actuelle. */
export function SettingsLink({ href, label, value, external, className }: { href: string; label: React.ReactNode; value?: React.ReactNode; external?: boolean; className?: string }) {
  const cls = cn(ROW, "flex min-h-14 items-center justify-between gap-4 py-2.5 text-[15px] transition hover:bg-surface-2/70 first:rounded-t-xl last:rounded-b-xl lg:text-[14px]", className);
  const body = <><span className="min-w-0 font-medium text-fg">{label}</span><span className="flex min-w-0 items-center gap-1.5 text-right text-muted">{value}<ChevronRight className="size-[18px] shrink-0" aria-hidden /></span></>;
  return external ? <a href={href} className={cls}>{body}</a> : <Link href={href} className={cls}>{body}</Link>;
}

/** Texte de champ commun : 48 px et 16 px sur téléphone (iOS ne zoome pas), 40 px et 14 px sur ordinateur. */
export const SETTINGS_FIELD = "w-full rounded-[10px] border border-border-strong bg-surface px-3.5 text-[16px] text-fg outline-none transition placeholder:text-muted-2 focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:border-border disabled:bg-surface-2 disabled:text-muted lg:rounded-[8px] lg:px-3 lg:text-[14px]";
/** Boutons d'une ligne, à la bonne taille partout. À poser sur <Button variant="outline">. */
export const SETTINGS_BUTTON = "h-10 rounded-[8px] px-3.5 text-[14px] lg:h-9";
