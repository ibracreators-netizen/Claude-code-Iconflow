"use client";
import * as React from "react";
import { MkFab } from "@/components/marketing/chrome";
import { PaymentSheet } from "../../_components/payment-sheet";
import type { Payable } from "../../_lib/payable";

/** Bouton + du téléphone : la facture se choisit dans la fenêtre. */
export function PayFab({ invoices, today }: { invoices: Payable[]; today: string }) {
  const [open, setOpen] = React.useState(false);
  return <><MkFab onClick={() => setOpen(true)} label="Enregistrer un paiement" /><PaymentSheet open={open} onOpenChange={setOpen} invoices={invoices} today={today} /></>;
}
