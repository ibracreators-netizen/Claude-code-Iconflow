/** Écran de chargement de Finance : affiché dès le clic, pendant que la page se prépare. */
export default function FinanceLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">Chargement…</span>
      <div className="skeleton h-7 w-44" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-[108px] !rounded-xl" />)}
      </div>
      <div className="skeleton h-72 !rounded-xl" />
    </div>
  );
}
