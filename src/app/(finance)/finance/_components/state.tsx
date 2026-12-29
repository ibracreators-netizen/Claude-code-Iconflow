import type { LucideIcon } from "lucide-react";

/** Écran « rien à montrer » de Finance (page introuvable, erreur), au centre de la page, dans le cadre de l'application. */
export function FinanceState({ icon: Icon, title, children, actions }: { icon: LucideIcon; title: string; children: React.ReactNode; actions: React.ReactNode }) {
  return (
    <div className="mx-auto flex min-h-[56vh] w-full max-w-md flex-col items-center justify-center py-8 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-mk-chip text-mk-icon"><Icon className="size-6" strokeWidth={1.7} aria-hidden /></span>
      <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.01em] text-mk-strong">{title}</h1>
      <div className="mt-1.5 text-[15px] leading-relaxed text-mk-sub text-balance">{children}</div>
      <div className="mt-6 flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:justify-center">{actions}</div>
    </div>
  );
}
