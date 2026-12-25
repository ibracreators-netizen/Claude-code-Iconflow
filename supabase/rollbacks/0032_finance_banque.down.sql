-- Retour arrière de 0032 : retire la banque de Finance. Les paiements déjà enregistrés restent sur leurs factures ; seuls le
-- lien vers le virement, les virements lus et les soldes disparaissent (ils se relisent depuis Airwallex). Rejouable.
set client_min_messages = warning;
drop table if exists public.finance_bank_matches;
drop table if exists public.finance_bank_movements;
drop table if exists public.finance_bank_balances;
drop table if exists public.finance_bank_state;
drop function if exists public.finance_bank_match(uuid, uuid, numeric, uuid, boolean);
drop function if exists public.finance_bank_decide(uuid, text);
drop function if exists public.finance_bank_actor();
drop function if exists public.finance_bank_released();
