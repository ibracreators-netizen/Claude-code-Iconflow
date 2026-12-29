/**
 * Données d'essai d'IconFlow Finance, posées une fois dans la démo (jamais en production : elles ne vivent qu'en mémoire,
 * sans base reliée). Les clients et les premières factures sont ceux de la démo de Studio ; tout ce qui est ajouté ici porte
 * « (exemple) » ou « (essai) ». Aucun nom de vraie personne, aucun IBAN, un SIREN d'exemple (123 456 782).
 * Les dates sont relatives à aujourd'hui, pour que la démo reste cohérente dans le temps.
 */
import { DEMO_IDS } from "@/lib/data/demo-data";
import { round2 } from "@/lib/data/money";
import type { Invoice, InvoiceLine } from "@/lib/data/types";
import type { BankBalance, BankState, Movement } from "./bank-types";
import { addDays, addMonths } from "./calc";
import { frenchVat } from "./identifiers";
import { DEFAULT_PREFS, EMPTY_ISSUER, type ClientBilling, type Expense, type FinancePrefs, type Issuer, type Payment, type Sale } from "./types";
import type { WhopPayment } from "./whop";
import type { WhopRead } from "./whop-bank";

/** La banque de la démo, rangée comme en base : virements, et quel virement explique quel paiement. */
export interface DemoBank { state: BankState; balances: BankBalance[]; movements: Omit<Movement, "matches" | "left">[]; matches: { payment_id: string; movement_id: string; auto: boolean; linked: boolean }[] }
export interface FinanceSeed {
  sales: Sale[]; invoices: (Omit<Invoice, "created_at" | "updated_at" | "created_by" | "notes" | "paid_at"> & Partial<Pick<Invoice, "notes" | "paid_at">>)[]; payments: Omit<Payment, "created_by" | "created_at">[];
  expenses: Expense[]; billing: ClientBilling[]; issuer: Issuer; prefs: FinancePrefs; receipts: { path: string; bytes: Uint8Array }[]; bank: DemoBank; whop: WhopRead;
}

export function financeSeed(today: string): FinanceSeed {
  const D = (n: number) => addDays(today, n), at = (n: number) => `${D(n)}T09:30:00.000Z`;
  const line = (id: string, label: string, unit_price: number, qty = 1, vat_pct = 20): InvoiceLine => ({ id, label, qty, unit_price, vat_pct });

  const closer = { closer_id: "demo-closer", closer_name: "Closer (essai)", setter_name: "Setter (essai)" }, second = { closer_id: "demo-closer-2", closer_name: "Deuxième closer (essai)", setter_name: "Setter (essai)" };
  const sales: Sale[] = [
    // Rien de facturé : à facturer.
    { prospect_id: "vente-bloom", contact_name: "Contact Bloom (exemple)", company: "Bloom Formation", email: "contact@bloom.example", amount_ht: 3600, signed_at: at(-9), ...closer, client_id: DEMO_IDS.bloom, client_name: "Bloom Formation", client_status: "paused" },
    // Trois échéances : une payée, deux en brouillon à leur date.
    { prospect_id: "vente-lea", contact_name: "Contact Léa Fit (exemple)", company: "Léa Fit Academy", email: "contact@leafit.example", amount_ht: 6000, signed_at: at(-6), ...closer, client_id: DEMO_IDS.lea, client_name: "Léa Fit Academy", client_status: "onboarding" },
    // Signée, mais le client n'existe pas encore dans Studio.
    { prospect_id: "vente-oree", contact_name: "Alix Renard (exemple)", company: "Maison Orée (exemple)", email: "alix@oree.example", amount_ht: 4500, signed_at: at(-3), ...second, client_id: null, client_name: null, client_status: null },
    // Signée sans montant saisi dans Marketing.
    { prospect_id: "vente-sillage", contact_name: "Noa Petit (exemple)", company: null, email: "noa@sillage.example", amount_ht: null, signed_at: at(-12), ...closer, setter_name: null, client_id: null, client_name: null, client_status: null },
    // Facturée et encaissée.
    { prospect_id: "vente-lashea", contact_name: "Contact Lashéa (exemple)", company: "Lashéa", email: "contact@lashea.example", amount_ht: 2400, signed_at: at(-72), ...second, client_id: DEMO_IDS.lashea, client_name: "Lashéa", client_status: "active" },
  ];

  const piece = { type: "facture" as const, origin_id: null, prospect_id: null };
  const invoices: FinanceSeed["invoices"] = [
    { ...piece, id: "fi-1", number: "F-2026-0033", client_id: DEMO_IDS.lashea, prospect_id: "vente-lashea", status: "envoyee", issue_date: D(-70), due_date: D(-55), lines: [line("fl-1", "Creative Sprint", 2400)] },
    { ...piece, id: "fi-2", number: "", client_id: DEMO_IDS.lea, prospect_id: "vente-lea", status: "envoyee", issue_date: D(-1), due_date: D(14), lines: [line("fl-2", "Creative Sprint · échéance 1/3", 2000)] },
    { ...piece, id: "fi-3", number: "", client_id: DEMO_IDS.lea, prospect_id: "vente-lea", status: "brouillon", issue_date: addMonths(D(-1), 1), due_date: addDays(addMonths(D(-1), 1), 15), lines: [line("fl-3", "Creative Sprint · échéance 2/3", 2000)] },
    { ...piece, id: "fi-4", number: "", client_id: DEMO_IDS.lea, prospect_id: "vente-lea", status: "brouillon", issue_date: addMonths(D(-1), 2), due_date: addDays(addMonths(D(-1), 2), 15), lines: [line("fl-4", "Creative Sprint · échéance 3/3", 2000)] },
    { ...piece, id: "fi-5", number: "D-2026-0011", type: "devis", client_id: DEMO_IDS.lashea, status: "payee", paid_at: at(-5), issue_date: D(-20), due_date: D(10), lines: [line("fl-5", "Pack de 10 visuels", 120, 10)], notes: "Valable 30 jours." },
    { ...piece, id: "fi-6", number: "A-2026-0001", type: "avoir", client_id: DEMO_IDS.nova, origin_id: "i-4", status: "envoyee", issue_date: D(-1), due_date: D(-1), lines: [line("fl-6", "Avoir partiel sur la facture F-2026-0043", 500)], notes: "Avoir sur la facture F-2026-0043 : une journée de tournage annulée." },
  ];
  const pay = (id: string, invoice_id: string, amount: number, day: number, method: Payment["method"], reference: string | null = null) => ({ id, invoice_id, amount, paid_on: D(day), method, reference, note: null });
  const payments: FinanceSeed["payments"] = [
    pay("fp-1", "fi-1", 1440, -66, "virement", "VIR LASHEA 1/2"), pay("fp-2", "fi-1", 1440, -58, "virement", "VIR LASHEA 2/2"),   // réglée en deux fois
    pay("fp-3", "fi-2", 2400, -1, "carte"),                                                                                       // première échéance de la vente
    pay("fp-4", "i-5", 2160, -4, "prelevement"),                                                                                  // facture de Studio, payée en totalité
    pay("fp-5", "i-2", 1000, -1, "virement", "ACOMPTE"),                                                                          // payée en partie
    pay("fp-6", "i-3", 2000, -15, "virement"),                                                                                    // en retard, malgré un acompte
  ];

  const none = { label: null, due_date: null, reverse_charge: false, recurrence: "aucune" as const, receipt_path: null, receipt_name: null, client_id: null, note: null };
  const cost = (n: number, day: number, ht: number, tva: number, over: Partial<Expense> & Pick<Expense, "supplier" | "category">): Expense => {
    const paid = over.status !== "a_payer", stamp = at(day);
    return { ...none, id: `fd-${n}`, expense_date: D(day), amount_ht: ht, vat_amount: tva, amount_ttc: round2(ht + tva), status: "payee", paid_on: paid ? D(day) : null, method: paid ? "carte" : null, created_by: DEMO_IDS.ibra, created_at: stamp, updated_at: stamp, ...over };
  };
  const receipt = (n: number, ext: "pdf" | "png") => `receipts/${D(0).slice(0, 4)}/00000000-0000-4000-8000-${String(n).padStart(12, "0")}.${ext}`;
  const expenses: Expense[] = [
    cost(1, -6, 1240, 0, { supplier: "Régie publicitaire (exemple)", label: "Publicités du mois", category: "publicite", reverse_charge: true, recurrence: "mensuelle", receipt_path: receipt(1, "pdf"), receipt_name: "facture-regie.pdf" }),
    cost(2, -34, 54.99, 11, { supplier: "Logiciel de montage (exemple)", label: "Abonnement", category: "logiciels", recurrence: "mensuelle" }),                                   // à ressaisir
    cost(3, -10, 900, 180, { supplier: "Studio partagé (exemple)", label: "Loyer", category: "loyer", recurrence: "mensuelle", method: "prelevement" }),
    cost(4, -5, 850, 0, { supplier: "Monteur indépendant (exemple)", label: "Montage de 12 vidéos", category: "sous_traitance", status: "a_payer", due_date: D(6), client_id: DEMO_IDS.nova }),
    cost(5, -2, 600, 0, { supplier: "Closer (essai)", label: "Commission sur une vente", category: "commissions", status: "a_payer", due_date: D(9) }),
    cost(6, -40, 150, 30, { supplier: "Cabinet comptable (exemple)", label: "Honoraires du trimestre", category: "honoraires", recurrence: "trimestrielle", method: "virement" }),
    cost(7, -12, 84.55, 8.45, { supplier: "Train et repas (exemple)", label: "Tournage à Lyon", category: "deplacements", client_id: DEMO_IDS.nova, receipt_path: receipt(7, "png"), receipt_name: "billet.png" }),
    cost(8, -48, 1199, 239.8, { supplier: "Magasin photo (exemple)", label: "Caméra", category: "materiel" }),
    cost(9, -3, -60, -12, { supplier: "Magasin photo (exemple)", label: "Avoir : batterie rendue", category: "materiel" }),
    cost(10, -20, 1480, 0, { supplier: "Cotisations (exemple)", category: "salaires", method: "prelevement" }),
    cost(11, -8, 12.5, 0, { supplier: "Banque (exemple)", label: "Frais de tenue de compte", category: "banque", method: "prelevement" }),
  ];

  const address = { country: "France", default_vat_pct: null, vat_note: null, payment_terms_days: null, note: null, siren: null, vat_number: null, email: null, address: null, postal_code: null, city: null };
  return {
    sales, invoices, payments, expenses, prefs: { ...DEFAULT_PREFS },
    billing: [
      { ...address, client_id: DEMO_IDS.lashea, legal_name: "Lashéa SAS (exemple)", address: "12 rue des Exemples", postal_code: "75000", city: "Paris", siren: "123456782", vat_number: frenchVat("123456782"), email: "compta@lashea.example", default_vat_pct: 20, payment_terms_days: 15 },
      { ...address, client_id: DEMO_IDS.nova, legal_name: "NovaSkin SARL (exemple)", city: "Lyon" }, // en partie rempli
    ],
    // En partie rempli : SIRET, IBAN et conditions de règlement restent à compléter.
    issuer: { ...EMPTY_ISSUER, legal_name: "IconFlow (exemple)", legal_form: "SASU", address: "1 place de l'Exemple", postal_code: "75000", city: "Paris", email: "facturation@iconflow.example" },
    receipts: [{ path: receipt(1, "pdf"), bytes: samplePdf("Justificatif d'essai") }, { path: receipt(7, "png"), bytes: samplePng() }],
    bank: bankSeed(today), whop: whopSeed(today),
  };
}

/** Une banque d'exemple : un virement de chaque sorte, et six mois de soldes qui montent quand un virement arrive. */
function bankSeed(today: string): DemoBank {
  const D = (n: number) => addDays(today, n), provider = "airwallex" as const, now = Date.now();
  const move = (n: number, day: number, amount: number, payer: string | null, reference: string | null, over: Partial<Movement> = {}) =>
    ({ id: `fv-${n}`, provider, external_id: `exemple-${n}`, status: "recu" as const, amount, currency: "EUR", received_on: D(day), payer, reference, own: false, reason: null, decided_at: null, hands_off: false, ...over });
  const movements: DemoBank["movements"] = [
    move(1, 0, 1800, "ATELIER MENDO", "Novembre", { status: "en_attente" }),          // en contrôle chez la banque
    move(2, 0, 1000, "LASHEA SAS", "Acompte Scale"),                                   // déjà saisi à la main : à relier
    move(3, 0, 2000, "LASHEA SAS", "Solde novembre"),                                  // probable : ce que ce client doit encore
    move(4, -1, 7240, "NOVASKIN SARL", "Règlement octobre et novembre"),               // à choisir : deux factures à la fois
    move(5, -2, 950, "Studio Voltige (exemple)", "Atelier photo"),                     // aucune facture de ce montant
    move(6, -3, 1500, "IconFlow (exemple)", "Approvisionnement"),                      // de toi à toi
    move(7, -5, 800, "Northlight LLC (exemple)", "Consulting", { currency: "USD" }),   // autre devise : à saisir en euros
    move(8, -8, 84.5, "Train (exemple)", "Billet annulé", { reason: "remboursement", decided_at: `${D(-7)}T09:00:00.000Z` }),
    move(9, -15, 2000, "NOVASKIN SARL", "Acompte"),                                    // rattaché à la main
    move(10, -58, 1440, "LASHEA SAS", "FACT F-2026-0033 solde"), move(11, -66, 1440, "LASHEA SAS", "Acompte 1/2"),
  ];
  const balances: BankBalance[] = [], cameIn = (day: string, currency: string) => movements.reduce((a, m) => a + (m.status === "recu" && m.currency === currency && m.received_on <= day ? m.amount : 0), 0);
  for (let n = -180, other = 9000; n <= 0; n++) {
    const day = D(n), read_at = n === 0 ? new Date(now).toISOString() : `${day}T20:00:00.000Z`; other += (day.endsWith("-03") ? 2600 : 0) - 125;
    balances.push({ provider, currency: "EUR", day, amount: round2(other + cameIn(day, "EUR")), read_at });
    if (cameIn(day, "USD")) balances.push({ provider, currency: "USD", day, amount: cameIn(day, "USD"), read_at });
  }
  const read = new Date(now - 4 * 60_000).toISOString();
  return { state: { provider, last_sync_at: read, last_try_at: read, last_error: null, read_from: D(-365), unread: 0 }, balances, movements, matches: [{ payment_id: "fp-2", movement_id: "fv-10", auto: true, linked: false }, { payment_id: "fp-1", movement_id: "fv-11", auto: false, linked: false }, { payment_id: "fp-6", movement_id: "fv-9", auto: false, linked: false }] };
}

/** Un compte Whop d'exemple : une vente à rattacher, une sans facture, un abonnement, une remboursée, une en dollars, et un versement en route. */
function whopSeed(today: string): WhopRead {
  const D = (n: number) => addDays(today, n), now = new Date().toISOString();
  const sale = (n: number, day: number, gross: number, payer: string, email: string, label: string, over: Partial<WhopPayment> = {}): WhopPayment =>
    ({ id: `pay_exemple${n}`, status: "recu", gross, refunded: 0, amount: gross, currency: "EUR", fee: round2(gross * 0.029 + 0.3), paid_on: D(day), payer, email, label, dispute: false, ...over });
  return {
    accounts: [{ id: "biz_exemple1", name: "Agence (exemple)", named: true, slot: 1, readAt: now, error: null, late: false, cut: false, payments: [
      sale(1, -1, 2000, "Camille D. (exemple)", "camille@lashea.fr", "Solde de facture"), sale(2, -2, 450, "Studio Voltige (exemple)", "bonjour@voltige.example", "Dépôt de sécurité"),
      sale(3, -4, 1500, "Maison Alma (exemple)", "alma@exemple.example", "Accompagnement mensuel"), sale(4, -9, 300, "Client remboursé (exemple)", "retour@exemple.example", "Atelier", { status: "annule", refunded: 300 }),
      sale(5, -12, 500, "Northlight LLC (exemple)", "team@northlight.example", "Consulting", { currency: "USD", fee: null }), sale(6, -34, 1500, "Maison Alma (exemple)", "alma@exemple.example", "Accompagnement mensuel"),
    ], payouts: [{ id: "wdrl_exemple1", amounts: [{ amount: 1900, currency: "EUR" }], sent_on: D(-1), arrives_on: D(2), status: "en_route", marks: [] }] }],
  };
}

/** Un vrai PDF d'une page (il s'ouvre), fabriqué ici pour ne pas ranger de fichier d'essai dans le dépôt. */
export function samplePdf(text: string): Uint8Array<ArrayBuffer> {
  const safe = text.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/[()\\]/g, " "), stream = `BT /F1 18 Tf 60 760 Td (${safe}) Tj ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; }), start = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
/** Image PNG d'un pixel. */
const samplePng = (): Uint8Array => Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
