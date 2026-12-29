-- Cockpit (0031) : chaque administrateur a SON cockpit, personne d'autre ne lit sa santé ni son argent. À jouer après
-- local-shim.sql et les migrations. Tout est annulé à la fin.
begin;
create or replace function pg_temp.be(p uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', p::text, true); execute 'set local role authenticated'; end $$;
create or replace function pg_temp.refused(q text) returns boolean language plpgsql as $$ declare n int; begin execute q; get diagnostics n = row_count; return n = 0; exception when others then return true; end $$;
insert into auth.users (id, email) values ('c0000000-0000-4000-8000-000000000001','cockpit-a@essai.invalid'),('c0000000-0000-4000-8000-000000000002','cockpit-b@essai.invalid'),('c0000000-0000-4000-8000-000000000003','cockpit-m@essai.invalid'),('c0000000-0000-4000-8000-000000000004','cockpit-s@essai.invalid'),('c0000000-0000-4000-8000-000000000005','cockpit-f@essai.invalid') on conflict do nothing;
insert into public.profiles (id, role, display_name, email) select id, 'agency', email, email from auth.users where email like 'cockpit-%' on conflict (id) do nothing;
update public.profiles set role='agency', permissions=null where id in ('c0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000002');
update public.profiles set role='agency', permissions='["clients"]'::jsonb where id='c0000000-0000-4000-8000-000000000003';
update public.profiles set role='marketing', client_id=null, permissions='["marketing_espace"]'::jsonb where id='c0000000-0000-4000-8000-000000000004';
update public.profiles set role='finance', client_id=null, permissions='["finance_accueil"]'::jsonb where id='c0000000-0000-4000-8000-000000000005';

do $$
declare a uuid := 'c0000000-0000-4000-8000-000000000001'; b uuid := 'c0000000-0000-4000-8000-000000000002'; acc uuid; who uuid; n int;
begin
  perform pg_temp.be(a);
  insert into public.cockpit_measures (owner_id, key, day, value) values (a, 'sommeil', current_date, 7.5);
  insert into public.cockpit_accounts (owner_id, name, kind) values (a, 'Livret', 'epargne') returning id into acc;
  insert into public.cockpit_balances (account_id, day, amount) values (acc, current_date, 1000);
  insert into public.cockpit_settings (owner_id, targets) values (a, '{"sommeil":8}');
  insert into public.cockpit_reads (owner_id, body) values (a, 'Lecture');
  reset role;
  insert into public.cockpit_connections (owner_id, provider, secret) values (a, 'sante', 'empreinte-a');
  perform pg_temp.be(a);
  if (select count(*) from public.cockpit_measures) <> 1 or (select count(*) from public.cockpit_balances) <> 1 then raise exception 'FAIL propriétaire : ne lit pas son cockpit'; end if;
  if not pg_temp.refused('select secret from public.cockpit_connections') then raise exception 'FAIL le secret d''une connexion se lit'; end if;
  if (select count(provider) from public.cockpit_connections) <> 1 then raise exception 'FAIL l''état de la connexion ne se lit pas'; end if;
  if not pg_temp.refused($q$insert into public.cockpit_connections (owner_id, provider, secret) values (auth.uid(), 'whoop', 'x')$q$) then raise exception 'FAIL une connexion s''écrit sans le serveur'; end if;
  if not pg_temp.refused($q$insert into public.cockpit_measures (owner_id, key, day, value) values (auth.uid(), 'sommeil', current_date - 1, 'NaN')$q$) then raise exception 'FAIL une valeur NaN passe'; end if;
  raise notice 'PASS propriétaire : lit et écrit son cockpit, jamais le secret d''une connexion';
  reset role;

  perform pg_temp.be(b);
  if (select count(*) from public.cockpit_measures) + (select count(*) from public.cockpit_accounts) + (select count(*) from public.cockpit_balances) + (select count(*) from public.cockpit_settings) + (select count(*) from public.cockpit_reads) + (select count(provider) from public.cockpit_connections) <> 0 then raise exception 'FAIL un autre administrateur lit la santé ou l''argent'; end if;
  if not pg_temp.refused(format('insert into public.cockpit_measures (owner_id, key, day, value) values (%L, ''pas'', current_date, 1)', a)) then raise exception 'FAIL écriture chez un autre'; end if;
  if not pg_temp.refused(format('update public.cockpit_accounts set name = ''x'' where id = %L', acc)) then raise exception 'FAIL modification chez un autre'; end if;
  if not pg_temp.refused(format('insert into public.cockpit_balances (account_id, day, amount) values (%L, current_date - 1, 1)', acc)) then raise exception 'FAIL solde chez un autre'; end if;
  if not pg_temp.refused(format('insert into public.cockpit_viewers (viewer_id, owner_id) values (%L, %L)', b, a)) then raise exception 'FAIL un administrateur s''ouvre le cockpit d''un autre'; end if;
  raise notice 'PASS un autre administrateur ne voit et n''écrit rien';
  reset role;

  foreach who in array array['c0000000-0000-4000-8000-000000000003','c0000000-0000-4000-8000-000000000004','c0000000-0000-4000-8000-000000000005']::uuid[] loop
    perform pg_temp.be(who);
    if my_cockpit() is not null or (select count(*) from public.cockpit_measures) + (select count(*) from public.cockpit_accounts) <> 0 then raise exception 'FAIL % voit un cockpit', who; end if;
    if not pg_temp.refused('insert into public.cockpit_measures (owner_id, key, day, value) values (auth.uid(), ''pas'', current_date, 1)') then raise exception 'FAIL % écrit une mesure', who; end if;
    if not pg_temp.refused(format('insert into public.cockpit_viewers (viewer_id, owner_id) values (%L, auth.uid())', b)) then raise exception 'FAIL % ouvre un cockpit', who; end if;
    reset role;
  end loop;
  raise notice 'PASS membre limité, commercial, comptable : aucun cockpit';

  perform pg_temp.be(a);
  if not pg_temp.refused('insert into public.cockpit_viewers (viewer_id, owner_id) values (''c0000000-0000-4000-8000-000000000003'', auth.uid())') then raise exception 'FAIL cockpit ouvert à un membre limité'; end if;
  if not pg_temp.refused(format('insert into public.cockpit_viewers (viewer_id, owner_id, accepted) values (%L, auth.uid(), true)', b)) then raise exception 'FAIL accepté à la place de l''autre'; end if;
  insert into public.cockpit_viewers (viewer_id, owner_id) values (b, a);
  if not pg_temp.refused(format('update public.cockpit_viewers set accepted = true where viewer_id = %L', b)) then raise exception 'FAIL le propriétaire accepte à la place de l''autre'; end if;
  reset role;
  perform pg_temp.be(b);
  if my_cockpit() <> b then raise exception 'FAIL cockpit imposé sans accord'; end if;
  update public.cockpit_viewers set accepted = true where viewer_id = b;
  if my_cockpit() <> a or (select count(*) from public.cockpit_measures) <> 1 then raise exception 'FAIL second compte : ne voit pas le cockpit ouvert'; end if;
  insert into public.cockpit_measures (owner_id, key, day, value) values (a, 'pas', current_date, 8000);
  reset role; update public.profiles set disabled_at = now() where id = a; perform pg_temp.be(b);
  if my_cockpit() <> b or (select count(*) from public.cockpit_measures) <> 0 then raise exception 'FAIL propriétaire désactivé : son cockpit se lit encore'; end if;
  reset role; update public.profiles set disabled_at = null, permissions = '["clients"]'::jsonb where id = a; perform pg_temp.be(b);
  if my_cockpit() <> b then raise exception 'FAIL propriétaire sans accès complet : son cockpit se lit encore'; end if;
  reset role; update public.profiles set permissions = null where id = a; perform pg_temp.be(b);
  if my_cockpit() <> a then raise exception 'FAIL propriétaire rétabli'; end if;
  raise notice 'PASS second compte : plus rien dès que le propriétaire n''est plus un administrateur actif';
  delete from public.cockpit_viewers where viewer_id = b;
  if my_cockpit() <> b or (select count(*) from public.cockpit_measures) <> 0 then raise exception 'FAIL le lien coupé laisse voir'; end if;
  raise notice 'PASS second compte : seulement après son accord, et jusqu''à ce qu''on coupe';
  reset role;

  execute 'set local role anon'; perform set_config('request.jwt.claims', '', true); perform set_config('request.jwt.claim.sub', '', true);
  if not pg_temp.refused('select 1 from public.cockpit_measures') then raise exception 'FAIL non connecté'; end if;
  reset role;
  delete from public.profiles where id = a; get diagnostics n = row_count;
  if n <> 1 or exists (select 1 from public.cockpit_measures where owner_id = a) or exists (select 1 from public.cockpit_accounts where owner_id = a) then raise exception 'FAIL compte supprimé : des données personnelles restent'; end if;
  raise notice 'PASS non connecté : rien ; compte supprimé : ses données partent avec lui';
end $$;
rollback;
