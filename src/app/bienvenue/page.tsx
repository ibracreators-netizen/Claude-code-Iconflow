import type { Metadata } from "next";
import { homeFor } from "@/lib/permissions";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { safeNext } from "@/lib/auth/redirects";
import { cn } from "@/lib/utils";
import { PasswordForm } from "@/components/account/password-form";

type Search = { searchParams: Promise<{ next?: string }> };
export async function generateMetadata({ searchParams }: Search): Promise<Metadata> {
  return { title: (await searchParams).next === "/finance" ? { absolute: "Bienvenue · IconFlow Finance" } : "Bienvenue" };
}

/** Première connexion après une invitation : choix du mot de passe (le lien magique reste possible). */
export default async function WelcomePage({ searchParams }: Search) {
  const { next } = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");
  const home = homeFor(session.profile);
  if (!isSupabaseConfigured()) redirect(home);
  const target = next && next !== "/" ? safeNext(next, home) : home;
  const firstName = (session.profile.display_name ?? "").split(" ")[0] || null;
  const finance = session.profile.role === "finance"; // un comptable n'ouvre que Finance : il en voit déjà l'icône
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-10">
      <div className="w-full max-w-[460px] animate-rise">
        <div className="mb-8 flex items-center gap-3">
          {finance ? <Image src="/brand/finance-logo-96.png" alt="" width={36} height={36} className="rounded-full" priority />
            : <Image src="/brand/iconflow-logo-96.png" alt="" width={36} height={36} className="rounded-lg bg-[#0b100c]" priority />}
          <span className="text-lg font-semibold tracking-tight">iconflow<span className="text-accent-2">.</span>{finance ? <span className="ml-2 text-[13px] font-medium tracking-normal text-muted">Finance</span> : null}</span>
        </div>
        <h1 className="text-[28px] font-semibold tracking-[-0.03em]">{firstName ? `Bienvenue, ${firstName}.` : "Bienvenue."}</h1>
        <p className="mt-2 text-[14.5px] text-muted">Ton compte est ouvert. Choisis un mot de passe pour te reconnecter facilement ; tu pourras aussi toujours demander un lien par email.</p>
        <div className={cn("mt-7 rounded-2xl bg-surface p-5 shadow-soft hairline", finance && "[&_button]:h-11 [&_input]:h-11")}>
          <PasswordForm redirectTo={target} submitLabel="Enregistrer et entrer" />
        </div>
        <p className="mt-5 text-center text-[13px] text-muted"><Link href={target} className="relative font-medium text-accent-2 before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] hover:underline">Plus tard, entrer directement →</Link></p>
      </div>
    </main>
  );
}
