import type { Metadata } from "next";
import { AccountSettings } from "@/components/settings/account";
import { requireCockpit } from "@/lib/cockpit/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Mon compte" };

/** « Mon compte », le même que dans les autres applications. Le reste se règle dans Objectifs et Connexions. */
export default async function ComptePage() {
  const { session: { profile, user } } = await requireCockpit();
  return <div className="mx-auto max-w-[760px]"><AccountSettings userId={user.id} email={user.email} name={profile.display_name ?? ""} title={profile.title ?? ""} avatar={profile.avatar_url} password={isSupabaseConfigured()} install={{ app: "IconFlow Cockpit", icon: "/brand/cockpit-icon-192.png" }} /></div>;
}
