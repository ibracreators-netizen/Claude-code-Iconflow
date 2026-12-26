import "server-only";
import { cache } from "react";
import { Cable, Download, SlidersHorizontal, SquareKanban, UsersRound } from "lucide-react";
import type { SettingsGroup, SettingsUser } from "@/components/settings/frame";
import { crmPage, stagesFor } from "@/lib/marketing/crm-server";
import { requireMarketingSpace } from "@/lib/marketing/session";
import { MARKETING_ROLE } from "@/lib/marketing/types";
import { canAccess, hasFullAccess } from "@/lib/permissions";

const at = (page: string) => `/marketing/reglages/${page}`;

/** Les rubriques que ce compte peut ouvrir. Un setter ou un closer n'a que « Mon compte ». */
export const marketingSettings = cache(async (): Promise<{ groups: SettingsGroup[]; user: SettingsUser; manage: boolean }> => {
  const store = await requireMarketingSpace(), { profile, user } = store.session, manage = canAccess(profile, "marketing_reglages"), admin = hasFullAccess(profile);
  const me: SettingsUser = { name: profile.display_name?.trim() || user.email, email: user.email, avatar: profile.avatar_url, href: at("compte"), role: profile.role === "marketing" && profile.marketing_role ? MARKETING_ROLE[profile.marketing_role] : null };
  if (!manage) return { user: me, manage, groups: [] };
  const stages = await crmPage("marketing_reglages").then(stagesFor).catch(() => []);
  return {
    user: me, manage, groups: [{ title: "Marketing", items: [
      { key: "general", href: at("general"), label: "Général", icon: <SlidersHorizontal aria-hidden /> },
      { key: "pipeline", href: at("pipeline"), label: "Pipeline", icon: <SquareKanban aria-hidden />, value: stages.length ? `${stages.length} étapes` : null },
      { key: "integrations", href: at("integrations"), label: "Connexions", icon: <Cable aria-hidden /> },
      ...(admin ? [
        { key: "equipe", href: at("equipe"), label: "Équipe et accès", icon: <UsersRound aria-hidden /> },
        { key: "import", href: at("import"), label: "Import GoHighLevel", icon: <Download aria-hidden /> },
      ] : []),
    ] }],
  };
});
