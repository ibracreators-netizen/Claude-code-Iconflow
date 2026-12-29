import { ArrowUpRight, CreditCard, Landmark } from "lucide-react";
import { CARD, Pill } from "@/components/marketing/kit";
import { SettingsCard, SettingsLink, SettingsRow } from "@/components/settings/kit";
import { InfoTip } from "@/components/shared/info-tip";
import { BANK_GUIDE_HREF, isStale, needsHand, whopHand, whopPaid } from "@/lib/cockpit/bank";
import type { CockpitView } from "@/lib/cockpit/types";
import { eur } from "@/lib/cockpit/words";
import { cn } from "@/lib/utils";
import { AppLink } from "./bits";
import { moment, NONE, tidy } from "./format";

/* Le compte de l'agence relié (Airwallex) : une ligne dans la chaîne, une ligne dans Mon argent, une carte dans Connexions. */

type Linked = NonNullable<CockpitView["bank"]>;
export const AGENCY_NOTE = "Il sert à la trésorerie. Il n'entre pas dans ta fortune.";
const other = (o: Linked["others"][number]) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: o.currency, maximumFractionDigits: 0 }).format(o.amount);
const balanceText = (b: Linked) => (b.balance ? eur(b.balance.amount) : NONE);

/**
 * Étape « Encaisser » : seulement quand elle apprend quelque chose. Un virement attend un geste, la banque en a repris un, le
 * relevé a vieilli, ou la trésorerie ne se calcule pas encore (le solde, lui, se connaît). Sinon, la trésorerie dit déjà tout.
 */
export function bankInChain(view: CockpitView): Linked | null {
  const b = view.bank;
  return b && (needsHand(b) || view.metrics.treso.value === null || isStale(b, view.today)) ? b : null;
}
export function BankRow({ bank, className }: { bank: Linked; className?: string }) {
  const fix = bank.taken + bank.changed > 0, act = needsHand(bank);
  return (
    // Un paiement repris ou baissé par la banque est à corriger : orange. De l'argent qui attend sa facture est une bonne nouvelle : vert.
    <AppLink href={bank.href} data-zone={fix ? "orange" : undefined} className={cn("group block rounded-xl transition hover:bg-mk-chip/70 active:bg-mk-chip", fix ? "bg-(--z-soft) hover:bg-(--z-soft)" : act && "bg-accent-soft hover:bg-accent-soft", className)}>
      <span className="flex min-h-7 items-center justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[14px] font-medium leading-5 text-mk-text"><Landmark className={cn("size-4 shrink-0", fix ? "text-(--z-ink)" : "text-accent-2")} strokeWidth={2} aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{bank.label}</span></span>
        <span className="whitespace-nowrap text-[18px] font-semibold leading-7 tracking-[-0.01em] text-mk-strong tabular-nums">{balanceText(bank)}</span>
      </span>
      <span className="flex items-end justify-between gap-2 text-pretty text-[14.5px] leading-[1.45] text-mk-text"><span className={act ? "text-mk-strong" : undefined}>{tidy(bank.says)}</span>{act ? <ArrowUpRight className={cn("mb-0.5 size-4 shrink-0", fix ? "text-(--z-ink)" : "text-accent-2")} aria-hidden /> : null}</span>
    </AppLink>
  );
}

/** Quand le relevé a été lu, ou ce qui l'empêche. */
const state = (b: Linked) => (b.readAt ? `Relié, lu ${moment(b.readAt)}` : "Relié, premier relevé attendu");
/** Mon argent : en tête des comptes de l'agence. Il se lit tout seul, donc rien à modifier : un toucher ouvre ses virements. */
export function BankAccount({ bank }: { bank: Linked }) {
  return (
    <AppLink href={bank.href} className="flex min-h-[64px] items-center gap-3 px-4 py-3 transition hover:bg-mk-chip/70 active:bg-mk-chip">
      <span className="min-w-0 flex-1">
        <span className="block text-[16px] font-medium leading-5 text-mk-strong [overflow-wrap:anywhere]">{bank.label}</span>
        <span className="block text-[13px] leading-5 text-mk-sub">{state(bank)}{bank.others.length ? `. Aussi ${bank.others.map(other).join(", ")}` : ""}</span>
        {bank.error ? <span data-zone="orange" className="block text-[13px] leading-5 text-(--z-ink)">{tidy(bank.error)}</span> : null}
      </span>
      <span className="shrink-0 whitespace-nowrap text-[17px] font-semibold text-mk-strong tabular-nums">{balanceText(bank)}</span>
      <ArrowUpRight className="size-5 shrink-0 text-mk-icon" aria-hidden />
    </AppLink>
  );
}
/** Le même, seul : avant le premier compte personnel. */
export function BankOnly({ bank }: { bank: Linked }) {
  return <section><h2 className="mb-2 flex items-center gap-2 text-[16px] font-semibold text-mk-strong">Compte de l&apos;agence<InfoTip label={AGENCY_NOTE} /></h2><div className={cn(CARD, "overflow-hidden")}><BankAccount bank={bank} /></div></section>;
}

/** Connexions : relié (et depuis quand), ou le chemin vers Finance, où il se relie. `keys` : les clés sont posées, même si rien n'est encore arrivé. `stuck` : elles ne peuvent pas encore servir. */
export function BankCard({ bank, keys, stuck }: { bank: Linked | null; keys: boolean; stuck: boolean }) {
  const on = !!bank || keys, bad = stuck || !!bank?.error;
  return (
    <SettingsCard id="airwallex" title="Airwallex" status={!on ? <Pill>À relier</Pill> : bad ? <Pill tone="warn">À corriger</Pill> : bank?.readAt ? <Pill tone="success">Relié</Pill> : <Pill>Premier relevé en cours</Pill>}>
      {bank ? <SettingsRow label="Solde"><span className="font-medium text-fg tabular-nums">{balanceText(bank)}</span></SettingsRow> : null}
      {bank ? <SettingsRow label="Dernier relevé">{bank.error ? <span className="text-warning">{tidy(bank.error)}</span> : bank.readAt ? moment(bank.readAt) : "Aucun"}</SettingsRow> : null}
      <SettingsLink label="Réglages" value="Dans Finance" href={BANK_GUIDE_HREF} external />
    </SettingsCard>
  );
}

/* Whop : la même ligne et la même carte. Toujours montrée dans la chaîne : c'est là que les clients paient. */

type Sold = NonNullable<CockpitView["whop"]>;
const paidText = (w: Sold) => (w.readAt ? whopPaid(w.month) : NONE);
export function WhopRow({ whop, className }: { whop: Sold; className?: string }) {
  const fix = whop.taken + whop.changed + whop.dispute > 0, act = whopHand(whop);
  return (
    <AppLink href={whop.href} data-zone={fix ? "orange" : undefined} className={cn("group block rounded-xl transition hover:bg-mk-chip/70 active:bg-mk-chip", fix ? "bg-(--z-soft) hover:bg-(--z-soft)" : act && "bg-accent-soft hover:bg-accent-soft", className)}>
      <span className="flex min-h-7 items-center justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[14px] font-medium leading-5 text-mk-text"><CreditCard className={cn("size-4 shrink-0", fix ? "text-(--z-ink)" : "text-accent-2")} strokeWidth={2} aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">Whop ce mois-ci</span></span>
        <span className="text-right text-[18px] font-semibold leading-7 tracking-[-0.01em] text-mk-strong tabular-nums">{paidText(whop)}</span>
      </span>
      <span className="flex items-end justify-between gap-2 text-pretty text-[14.5px] leading-[1.45] text-mk-text"><span className={act ? "text-mk-strong" : undefined}>{tidy(whop.says)}</span>{act ? <ArrowUpRight className={cn("mb-0.5 size-4 shrink-0", fix ? "text-(--z-ink)" : "text-accent-2")} aria-hidden /> : null}</span>
    </AppLink>
  );
}
/** Connexions : relié (et ce qu'on y a payé ce mois-ci), ou le chemin vers Finance, où il se relie. */
export function WhopCard({ whop, keys, off }: { whop: Sold | null; /** Une clé est posée. */ keys: boolean; /** Tous ses comptes sont éteints dans Finance. */ off: boolean }) {
  return (
    <SettingsCard id="whop" title="Whop" status={off ? <Pill>Éteint</Pill> : !whop && !keys ? <Pill>À relier</Pill> : whop?.error ? <Pill tone="warn">À corriger</Pill> : whop?.readAt ? <Pill tone="success">Relié</Pill> : <Pill>Première lecture en cours</Pill>}>
      {whop?.readAt ? <SettingsRow label="Payé ce mois-ci"><span className="font-medium text-fg tabular-nums">{paidText(whop)}</span></SettingsRow> : null}
      {whop?.error ? <SettingsRow label="Dernière lecture"><span className="text-warning">{tidy(whop.error)}</span></SettingsRow> : whop?.readAt ? <SettingsRow label="Dernière lecture">{moment(whop.readAt)}</SettingsRow> : null}
      <SettingsLink label="Réglages" value="Dans Finance" href={`${BANK_GUIDE_HREF}#whop`} external />
    </SettingsCard>
  );
}
