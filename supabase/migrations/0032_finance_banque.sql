-- ════════════════════════════════════════════════════════════════════════════
-- 0032 · Finance : la banque (Airwallex, en lecture seule)
--
-- Les virements reçus arrivent ici tout seuls (serveur, clé service). Une personne de Finance, ou la règle « certaine » de
-- l'application, rattache un virement à une facture : c'est un paiement comme un autre (finance_payments, 0030), qui garde
-- le lien vers son virement. Retirer le paiement libère le virement. Aucune ligne existante n'est modifiée.
--
-- Aucune coordonnée bancaire n'est gardée : ni IBAN, ni numéro de compte, ni réponse brute de la banque.
-- Rejouable. Retour arrière : supabase/rollbacks/0032_finance_banque.down.sql (les paiements déjà enregistrés restent).
-- ════════════════════════════════════════════════════════════════════════════
set client_min_messages = warning;

-- ─── 1. Où en est la lecture ─────────────────────────────────────────────────
create table if not exists public.finance_bank_state (
  provider text primary key check (provider in ('airwallex')),
  last_sync_at timestamptz,                                   -- dernière lecture réussie
  last_try_at timestamptz,                                    -- dernier essai, réussi ou non
  busy_until timestamptz,                                     -- une seule lecture à la fois : la place est prise jusque-là, et se libère seule
  last_error text check (last_error is null or char_length(last_error) <= 300),
  read_from date,                                             -- les virements sont lus depuis ce jour (l'historique se remplit en remontant)
  deposits_at timestamptz,                                    -- les virements sont tous lus jusqu'à cet instant, même si le solde ne l'a pas été
  deep_on date,                                               -- dernier jour où les virements anciens ont été relus
  unread jsonb not null default '{}'::jsonb check (jsonb_typeof(unread) = 'object'), -- virements illisibles : identifiant → jour où on l'a vu
  updated_at timestamptz not null default now()
);

-- ─── 2. Soldes, par devise et par jour (le dernier du jour gagne) ────────────
create table if not exists public.finance_bank_balances (
  provider text not null check (provider in ('airwallex')),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  day date not null,
  amount numeric(14,2) not null check (amount <> 'NaN'::numeric),
  read_at timestamptz not null default now(),
  primary key (provider, currency, day)
);

-- ─── 3. Virements reçus ──────────────────────────────────────────────────────
create table if not exists public.finance_bank_movements (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('airwallex')),
  external_id text not null check (char_length(external_id) between 1 and 80),
  status text not null check (status in ('en_attente','recu','annule')),
  amount numeric(14,2) not null check (amount > 0 and amount <> 'NaN'::numeric),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  received_on date not null,                                  -- jour de Paris : crédité, sinon arrivé
  arrived_on date,                                            -- jour de Paris où il est arrivé (la banque peut le garder en contrôle)
  payer text check (payer is null or char_length(payer) <= 160),
  reference text check (reference is null or char_length(reference) <= 300),
  own boolean not null default false,                         -- tiré par l'agence elle-même d'un autre compte à elle
  decision text check (decision in ('hors_ca')),              -- « Ce n'est pas un revenu »
  reason text check (reason in ('moi','remboursement','pret','autre','saisi')), -- « saisi » : autre devise, son paiement est saisi en euros à la main
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  hands_off boolean not null default false,                   -- une personne est revenue sur ce virement : la règle automatique n'y touche plus
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint finance_bank_movements_once unique (provider, external_id),
  constraint finance_bank_movements_reason check ((decision is null) = (reason is null)),
  constraint finance_bank_movements_typed check (reason is distinct from 'saisi' or currency <> 'EUR')
);
create index if not exists finance_bank_movements_day_idx on public.finance_bank_movements (received_on desc);

-- ─── 4. Quel virement explique quel paiement ─────────────────────────────────
-- Un virement peut payer plusieurs factures ; un paiement ne vient que d'un virement.
create table if not exists public.finance_bank_matches (
  payment_id uuid primary key references public.finance_payments(id) on delete cascade,
  movement_id uuid not null references public.finance_bank_movements(id) on delete cascade,
  auto boolean not null default false,
  linked boolean not null default false,                      -- le paiement était déjà saisi à la main : « Défaire » le garde
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists finance_bank_matches_movement_idx on public.finance_bank_matches (movement_id);

do $$
declare t text;
begin
  foreach t in array array['finance_bank_state','finance_bank_movements'] loop
    if not exists (select 1 from pg_trigger where tgname = t || '_touch_updated_at') then
      execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch_updated_at', t);
    end if;
  end loop;
end $$;

-- Défaire un rattachement (paiement retiré, ou lien retiré) : la règle automatique n'y touche plus.
create or replace function public.finance_bank_released() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.finance_bank_movements set hands_off = true where id = old.movement_id and not hands_off;
  return null;
end $$;
revoke all on function public.finance_bank_released() from public, anon, authenticated;
drop trigger if exists finance_bank_released on public.finance_bank_matches;
create trigger finance_bank_released after delete on public.finance_bank_matches for each row execute function public.finance_bank_released();

-- Un paiement qui vient d'un virement en garde le montant et la facture : sinon un virement de 1 000 € en paierait 1 500. On le
-- défait, puis on le rattache autrement. La date, la référence et la note se corrigent toujours.
create or replace function public.finance_bank_keeps_amount() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.finance_bank_matches x where x.payment_id = old.id) then raise exception 'payment_from_bank'; end if;
  return new;
end $$;
revoke all on function public.finance_bank_keeps_amount() from public, anon, authenticated;
drop trigger if exists finance_bank_keeps_amount on public.finance_payments;
create trigger finance_bank_keeps_amount before update of amount, invoice_id on public.finance_payments
  for each row when (new.amount is distinct from old.amount or new.invoice_id is distinct from old.invoice_id) execute function public.finance_bank_keeps_amount();

-- ─── 5. Les gestes ───────────────────────────────────────────────────────────
-- Qui agit : une personne de Finance qui saisit les paiements, ou le serveur (clé service).
create or replace function public.finance_bank_actor() returns text
language sql stable security definer set search_path = public as $$
  select case
    when coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role' then 'serveur'
    when auth.uid() is not null and my_has_any_module(array['finance_factures','finance_encaissements']) then 'personne' end
$$;
revoke all on function public.finance_bank_actor() from public, anon, authenticated;

/* Rattache un virement à une facture. `p_payment` est l'identifiant choisi par l'application : renvoyer la même demande rend le
   même paiement. S'il désigne un paiement déjà saisi à la main pour cette facture, il est relié sans être compté deux fois.
   Le libellé n'est pas recopié dans le paiement : d'autres comptes lisent les paiements, sans avoir droit à la banque.
   `p_seen_paid` : total des paiements de la facture au moment où l'application a vérifié le reste dû. S'il a changé depuis (une autre
   personne, un autre virement), rien n'est écrit : « changed ». Ordre des verrous : paiement, virement, facture, comme une suppression. */
drop function if exists public.finance_bank_match(uuid, uuid, numeric, uuid, boolean);
create or replace function public.finance_bank_match(p_movement uuid, p_invoice uuid, p_amount numeric, p_payment uuid, p_auto boolean default false, p_seen_paid numeric default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_who text := public.finance_bank_actor(); m public.finance_bank_movements; p public.finance_payments; v_used numeric; v_other uuid; v_paid numeric;
begin
  if v_who is null or (v_who = 'personne' and p_auto) then raise exception 'forbidden_module'; end if;
  if p_payment is null or p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then raise exception 'movement_amount'; end if;
  select * into p from public.finance_payments where id = p_payment for update;
  -- Le virement est verrouillé : deux personnes ne l'utilisent pas deux fois.
  select * into m from public.finance_bank_movements where id = p_movement for update;
  if not found then raise exception 'movement_not_found'; end if;
  select x.movement_id into v_other from public.finance_bank_matches x where x.payment_id = p_payment;
  if found then
    if v_other = p_movement then return p_payment; end if;
    raise exception 'payment_already_matched';
  end if;
  if m.status <> 'recu' then raise exception 'movement_not_received'; end if;
  if m.decision is not null then raise exception 'movement_not_income'; end if;
  if m.currency <> 'EUR' then raise exception 'movement_currency'; end if;
  if p_auto and (m.hands_off or m.own or exists (select 1 from public.finance_bank_matches x where x.movement_id = m.id)) then raise exception 'movement_hands_off'; end if;
  select coalesce(sum(y.amount), 0) into v_used from public.finance_bank_matches x join public.finance_payments y on y.id = x.payment_id where x.movement_id = m.id;
  if v_used + p_amount > m.amount then raise exception 'movement_amount'; end if;
  if p.id is not null then
    if p.invoice_id <> p_invoice or p.amount <> p_amount then raise exception 'payment_mismatch'; end if;
  else
    perform 1 from public.invoices where id = p_invoice for update;
    select coalesce(sum(y.amount), 0) into v_paid from public.finance_payments y where y.invoice_id = p_invoice;
    if p_seen_paid is not null and v_paid <> p_seen_paid then raise exception 'changed'; end if;
    insert into public.finance_payments (id, invoice_id, amount, paid_on, method, reference, note, created_by)
    values (p_payment, p_invoice, p_amount, m.received_on, 'virement', null, 'Virement reçu sur Airwallex', auth.uid());
  end if;
  insert into public.finance_bank_matches (payment_id, movement_id, auto, linked, created_by) values (p_payment, m.id, p_auto, p.id is not null, auth.uid());
  return p_payment;
end $$;

/* Sépare un virement d'un paiement que quelqu'un avait saisi à la main : le paiement reste, le virement redevient à rattacher. Un
   paiement né du virement, lui, se retire (finance_payments) : le lien part avec lui. Déjà séparé : rien à faire. */
create or replace function public.finance_bank_unlink(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_linked boolean;
begin
  if public.finance_bank_actor() is distinct from 'personne' then raise exception 'forbidden_module'; end if;
  perform 1 from public.finance_payments where id = p_payment for update;
  select x.linked into v_linked from public.finance_bank_matches x where x.payment_id = p_payment;
  if not found then return; end if;
  if not v_linked then raise exception 'payment_from_bank'; end if;
  delete from public.finance_bank_matches where payment_id = p_payment;
end $$;

/* « Ce n'est pas un revenu » (avec sa raison), ou l'inverse (`p_reason` null). Refusé si le virement paie déjà une facture. */
create or replace function public.finance_bank_decide(p_movement uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.finance_bank_actor() is distinct from 'personne' then raise exception 'forbidden_module'; end if;
  perform 1 from public.finance_bank_movements where id = p_movement for update;
  if not found then raise exception 'movement_not_found'; end if;
  if p_reason is not null and exists (select 1 from public.finance_bank_matches x where x.movement_id = p_movement) then raise exception 'movement_matched'; end if;
  update public.finance_bank_movements
     set decision = case when p_reason is null then null else 'hors_ca' end, reason = p_reason, hands_off = hands_off or (p_reason is null and decision is not null),
         decided_by = case when p_reason is null then null else auth.uid() end, decided_at = case when p_reason is null then null else now() end
   where id = p_movement;
end $$;
revoke all on function public.finance_bank_match(uuid, uuid, numeric, uuid, boolean, numeric) from public, anon;
revoke all on function public.finance_bank_decide(uuid, text) from public, anon;
revoke all on function public.finance_bank_unlink(uuid) from public, anon;
grant execute on function public.finance_bank_match(uuid, uuid, numeric, uuid, boolean, numeric) to authenticated, service_role;
grant execute on function public.finance_bank_decide(uuid, text) to authenticated;
grant execute on function public.finance_bank_unlink(uuid) to authenticated;

-- ─── 6. Droits : lire avec la bonne page de Finance, n'écrire que par les gestes ci-dessus ─────
alter table public.finance_bank_state enable row level security;
alter table public.finance_bank_balances enable row level security;
alter table public.finance_bank_movements enable row level security;
alter table public.finance_bank_matches enable row level security;
revoke all on table public.finance_bank_state, public.finance_bank_balances, public.finance_bank_movements, public.finance_bank_matches from anon, authenticated;
grant select on table public.finance_bank_state, public.finance_bank_balances, public.finance_bank_movements, public.finance_bank_matches to authenticated;
grant all on table public.finance_bank_state, public.finance_bank_balances, public.finance_bank_movements, public.finance_bank_matches to service_role;
do $$
declare t text;
begin
  -- Le solde de l'agence : tableau de bord et encaissements. Les virements : aussi avec les factures, pour les y rattacher.
  foreach t in array array['finance_bank_state','finance_bank_balances'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select my_has_any_module(array[%L,%L])))', t || '_read', t, 'finance_accueil', 'finance_encaissements');
  end loop;
  foreach t in array array['finance_bank_movements','finance_bank_matches'] loop
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select my_has_any_module(array[%L,%L,%L])))', t || '_read', t, 'finance_accueil', 'finance_encaissements', 'finance_factures');
  end loop;
end $$;
