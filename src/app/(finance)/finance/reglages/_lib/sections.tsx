import "server-only";
import { cache } from "react";
import { Building2, Cable, CreditCard, Hash, Percent, UsersRound } from "lucide-react";
import type { SettingsGroup, SettingsUser } from "@/components/settings/frame";
import { canRead } from "@/lib/finance/access";
import { definitiveNumber } from "@/lib/finance/rules";
import { requireFinanceSpace } from "@/lib/finance/session";
import { whopConfigured } from "@/lib/finance/whop-server";
import { issuerMissing, paysByLink } from "@/lib/finance/types";
import { canAccess, hasFullAccess } from "@/lib/permissions";
import { rateText } from "../../_lib/amount";
import { loadFinance } from "../../_lib/load";

const at = (page: string) => `/finance/reglages/${page}`;

/** Les rubriques que ce compte peut ouvrir, et où en est chacune. Un comptable sans le droit aux réglages n'a que « Mon compte ». */
export const financeSettings = cache(async (): Promise<{ groups: SettingsGroup[]; user: SettingsUser; manage: boolean }> => {
  const store = await requireFinanceSpace(), { profile, user } = store.session, manage = canAccess(profile, "finance_reglages"), admin = hasFullAccess(profile);
  const me: SettingsUser = { name: profile.display_name?.trim() || user.email, email: user.email, avatar: profile.avatar_url, href: at("compte"), role: profile.role === "finance" ? "Comptable" : null };
  const { today, settings, pieces, bank } = await loadFinance(store, { settings: true, pieces: true, bank: true });
  const whopOn = store.session.demo || whopConfigured(), s = settings.ok ? settings.data : null, lacks = s ? issuerMissing(s.issuer) : [], numbers = pieces.ok ? pieces.data.views.map((v) => v.invoice.number) : [];
  const items = [
    manage && { key: "entreprise", href: at("entreprise"), label: "Entreprise", icon: <Building2 aria-hidden />, value: s?.issuer.legal_name, missing: !!s && (lacks.some((x) => x !== "IBAN") || (!s.prefs.vat_exempt && !s.issuer.vat_number.trim())) },
    manage && { key: "paiement", href: at("paiement"), label: "Paiement", icon: <CreditCard aria-hidden />, value: s && (paysByLink(s.issuer) ? "Par lien" : "Par virement"), missing: lacks.includes("IBAN") },
    manage && { key: "tva", href: at("tva"), label: "TVA", icon: <Percent aria-hidden />, value: s && (s.prefs.vat_exempt ? "Sans TVA" : `${rateText(s.prefs.default_vat_pct)} %`) },
    manage && pieces.ok && canRead(profile, "factures") && { key: "numerotation", href: at("numerotation"), label: "Numérotation", icon: <Hash aria-hidden />, value: s && definitiveNumber("facture", today, numbers, s.numbering) },
    admin && { key: "connexions", href: at("connexions"), label: "Connexions", icon: <Cable aria-hidden />, value: [whopOn ? "Whop" : null, bank.ok && bank.data.configured ? "Airwallex" : null].filter(Boolean).join(", ") || "À relier" },
    canAccess(profile, "finance_equipe") && { key: "equipe", href: at("equipe"), label: "Équipe et accès", icon: <UsersRound aria-hidden /> },
  ].filter((x) => !!x);
  return { user: me, manage, groups: items.length ? [{ title: "Finance", items }] : [] };
});
