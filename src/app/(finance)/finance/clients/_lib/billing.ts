import type { ClientBilling } from "@/lib/finance/types";

const filled = (v: string | null | undefined): boolean => !!v?.trim();
export const isAbroad = (country: string | null | undefined): boolean => filled(country) && !/^france$/i.test(country!.trim());
/** Ce qui manque pour une facture complète : les mêmes champs que ceux signalés en orange sur l'aperçu imprimable. */
export function missingBilling(b: ClientBilling | null | undefined): string[] {
  return [
    ["raison sociale", filled(b?.legal_name)], ["adresse", filled(b?.address)], ["code postal", filled(b?.postal_code)], ["ville", filled(b?.city)],
    isAbroad(b?.country) ? ["n° de TVA", filled(b?.vat_number)] : ["SIREN", filled(b?.siren)],
  ].flatMap(([label, ok]) => (ok ? [] : [label as string]));
}
