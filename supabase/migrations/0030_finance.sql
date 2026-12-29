-- ============================================================================
-- Iconflow — 0030 ICONFLOW FINANCE (la comptabilité de l'agence)
-- Additif et rejouable. Retour arrière : supabase/rollbacks/0030_finance.down.sql
--
--   • profiles.role accepte 'finance' : le compte « Comptable ». Il n'ouvre que Finance, et seulement les pages
--     cochées par l'administrateur (profiles.permissions, clés finance_…). Il ne lit rien de Studio ni de Marketing.
--   • invoices (table existante, partagée avec Studio) : lien vers la vente signée (prospect_id) et vers la pièce
--     d'origine (origin_id : la facture corrigée par un avoir, ou le devis devenu facture).
--   • Numérotation : un brouillon n'a plus de numéro définitif. Le numéro est attribué quand la pièce est émise, à la
--     suite et sans trou, par type et par année (F-2026-0001, F-2026-0002…). Les numéros déjà donnés ne changent pas, et
--     celui d'une pièce émise ne ressert jamais, même si son client est supprimé définitivement.
--   • Une pièce émise est protégée par la base : elle ne se supprime pas, son contenu et son numéro ne changent plus.
--   • finance_payments       : les paiements reçus (acomptes, soldes, remboursements). Quand ils atteignent le total,
--     la facture passe « payée » toute seule ; si un paiement est retiré, elle redevient « envoyée ».
--   • finance_expenses       : les dépenses, avec leur justificatif.
--   • finance_client_billing : les coordonnées de facturation d'un client (raison sociale, SIREN, TVA…).
--   • finance_settings       : l'émetteur des factures (adresse, SIRET, IBAN…), la TVA, le départ de la numérotation.
--   • finance_clients(), finance_sales(), finance_members() : ce que Finance lit de Studio et de Marketing, réduit au
--     strict nécessaire (jamais de téléphone, de note ni de brief).
--   • stockage privé « finance » : les justificatifs.
-- Aucune ligne existante n'est modifiée ni supprimée.
-- ============================================================================
set client_min_messages = warning;

-- ─── 1. Le compte « Comptable » ──────────────────────────────────────────────
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('agency', 'client', 'marketing', 'finance')) not valid;
do $$ begin
  alter table public.profiles validate constraint profiles_role_check;
exception when check_violation then
  raise notice 'profiles_role_check : des profils existants ont un rôle hors liste ; la règle vaut pour les nouveaux profils.';
end $$;
-- Comme un commercial, un comptable n'est jamais rattaché à un client : il ne lit donc rien du portail client.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_finance_no_client') then
    alter table public.profiles add constraint profiles_finance_no_client check (role <> 'finance' or client_id is null);
  end if;
end $$;
-- Un compte Comptable n'est géré que par un administrateur à accès complet (jamais par un membre qui n'a que « Équipe »).
-- Lui-même change son nom ou sa photo, pas l'adresse de sa fiche : elle doit rester celle de son compte de connexion.
drop policy if exists profiles_finance_admin_only on public.profiles;
create policy profiles_finance_admin_only on public.profiles as restrictive for update to authenticated
  using (role <> 'finance' or id = auth.uid() or my_is_full_access())
  with check (role <> 'finance' or my_is_full_access()
              or (id = auth.uid() and email is not distinct from (select p.email from public.profiles p where p.id = auth.uid())));

-- ─── 2. Droit à un module ────────────────────────────────────────────────────
-- Même fonction que 0022, avec Finance en plus : un module finance_… s'ouvre à l'administrateur à accès complet et à un
-- compte Comptable qui l'a dans sa liste. Un membre de Studio à droits limités ne l'obtient jamais, même si la clé
-- figurait dans ses droits : les applications sont séparées.
create or replace function public.my_has_module(p_module text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.disabled_at is null and (
      (p.role = 'agency' and (p.permissions is null
            or p_module in ('dashboard','parametres')
            or (p_module not like 'finance\_%' and jsonb_typeof(p.permissions) = 'array' and p.permissions ? p_module)))
      -- Rôle commercial : uniquement des modules « marketing_… », et seulement ceux de sa liste.
      or (p.role = 'marketing' and p_module like 'marketing\_%'
            and jsonb_typeof(p.permissions) = 'array' and p.permissions ? p_module)
      -- Rôle comptable : uniquement des modules « finance_… », et seulement ceux de sa liste.
      or (p.role = 'finance' and p_module like 'finance\_%'
            and jsonb_typeof(p.permissions) = 'array' and p.permissions ? p_module))
    from public.profiles p where p.id = auth.uid()), false)
$$;
revoke all on function public.my_has_module(text) from public;
grant execute on function public.my_has_module(text) to authenticated, anon;

-- L'un des modules suffit.
create or replace function public.my_has_any_module(p_modules text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(bool_or(public.my_has_module(m)), false) from unnest(p_modules) as m
$$;
revoke all on function public.my_has_any_module(text[]) from public;
grant execute on function public.my_has_any_module(text[]) to authenticated, anon;

-- Au moins une page de Finance.
create or replace function public.my_has_finance() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.disabled_at is null and (
      (p.role = 'agency' and p.permissions is null)
      or (p.role = 'finance' and jsonb_typeof(p.permissions) = 'array'
            and exists (select 1 from jsonb_array_elements_text(p.permissions) e where e.value like 'finance\_%')))
    from public.profiles p where p.id = auth.uid()), false)
$$;
revoke all on function public.my_has_finance() from public;
grant execute on function public.my_has_finance() to authenticated, anon;

-- ─── 3. Réglages de Finance ──────────────────────────────────────────────────
create table if not exists public.finance_settings (
  key text primary key check (key ~ '^[a-z_]{2,40}$'),
  value jsonb not null default '{}'::jsonb check (pg_column_size(value) < 20000),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ─── 4. Factures : liens et numérotation ─────────────────────────────────────
alter table public.invoices add column if not exists prospect_id uuid references public.marketing_prospects(id) on delete set null;
alter table public.invoices add column if not exists origin_id uuid references public.invoices(id) on delete set null;
alter table public.invoices add column if not exists paid_from_payments boolean not null default false;
comment on column public.invoices.prospect_id is 'Vente signée dans Marketing que cette pièce facture.';
comment on column public.invoices.origin_id is 'Avoir : la facture corrigée. Facture : le devis d''origine.';
comment on column public.invoices.paid_from_payments is 'Vrai : « payée » vient des paiements saisis dans Finance. Faux : marquée payée à la main.';
create index if not exists invoices_prospect_idx on public.invoices (prospect_id) where prospect_id is not null;
create index if not exists invoices_origin_idx on public.invoices (origin_id) where origin_id is not null;

-- Numéro provisoire d'un brouillon. Studio, Finance et l'API demandent leur numéro ici, comme avant.
create or replace function public.next_invoice_number(p_type text) returns text
language sql volatile as $$
  select 'Brouillon-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)
$$;

-- Numéro définitif, attribué à l'émission : à la suite du plus grand numéro du même type et de la même année.
-- Le verrou garantit que deux factures émises au même moment n'obtiennent pas le même numéro. « last_numbers » (réglage que
-- personne ne modifie) retient les numéros des pièces disparues avec leur client : ils ne sont pas redonnés.
create or replace function public.invoices_assign_number() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_letter text := case new.type when 'devis' then 'D' when 'avoir' then 'A' else 'F' end;
  v_year text := to_char(new.issue_date, 'YYYY');
  v_last integer; v_start integer; v_gone integer; v_rank text;
begin
  if new.status <> 'payee' then new.paid_from_payments := false; end if;
  -- Brouillon, ou brouillon abandonné : numéro provisoire, aucun numéro définitif n'est consommé.
  if new.status = 'brouillon' or (new.status = 'annulee' and (coalesce(new.number, '') = '' or new.number like 'Brouillon-%')) then
    if coalesce(new.number, '') = '' then new.number := public.next_invoice_number(new.type); end if;
    return new;
  end if;
  if coalesce(new.number, '') <> '' and new.number not like 'Brouillon-%' then return new; end if;
  perform pg_advisory_xact_lock(hashtext('invoice_number:' || v_letter || v_year));
  select max(substring(i.number from 8)::integer) into v_last
    from public.invoices i where i.number ~ ('^' || v_letter || '-' || v_year || '-[0-9]{1,8}$');
  -- Finance › Réglages : « prochain numéro » choisi quand des factures ont été faites ailleurs avant l'application.
  select (s.value -> new.type ->> v_year)::integer into v_start
    from public.finance_settings s where s.key = 'numbering' and (s.value -> new.type ->> v_year) ~ '^[0-9]{1,8}$';
  select (s.value ->> (v_letter || '-' || v_year))::integer into v_gone from public.finance_settings s where s.key = 'last_numbers';
  v_rank := greatest(coalesce(v_last, 0) + 1, coalesce(v_gone, 0) + 1, coalesce(v_start, 1))::text;
  new.number := v_letter || '-' || v_year || '-' || lpad(v_rank, greatest(4, length(v_rank)), '0'); -- lpad seul couperait « 10001 » en « 1000 »
  return new;
end $$;
revoke all on function public.invoices_assign_number() from public, anon, authenticated;
drop trigger if exists invoices_assign_number on public.invoices;
create trigger invoices_assign_number before insert or update of status, number on public.invoices
  for each row execute function public.invoices_assign_number();

-- ─── 5. Paiements reçus ──────────────────────────────────────────────────────
create table if not exists public.finance_payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(12,2) not null check (amount <> 0),          -- négatif : remboursement au client
  paid_on date not null default current_date check (paid_on <= current_date + 1),
  method text not null default 'virement' check (method in ('virement','carte','prelevement','cheque','especes','autre')),
  reference text check (reference is null or char_length(reference) <= 120),
  note text check (note is null or char_length(note) <= 1000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists finance_payments_invoice_idx on public.finance_payments (invoice_id);
create index if not exists finance_payments_day_idx on public.finance_payments (paid_on desc);

-- Ce que les règles de l'application (src/lib/finance/rules.ts) refusent, la base le refuse aussi à un appel direct : supprimer
-- une pièce émise ou payée, changer son contenu ou son numéro, la reprendre alors qu'un paiement ou un avoir y est rattaché.
-- Ces règles valent pour les comptes de l'application (rôles de l'API). Les fonctions de la base passent : statut tenu par
-- les paiements, suppression définitive d'un client par l'administrateur (agency_delete_client).
-- Le nom compte : ce déclencheur passe avant invoices_assign_number (ordre alphabétique), qui, lui, donne le numéro.
create or replace function public.invoices_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_rank integer; v_series text;
begin
  if tg_op = 'INSERT' then
    if coalesce(new.number, '') not like 'Brouillon-%' then new.number := ''; end if; -- le numéro vient toujours de la base
    return new;
  end if;
  if old.number ~ '^[FDA]-[0-9]{4}-[0-9]{1,8}$' then v_series := left(old.number, 6); v_rank := substring(old.number from 8)::integer; end if;
  if tg_op = 'DELETE' then
    if old.status <> 'brouillon' then raise exception 'invoice_locked'; end if;
    if exists (select 1 from public.finance_payments p where p.invoice_id = old.id) then raise exception 'invoice_has_payments'; end if;
    -- Émis puis repris en brouillon : seul le dernier numéro de sa série peut disparaître, il servira à la pièce suivante.
    if v_rank is not null then
      perform pg_advisory_xact_lock(hashtext('invoice_number:' || replace(v_series, '-', '')));
      if exists (select 1 from public.invoices i where i.number ~ ('^' || v_series || '-[0-9]{1,8}$') and substring(i.number from 8)::integer > v_rank)
         or exists (select 1 from public.finance_settings s where s.key = 'last_numbers' and (s.value ->> v_series)::integer > v_rank) then
        raise exception 'invoice_number_kept';
      end if;
    end if;
    return old;
  end if;
  if new.number is distinct from old.number then raise exception 'invoice_locked'; end if;
  if old.status = 'brouillon' then
    if new.status not in ('brouillon', 'annulee') and v_rank is not null and substring(v_series from 3) <> to_char(new.issue_date, 'YYYY') then raise exception 'invoice_year_locked'; end if;
    return new;
  end if;
  if new.status in ('brouillon', 'annulee') and new.status <> old.status then
    if exists (select 1 from public.finance_payments p where p.invoice_id = old.id) then raise exception 'invoice_has_payments'; end if;
    if exists (select 1 from public.invoices a where a.origin_id = old.id and a.type = 'avoir' and a.status <> 'annulee') then raise exception 'invoice_has_credits'; end if;
  end if;
  if new.status <> 'brouillon' and ((new.type, new.client_id, new.lines, new.issue_date) is distinct from (old.type, old.client_id, old.lines, old.issue_date)
       or (old.origin_id is not null and new.origin_id is distinct from old.origin_id)) then raise exception 'invoice_locked'; end if;
  return new;
end $$;
revoke all on function public.invoices_guard() from public, anon, authenticated;
drop trigger if exists invoices_accounting_guard on public.invoices;
create trigger invoices_accounting_guard before insert or update or delete on public.invoices
  for each row when (current_user in ('anon', 'authenticated', 'service_role')) execute function public.invoices_guard();

-- Une pièce numérotée disparaît avec son client : son numéro a pu être envoyé, il est retenu pour ne jamais resservir.
create or replace function public.invoices_keep_number() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_series text := left(old.number, 6); v_rank integer := substring(old.number from 8)::integer;
begin
  insert into public.finance_settings as s (key, value) values ('last_numbers', jsonb_build_object(v_series, v_rank))
    on conflict (key) do update set value = s.value || jsonb_build_object(v_series, greatest(v_rank, coalesce((s.value ->> v_series)::integer, 0)));
  return null;
end $$;
revoke all on function public.invoices_keep_number() from public, anon, authenticated;
drop trigger if exists invoices_keep_number on public.invoices;
create trigger invoices_keep_number after delete on public.invoices
  for each row when (old.number ~ '^[FDA]-[0-9]{4}-[0-9]{1,8}$' and current_user not in ('anon', 'authenticated', 'service_role')) execute function public.invoices_keep_number();

-- Un paiement se rattache à une facture émise, jamais à un brouillon, un devis, un avoir ou une facture annulée.
-- La facture est verrouillée dès ici : deux paiements saisis au même instant passent l'un après l'autre, sans se bloquer.
create or replace function public.finance_payments_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.invoices i where i.id = new.invoice_id and i.type = 'facture' and i.status not in ('brouillon','annulee') for update;
  if not found then raise exception 'payment_needs_issued_invoice'; end if;
  return new;
end $$;
revoke all on function public.finance_payments_guard() from public, anon, authenticated;
drop trigger if exists finance_payments_guard on public.finance_payments;
create trigger finance_payments_guard before insert or update of invoice_id on public.finance_payments
  for each row execute function public.finance_payments_guard();

-- Total TTC d'une pièce : TVA calculée par taux, arrondie au centime (même calcul que l'application).
create or replace function public.invoice_ttc(p_lines jsonb) returns numeric
language sql immutable as $$
  select coalesce(sum(g.ht + round(g.ht * g.pct / 100, 2)), 0) from (
    select coalesce((l.value->>'vat_pct')::numeric, 0) as pct,
           sum(round(coalesce((l.value->>'qty')::numeric, 0) * coalesce((l.value->>'unit_price')::numeric, 0), 2)) as ht
      from jsonb_array_elements(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]'::jsonb end) l
     group by 1) g
$$;

-- Statut d'une facture d'après ce qui est reçu et crédité : « payée » quand les paiements couvrent le total moins les
-- avoirs, « envoyée » de nouveau s'ils ne le couvrent plus. Une facture marquée payée à la main dans Studio le reste tant que
-- les versements saisis n'expliquent pas tout ce qui avait été marqué payé (total moins les avoirs faits avant).
create or replace function public.finance_sync_invoice(p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.invoices; v_paid numeric; v_in numeric; v_at timestamptz; v_net numeric; v_hand numeric; v_day date;
begin
  select * into v from public.invoices where id = p_invoice and type = 'facture' for update;
  if not found or v.status in ('brouillon', 'annulee') then return; end if;
  -- La date de paiement suit le dernier versement (midi à Paris : le même jour partout).
  select coalesce(sum(p.amount), 0), coalesce(sum(p.amount) filter (where p.amount > 0), 0), (max(p.paid_on) + time '12:00') at time zone 'Europe/Paris' into v_paid, v_in, v_at
    from public.finance_payments p where p.invoice_id = p_invoice;
  select public.invoice_ttc(v.lines) - coalesce(sum(public.invoice_ttc(a.lines)), 0) into v_net
    from public.invoices a where a.origin_id = p_invoice and a.type = 'avoir' and a.status not in ('brouillon', 'annulee');
  if v.status = 'payee' and not v.paid_from_payments then
    v_day := coalesce((v.paid_at at time zone 'Europe/Paris')::date, v.issue_date);
    select public.invoice_ttc(v.lines) - coalesce(sum(public.invoice_ttc(a.lines)), 0) into v_hand
      from public.invoices a where a.origin_id = p_invoice and a.type = 'avoir' and a.status not in ('brouillon', 'annulee')
       and a.issue_date <= v_day and (v.paid_at is null or a.created_at <= v.paid_at);
    if v_in < v_hand then return; end if;
  end if;
  if v_paid > 0 and v_paid >= v_net then
    if v.status <> 'payee' or not v.paid_from_payments or v.paid_at is distinct from v_at then
      update public.invoices set status = 'payee', paid_from_payments = true, paid_at = v_at where id = p_invoice;
    end if;
  elsif v.status = 'payee' and v.paid_from_payments then
    update public.invoices set status = 'envoyee', paid_at = null where id = p_invoice;
  end if;
end $$;
revoke all on function public.finance_sync_invoice(uuid) from public, anon, authenticated;

create or replace function public.finance_payments_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' then perform public.finance_sync_invoice(old.invoice_id); end if;
  if tg_op <> 'DELETE' then perform public.finance_sync_invoice(new.invoice_id); end if;
  return null;
end $$;
revoke all on function public.finance_payments_sync() from public, anon, authenticated;
drop trigger if exists finance_payments_sync on public.finance_payments;
create trigger finance_payments_sync after insert or update or delete on public.finance_payments
  for each row execute function public.finance_payments_sync();

-- Un avoir émis, modifié ou annulé recalcule la facture qu'il corrige.
create or replace function public.finance_credit_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.origin_id is distinct from new.origin_id and old.origin_id is not null then perform public.finance_sync_invoice(old.origin_id); end if;
  if new.origin_id is not null then perform public.finance_sync_invoice(new.origin_id); end if;
  return null;
end $$;
revoke all on function public.finance_credit_sync() from public, anon, authenticated;
drop trigger if exists finance_credit_sync on public.invoices;
create trigger finance_credit_sync after insert or update of status, lines, origin_id on public.invoices
  for each row when (new.type = 'avoir') execute function public.finance_credit_sync();

-- Portail client : ce qui a déjà été payé sur ses propres factures (montant et date seulement, jamais les notes).
create or replace function public.my_invoice_payments()
returns table (invoice_id uuid, amount numeric, paid_on date)
language sql stable security definer set search_path = public as $$
  select p.invoice_id, p.amount, p.paid_on
    from public.finance_payments p join public.invoices i on i.id = p.invoice_id
   where i.client_id = my_client_id() and i.status <> 'brouillon'
$$;
revoke all on function public.my_invoice_payments() from public, anon;
grant execute on function public.my_invoice_payments() to authenticated, service_role;

-- ─── 6. Dépenses ─────────────────────────────────────────────────────────────
create table if not exists public.finance_expenses (
  id uuid primary key default gen_random_uuid(),
  supplier text not null check (char_length(btrim(supplier)) between 1 and 160),
  label text check (label is null or char_length(label) <= 300),
  category text not null default 'autre' check (category ~ '^[a-z_]{2,40}$'),
  expense_date date not null default current_date,
  due_date date,
  amount_ht numeric(12,2) not null,
  vat_amount numeric(12,2) not null default 0,
  amount_ttc numeric(12,2) generated always as (amount_ht + vat_amount) stored,
  reverse_charge boolean not null default false,              -- TVA autoliquidée (achat à l'étranger)
  status text not null default 'payee' check (status in ('a_payer','payee')),
  paid_on date,
  method text check (method is null or method in ('virement','carte','prelevement','cheque','especes','autre')),
  recurrence text not null default 'aucune' check (recurrence in ('aucune','mensuelle','trimestrielle','annuelle')),
  receipt_path text check (receipt_path is null or char_length(receipt_path) <= 400),
  receipt_name text check (receipt_name is null or char_length(receipt_name) <= 200),
  client_id uuid references public.clients(id) on delete set null,
  note text check (note is null or char_length(note) <= 1000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_expenses_paid check ((status = 'payee') = (paid_on is not null)),
  -- Un avoir de fournisseur se saisit en négatif : le montant et sa TVA vont dans le même sens.
  constraint finance_expenses_sign check ((amount_ht >= 0 and vat_amount >= 0) or (amount_ht <= 0 and vat_amount <= 0))
);
create index if not exists finance_expenses_day_idx on public.finance_expenses (expense_date desc);
create index if not exists finance_expenses_paid_idx on public.finance_expenses (paid_on desc) where paid_on is not null;

-- ─── 7. Coordonnées de facturation des clients ───────────────────────────────
create table if not exists public.finance_client_billing (
  client_id uuid primary key references public.clients(id) on delete cascade,
  legal_name text check (legal_name is null or char_length(legal_name) <= 200),
  address text check (address is null or char_length(address) <= 400),
  postal_code text check (postal_code is null or char_length(postal_code) <= 20),
  city text check (city is null or char_length(city) <= 120),
  country text check (country is null or char_length(country) <= 80),
  siren text check (siren is null or siren ~ '^[0-9]{9}([0-9]{5})?$'),          -- SIREN (9 chiffres) ou SIRET (14)
  vat_number text check (vat_number is null or char_length(vat_number) <= 20),
  email text check (email is null or char_length(email) <= 254),                 -- où envoyer les factures
  default_vat_pct numeric(5,2) check (default_vat_pct is null or default_vat_pct between 0 and 100),
  vat_note text check (vat_note is null or char_length(vat_note) <= 300),        -- mention de TVA imprimée (ex. « Autoliquidation »)
  payment_terms_days integer check (payment_terms_days is null or payment_terms_days between 0 and 365),
  note text check (note is null or char_length(note) <= 1000),
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['finance_settings','finance_expenses','finance_client_billing'] loop
    if not exists (select 1 from pg_trigger where tgname = t || '_touch_updated_at') then
      execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch_updated_at', t);
    end if;
  end loop;
end $$;

-- ─── 8. Accès ligne par ligne ────────────────────────────────────────────────
-- « (select …) » : le droit est calculé une fois par requête, pas une fois par ligne.
alter table public.finance_settings enable row level security;
alter table public.finance_payments enable row level security;
alter table public.finance_expenses enable row level security;
alter table public.finance_client_billing enable row level security;
revoke all on table public.finance_settings, public.finance_payments, public.finance_expenses, public.finance_client_billing from anon;
grant select, insert, update, delete on table public.finance_payments, public.finance_expenses, public.finance_client_billing to authenticated;
revoke delete, truncate on table public.finance_settings from authenticated;
grant select, insert, update on table public.finance_settings to authenticated;
grant all on table public.finance_settings, public.finance_payments, public.finance_expenses, public.finance_client_billing to service_role;

-- Factures : les pages de Finance s'ajoutent aux règles existantes (Studio › Facturation, portail client), inchangées.
drop policy if exists invoices_finance_read on public.invoices;
create policy invoices_finance_read on public.invoices for select to authenticated
  using ((select my_has_any_module(array['finance_accueil','finance_ventes','finance_factures','finance_encaissements','finance_clients','finance_exports'])));
drop policy if exists invoices_finance_insert on public.invoices;
create policy invoices_finance_insert on public.invoices for insert to authenticated
  with check ((select my_has_module('finance_factures')) and created_by = auth.uid());
drop policy if exists invoices_finance_update on public.invoices;
create policy invoices_finance_update on public.invoices for update to authenticated
  using ((select my_has_module('finance_factures'))) with check ((select my_has_module('finance_factures')));
-- Une pièce émise ne se supprime pas (elle se corrige par un avoir) : seul un brouillon peut disparaître.
drop policy if exists invoices_finance_delete on public.invoices;
create policy invoices_finance_delete on public.invoices for delete to authenticated
  using ((select my_has_module('finance_factures')) and status = 'brouillon');

-- Paiements : lus aussi par Studio › Facturation (« payée en partie ») ; saisis dans Finance seulement, chacun en son nom.
drop policy if exists finance_payments_read on public.finance_payments;
create policy finance_payments_read on public.finance_payments for select to authenticated
  using ((select my_has_any_module(array['factures','finance_accueil','finance_ventes','finance_factures','finance_encaissements','finance_clients','finance_exports'])));
drop policy if exists finance_payments_insert on public.finance_payments;
create policy finance_payments_insert on public.finance_payments for insert to authenticated
  with check ((select my_has_any_module(array['finance_factures','finance_encaissements'])) and created_by = auth.uid());
drop policy if exists finance_payments_update on public.finance_payments;
create policy finance_payments_update on public.finance_payments for update to authenticated
  using ((select my_has_any_module(array['finance_factures','finance_encaissements'])))
  with check ((select my_has_any_module(array['finance_factures','finance_encaissements'])));
drop policy if exists finance_payments_delete on public.finance_payments;
create policy finance_payments_delete on public.finance_payments for delete to authenticated
  using ((select my_has_any_module(array['finance_factures','finance_encaissements'])));

-- Dépenses.
drop policy if exists finance_expenses_read on public.finance_expenses;
create policy finance_expenses_read on public.finance_expenses for select to authenticated
  using ((select my_has_any_module(array['finance_accueil','finance_depenses','finance_exports'])));
drop policy if exists finance_expenses_insert on public.finance_expenses;
create policy finance_expenses_insert on public.finance_expenses for insert to authenticated
  with check ((select my_has_module('finance_depenses')) and created_by = auth.uid());
drop policy if exists finance_expenses_update on public.finance_expenses;
create policy finance_expenses_update on public.finance_expenses for update to authenticated
  using ((select my_has_module('finance_depenses'))) with check ((select my_has_module('finance_depenses')));
drop policy if exists finance_expenses_delete on public.finance_expenses;
create policy finance_expenses_delete on public.finance_expenses for delete to authenticated
  using ((select my_has_module('finance_depenses')));

-- Coordonnées de facturation : lues là où l'on prépare une facture, modifiées depuis Clients ou Factures.
drop policy if exists finance_client_billing_read on public.finance_client_billing;
create policy finance_client_billing_read on public.finance_client_billing for select to authenticated
  using ((select my_has_any_module(array['factures','finance_ventes','finance_factures','finance_clients','finance_exports'])));
drop policy if exists finance_client_billing_write on public.finance_client_billing;
create policy finance_client_billing_write on public.finance_client_billing for all to authenticated
  using ((select my_has_any_module(array['finance_factures','finance_clients'])))
  with check ((select my_has_any_module(array['finance_factures','finance_clients'])));

-- Réglages : lus par tout compte de Finance, modifiés avec la page Réglages. L'émetteur (avec l'IBAN) demande la page Réglages,
-- ou une page qui montre les factures : il y est imprimé. La version du schéma et les numéros retenus ne se modifient jamais.
drop policy if exists finance_settings_read on public.finance_settings;
create policy finance_settings_read on public.finance_settings for select to authenticated
  using ((select my_has_finance()) and (key <> 'issuer' or (select my_has_any_module(array['finance_reglages','finance_accueil','finance_ventes','finance_factures','finance_encaissements','finance_clients','finance_exports']))));
drop policy if exists finance_settings_insert on public.finance_settings;
create policy finance_settings_insert on public.finance_settings for insert to authenticated
  with check (key not in ('schema','last_numbers') and (select my_has_module('finance_reglages')));
drop policy if exists finance_settings_update on public.finance_settings;
create policy finance_settings_update on public.finance_settings for update to authenticated
  using (key not in ('schema','last_numbers') and (select my_has_module('finance_reglages')))
  with check (key not in ('schema','last_numbers') and (select my_has_module('finance_reglages')));

-- ─── 9. Ce que Finance lit de Studio et de Marketing ─────────────────────────
-- Les clients de Studio, sans leurs contenus (ni briefs, ni notes, ni budgets publicitaires).
create or replace function public.finance_clients()
returns table (id uuid, name text, status text, contact_email text, retainer numeric, contract_end date, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.name, c.status, c.contact_email, c.retainer, c.contract_end, c.created_at
    from public.clients c
   where (select my_has_finance())
$$;
revoke all on function public.finance_clients() from public, anon;
grant execute on function public.finance_clients() to authenticated, service_role;

-- Les ventes signées dans Marketing (étape « Gagné », ou issue « Signé » hors étape « Perdu » : isSigned dans l'app), et rien d'autre du CRM : ni téléphone, ni note.
-- La date suit la règle des tableaux de bord Marketing : le jour où l'affaire est passée à une étape « gagné ».
create or replace function public.finance_sales()
returns table (prospect_id uuid, contact_name text, company text, email text, amount_ht numeric, signed_at timestamptz,
               closer_id uuid, closer_name text, setter_name text, client_id uuid, client_name text, client_status text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(ct.name), ''), nullif(btrim(p.name), '')), nullif(btrim(ct.company), ''), coalesce(ct.email, p.email), p.signed_amount,
         coalesce(case when s.kind = 'gagne' then p.stage_changed_at end, r.created_at, cp.created_at, p.updated_at),
         p.closer_id, closer.display_name, setter.display_name, cl.id, cl.name, cl.status
    from public.marketing_prospects p
    left join public.marketing_pipeline_stages s on s.id = p.stage_id
    left join public.marketing_contacts ct on ct.id = p.contact_id
    left join public.marketing_automation_runs r on r.dedupe_key = 'signed:' || p.id::text
    left join public.marketing_client_proposals cp on cp.prospect_id = p.id
    left join public.clients cl on cl.id = cp.client_id
    left join public.profiles closer on closer.id = p.closer_id
    left join public.profiles setter on setter.id = p.setter_id
   where (select my_has_any_module(array['finance_accueil','finance_ventes','finance_factures','finance_clients']))
     and (s.kind = 'gagne' or (p.outcome = 'signe' and s.kind is distinct from 'perdu'))
$$;
revoke all on function public.finance_sales() from public, anon;
grant execute on function public.finance_sales() to authenticated, service_role;

-- Les noms de ceux qui saisissent (« enregistré par … »).
create or replace function public.finance_members()
returns table (id uuid, display_name text)
language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(p.display_name), ''), 'Membre')
    from public.profiles p
   where (select my_has_finance()) and p.role in ('agency', 'finance')
$$;
revoke all on function public.finance_members() from public, anon;
grant execute on function public.finance_members() to authenticated, service_role;

-- ─── 10. Justificatifs ───────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('finance', 'finance', false, 15728640, array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif'])
  on conflict (id) do nothing;
drop policy if exists finance_receipts_read on storage.objects;
create policy finance_receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'finance' and (select public.my_has_any_module(array['finance_depenses','finance_exports'])));
drop policy if exists finance_receipts_write on storage.objects;
create policy finance_receipts_write on storage.objects for all to authenticated
  using (bucket_id = 'finance' and (select public.my_has_module('finance_depenses')))
  with check (bucket_id = 'finance' and (select public.my_has_module('finance_depenses')));

-- ─── Version de la base lue par Finance ──────────────────────────────────────
insert into public.finance_settings (key, value) values ('schema', jsonb_build_object('version', 30))
  on conflict (key) do update set value = jsonb_build_object('version', greatest(30, coalesce((public.finance_settings.value->>'version')::int, 0)));
