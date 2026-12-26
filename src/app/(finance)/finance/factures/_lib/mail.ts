import type { InvoiceView } from "@/lib/finance/calc";
import { formatIban } from "@/lib/finance/identifiers";
import { splitNote } from "@/lib/finance/paylink";
import { paysByLink, type Issuer } from "@/lib/finance/types";
import { dateFr, euros } from "../../_lib/format";

export interface PieceMail { href: string; label: string; late: boolean; to: string | null }

/**
 * E-mail prérempli pour envoyer une pièce émise, ou relancer poliment si elle est en retard. C'est un lien mailto: : il s'ouvre dans la
 * messagerie de la personne, qui relit, joint le PDF et envoie. L'application n'envoie rien. `to` null : destinataire à compléter.
 */
export function pieceMail(v: InvoiceView, client: { name: string; email: string | null }, issuer: Pick<Issuer, "legal_name" | "iban" | "pay_by"> | null): PieceMail {
  const i = v.invoice, late = v.state === "en_retard", from = issuer?.legal_name || "", sign = from ? `\n${from}` : "", due = dateFr(i.due_date);
  const link = i.type === "facture" && v.due > 0 ? splitNote(i.notes).link : null;
  const pay = link ? `\n\nPour régler en ligne : ${link}` : issuer?.iban && !paysByLink(issuer) && v.due > 0 ? `\n\nRèglement par virement : IBAN ${formatIban(issuer.iban)}, référence ${i.number}.` : "";
  const part = v.due > 0 && v.due !== v.ttc ? `Il reste ${euros(v.due)} à régler sur un total de ${euros(v.ttc)} TTC` : `Son montant est de ${euros(v.ttc)} TTC`;
  const [subject, text] = i.type === "devis"
    ? [`Devis ${i.number}`, `Vous trouverez ci-joint notre devis ${i.number}, d'un montant de ${euros(v.ttc)} TTC. Il est valable jusqu'au ${due}.\n\nPour l'accepter, il vous suffit de répondre à cet e-mail. Nous restons à votre disposition pour toute question.`]
    : i.type === "avoir"
      ? [`Avoir ${i.number}`, `Vous trouverez ci-joint l'avoir ${i.number}, d'un montant de ${euros(v.ttc)} TTC.`]
      : late
        ? [`Rappel : facture ${i.number}`, `Sauf erreur de notre part, la facture ${i.number} du ${dateFr(i.issue_date)}, arrivée à échéance le ${due}, n'est pas encore entièrement réglée. ${part}.\n\nPourriez-vous nous indiquer quand le règlement est prévu ? Si vous l'avez déjà fait, ne tenez pas compte de ce message. La facture est de nouveau jointe à cet e-mail.${pay}`]
        : v.due > 0
          ? [`Facture ${i.number}`, `Vous trouverez ci-joint la facture ${i.number} du ${dateFr(i.issue_date)}. ${part}, à régler avant le ${due}.${pay}`]
          : [`Facture ${i.number}`, `Vous trouverez ci-joint la facture ${i.number} du ${dateFr(i.issue_date)}, d'un montant de ${euros(v.ttc)} TTC. Elle est réglée : merci.`];
  // Espaces insécables des montants : certaines messageries les affichent mal. Retours à la ligne au format des e-mails.
  const code = (s: string) => encodeURIComponent(s.replace(/[\u00A0\u202F]/g, " ").replace(/\n/g, "\r\n"));
  const to = client.email?.trim() || null, body = `Bonjour,\n\n${text}\n\nCordialement,${sign}`;
  return { href: `mailto:${to ? encodeURIComponent(to).replace(/%40/g, "@") : ""}?subject=${code(from ? `${subject} · ${from}` : subject)}&body=${code(body)}`, label: late ? "Préparer la relance" : "Préparer l'e-mail", late, to };
}
