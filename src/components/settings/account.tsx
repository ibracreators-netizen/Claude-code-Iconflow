"use client";
import * as React from "react";
import { LoaderCircle, LogOut } from "lucide-react";
import { toast } from "sonner";
import { PasswordForm } from "@/components/account/password-form";
import { InstallRow } from "@/components/marketing/settings-rows";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { saveMarketingAvatar, saveMarketingProfile } from "@/lib/actions/marketing-profile";
import type { ActionResult } from "@/lib/actions/result";
import { useAction } from "@/lib/hooks/use-action";
import { useThemeMode } from "@/lib/hooks/use-local-pref";
import { SaveBar, SegmentRow, TextRow } from "./fields";
import { SETTINGS_BUTTON, SettingsCard, SettingsPage, SettingsRow } from "./kit";
import { PHOTO_TYPES, photoError, uploadPhoto } from "./photo";

export interface AccountProps {
  userId: string; email: string; name: string; title: string; avatar: string | null;
  /** Rôle donné par l'administrateur (Closer, Comptable…). */
  role?: string | null;
  /** false : pas de mot de passe à changer (démonstration). */
  password: boolean;
  /** L'application ouverte, pour l'installer sur l'écran d'accueil. */
  install?: { app: string; icon: string };
  /** Téléphone, dans Studio : retour à la liste des réglages. */
  back?: string;
  /** Enregistrement propre à l'espace client. Par défaut, celui de l'agence. */
  save?: (input: { display_name: string; title: string }) => Promise<ActionResult<{ display_name: string | null; title?: string | null }>>;
  savePhoto?: (url: string | null) => Promise<ActionResult<{ avatar_url?: string | null }>>;
  /** Lignes propres à une application. */
  children?: React.ReactNode;
  /** Cartes propres à un espace, après le profil. */
  more?: React.ReactNode;
}

/** « Mon compte », le même dans toutes les applications et dans l'espace client : photo, nom, mot de passe, thème, installation, déconnexion. */
export function AccountSettings({ userId, email, name, title, avatar, role, password, install, back, save: store = saveMarketingProfile, savePhoto = saveMarketingAvatar, children, more }: AccountProps) {
  const [form, setForm] = React.useState({ name, title }), [saved, setSaved] = React.useState({ name, title }), [error, setError] = React.useState<string | null>(null);
  const [theme, setTheme] = useThemeMode(), { exec, pending } = useAction(), dirty = form.name.trim() !== saved.name.trim() || form.title.trim() !== saved.title.trim();
  const save = () => {
    if (!form.name.trim()) return setError("Il manque le nom.");
    setError(null);
    void exec(() => store({ display_name: form.name.trim(), title: form.title.trim() }), { success: "Enregistré.", onSuccess: (d) => { const next = { name: d.display_name ?? form.name.trim(), title: d.title ?? "" }; setSaved(next); setForm(next); } });
  };
  return (
    <SettingsPage title="Mon compte" back={back}>
      <SettingsCard>
        <PhotoRow userId={userId} name={saved.name || email} avatar={avatar} save={savePhoto} />
        <TextRow label="Nom" value={form.name} onChange={(v) => setForm((f) => ({ ...f, name: v }))} maxLength={80} autoComplete="name" error={error && !form.name.trim() ? error : null} />
        <TextRow label="Fonction" value={form.title} onChange={(v) => setForm((f) => ({ ...f, title: v }))} maxLength={80} autoComplete="organization-title" />
        <SettingsRow label="E-mail">{email}</SettingsRow>
        {role ? <SettingsRow label="Rôle">{role}</SettingsRow> : null}
        {password ? <PasswordRow /> : null}
        {children}
      </SettingsCard>
      {more}
      <SettingsCard>
        <SegmentRow label="Thème" value={theme} onChange={setTheme} options={[{ value: "light", label: "Clair" }, { value: "dark", label: "Sombre" }, { value: "system", label: "Automatique" }]} />
        {install ? <InstallRow {...install} /> : null}
      </SettingsCard>
      <SettingsCard>
        <form action="/auth/signout" method="post"><button type="submit" className="flex min-h-14 w-full items-center gap-2.5 rounded-xl px-4 text-left text-[15px] font-medium text-danger transition hover:bg-surface-2/70 sm:px-5 lg:text-[14px]"><LogOut className="size-[18px]" aria-hidden />Se déconnecter</button></form>
      </SettingsCard>
      <SaveBar show={dirty} pending={pending} error={error} onSave={save} onReset={() => { setForm(saved); setError(null); }} />
    </SettingsPage>
  );
}

function PhotoRow({ userId, name, avatar, save }: { userId: string; name: string; avatar: string | null; save: NonNullable<AccountProps["savePhoto"]> }) {
  const [photo, setPhoto] = React.useState(avatar), [busy, setBusy] = React.useState(false), file = React.useRef<HTMLInputElement>(null), { exec } = useAction();
  const store = async (url: () => Promise<string | null>, success: string) => {
    setBusy(true);
    try { const next = await url(), r = await exec(() => save(next), { success }); if (r.ok) setPhoto(r.data.avatar_url ?? null); }
    catch (e) { toast.error(e instanceof Error ? e.message : "La photo n'a pas pu être enregistrée."); }
    finally { setBusy(false); if (file.current) file.current.value = ""; }
  };
  const onFile = (f: File | undefined) => { if (!f) return; const wrong = photoError(f); if (wrong) toast.error(wrong); else void store(() => uploadPhoto(userId, f), "Photo enregistrée."); };
  return (
    <SettingsRow label={<span className="relative inline-flex"><Avatar name={name} src={photo} size={52} className={photo ? undefined : "!bg-surface-3 !text-fg-2"} />{busy ? <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white"><LoaderCircle className="size-5 animate-spin" aria-hidden /></span> : null}</span>} className="py-3.5">
      {photo ? <Button type="button" variant="ghost" className={SETTINGS_BUTTON} disabled={busy} onClick={() => void store(async () => null, "Photo retirée.")}>Retirer</Button> : null}
      <Button type="button" variant="outline" className={SETTINGS_BUTTON} disabled={busy} onClick={() => file.current?.click()}>{photo ? "Changer la photo" : "Ajouter une photo"}</Button>
      <input ref={file} type="file" accept={PHOTO_TYPES} hidden aria-label="Photo de profil" onChange={(e) => onFile(e.target.files?.[0])} />
    </SettingsRow>
  );
}

function PasswordRow() {
  const [open, setOpen] = React.useState(false);
  return (
    <SettingsRow label="Mot de passe">
      <Button type="button" variant="outline" className={SETTINGS_BUTTON} onClick={() => setOpen(true)}>Changer</Button>
      <Dialog open={open} onOpenChange={setOpen}><DialogContent title="Changer le mot de passe">
        {/* Téléphone : champs de 48 px et texte de 16 px, iOS ne zoome pas. */}
        <div className="pt-1 max-lg:[&_button]:h-12 max-lg:[&_button]:w-full max-lg:[&_input]:h-12 max-lg:[&_input]:text-[16px]"><PasswordForm submitLabel="Enregistrer" onDone={() => setOpen(false)} /></div>
      </DialogContent></Dialog>
    </SettingsRow>
  );
}
