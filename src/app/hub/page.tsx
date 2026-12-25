import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/session";
import { openSpaces } from "@/lib/marketing/spaces";
import { homeFor, type Space } from "@/lib/permissions";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Ibra Group" };

const DESC: Record<Space, string> = {
  studio: "Clients, briefs, livrables, Brain, documents, facturation.",
  marketing: "CRM, équipe commerciale, KPI de closing et acquisition.",
  finance: "Ventes signées, factures, encaissements, dépenses et TVA.",
  cockpit: "Ton agence, ta santé et ton argent perso, en un seul score.",
};
/** Phrase d'accueil selon le nombre d'applications ouvertes au compte. */
const INTRO: Record<number, string> = {
  1: "Ton espace est prêt.",
  2: "Deux espaces, un seul compte. Choisis par où commencer.",
  3: "Trois espaces, un seul compte. Choisis par où commencer.",
  4: "Quatre espaces, un seul compte. Choisis par où commencer.",
};

/** Choix de l'application, pour l'équipe de l'agence. Un client, un commercial ou un comptable n'en a qu'une : il y va directement. */
export default async function HubPage({ searchParams }: { searchParams: Promise<{ refuse?: string }> }) {
  const [session, { refuse }] = await Promise.all([getSession(), searchParams]);
  if (!session) redirect("/login");
  const { profile } = session;
  if (profile.role === "client") redirect("/app");
  const spaces = openSpaces(profile);
  // Commercial ou comptable à qui il ne reste aucune page : on le dit ici (le renvoyer chez lui tournerait en boucle).
  if (profile.role !== "agency" && spaces.length) redirect(homeFor(profile));
  const first = (profile.display_name ?? "").trim().split(" ")[0];
  const has = (space: Space) => spaces.some((s) => s.space === space);

  return (
    <main className="min-h-dvh bg-bg">
      <div className={cn("mx-auto w-full px-5 py-16 sm:py-24", spaces.length === 3 ? "max-w-5xl" : "max-w-3xl")}>
        <div className="mb-10">
          <div className="text-[26px] font-semibold tracking-[-0.035em] text-fg">iconflow<span className="text-accent-2">.</span></div>
          <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">Ibra Group</p>
          <h1 className="mt-4 text-[28px] font-semibold tracking-tight text-fg sm:text-[34px]">Bonjour{first ? ` ${first}` : ""}. {spaces.length ? "Où va-t-on ?" : "Aucune page n'est ouverte pour toi."}</h1>
          <p className="mt-2 text-[15px] text-muted">{INTRO[spaces.length] ?? "Demande à l'administrateur de l'agence de t'ouvrir les pages dont tu as besoin, puis reviens ici."}</p>
        </div>
        {spaces.length ? (
          <div className={cn("grid gap-4 sm:grid-cols-2", spaces.length === 3 && "lg:grid-cols-3")}>
            {spaces.map((s) => (
              <a key={s.href} href={s.href} className="card group flex gap-4 p-5 transition hover:border-border-strong hover:shadow-pop sm:flex-col sm:gap-3 sm:p-6">
                <Image src={s.icon} alt="" width={48} height={48} className="size-12 shrink-0 rounded-[13px] shadow-soft" priority />
                <span className="flex min-w-0 flex-1 flex-col gap-1 sm:gap-3">
                  <span className="text-[17px] font-semibold tracking-tight">IconFlow {s.label}</span>
                  <span className="text-[13.5px] leading-relaxed text-muted">{DESC[s.space]}</span>
                  <span className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-accent-2 sm:mt-auto sm:pt-2">Ouvrir <ArrowRight className="size-3.5 transition group-hover:translate-x-0.5" /></span>
                </span>
              </a>
            ))}
          </div>
        ) : <form action="/auth/signout" method="post"><button type="submit" className={buttonVariants({ variant: "secondary", size: "lg" })}>Se déconnecter</button></form>}
        {refuse === "finance" && !has("finance") ? <p className="mt-6 text-[12.5px] text-muted">IconFlow Finance est réservé à l&apos;administrateur et au comptable de l&apos;agence.</p>
          : refuse === "cockpit" && !has("cockpit") ? <p className="mt-6 text-[12.5px] text-muted">IconFlow Cockpit est personnel : seul l&apos;administrateur de l&apos;agence y entre.</p>
          : profile.role === "agency" && !has("marketing") ? <p className="mt-6 text-[12.5px] text-muted-2">L&apos;espace Marketing n&apos;est pas activé pour ton compte. Un administrateur peut l&apos;accorder dans Équipe &amp; accès.</p> : null}
      </div>
    </main>
  );
}
