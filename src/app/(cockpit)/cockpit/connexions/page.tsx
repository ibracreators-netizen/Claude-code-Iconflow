import type { Metadata } from "next";
import { Bot, HeartPulse, MonitorSmartphone, PenLine, Timer, type LucideIcon } from "lucide-react";
import { ReadError } from "@/app/(finance)/finance/_components/read-error";
import { Channels, ClaudePrivate, CopyBox, HandMeasure, HealthLink, Sharing } from "@/components/cockpit/connect";
import { GoLink } from "@/components/cockpit/bits";
import { ago } from "@/components/cockpit/format";
import { Sources } from "@/components/cockpit/sources";
import { CARD } from "@/components/marketing/kit";
import { cn } from "@/lib/utils";
import { requireCockpit } from "@/lib/cockpit/session";
import { cockpitSetup, cockpitView } from "@/lib/cockpit/load";

export const metadata: Metadata = { title: "Connexions" };

function Block({ id, icon: Icon, title, children }: { id?: string; icon: LucideIcon; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className={cn(CARD, "scroll-mt-20 p-5 lg:p-6")}>
      <h2 className="flex items-center gap-3 text-[18px] font-semibold tracking-[-0.01em] text-mk-strong"><span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-2"><Icon className="size-5" strokeWidth={1.9} aria-hidden /></span>{title}</h2>
      <div className="mt-3.5 space-y-4 text-[15px] leading-relaxed text-mk-text">{children}</div>
    </section>
  );
}

/** Connexions : ce qui remplit le cockpit tout seul, ce qui se note à la main, et ce qui arrive. */
export default async function ConnexionsPage() {
  await requireCockpit();
  const [view, setup] = await Promise.all([cockpitView("30"), cockpitSetup()]);
  if (!setup.ok) return <><h1 className="sr-only">Connexions</h1><ReadError message={setup.message} /></>;
  const { settings, connections, channels, sharing } = setup.data, sante = connections.find((c) => c.provider === "sante") ?? null, share = sharing.others.length || sharing.opened.length || sharing.from;
  return (
    <div className="space-y-10">
      <h1 className="sr-only">Connexions</h1>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Block id="claude" icon={Bot} title="Claude, pour Instagram et la pub">
            <p>Claude lit tes comptes Instagram et publicitaires, puis écrit les chiffres ici. Dis-lui par exemple&nbsp;:</p>
            <CopyBox label="la phrase" text="Mets à jour mes chiffres Instagram et publicité dans mon cockpit, puis écris ma lecture du jour." />
            <p className="text-[14px] text-mk-sub">Il lui faut ton jeton, que tu crées dans Studio.</p>
            <GoLink href="/studio/parametres" className="!mt-0">Ouvrir les paramètres de Studio</GoLink>
            <div className="border-t border-mk-line pt-3"><ClaudePrivate value={settings.prefs.claude_private} /></div>
          </Block>
          {channels.length ? <Block icon={MonitorSmartphone} title="Comptes suivis"><p>Éteins un compte qui ne doit pas entrer dans tes chiffres.</p><Channels all={channels} off={settings.prefs.accounts_off} /></Block> : null}
        </div>
        <div className="space-y-4">
          <Block id="sante" icon={HeartPulse} title="Apple Santé">
            <p>{sante ? <>Relié. {sante.last_sync_at ? `Dernières mesures reçues ${ago(sante.last_sync_at)}.` : "J'attends les premières mesures."}</> : "Ton iPhone envoie chaque matin ton sommeil, ton cœur et ton activité. Il te faut l'app Health Auto Export, ou un Raccourci."}</p>
            {sante?.last_error ? <p className="text-mk-logout">{sante.last_error}</p> : null}
            <HealthLink linked={!!sante} />
          </Block>
          <Block icon={PenLine} title="Noter un chiffre à la main"><HandMeasure today={view.today} channels={channels} /></Block>
          <Block icon={Timer} title="Bientôt">
            <ul className="divide-y divide-mk-line">
              {[["Meta en direct", "Instagram et Facebook Ads se liront tout seuls, sans passer par Claude."], ["WHOOP", "Récupération, sommeil et effort, chaque matin."]].map(([name, text]) => <li key={name} className="py-2.5 first:pt-0 last:pb-0"><span className="block font-medium text-mk-strong">{name}</span><span className="block text-[14px] leading-snug text-mk-sub">{text}</span></li>)}
            </ul>
          </Block>
        </div>
      </div>
      {share ? <section aria-labelledby="ck-share"><h2 id="ck-share" className="text-[19px] font-semibold tracking-[-0.01em] text-mk-strong">Ton second compte</h2><p className="mb-3 mt-0.5 max-w-[62ch] text-[15px] leading-relaxed text-mk-text">Ce cockpit n&apos;est visible que par toi. Tu peux l&apos;ouvrir à ton autre compte administrateur.</p><div className={cn(CARD, "px-4 py-1 lg:px-5")}><Sharing {...sharing} /></div></section> : null}
      <Sources view={view} />
    </div>
  );
}
