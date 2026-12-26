"use client";
import { Mail } from "lucide-react";
import { toast } from "sonner";
import type { PieceMail } from "../_lib/mail";
import { ButtonLink } from "./button-link";

/** Ouvre la messagerie avec l'e-mail prérempli. Un lien mailto: ne peut pas porter de pièce jointe : on le rappelle. */
export function MailButton({ mail, className, children }: { mail: PieceMail; className?: string; children?: React.ReactNode }) {
  return (
    <ButtonLink external href={mail.href} className={className}
      onClick={() => toast(mail.to ? "L'e-mail s'ouvre dans ta messagerie" : "L'e-mail s'ouvre sans destinataire : l'adresse du client manque", { description: "Joins le PDF avant de l'envoyer.", duration: 8000 })}>
      <Mail aria-hidden />{children ?? mail.label}
    </ButtonLink>
  );
}
