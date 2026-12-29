import Link from "next/link";
import { ArrowDownToLine, ArrowLeftRight, Building2, ChevronRight, CircleCheck, CreditCard, FilePenLine, HandCoins, Handshake, type LucideIcon, PencilLine, Receipt, RefreshCw, Repeat, TriangleAlert, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { canAccess, type ModuleKey } from "@/lib/permissions";
import type { Profile } from "@/lib/data/types";
import { draftsToIssue, monthLabel, recurringDue, retainersToInvoice, salesToInvoice, saleView, tally, type Ledger } from "@/lib/finance/calc";
import { displayNumber } from "@/lib/finance/rules";
import { issuerMissing, type Expense, type FinanceClient, type FinanceSettings, type Sale } from "@/lib/finance/types";
import { euros, plural } from "../_lib/format";
import { together, type Part } from "../_lib/part";
import { sumLeft, sums, type TransferGroups } from "../_lib/transfers";

interface Task { key: string; icon: LucideIcon; title: string; detail: string; href: string; module: ModuleKey; late?: boolean }
export interface TodoParts { today: string; pieces: Part<Ledger>; sales: Part<Sale[]>; expenses: Part<Expense[]>; clients: Part<FinanceClient[]>; settings: Part<FinanceSettings>; /** Les virements rangés par ce qu'ils demandent ; null sans banque reliée. */ transfers: TransferGroups | null; /** Les paiements Whop, rangés pareil. */ whop: TransferGroups | null; /** Ventes Whop contestées. */ disputes: number; /** Virements que l'application n'a pas su lire. */ unread: number }

/** Ce qui attend quelqu'un, le plus pressé d'abord. Seulement ce que le compte peut ouvrir ; une partie illisible n'invente rien (la page le dit). */
export function tasks({ today, pieces, sales, expenses, clients, settings, transfers: g, whop: w, disputes, unread }: TodoParts, me: Pick<Profile, "role" | "permissions">): Task[] {
  const out: Task[] = [], month = today.slice(0, 7), one = (list: { invoice: { id: string } }[], href: string) => (list.length === 1 ? `/finance/factures/${list[0].invoice.id}` : href);
  if (g) {
    const to = { href: "/finance/encaissements?vue=virements", module: "finance_encaissements" as const };
    const back = g.taken.filter((m) => m.status === "annule").length, less = g.taken.length - back;
    if (back) out.push({ key: "taken", icon: Undo2, late: true, title: plural(back, "virement repris par la banque", "virements repris par la banque"), detail: back > 1 ? "Leurs paiements sont à retirer" : "Un paiement à retirer", ...to });
    if (less) out.push({ key: "changed", icon: Undo2, late: true, title: plural(less, "virement au montant baissé par la banque", "virements au montant baissé par la banque"), detail: less > 1 ? "Leurs paiements sont à refaire" : "Son paiement est à refaire", ...to });
    if (g.open.length) out.push({ key: "transfers", icon: ArrowDownToLine, title: plural(g.open.length, "virement à rattacher", "virements à rattacher"), detail: `${euros(sumLeft(g.open))} reçus, sans facture encore`, ...to });
    if (g.own.length) out.push({ key: "own", icon: ArrowLeftRight, title: plural(g.own.length, "virement à ranger", "virements à ranger"), detail: `${sums(g.own.map((m) => ({ amount: m.left, currency: m.currency })))}, pas une vente`, ...to });
    if (unread) out.push({ key: "unread", icon: TriangleAlert, title: plural(unread, "virement illisible", "virements illisibles"), detail: "À regarder dans Airwallex", ...to });
    if (g.foreign.length) out.push({ key: "foreign", icon: ArrowDownToLine, title: plural(g.foreign.length, "virement dans une autre devise", "virements dans une autre devise"), detail: "À saisir en euros", ...to });
  }
  if (w) {
    const to = { href: "/finance/encaissements?vue=whop", module: "finance_encaissements" as const };
    if (w.taken.length) out.push({ key: "whop-back", icon: Undo2, late: true, title: plural(w.taken.length, "paiement Whop remboursé", "paiements Whop remboursés"), detail: w.taken.length > 1 ? "Ils comptent encore sur des factures" : "Il compte encore sur une facture", ...to });
    if (disputes) out.push({ key: "whop-dispute", icon: TriangleAlert, late: true, title: plural(disputes, "paiement Whop contesté", "paiements Whop contestés"), detail: "À traiter dans Whop", ...to });
    if (w.open.length) out.push({ key: "whop", icon: CreditCard, title: plural(w.open.length, "paiement Whop à rattacher", "paiements Whop à rattacher"), detail: `${euros(sumLeft(w.open))} reçus, sans facture encore`, ...to });
    if (w.foreign.length) out.push({ key: "whop-foreign", icon: CreditCard, title: plural(w.foreign.length, "paiement Whop dans une autre devise", "paiements Whop dans une autre devise"), detail: "À saisir en euros", ...to });
  }
  if (pieces.ok) {
    const { views } = pieces.data, late = views.filter((v) => v.state === "en_retard"), l = tally(late, (v) => v.due), drafts = draftsToIssue(pieces.data), d = tally(drafts, (v) => v.ttc), over = views.filter((v) => v.refund > 0);
    if (l.count) out.push({ key: "late", icon: TriangleAlert, late: true, title: plural(l.count, "facture en retard", "factures en retard"), detail: `${euros(l.amount)} à relancer`, href: one(late, "/finance/factures?etat=en_retard"), module: "finance_factures" });
    if (d.count) out.push({ key: "drafts", icon: FilePenLine, title: plural(d.count, "brouillon à émettre", "brouillons à émettre"), detail: `${euros(d.amount)} TTC · ${d.count > 1 ? "leur" : "sa"} date est arrivée`, href: one(drafts, "/finance/factures?etat=brouillon"), module: "finance_factures" });
    // Rares, et sans filtre commun dans la liste des factures : une ligne chacun, qui ouvre la bonne facture.
    for (const v of over) out.push({ key: `over-${v.invoice.id}`, icon: Undo2, title: `Trop-perçu sur ${displayNumber(v.invoice)}`, detail: `${euros(v.refund)} à rembourser`, href: `/finance/factures/${v.invoice.id}`, module: "finance_factures" });
  }
  const both = together<[Sale[], Ledger]>(sales, pieces);
  if (both.ok) {
    const [list, ledger] = both.data, views = list.map((s) => saleView(s, ledger)), open = salesToInvoice(views), o = tally(open, (v) => v.leftHt), blank = views.filter((v) => v.state === "sans_montant");
    const go = (rows: typeof views, etat: string) => (rows.length === 1 ? `/finance/ventes/${rows[0].sale.prospect_id}` : `/finance/ventes?etat=${etat}`);
    if (o.count) out.push({ key: "sales", icon: Handshake, title: plural(o.count, "vente à facturer", "ventes à facturer"), detail: `${euros(o.amount)} HT`, href: go(open, "a_facturer"), module: "finance_ventes" });
    if (blank.length) out.push({ key: "blank", icon: PencilLine, title: plural(blank.length, "vente sans montant", "ventes sans montant"), detail: "Montant à saisir dans Marketing", href: go(blank, "sans_montant"), module: "finance_ventes" });
  }
  if (clients.ok && pieces.ok) {
    const left = tally(retainersToInvoice(clients.data, pieces.data.views.map((v) => v.invoice), month), (c) => c.retainer);
    if (left.count) out.push({ key: "retainers", icon: Repeat, title: plural(left.count, "forfait à facturer", "forfaits à facturer"), detail: `${euros(left.amount)} HT · ${monthLabel(month)}`, href: "/finance/factures", module: "finance_factures" });
  }
  if (expenses.ok) {
    const owed = expenses.data.filter((e) => e.status === "a_payer"), p = tally(owed, (e) => e.amount_ttc), past = owed.filter((e) => e.due_date && e.due_date < today).length, again = tally(recurringDue(expenses.data, today), (x) => x.last.amount_ttc);
    if (p.count) out.push({ key: "pay", icon: Receipt, late: past > 0, title: plural(p.count, "dépense à payer", "dépenses à payer"), detail: `${euros(p.amount)} TTC${past ? ` · ${past} en retard` : ""}`, href: "/finance/depenses?p=tout&etat=a_payer", module: "finance_depenses" });
    if (again.count) out.push({ key: "again", icon: RefreshCw, title: plural(again.count, "dépense régulière à ressaisir", "dépenses régulières à ressaisir"), detail: `${euros(again.amount)} TTC`, href: "/finance/depenses", module: "finance_depenses" });
  }
  if (settings.ok) {
    const missing = issuerMissing(settings.data.issuer);
    if (missing.length) out.push({ key: "issuer", icon: Building2, title: "Réglages à compléter", detail: missing.join(", "), href: missing.join() === "IBAN" ? "/finance/reglages/paiement" : "/finance/reglages/entreprise", module: "finance_reglages" });
  }
  return out.filter((t) => canAccess(me, t.module)).sort((a, b) => Number(!!b.late) - Number(!!a.late));
}

export function TodoList({ list, partial }: { list: Task[]; partial: boolean }) {
  if (!list.length) return (
    <p className="flex items-center gap-2.5 px-4 py-6 text-[15px] text-mk-text sm:px-5">{partial ? <HandCoins className="size-5 shrink-0 text-mk-icon" aria-hidden /> : <CircleCheck className="size-5 shrink-0 text-mk-success" aria-hidden />}{partial ? "Une partie n'a pas pu être lue : la liste est incomplète." : "Rien à faire, tout est à jour."}</p>
  );
  return (
    <ul>
      {list.map(({ key, icon: Icon, title, detail, href, late }) => (
        <li key={key} className="border-b border-mk-line last:border-0">
          <Link href={href} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 transition hover:bg-surface-2 active:bg-surface-2 focus-visible:-outline-offset-2 sm:px-5">
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", late ? "bg-mk-danger/10 text-mk-logout" : "bg-mk-chip text-mk-icon")}><Icon className="size-[18px]" strokeWidth={1.8} aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium leading-5 text-mk-strong">{title}</span>
              <span className={cn("block text-[13px] leading-5 tabular-nums", late ? "text-mk-logout" : "text-mk-sub")}>{detail}</span>
            </span>
            <ChevronRight className="size-[18px] shrink-0 text-mk-icon" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
