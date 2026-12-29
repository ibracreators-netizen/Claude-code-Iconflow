import type { Metadata } from "next";
import { AccountList, MonthlySpend, PaidToMe, StarterAccounts } from "@/components/cockpit/accounts";
import { BankOnly } from "@/components/cockpit/bank";
import { BalancesButton } from "@/components/cockpit/balances";
import { valueText } from "@/components/cockpit/format";
import { Outages } from "@/components/cockpit/sources";
import { Panel } from "@/components/marketing/kit";
import { requireCockpit } from "@/lib/cockpit/session";
import { cockpitSetup, cockpitView } from "@/lib/cockpit/load";

export const metadata: Metadata = { title: "Mon argent" };

/** Mon argent : les comptes et leurs soldes, ce que l'agence te verse, ce que tu dépenses pour vivre. */
export default async function ArgentPage() {
  await requireCockpit();
  const [view, setup] = await Promise.all([cockpitView("30"), cockpitSetup()]), { wealth: w, metrics, sources } = view, down = sources.some((s) => s.key === "argent" && s.state === "panne");
  return (
    <div className="space-y-6">
      <h1 className="sr-only">Mon argent</h1>
      {down ? <Outages view={{ ...view, sources: sources.filter((s) => s.key === "argent") }} /> : null}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          {w.accounts.length ? (
            <>
              <section aria-label="Fortune nette" className="ck-panel flex flex-wrap items-end justify-between gap-x-6 gap-y-4 rounded-[22px] p-5 lg:p-6">
                <div><p className="text-[14px] font-medium text-white/70">Fortune nette</p><p className="mt-0.5 text-[42px] font-semibold leading-[50px] tracking-[-0.035em] tabular-nums">{valueText(w.net, "eur")}</p><p className="text-[14px] text-white/70">{valueText(w.liquid, "eur")} disponibles tout de suite</p></div>
                <BalancesButton today={view.today} accounts={w.accounts} className="bg-brand text-[#07120a] hover:bg-brand hover:brightness-105" />
              </section>
              <AccountList rows={w.accounts} today={view.today} bank={view.bank} />
            </>
          ) : <>{down ? null : <StarterAccounts linked={!!view.bank} />}{view.bank ? <BankOnly bank={view.bank} /> : null}</>}
        </div>
        {down ? null : <div className="min-w-0 space-y-4">
          <Panel title="Ce que l'agence t'a versé" description={metrics.verse.value !== null ? `${valueText(metrics.verse.value, "eur")} sur les 30 derniers jours.` : "Note chaque virement vers ton compte perso."}><PaidToMe today={view.today} /></Panel>
          {setup.ok ? <Panel title="Ce que tu dépenses pour vivre" description={metrics.liberte.value !== null ? `Avec ça, tu tiens ${valueText(metrics.liberte.value, "mois")}.` : "Pour savoir combien de mois tu tiendrais sans rentrée d'argent."}><MonthlySpend key={String(setup.data.settings.prefs.monthly_spend)} value={setup.data.settings.prefs.monthly_spend} /></Panel> : null}
        </div>}
      </div>
    </div>
  );
}
