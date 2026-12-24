-- ============================================================================
-- Retour arrière de 0030_finance.sql
-- ATTENTION : supprime les paiements, les dépenses, les coordonnées de facturation et les réglages de Finance.
-- Exporter d'abord (Finance › TVA et exports) si l'historique doit être gardé. Les factures, elles, restent.
-- Pour seulement revenir à l'ancienne version de l'application, ce script n'est PAS nécessaire : la base 0030 reste
-- compatible avec le code précédent.
-- Les comptes « Comptable » sont désactivés (ils n'ouvrent plus rien) : les supprimer ensuite depuis Supabase › Auth.
-- Les justificatifs déposés restent dans le stockage « finance », que plus aucun compte ne peut lire.
-- ============================================================================
set client_min_messages = warning;

drop policy if exists finance_receipts_read on storage.objects;
drop policy if exists finance_receipts_write on storage.objects;
drop policy if exists invoices_finance_read on public.invoices;
drop policy if exists invoices_finance_insert on public.invoices;
drop policy if exists invoices_finance_update on public.invoices;
drop policy if exists invoices_finance_delete on public.invoices;

-- Numérotation : fonction d'origine (0002). Les brouillons sans numéro définitif en reçoivent un, et la suite repart
-- après le plus grand numéro déjà donné (aucun doublon possible).
drop trigger if exists invoices_assign_number on public.invoices;
drop function if exists public.invoices_assign_number();
do $$
declare v_max bigint;
begin
  select coalesce(max(substring(number from 8)::bigint), 0) into v_max from public.invoices where number ~ '^[FDA]-[0-9]{4}-[0-9]{1,8}$';
  perform setval('public.invoice_seq', greatest(v_max, (select last_value from public.invoice_seq), 1));
end $$;
create or replace function public.next_invoice_number(p_type text) returns text
language sql volatile as $$
  select case p_type when 'devis' then 'D' when 'avoir' then 'A' else 'F' end
    || '-' || to_char(now(),'YYYY') || '-' || lpad(nextval('public.invoice_seq')::text, 4, '0');
$$;
update public.invoices set number = public.next_invoice_number(type) where number like 'Brouillon-%';

drop function if exists public.finance_sales();
drop function if exists public.finance_clients();
drop function if exists public.finance_members();
drop trigger if exists finance_credit_sync on public.invoices;
drop function if exists public.finance_credit_sync();
drop function if exists public.my_invoice_payments();
drop table if exists public.finance_payments;
drop function if exists public.finance_payments_sync();
drop function if exists public.finance_payments_guard();
drop function if exists public.finance_sync_invoice(uuid);
drop function if exists public.invoice_ttc(jsonb);
drop table if exists public.finance_expenses;
drop table if exists public.finance_client_billing;
drop table if exists public.finance_settings;
alter table public.invoices drop column if exists prospect_id;
alter table public.invoices drop column if exists origin_id;
alter table public.invoices drop column if exists paid_from_payments;

-- Droit à un module : fonction de 0022.
create or replace function public.my_has_module(p_module text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.disabled_at is null and (
      (p.role = 'agency' and (p.permissions is null
            or p_module in ('dashboard','parametres')
            or (jsonb_typeof(p.permissions) = 'array' and p.permissions ? p_module)))
      or (p.role = 'marketing' and p_module like 'marketing\_%'
            and jsonb_typeof(p.permissions) = 'array' and p.permissions ? p_module))
    from public.profiles p where p.id = auth.uid()), false)
$$;
drop function if exists public.my_has_any_module(text[]);
drop function if exists public.my_has_finance();

drop policy if exists profiles_finance_admin_only on public.profiles;
update public.profiles set disabled_at = coalesce(disabled_at, now()) where role = 'finance';
alter table public.profiles drop constraint if exists profiles_finance_no_client;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('agency', 'client', 'marketing')) not valid;
