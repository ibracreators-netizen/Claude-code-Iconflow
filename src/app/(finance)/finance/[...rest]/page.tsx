import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BTN } from "@/components/marketing/kit";
import { buttonVariants } from "@/components/ui/button";
import { financeNav } from "@/components/layout/nav";
import { financeSession } from "@/lib/finance/session";
import type { ModuleKey } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { FinanceState } from "../_components/state";

type Props = { params: Promise<{ rest: string[] }> };
/** Page du menu dont l'écran n'est pas encore livré : /finance/factures, et ce qui est en dessous. */
const coming = async (params: Props["params"]) => { const href = `/finance/${(await params).rest[0]}`; return financeNav.flatMap((g) => g.items).find((i) => i.href === href); };

export async function generateMetadata({ params }: Props): Promise<Metadata> { return { title: (await coming(params))?.label ?? "Page introuvable" }; }

/**
 * Toute adresse inconnue sous /finance : « Cette page n'existe pas », dans le cadre de Finance (et non l'écran général). Un
 * écran du menu pas encore livré dit qu'il arrive ; dès que sa vraie page existe, c'est elle qui s'ouvre.
 */
export default async function UnknownPage({ params }: Props) {
  const item = await coming(params);
  await financeSession(item?.module as ModuleKey | undefined);
  if (!item) notFound();
  return (
    <FinanceState icon={item.icon} title={item.label} actions={<Link href="/finance" className={cn(buttonVariants(), BTN)}>Retour à l&apos;accueil</Link>}>
      Cet écran est en préparation. Il apparaîtra ici dès qu&apos;il est prêt.
    </FinanceState>
  );
}
