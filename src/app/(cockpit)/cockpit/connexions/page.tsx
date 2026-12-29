import type { Metadata } from "next";
import { ReadError } from "@/app/(finance)/finance/_components/read-error";
import { AppleHealth } from "@/components/cockpit/apple-health";
import { BankCard, WhopCard } from "@/components/cockpit/bank";
import { ChannelsCard, ClaudeCard, Sharing } from "@/components/cockpit/connect";
import { moment, tidy } from "@/components/cockpit/format";
import { Sources } from "@/components/cockpit/sources";
import { SettingsPage } from "@/components/settings/kit";
import { appUrl } from "@/lib/cockpit/address";
import { cockpitSetup, cockpitView } from "@/lib/cockpit/load";
import { requireCockpit } from "@/lib/cockpit/session";
import { bankConfigured, bankGap } from "@/lib/finance/bank-server";
import { whopConfigured } from "@/lib/finance/whop-server";

export const metadata: Metadata = { title: "Connexions" };

const ASK = "Mets à jour mes chiffres Instagram et publicité dans mon cockpit, puis écris ma lecture du jour.";

/** Connexions : ce qui remplit le cockpit. Une carte par source, son état, et le geste utile. */
export default async function ConnexionsPage() {
  await requireCockpit();
  const [view, setup, gap] = await Promise.all([cockpitView("30"), cockpitSetup(), bankGap()]);
  if (!setup.ok) return <div className="mx-auto max-w-[760px]"><SettingsPage title="Connexions"><ReadError message={setup.message} /></SettingsPage></div>;
  const { settings, connections, channels, sharing } = setup.data, sante = connections.find((c) => c.provider === "sante") ?? null, share = sharing.others.length || sharing.opened.length || sharing.from;
  const received = sante?.last_sync_at ? [moment(sante.last_sync_at), sante.account ? tidy(sante.account) : null].filter(Boolean).join(" · ") : null;
  return (
    <div className="mx-auto max-w-[760px] space-y-10">
      <SettingsPage title="Connexions">
        <AppleHealth mine={!sharing.from?.accepted} linked={!!sante} url={`${await appUrl()}/api/cockpit/sante`} received={received} refused={sante?.last_error ? tidy(sante.last_error) : null} />
        <WhopCard whop={view.whop ?? null} keys={whopConfigured()} off={view.whop_off === true} />
        <BankCard bank={view.bank ?? null} keys={bankConfigured()} stuck={gap !== null} />
        <ClaudeCard ask={ASK} access={settings.prefs.claude_private} />
        <ChannelsCard all={channels} off={settings.prefs.accounts_off} today={view.today} />
        {share ? <Sharing {...sharing} /> : null}
      </SettingsPage>
      <Sources view={view} />
    </div>
  );
}
