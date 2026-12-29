"use client";
import * as React from "react";
import { formatCompany, formatIban, type Check } from "@/lib/finance/identifiers";
import type { FinancePrefs, Issuer } from "@/lib/finance/types";

/** Ce que chaque rubrique enregistre de l'émetteur. */
export const COMPANY = ["legal_name", "legal_form", "capital", "address", "postal_code", "city", "country", "siret", "rcs", "tax_id", "vat_number", "email", "phone"] as const;
export const PAYMENT = ["pay_by", "iban", "bic", "bank", "terms"] as const;

export const shown = (i: Issuer): Issuer => ({ ...i, siret: formatCompany(i.siret), iban: formatIban(i.iban) });
/** Les espaces d'un numéro ne comptent pas : « 732829320 00074 » enregistré revient en « 732 829 320 00074 ». */
const same = (k: keyof Issuer, a: string, b: string): boolean => { const tidy = (v: string) => (["siret", "vat_number", "iban", "bic"].includes(k) ? v.replace(/[\s.\-]/g, "").toUpperCase() : v.replace(/[^\S\n]+/g, " ").trim()); return tidy(a) === tidy(b); };
export const changed = (issuer: Issuer, saved: Issuer, keys: readonly (keyof Issuer)[]): boolean => keys.some((k) => !same(k, issuer[k], saved[k]));
export const fields = <K extends keyof Issuer>(issuer: Issuer, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, issuer[k]])) as Record<K, string>;

/** Ce qui s'enregistre des préférences : `outside` se déduit du pays, il ne s'écrit jamais. */
export const prefsOf = ({ payment_terms_days, vat_exempt, vat_basis, default_vat_pct }: FinancePrefs) => ({ payment_terms_days, vat_exempt, vat_basis, default_vat_pct });

/** Un numéro ne se juge qu'une fois sa case quittée : pas de rouge pendant la frappe. */
export function useChecked() {
  const [left, setLeft] = React.useState<Record<string, boolean>>({});
  return { leave: (k: string) => () => setLeft((l) => ({ ...l, [k]: true })), typing: (k: string) => setLeft((l) => ({ ...l, [k]: false })), all: (...keys: string[]) => setLeft(Object.fromEntries(keys.map((k) => [k, true]))), error: (k: string, c: Check) => (left[k] && !c.ok ? c.error : null) };
}
