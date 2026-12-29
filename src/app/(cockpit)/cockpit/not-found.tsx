import Link from "next/link";
import { FileQuestionMark } from "lucide-react";
import { FinanceState } from "@/app/(finance)/finance/_components/state";
import { BTN } from "@/components/marketing/kit";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Adresse inconnue : la barre et les onglets restent là. */
export default function CockpitNotFound() {
  return <FinanceState icon={FileQuestionMark} title="Cette page n'existe pas" actions={<Link href="/cockpit" className={cn(buttonVariants(), BTN)}>Retour au cockpit</Link>}>Le lien est peut-être périmé.</FinanceState>;
}
