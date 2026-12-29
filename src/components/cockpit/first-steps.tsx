import { Cable, ChevronRight, MoonStar, Wallet } from "lucide-react";
import { MORNING_HREF } from "@/lib/cockpit/missing";
import type { CockpitView } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { AppLink } from "./bits";

/** Les gestes qui allument ce qui manque, un par source absente. null quand tout est là. */
export function firstSteps(view: CockpitView) {
  const off = (k: string) => view.sources.some((s) => s.key === k && s.state === "absent");
  return [
    off("argent") ? (view.wealth.accounts.length ? { icon: Wallet, title: "Note tes soldes", text: "Tes comptes sont là, il leur manque un montant.", href: "/cockpit/argent" } : { icon: Wallet, title: "Ajoute tes comptes", text: "2 minutes. Tu vois ta fortune et combien de mois tu tiens.", href: "/cockpit/argent" })
      : view.metrics.liberte.missing?.href === "/cockpit/objectifs" ? { icon: Wallet, title: "Dis ce que tu dépenses par mois", text: "Un seul nombre, et tes soldes deviennent des mois de liberté.", href: "/cockpit/objectifs" } : null,
    off("sante") ? { icon: MoonStar, title: "Note ta nuit", text: "Dix secondes, là, maintenant. Tes pas, eux, peuvent arriver tout seuls.", href: MORNING_HREF } : null,
    off("instagram") || off("pub") ? { icon: Cable, title: "Relie Instagram et la pub", text: "Tu sauras ce que te coûte un lead.", href: "/cockpit/connexions#claude" } : null,
  ].filter((s) => s !== null);
}
/** Premier jour : trois gestes, présentés comme une invitation. */
export function FirstSteps({ view, className }: { view: CockpitView; className?: string }) {
  const steps = firstSteps(view);
  if (!steps.length) return null;
  return (
    <section aria-labelledby="ck-first" className={cn("flex flex-col rounded-[22px] bg-accent-soft p-5 lg:p-6", className)}>
      <h2 id="ck-first" className="text-[21px] font-semibold leading-7 tracking-[-0.015em] text-mk-strong">{steps.length > 1 ? `${["", "", "Deux", "Trois"][steps.length]} gestes pour allumer le reste` : "Un geste pour allumer le reste"}</h2>
      <ol className="mt-3 flex flex-1 flex-col justify-center gap-2">
        {steps.map((s) => (
          <li key={s.title}>
            <AppLink href={s.href} className="group flex items-center gap-3.5 rounded-2xl bg-surface px-4 py-3.5 transition hover:shadow-[var(--shadow-soft)]">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-2"><s.icon className="size-5" strokeWidth={1.9} aria-hidden /></span>
              <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold text-mk-strong">{s.title}</span><span className="block text-[14px] leading-snug text-mk-text">{s.text}</span></span>
              <ChevronRight className="size-5 shrink-0 text-mk-icon transition-transform group-hover:translate-x-0.5" aria-hidden />
            </AppLink>
          </li>
        ))}
      </ol>
    </section>
  );
}
