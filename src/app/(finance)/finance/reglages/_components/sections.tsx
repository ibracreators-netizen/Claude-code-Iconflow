import { AccountSettings } from "@/components/settings/account";
import { SettingsPage } from "@/components/settings/kit";
import { canRead } from "@/lib/finance/access";
import { bankGap } from "@/lib/finance/bank-server";
import { savedLinks } from "@/lib/finance/marketing-server";
import { definitiveNumber, lastNumber } from "@/lib/finance/rules";
import { financeSession, requireFinance } from "@/lib/finance/session";
import { canAccess, hasFullAccess } from "@/lib/permissions";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { redirect } from "next/navigation";
import { ReadError } from "../../_components/read-error";
import { euros } from "../../_lib/format";
import { loadFinance } from "../../_lib/load";
import { readMoment } from "../../_lib/transfers";
import { AirwallexCard } from "./airwallex-card";
import { CompanyForm } from "./company-form";
import { NumbersCard, type Series } from "./numbers-card";
import { PaymentForm } from "./payment-form";
import { VatForm } from "./vat-form";
import { WhopCard } from "./whop-card";

/* Les rubriques des Réglages de Finance. Chacune vérifie son droit et lit ce qu'il lui faut : l'IBAN et le reste ne partent au navigateur qu'ici. */

export async function Account() {
  const { profile, user } = await financeSession();
  return <AccountSettings userId={user.id} email={user.email} name={profile.display_name ?? ""} title={profile.title ?? ""} avatar={profile.avatar_url} role={profile.role === "finance" ? "Comptable" : null} password={isSupabaseConfigured()} install={{ app: "IconFlow Finance", icon: "/brand/finance-icon-192.png" }} />;
}

const read = async () => { const store = await requireFinance("finance_reglages"); return { store, ...(await loadFinance(store, { settings: true, pieces: true })) }; };
const Failed = ({ title, message }: { title: string; message: string }) => <SettingsPage title={title}><ReadError message={message} /></SettingsPage>;

export async function Company() {
  const { today, settings, pieces } = await read();
  if (!settings.ok) return <Failed title="Entreprise" message={settings.message} />;
  const number = definitiveNumber("facture", today, pieces.ok ? pieces.data.views.map((v) => v.invoice.number) : [], settings.data.numbering);
  return <CompanyForm saved={settings.data.issuer} prefs={settings.data.prefs} today={today} number={number} />;
}
export async function Payment() {
  const { store, settings } = await read(), me = store.session.profile;
  if (!settings.ok) return <Failed title="Paiement" message={settings.message} />;
  return <PaymentForm saved={settings.data.issuer} prefs={settings.data.prefs} links={me.role === "agency" && canAccess(me, "marketing_prospects") ? (await savedLinks(me)).length : null} />;
}
export async function Vat() {
  const { settings } = await read();
  return settings.ok ? <VatForm saved={settings.data.prefs} /> : <Failed title="TVA" message={settings.message} />;
}

const TYPES = [["facture", "Prochaine facture"], ["devis", "Prochain devis"], ["avoir", "Prochain avoir"]] as const;
export async function Numbering() {
  const { store, today, settings, pieces } = await read(), year = today.slice(0, 4);
  // La numérotation se règle en voyant les pièces.
  if (!canRead(store.session.profile, "factures")) redirect("/finance/reglages");
  if (!settings.ok || !pieces.ok) return <Failed title="Numérotation" message={!settings.ok ? settings.message : !pieces.ok ? pieces.message : ""} />;
  const numbers = pieces.data.views.map((v) => v.invoice.number), numbering = settings.data.numbering;
  const series: Series[] = TYPES.map(([type, label]) => {
    const last = lastNumber(type, year, numbers), next = definitiveNumber(type, today, numbers, numbering), prefix = next.slice(0, next.lastIndexOf("-") + 1);
    return { type, label, last, lastNumber: last ? `${prefix}${String(last).padStart(4, "0")}` : null, next, nextRank: Number(next.slice(prefix.length)), chosen: (numbering[type]?.[year] ?? 0) > last + 1 };
  });
  return <SettingsPage title="Numérotation"><NumbersCard series={series} year={year} /></SettingsPage>;
}

/** Les comptes d'où vient l'argent. Pour l'administrateur seulement. */
export async function Connections() {
  const store = await requireFinance("finance_reglages");
  if (!hasFullAccess(store.session.profile)) redirect("/finance/reglages");
  const { bank, whop } = await loadFinance(store, { bank: true, whop: true }), w = whop.ok ? whop.data : null, read = w?.summary?.readAt ?? null;
  return (
    <SettingsPage title="Connexions">
      <WhopCard configured={!!w?.configured} accounts={w?.bank?.accounts ?? []} month={w?.summary ? euros(w.summary.month.amount) : null} readAt={read ? readMoment(read) : null} />
      <AirwallexCard part={bank} gap={store.session.demo ? null : await bankGap()} />
    </SettingsPage>
  );
}
