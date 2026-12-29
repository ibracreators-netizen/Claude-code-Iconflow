-- Banque de Finance (0032) : un virement ne sert qu'une fois, le rattacher crée un vrai paiement, le retirer le libère ; seules les
-- bonnes pages de Finance lisent. À jouer après local-shim.sql et les migrations. Tout est annulé à la fin.
begin;
create or replace function pg_temp.be(p uuid) returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true); perform set_config('request.jwt.claim.sub', p::text, true); execute 'set local role authenticated'; end $$;
create or replace function pg_temp.server() returns void language plpgsql as $$ begin perform set_config('request.jwt.claims', '{"role":"service_role"}', true); perform set_config('request.jwt.claim.sub', '', true); execute 'set local role service_role'; end $$;
create or replace function pg_temp.fails(q text, wanted text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return sqlerrm like '%' || wanted || '%'; end $$;
insert into auth.users (id, email) values ('d0000000-0000-4000-8000-000000000001','banque-admin@essai.invalid'),('d0000000-0000-4000-8000-000000000002','banque-compta@essai.invalid'),('d0000000-0000-4000-8000-000000000003','banque-depenses@essai.invalid'),('d0000000-0000-4000-8000-000000000004','banque-setter@essai.invalid'),('d0000000-0000-4000-8000-000000000005','banque-membre@essai.invalid');
insert into public.profiles (id, role, display_name, email) select id, 'agency', email, email from auth.users where email like 'banque-%' on conflict (id) do nothing;
update public.profiles set role='agency', permissions=null where id='d0000000-0000-4000-8000-000000000001';
update public.profiles set role='finance', client_id=null, permissions='["finance_encaissements"]'::jsonb where id='d0000000-0000-4000-8000-000000000002';
update public.profiles set role='finance', client_id=null, permissions='["finance_depenses"]'::jsonb where id='d0000000-0000-4000-8000-000000000003';
update public.profiles set role='marketing', client_id=null, permissions='["marketing_espace"]'::jsonb where id='d0000000-0000-4000-8000-000000000004';
update public.profiles set role='agency', permissions='["clients","factures"]'::jsonb where id='d0000000-0000-4000-8000-000000000005';

do $$
declare admin uuid := 'd0000000-0000-4000-8000-000000000001'; compta uuid := 'd0000000-0000-4000-8000-000000000002'; who uuid; c uuid; f1 uuid; f2 uuid; m1 uuid; m2 uuid; m3 uuid; m4 uuid; m5 uuid; p uuid; q uuid := gen_random_uuid(); n int;
begin
  insert into public.clients (name, slug) values ('Client banque', 'client-banque-essai') returning id into c;
  insert into public.invoices (client_id, type, status, number, issue_date, due_date, lines) values (c, 'facture', 'envoyee', 'F-2026-9001', current_date, current_date + 30, '[{"id":"a","label":"x","qty":1,"unit_price":1000,"vat_pct":20}]') returning id into f1;
  insert into public.invoices (client_id, type, status, number, issue_date, due_date, lines) values (c, 'facture', 'envoyee', 'F-2026-9002', current_date, current_date + 30, '[{"id":"a","label":"x","qty":1,"unit_price":500,"vat_pct":0}]') returning id into f2;

  -- Le serveur dépose des virements, puis en rattache un tout seul.
  perform pg_temp.server();
  insert into public.finance_bank_movements (provider, external_id, status, amount, currency, received_on, payer, reference) values
    ('airwallex','essai-1','recu',1700,'EUR',current_date,'Client banque','F-2026-9001 F-2026-9002'), ('airwallex','essai-2','en_attente',500,'EUR',current_date,null,null),
    ('airwallex','essai-3','recu',500,'USD',current_date,null,null), ('airwallex','essai-4','recu',10,'EUR',current_date,'Moi',null);
  insert into public.finance_bank_balances (provider, currency, day, amount) values ('airwallex','EUR',current_date,1710);
  select id into m1 from public.finance_bank_movements where external_id='essai-1'; select id into m2 from public.finance_bank_movements where external_id='essai-2';
  select id into m3 from public.finance_bank_movements where external_id='essai-3'; select id into m4 from public.finance_bank_movements where external_id='essai-4';
  if not pg_temp.fails('insert into public.finance_bank_movements (provider, external_id, status, amount, currency, received_on) values (''airwallex'',''essai-1'',''recu'',1,''EUR'',current_date)', 'finance_bank_movements_once') then raise exception 'FAIL un virement entre deux fois'; end if;
  p := public.finance_bank_match(m1, f1, 1200, q, true);
  if p <> q or public.finance_bank_match(m1, f1, 1200, q, true) <> q then raise exception 'FAIL la même demande ne rend pas le même paiement'; end if;
  reset role;
  if (select status from public.invoices where id = f1) <> 'payee' or (select count(*) from public.finance_payments where invoice_id = f1) <> 1 then raise exception 'FAIL la facture n''est pas payée une seule fois'; end if;
  -- Le libellé reste sur le virement : un membre de Studio limité à la facturation lit les paiements, pas la banque.
  if (select reference from public.finance_payments where id = q) is not null then raise exception 'FAIL le libellé du virement est recopié dans le paiement'; end if;
  perform pg_temp.be('d0000000-0000-4000-8000-000000000005');
  if (select count(*) from public.finance_payments where id = q) <> 1 or (select row_to_json(x)::text from public.finance_payments x where id = q) like '%9002%' then raise exception 'FAIL le membre limité à la facturation lit ce que le payeur a écrit'; end if;
  reset role;
  raise notice 'PASS le serveur rattache un virement : la facture est payée, une seule fois, et le libellé ne sort pas de la banque';

  -- Une personne de Finance rattache le reste, jamais plus que le virement.
  perform pg_temp.be(compta);
  if (select count(*) from public.finance_bank_movements) <> 4 or (select count(*) from public.finance_bank_balances) <> 1 then raise exception 'FAIL le comptable ne lit pas la banque'; end if;
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 500.01, gen_random_uuid())', m1, f2), 'movement_amount') then raise exception 'FAIL plus que le virement'; end if;
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 500, gen_random_uuid(), true)', m1, f2), 'forbidden_module') then raise exception 'FAIL une personne se fait passer pour la règle automatique'; end if;
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 500, gen_random_uuid())', m2, f2), 'movement_not_received') then raise exception 'FAIL virement pas encore crédité'; end if;
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 500, gen_random_uuid())', m3, f2), 'movement_currency') then raise exception 'FAIL une autre devise compte comme des euros'; end if;
  if not pg_temp.fails(format('select public.finance_bank_decide(%L, ''moi'')', m1), 'movement_matched') then raise exception 'FAIL un virement rattaché devient « pas un revenu »'; end if;
  p := public.finance_bank_match(m1, f2, 500, gen_random_uuid());
  if (select created_by from public.finance_payments where id = p) <> compta then raise exception 'FAIL le paiement ne porte pas son auteur'; end if;
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 0.01, gen_random_uuid())', m1, f2), 'movement_amount') then raise exception 'FAIL virement vidé réutilisé'; end if;
  raise notice 'PASS un virement paie plusieurs factures, jamais plus que son montant';

  -- Le paiement d'un virement garde son montant ; sa note se corrige. Un reste dû qui a changé depuis la vérification arrête tout.
  if not pg_temp.fails(format('update public.finance_payments set amount = 900 where id = %L', p), 'payment_from_bank') then raise exception 'FAIL le montant d''un virement se modifie'; end if;
  update public.finance_payments set note = 'relu', amount = 500 where id = p;
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 10, gen_random_uuid(), false, 0)', m4, f2), 'changed') then raise exception 'FAIL facture payée entre-temps, payée encore'; end if;
  if public.finance_bank_match(m1, f2, 500, p, false, 0) <> p then raise exception 'FAIL le même envoi répété est refusé'; end if;
  raise notice 'PASS montant gardé ; facture payée entre-temps : rien n''est écrit';

  -- Retirer le paiement libère le virement, et la règle automatique n'y revient pas.
  delete from public.finance_payments where id = q;
  reset role;
  if (select status from public.invoices where id = f1) <> 'envoyee' or not (select hands_off from public.finance_bank_movements where id = m1) then raise exception 'FAIL retirer un paiement ne libère pas le virement'; end if;
  perform pg_temp.server();
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 1200, gen_random_uuid(), true)', m1, f1), 'movement_hands_off') then raise exception 'FAIL la règle automatique refait ce qu''on a défait'; end if;
  reset role;
  raise notice 'PASS retirer le paiement libère le virement, sans le rattacher de nouveau tout seul';

  -- Un paiement déjà saisi à la main est relié, pas compté deux fois.
  perform pg_temp.be(compta);
  insert into public.finance_payments (id, invoice_id, amount, paid_on, method, created_by) values (q, f1, 1200, current_date, 'virement', compta);
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 1200, %L)', m1, f2, q), 'payment_mismatch') then raise exception 'FAIL relié à la mauvaise facture'; end if;
  perform public.finance_bank_match(m1, f1, 1200, q);
  if (select count(*) from public.finance_payments where invoice_id = f1) <> 1 then raise exception 'FAIL paiement compté deux fois'; end if;
  -- Défaire ce lien garde le paiement saisi à la main ; un paiement né d'un virement ne se sépare pas.
  if not pg_temp.fails(format('select public.finance_bank_unlink(%L)', p), 'payment_from_bank') then raise exception 'FAIL un paiement né d''un virement se sépare de lui'; end if;
  perform public.finance_bank_unlink(q); perform public.finance_bank_unlink(q);
  if (select count(*) from public.finance_payments where id = q) <> 1 or exists (select 1 from public.finance_bank_matches where payment_id = q) then raise exception 'FAIL défaire le lien efface le paiement saisi à la main'; end if;
  perform public.finance_bank_match(m1, f1, 1200, q);
  -- « Saisi en euros » : seulement pour une autre devise.
  if not pg_temp.fails(format('select public.finance_bank_decide(%L, ''saisi'')', m4), 'finance_bank_movements_typed') then raise exception 'FAIL un virement en euros noté « saisi en euros »'; end if;
  perform public.finance_bank_decide(m3, 'saisi'); perform public.finance_bank_decide(m3, null);
  perform public.finance_bank_decide(m4, 'moi');
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 10, gen_random_uuid())', m4, f2), 'movement_not_income') then raise exception 'FAIL « pas un revenu » paie une facture'; end if;
  perform public.finance_bank_decide(m4, null);
  if (select decision from public.finance_bank_movements where id = m4) is not null or not (select hands_off from public.finance_bank_movements where id = m4) then raise exception 'FAIL la décision ne se défait pas, ou la règle automatique y revient'; end if;
  perform pg_temp.server();
  insert into public.finance_bank_movements (provider, external_id, status, amount, currency, received_on, own) values ('airwallex','essai-5','recu',5,'EUR',current_date,true) returning id into m5;
  if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 5, gen_random_uuid(), true)', m5, f2), 'movement_hands_off') then raise exception 'FAIL l''agence se paie elle-même toute seule'; end if;
  delete from public.finance_bank_movements where id = m5;
  reset role;
  raise notice 'PASS paiement déjà saisi relié sans doublon ; « pas un revenu » se décide et se défait';

  -- Personne n'écrit directement, et les autres comptes ne lisent rien.
  foreach who in array array[admin, compta] loop
    perform pg_temp.be(who);
    if not pg_temp.fails('update public.finance_bank_movements set amount = 1', 'permission denied') or not pg_temp.fails('delete from public.finance_bank_matches', 'permission denied') or not pg_temp.fails('insert into public.finance_bank_balances values (''airwallex'',''EUR'',current_date-1,1)', 'permission denied') then raise exception 'FAIL écriture directe'; end if;
    reset role;
  end loop;
  foreach who in array array['d0000000-0000-4000-8000-000000000003'::uuid,'d0000000-0000-4000-8000-000000000004','d0000000-0000-4000-8000-000000000005'] loop
    perform pg_temp.be(who);
    select (select count(*) from public.finance_bank_movements) + (select count(*) from public.finance_bank_balances) + (select count(*) from public.finance_bank_matches) + (select count(*) from public.finance_bank_state) into n;
    if n <> 0 then raise exception 'FAIL % lit la banque', who; end if;
    if not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 1, gen_random_uuid())', m4, f2), 'forbidden_module') or not pg_temp.fails(format('select public.finance_bank_decide(%L, ''moi'')', m4), 'forbidden_module')
      or not pg_temp.fails(format('select public.finance_bank_unlink(%L)', q), 'forbidden_module') then raise exception 'FAIL % agit sur la banque', who; end if;
    reset role;
  end loop;
  execute 'set local role anon';
  if not pg_temp.fails('select * from public.finance_bank_movements', 'permission denied') or not pg_temp.fails(format('select public.finance_bank_match(%L, %L, 1, gen_random_uuid())', m4, f2), 'permission denied') then raise exception 'FAIL un inconnu lit ou agit'; end if;
  reset role;
  raise notice 'PASS commercial, membre limité, comptable sans la page, inconnu : ni lecture ni geste ; personne n''écrit en direct';
end $$;
rollback;
