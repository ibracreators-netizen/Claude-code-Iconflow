import type { Metadata } from "next";
import { Bot, HeartPulse, Landmark, MonitorSmartphone, PenLine, Timer, type LucideIcon } from "lucide-react";
import { ReadError } from "@/app/(finance)/finance/_components/read-error";
import { AppleHealth } from "@/components/cockpit/apple-health";
import { Channels, ClaudePrivate, CopyBox, HandMeasure, Sharing } from "@/components/cockpit/connect";
import { BankLink } from "@/components/cockpit/bank";
import { GoLink } from "@/components/cockpit/bits";
import { moment, tidy } from "@/components/cockpit/format";
import { Sources } from "@/components/cockpit/sources";
import { CARD } from "@/components/marketing/kit";
import type { Connection } from "@/lib/cockpit/types";
import { cn } from "@/lib/utils";
import { bankConfigured, bankGap } from "@/lib/finance/bank-server";
import { appUrl } from "@/lib/cockpit/address";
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

/** Où en est le lien avec l'iPhone, en une phrase : ce qui est arrivé, ce qui a été refusé, ou pourquoi rien ne vient. */
function HealthState({ link }: { link: Connection | null }) {
  if (!link) return <p>Ton iPhone compte déjà tes pas. Pour qu&apos;ils arrivent ici tout seuls, il te faut une clé, puis un Raccourci gratuit. Compte 5 minutes.</p>;
  const { last_sync_at: ok, last_error: no, account: got } = link;
  return (
    <div className="space-y-1.5">
      {no ? <p data-zone="rouge" className="rounded-xl bg-(--z-soft) px-3.5 py-2.5 text-mk-strong"><b className="font-semibold">Dernier envoi refusé{link.updated_at ? ` ${moment(link.updated_at)}` : ""}.</b> {tidy(no)}</p> : null}
      {ok ? <p className={no ? "text-[14px] text-mk-sub" : undefined}>{no ? "Le dernier bien reçu" : <b className="font-semibold text-mk-strong">Dernier envoi reçu</b>} {moment(ok)}{got ? tidy(` : ${got}`) : ""}.</p>
        : no ? null : <p><b className="font-semibold text-mk-strong">Rien n&apos;est encore arrivé.</b> Si tu as déjà lancé un envoi, deux causes possibles : ton iPhone était verrouillé, ou la clé est mal collée.</p>}
    </div>
  );
}

/** Connexions : ce qui remplit le cockpit tout seul, ce qui se note à la main, et ce qui arrive. */
export default async function ConnexionsPage() {
  await requireCockpit();
  const [view, setup, gap] = await Promise.all([cockpitView("30"), cockpitSetup(), bankGap()]);
  if (!setup.ok) return <><h1 className="sr-only">Connexions</h1><ReadError message={setup.message} /></>;
  const { settings, connections, channels, sharing } = setup.data, sante = connections.find((c) => c.provider === "sante") ?? null, share = sharing.others.length || sharing.opened.length || sharing.from;
  return (
    <div className="space-y-10">
      <h1 className="sr-only">Connexions</h1>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Block id="sante" icon={HeartPulse} title="Apple Santé">
            <HealthState link={sante} />
            <AppleHealth mine={!sharing.from?.accepted} linked={!!sante} url={`${await appUrl()}/api/cockpit/sante`} />
          </Block>
          <Block icon={PenLine} title="Noter un chiffre à la main"><HandMeasure today={view.today} channels={channels} /></Block>
        </div>
        <div className="space-y-4">
          <Block id="airwallex" icon={Landmark} title="Airwallex"><BankLink bank={view.bank ?? null} keys={bankConfigured()} stuck={gap !== null} /></Block>
          <Block id="claude" icon={Bot} title="Claude, pour Instagram et la pub">
            <p>Claude lit tes comptes Instagram et publicitaires, puis écrit les chiffres ici. Dis-lui par exemple&nbsp;:</p>
            <CopyBox label="la phrase" text="Mets à jour mes chiffres Instagram et publicité dans mon cockpit, puis écris ma lecture du jour." />
            <p className="text-[14px] text-mk-sub">Il lui faut ton jeton, que tu crées dans Studio.</p>
            <GoLink href="/studio/parametres" className="!mt-0">Ouvrir les paramètres de Studio</GoLink>
            <div className="border-t border-mk-line pt-3"><ClaudePrivate value={settings.prefs.claude_private} /></div>
          </Block>
          {channels.length ? <Block icon={MonitorSmartphone} title="Comptes suivis"><p>Éteins un compte qui ne doit pas entrer dans tes chiffres.</p><Channels all={channels} off={settings.prefs.accounts_off} /></Block> : null}
          <Block icon={Timer} title="Bientôt"><p><span className="font-medium text-mk-strong">Meta en direct.</span> Instagram et Facebook Ads se liront tout seuls, sans passer par Claude.</p></Block>
        </div>
      </div>
      {share ? <section aria-labelledby="ck-share"><h2 id="ck-share" className="text-[19px] font-semibold tracking-[-0.01em] text-mk-strong">Ton second compte</h2><p className="mb-3 mt-0.5 max-w-[62ch] text-[15px] leading-relaxed text-mk-text">{sharing.from?.accepted ? "Tu regardes le cockpit d'un autre compte. Tu peux revenir au tien quand tu veux." : "Ce cockpit n'est visible que par toi. Tu peux l'ouvrir à ton autre compte administrateur."}</p><div className={cn(CARD, "px-4 py-1 lg:px-5")}><Sharing {...sharing} /></div></section> : null}
      <Sources view={view} />
    </div>
  );
}
