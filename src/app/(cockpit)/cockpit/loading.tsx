/** Écran de chargement du Cockpit : la même silhouette que la page, un anneau gris à la place du score. */
export default function CockpitLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">Chargement…</span>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
        <div className="ck-panel flex h-[540px] items-start justify-center rounded-[22px] pt-16 lg:h-[380px] lg:items-center lg:justify-start lg:pl-7 lg:pt-0"><span className="size-[196px] animate-pulse rounded-full border-[17px] border-white/10" /></div>
        <div className="skeleton h-64 !rounded-[22px] lg:h-full" />
      </div>
      <div className="skeleton mt-10 h-8 w-56" />
      <div className="skeleton h-80 !rounded-xl" />
    </div>
  );
}
