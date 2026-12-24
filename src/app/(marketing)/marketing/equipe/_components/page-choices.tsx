"use client";
import * as React from "react";
import { PageChoices as Choices } from "@/components/marketing/page-choices";
import { NO_PAGE, SALES_PAGE_CHOICES } from "@/lib/marketing/invite-errors";

/**
 * Cases « Pages auxquelles il a accès » d'un compte Setter, Closer ou Media buyer : la même dans la fenêtre « Inviter un
 * membre » et dans Réglages › Équipe et accès. `defaults` : les pages du rôle. Le serveur refiltre la liste (assignablePages).
 */
export function PageChoices(props: { value: string[]; onChange: (pages: string[]) => void; defaults?: string[]; note?: React.ReactNode; title?: string; disabled?: boolean }) {
  return <Choices choices={SALES_PAGE_CHOICES} defaultsLabel="Valeurs du rôle" empty={NO_PAGE} {...props} />;
}
