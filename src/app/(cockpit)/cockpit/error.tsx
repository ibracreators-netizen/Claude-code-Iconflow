"use client";
import * as React from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { BTN, BTN_LIGHT } from "@/components/marketing/kit";
import { Button, buttonVariants } from "@/components/ui/button";
import { explainInfra, parseInfraDigest } from "@/lib/infra-errors";
import { cn } from "@/lib/utils";
import { FinanceState } from "@/app/(finance)/finance/_components/state";

/**
 * Une page du Cockpit n'a pas pu s'afficher : on le dit simplement, le reste de l'application marche toujours. Jamais de
 * zéro ni de liste vide à la place d'une lecture ratée. Le détail, replié, sert à celui qui gère la base.
 */
export default function CockpitError({ error, retry }: { error: unknown; retry: () => void }) {
  React.useEffect(() => { console.error(error); }, [error]);
  const digest = (error as { digest?: unknown } | null)?.digest;
  const reference = typeof digest === "string" ? digest : null;
  const infra = parseInfraDigest(reference);
  const cause = infra ? explainInfra(infra) : null;
  return (
    <FinanceState icon={TriangleAlert} title="Cette page n'a pas pu s'afficher" actions={<>
      <Button className={BTN} onClick={() => retry()}>Réessayer</Button>
      <Link href="/cockpit" className={cn(buttonVariants({ variant: "outline" }), BTN_LIGHT)}>Retour au cockpit</Link>
    </>}>
      <p>Réessaie dans un instant. Si ça continue, ouvre le détail ci-dessous : il dit quoi vérifier.</p>
      {cause || reference ? (
        <details className="mt-3 text-[13px]">
          <summary className="inline-flex min-h-10 cursor-pointer items-center rounded-lg px-2 font-medium text-mk-text">Voir le détail</summary>
          <div className="mt-1 space-y-1.5 rounded-xl bg-mk-chip px-4 py-3 text-left text-mk-text [overflow-wrap:anywhere]">
            {cause ? <><p className="font-semibold text-mk-strong">{cause.title}</p><p>{cause.description}</p><ol className="list-decimal space-y-1 pl-4">{cause.steps.map((s) => <li key={s}>{s}</li>)}</ol></> : null}
            <p>Référence&nbsp;: <span className="font-mono">{reference}</span></p>
          </div>
        </details>
      ) : null}
    </FinanceState>
  );
}
