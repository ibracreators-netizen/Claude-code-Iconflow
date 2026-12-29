import { redirect } from "next/navigation";
import { SettingsCard, SettingsPage, SettingsRow } from "@/components/settings/kit";
import { Badge } from "@/components/ui/badge";
import { EmailTestButton } from "../_email-test";
import { studioSettings } from "../_sections";

export const metadata = { title: "E-mails" };

/** Ce qui envoie les invitations, les accès des clients et les liens de connexion. */
export default async function EmailsPage() {
  const { admin, live, mailer } = await studioSettings();
  if (!admin) redirect("/studio/parametres");
  return (
    <SettingsPage title="E-mails" back="/studio/parametres">
      <SettingsCard title="Envoi" status={!live ? <Badge tone="neutral" dot>Démonstration</Badge> : mailer.configured ? <Badge tone="success" dot>Actif</Badge> : <Badge tone="warning" dot>Limité</Badge>}>
        <SettingsRow label="Service" tip={live && !mailer.configured ? "Le service par défaut de Supabase envoie environ 2 e-mails par heure : une invitation peut ne jamais arriver." : undefined}>{!live ? "Aucun" : mailer.configured ? "Resend" : "Supabase, par défaut"}</SettingsRow>
        {mailer.sender ? <SettingsRow label="Expéditeur">{mailer.sender}</SettingsRow> : null}
        {live && mailer.missing.length ? <SettingsRow label="À ajouter chez ton hébergeur"><span translate="no" className="font-medium text-warning">{mailer.missing.join(", ")}</span></SettingsRow> : null}
        {live ? <SettingsRow label="Essai"><EmailTestButton /></SettingsRow> : null}
      </SettingsCard>
    </SettingsPage>
  );
}
