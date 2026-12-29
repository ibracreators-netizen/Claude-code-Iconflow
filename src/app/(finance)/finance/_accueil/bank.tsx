import Link from "next/link";
import { ChevronRight, CreditCard, Landmark } from "lucide-react";
import { CARD } from "@/components/marketing/kit";
import { cn } from "@/lib/utils";
import { euros, NONE, plural } from "../_lib/format";
import type { BankView, WhopView } from "../_lib/load";
import { money, readMoment, whopFigures } from "../_lib/transfers";

/** L'argent sur le compte de l'agence, là, maintenant : il ne dépend pas de la période choisie, il passe donc avant elle. */
export function BankStrip({ view: { summary: s }, open: n, href }: { view: BankView; /** Virements qui attendent leur facture. */ open: number; href: string | null }) {
  const late = !!s?.error, name = s?.label ?? "Airwallex";
  if (!s?.balance && !n) return null; // relié, pas encore lu : rien à dire ici, les Réglages le suivent
  const sub = s?.readAt ? `${late ? "Dernier relevé" : "Relevé"} ${readMoment(s.readAt, true)}` : null;
  const others = s?.others.length ? `et ${s.others.map((o) => money(o.amount, o.currency)).join(", ")}` : null;
  return (
    <section aria-label={`Compte ${name}`} className={cn(CARD, "relative flex items-center gap-3.5 px-4 py-3.5 transition sm:px-5", href && "hover:border-mk-input has-[a:active]:bg-surface-2")}>
      <span className="hidden size-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-2 sm:flex"><Landmark className="size-[21px]" strokeWidth={1.8} aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium leading-5 text-mk-sub">Solde {name}</p>
        {s?.balance ? <p className="text-[22px] font-semibold leading-8 tracking-[-0.01em] text-mk-strong tabular-nums lg:text-[24px]">{euros(s.balance.amount)}</p> : null}
        {others || sub ? <p className={cn("text-[13px] leading-5 tabular-nums", late ? "text-mk-warn-strong" : "text-mk-sub")}>{[others, sub].filter(Boolean).join(" · ")}</p> : null}
      </div>
      {n ? <span className="inline-flex h-8 shrink-0 items-center rounded-full bg-mk-warn-soft px-3 text-[14px] font-medium text-mk-warn-strong"><span className="sm:hidden">{n} à rattacher</span><span className="hidden sm:inline">{plural(n, "virement à rattacher", "virements à rattacher")}</span></span> : null}
      {href ? <Link href={href} aria-label={n ? `${plural(n, "virement à rattacher", "virements à rattacher")} : ouvrir` : `Voir les virements ${name}`} className="-ml-1.5 shrink-0 rounded-[6px] after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent"><ChevronRight className="size-5 text-mk-icon" aria-hidden /></Link> : null}
    </section>
  );
}

/** Whop, à côté du solde : ce que les clients ont payé ce mois-ci, et ce qui attend sa facture. */
export function WhopStrip({ view: { summary: s }, open: n, href }: { view: WhopView; /** Paiements qui attendent leur facture. */ open: number; href: string | null }) {
  if (!s || (!s.readAt && !s.error)) return null; // relié, pas encore lu : les Réglages le suivent
  return (
    <section aria-label="Whop" className={cn(CARD, "relative flex items-center gap-3.5 px-4 py-3.5 transition sm:px-5", href && "hover:border-mk-input has-[a:active]:bg-surface-2")}>
      <span className="hidden size-11 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-2 sm:flex"><CreditCard className="size-[21px]" strokeWidth={1.8} aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-medium leading-5 text-mk-sub">Whop ce mois-ci</p>
        <p className="text-[22px] font-semibold leading-8 tracking-[-0.01em] text-mk-strong tabular-nums lg:text-[24px]">{s.readAt ? whopFigures(s.month).paid : NONE}</p>
        {s.error ? <p className="text-[13px] leading-5 text-mk-warn-strong">{s.error}</p> : null}
      </div>
      {n ? <span className="inline-flex h-8 shrink-0 items-center rounded-full bg-mk-warn-soft px-3 text-[14px] font-medium text-mk-warn-strong"><span className="sm:hidden">{n} à rattacher</span><span className="hidden sm:inline">{plural(n, "paiement à rattacher", "paiements à rattacher")}</span></span> : null}
      {href ? <Link href={href} aria-label={n ? `${plural(n, "paiement Whop à rattacher", "paiements Whop à rattacher")} : ouvrir` : "Voir les paiements Whop"} className="-ml-1.5 shrink-0 rounded-[6px] after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent"><ChevronRight className="size-5 text-mk-icon" aria-hidden /></Link> : null}
    </section>
  );
}
