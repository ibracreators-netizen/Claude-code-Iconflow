import Link from "next/link";
import { FileQuestionMark } from "lucide-react";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { buttonVariants } from "@/components/ui/button";
import { FINANCE_APPS_HREF } from "@/components/layout/nav";
import { cn } from "@/lib/utils";
import { FinanceState } from "./_components/state";

/** Adresse inconnue, ou élément supprimé : la barre et les onglets restent là. */
export default function FinanceNotFound() {
  return (
    <FinanceState icon={FileQuestionMark} title="Cette page n'existe pas" actions={<>
      <Link href="/finance" className={cn(buttonVariants(), BTN)}>Retour à l&apos;accueil</Link>
      <Link href={FINANCE_APPS_HREF} className={cn(buttonVariants({ variant: "outline" }), BTN_LIGHT)}>Voir toutes les pages</Link>
    </>}>
      Le lien est peut-être périmé, ou l&apos;élément a été supprimé.
    </FinanceState>
  );
}
