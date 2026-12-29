import Link from "next/link";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { CARD } from "@/components/marketing/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { cn } from "@/lib/utils";
import { euros, evolution, NONE } from "../_lib/format";

/** Grille de cartes de chiffre : 2 par ligne sur téléphone, 3 ou 4 sur ordinateur (`cols`). Une carte interdite au compte ne laisse pas de trou. */
export function StatGrid({ children, cols = 4, className }: { children: React.ReactNode; cols?: 2 | 3 | 4; className?: string }) {
  return <div className={cn("grid grid-cols-2 gap-3 lg:gap-4", cols === 3 ? "lg:grid-cols-3" : cols === 4 ? "xl:grid-cols-4" : "", className)}>{children}</div>;
}

/** Largeur d'un texte de chiffres, en « em » (Inter demi-gras, chiffres tabulaires) : de quoi choisir une taille qui tient toujours. */
const widthOf = (text: string): number => [...text].reduce((w, c) => w + (/\d/.test(c) ? 0.65 : /[\s.,]/.test(c) ? 0.32 : 0.72), 0);

/**
 * Carte de chiffre. Le montant garde la même taille partout (22 px sur téléphone, 28 px sur ordinateur) et ne rétrécit que s'il
 * ne tient pas dans sa carte : jamais coupé, jamais débordant, sans mesurer l'écran.
 *   <StatGrid>
 *     <StatCard label="Encaissé" {...figure(pieces, (l) => collected(l, p).ttc)} info="Paiements reçus…" href="/finance/encaissements" />
 *     <StatCard label="Factures en retard" value="3" />
 *   </StatGrid>
 * `amount` : euros (null = « — »). `value` : autre chose qu'un montant. `detail` : un fait court (« dont 1 200,00 € en retard »),
 * jamais la règle de calcul, qui va dans `info`. `change` : évolution depuis `before` ; `than` la nomme (sinceName(période d'avant) :
 * « novembre », « le 3e trimestre ») et `good` dit quel sens est une bonne nouvelle. `error` : lecture impossible, la raison est dans l'info-bulle. `hidden` : rien (droit absent).
 */
export function StatCard({ label, amount, value, detail, info, href, change, error, hidden, tone, className }: {
  label: string; amount?: number | null; value?: string; detail?: React.ReactNode; info?: string; href?: string;
  change?: { before: number | null | undefined; than: string; good?: "up" | "down" }; error?: string; hidden?: boolean; tone?: "danger"; className?: string;
}) {
  if (hidden) return null;
  const text = value ?? euros(amount), move = change && !error ? evolution(amount, change.before) : null;
  const mood = move && move.way !== "flat" && change?.good ? (move.way === change.good ? "text-accent-2" : "text-mk-logout") : "text-mk-sub";
  const tip = error ?? info;
  return (
    <div className={cn(CARD, "relative flex min-w-0 flex-col p-3.5 transition sm:p-5", href && "hover:border-mk-input has-[a:active]:bg-surface-2", className)}>
      <div className="flex items-start justify-between gap-1.5">
        {/* Le lien couvre toute la carte ; l'info-bulle passe par-dessus. */}
        {href ? <Link href={href} aria-label={`${label} : ${error ? "lecture impossible" : text}`} className="text-[14px] font-medium leading-5 text-mk-sub after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent">{label}</Link>
          : <span className="text-[14px] font-medium leading-5 text-mk-sub">{label}</span>}
        {tip ? <InfoTip label={tip} className={cn("z-10 mt-0.5", error ? "text-mk-danger" : "text-mk-sub")} /> : null}
      </div>
      <div className="@container mt-1.5">
        {error ? <p className="flex min-h-9 items-center text-[14px] font-medium leading-5 text-mk-logout">Lecture impossible</p> : (
          <p className={cn("whitespace-nowrap text-[20px] font-semibold leading-9 tracking-[-0.01em] tabular-nums [--stat:22px] lg:[--stat:28px]", text === NONE ? "text-mk-sub" : tone === "danger" ? "text-mk-logout" : "text-mk-strong")}
            style={{ fontSize: `min(var(--stat), ${(100 / widthOf(text)).toFixed(2)}cqi)` }}>{text}</p>
        )}
      </div>
      {move ? (
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1 text-[13px] leading-5 text-mk-sub">
          <span className={cn("inline-flex items-center gap-0.5 font-medium tabular-nums", mood)}>{move.way === "up" ? <ArrowUpRight className="size-3.5" aria-hidden /> : move.way === "down" ? <ArrowDownRight className="size-3.5" aria-hidden /> : null}{move.text}</span>
          <span>depuis {change!.than}</span>
        </p>
      ) : null}
      {detail && !error ? <p className="mt-0.5 text-[13px] leading-5 text-mk-sub">{detail}</p> : null}
    </div>
  );
}
