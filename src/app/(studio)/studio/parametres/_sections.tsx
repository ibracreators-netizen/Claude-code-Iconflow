import "server-only";
import { cache } from "react";
import { Database, KeySquare, Mail } from "lucide-react";
import type { SettingsGroup, SettingsUser } from "@/components/settings/frame";
import { cockpitCard } from "@/lib/api/auth-server";
import { requireAgency } from "@/lib/auth/session";
import { mailerStatus } from "@/lib/email/mailer";
import { hasFullAccess } from "@/lib/permissions";
import { setupChecks } from "@/lib/supabase/diagnostics";
import { isSupabaseConfigured } from "@/lib/supabase/env";

const at = (page: string) => `/studio/parametres/${page}`;

/** Les rubriques de Studio. « Base de données » n'apparaît que s'il y manque une mise à jour : quand tout va, rien à en dire. */
export const studioSettings = cache(async () => {
  const store = await requireAgency("parametres"), { profile, user, demo } = store.session, admin = hasFullAccess(profile), live = isSupabaseConfigured();
  const [checks, card] = await Promise.all([admin && live ? setupChecks().catch(() => []) : [], admin ? cockpitCard(user.id) : null]);
  const lacks = checks.filter((c) => c.required && c.ok === false), mailer = mailerStatus();
  const groups: SettingsGroup[] = admin ? [{ title: "Studio", items: [
    { key: "emails", href: at("emails"), label: "E-mails", icon: <Mail aria-hidden />, value: !live ? null : mailer.configured ? "Actifs" : "Limités", missing: live && !mailer.configured },
    { key: "api", href: at("api"), label: "Accès API", icon: <KeySquare aria-hidden />, value: card?.state === "ok" ? (card.enabled ? "Actif" : "Coupé") : card?.state === "none" ? "Aucun jeton" : null, missing: card?.state === "ok" && !card.ownerOk },
    ...(lacks.length ? [{ key: "base", href: at("base"), label: "Base de données", icon: <Database aria-hidden />, missing: true }] : []),
  ] }] : [];
  const me: SettingsUser = { name: profile.display_name?.trim() || user.email, email: user.email, avatar: profile.avatar_url, href: at("compte"), role: profile.title };
  return { store, user: me, groups, admin, demo, live, lacks, mailer, card };
});
