-- ============================================================================
-- Iconflow — 0031 ICONFLOW COCKPIT (le tableau de bord personnel du fondateur)
-- Additif et rejouable. Retour arrière : supabase/rollbacks/0031_cockpit.down.sql
--
-- Le cockpit relie l'agence (Marketing, Finance), la santé et l'argent personnel. Les chiffres de l'agence sont lus où ils
-- vivent déjà : rien n'est recopié. Ne sont gardés ici que ce qui n'existe nulle part ailleurs :
--   • cockpit_measures   : une valeur par jour (sommeil, énergie, vues Instagram, dépense publicitaire…) et par compte relié.
--   • cockpit_accounts   : les comptes personnels (courant, épargne, placements, dettes…), et cockpit_balances : leurs soldes.
--   • cockpit_settings   : les objectifs et préférences.
--   • cockpit_reads      : la lecture du jour écrite par Claude.
--   • cockpit_viewers    : un second compte administrateur de la même personne, à qui le propriétaire ouvre SON cockpit.
--   • cockpit_connections: les connexions (clé du lien santé, WHOOP…). Leur secret n'est lisible que par le serveur.
-- Santé et argent sont privés : chaque administrateur a son cockpit, et personne d'autre ne le lit, même administrateur.
-- Aucune table existante n'est modifiée.
-- ============================================================================
set client_min_messages = warning;

create table if not exists public.cockpit_viewers (
  viewer_id uuid primary key references public.profiles(id) on delete cascade,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  accepted boolean not null default false,                                     -- le second compte accepte : sinon ses propres saisies iraient chez un autre
  created_at timestamptz not null default now(),
  constraint cockpit_viewers_other check (viewer_id <> owner_id)
);

-- Le cockpit que voit le compte connecté : celui qu'on lui a ouvert et qu'il a accepté, tant que son propriétaire est lui-même un
-- administrateur actif (il doit pouvoir couper), sinon le sien. null pour qui n'est pas administrateur.
create or replace function public.my_cockpit() returns uuid
language sql stable security definer set search_path = public as $$
  select case when my_is_full_access() then coalesce((
    select v.owner_id from public.cockpit_viewers v join public.profiles p on p.id = v.owner_id
    where v.viewer_id = auth.uid() and v.accepted and p.role = 'agency' and p.permissions is null and p.disabled_at is null), auth.uid()) end
$$;
revoke all on function public.my_cockpit() from public, anon;
grant execute on function public.my_cockpit() to authenticated, service_role;

create table if not exists public.cockpit_settings (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  targets jsonb not null default '{}'::jsonb check (jsonb_typeof(targets) = 'object' and pg_column_size(targets) < 8000),
  prefs jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object' and pg_column_size(prefs) < 8000),
  updated_at timestamptz not null default now()
);

create table if not exists public.cockpit_measures (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  key text not null check (key ~ '^[a-z_]{2,40}$'),
  account text not null default '' check (char_length(account) <= 80),       -- « @iconflow », « Iconflow PUB »… ; vide : sans compte
  day date not null check (day between date '2015-01-01' and current_date + 1),
  value numeric(14,4) not null check (value >= 0),                             -- « NaN » passerait >= 0 : l'application le refuse
  source text not null default 'toi' check (source in ('toi','claude','sante','whoop','meta')),
  updated_at timestamptz not null default now(),
  primary key (owner_id, key, account, day),
  constraint cockpit_measures_finite check (value <> 'NaN'::numeric)
);
create index if not exists cockpit_measures_day_idx on public.cockpit_measures (owner_id, day desc);

create table if not exists public.cockpit_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  kind text not null check (kind in ('pro','courant','epargne','placement','crypto','immobilier','autre','dette')),
  position integer not null default 0,
  closed_on date,                                                               -- compte fermé : il reste dans l'historique
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cockpit_accounts_owner_idx on public.cockpit_accounts (owner_id, position);

create table if not exists public.cockpit_balances (
  account_id uuid not null references public.cockpit_accounts(id) on delete cascade,
  day date not null check (day between date '2015-01-01' and current_date + 1),
  amount numeric(14,2) not null check (amount <> 'NaN'::numeric),               -- une dette s'écrit en positif : elle se soustrait
  source text not null default 'toi' check (source in ('toi','claude')),
  updated_at timestamptz not null default now(),
  primary key (account_id, day)
);

create table if not exists public.cockpit_reads (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  day date not null default current_date,
  body text not null check (char_length(btrim(body)) between 1 and 1200),
  source text not null default 'claude' check (source in ('claude','toi')),
  updated_at timestamptz not null default now(),
  primary key (owner_id, day)
);

create table if not exists public.cockpit_connections (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('sante','whoop','meta')),
  secret text not null check (char_length(secret) <= 8000),                     -- empreinte de la clé (santé) ou jetons chiffrés : jamais renvoyé
  account text check (account is null or char_length(account) <= 160),
  expires_at timestamptz,
  last_sync_at timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, provider)
);
create unique index if not exists cockpit_connections_sante_key on public.cockpit_connections (secret) where provider = 'sante';

do $$
declare t text;
begin
  foreach t in array array['cockpit_settings','cockpit_measures','cockpit_accounts','cockpit_balances','cockpit_reads','cockpit_connections'] loop
    if not exists (select 1 from pg_trigger where tgname = t || '_touch_updated_at') then
      execute format('create trigger %I before update on public.%I for each row execute function public.touch_updated_at()', t || '_touch_updated_at', t);
    end if;
  end loop;
end $$;

-- ─── Accès ligne par ligne ───────────────────────────────────────────────────
alter table public.cockpit_viewers enable row level security;
alter table public.cockpit_settings enable row level security;
alter table public.cockpit_measures enable row level security;
alter table public.cockpit_accounts enable row level security;
alter table public.cockpit_balances enable row level security;
alter table public.cockpit_reads enable row level security;
alter table public.cockpit_connections enable row level security;
revoke all on table public.cockpit_viewers, public.cockpit_settings, public.cockpit_measures, public.cockpit_accounts, public.cockpit_balances, public.cockpit_reads, public.cockpit_connections from anon, authenticated;
grant select, delete on table public.cockpit_viewers to authenticated;
grant insert (viewer_id, owner_id) on table public.cockpit_viewers to authenticated;
grant update (accepted) on table public.cockpit_viewers to authenticated;
grant select, insert, update, delete on table public.cockpit_settings, public.cockpit_measures, public.cockpit_accounts, public.cockpit_balances, public.cockpit_reads to authenticated;
-- Connexions : l'état se lit, le secret jamais ; seul le serveur (clé service) écrit.
grant select (owner_id, provider, account, expires_at, last_sync_at, last_error, created_at, updated_at) on table public.cockpit_connections to authenticated;
grant all on table public.cockpit_viewers, public.cockpit_settings, public.cockpit_measures, public.cockpit_accounts, public.cockpit_balances, public.cockpit_reads, public.cockpit_connections to service_role;

do $$
declare t text;
begin
  foreach t in array array['cockpit_settings','cockpit_measures','cockpit_accounts','cockpit_reads'] loop
    execute format('drop policy if exists %I on public.%I', t || '_mine', t);
    execute format('create policy %I on public.%I for all to authenticated using (owner_id = (select my_cockpit())) with check (owner_id = (select my_cockpit()))', t || '_mine', t);
  end loop;
end $$;
drop policy if exists cockpit_balances_mine on public.cockpit_balances;
create policy cockpit_balances_mine on public.cockpit_balances for all to authenticated
  using (exists (select 1 from public.cockpit_accounts a where a.id = account_id and a.owner_id = (select my_cockpit())))
  with check (exists (select 1 from public.cockpit_accounts a where a.id = account_id and a.owner_id = (select my_cockpit())));
drop policy if exists cockpit_connections_mine on public.cockpit_connections;
create policy cockpit_connections_mine on public.cockpit_connections for select to authenticated using (owner_id = (select my_cockpit()));

-- Ouvrir son cockpit à un autre compte : seul le propriétaire le propose, à un administrateur à accès complet, et seul ce
-- compte l'accepte. Les deux voient le lien et peuvent le couper.
drop policy if exists cockpit_viewers_read on public.cockpit_viewers;
create policy cockpit_viewers_read on public.cockpit_viewers for select to authenticated using ((select my_is_full_access()) and (owner_id = auth.uid() or viewer_id = auth.uid()));
drop policy if exists cockpit_viewers_open on public.cockpit_viewers;
create policy cockpit_viewers_open on public.cockpit_viewers for insert to authenticated
  with check ((select my_is_full_access()) and owner_id = auth.uid()
              and exists (select 1 from public.profiles p where p.id = viewer_id and p.role = 'agency' and p.permissions is null and p.disabled_at is null));
drop policy if exists cockpit_viewers_accept on public.cockpit_viewers;
create policy cockpit_viewers_accept on public.cockpit_viewers for update to authenticated using ((select my_is_full_access()) and viewer_id = auth.uid()) with check (viewer_id = auth.uid());
drop policy if exists cockpit_viewers_close on public.cockpit_viewers;
create policy cockpit_viewers_close on public.cockpit_viewers for delete to authenticated using ((select my_is_full_access()) and (owner_id = auth.uid() or viewer_id = auth.uid()));
