-- ============================================================================
-- Test migration 0030 (IconFlow Finance). ROLLBACK à la fin.
-- À lancer sur une base de TEST, jamais sur la production.
-- Prouve, dans la base : le comptable n'ouvre que les pages de Finance cochées et ne lit rien de Studio ni de Marketing ;
-- un commercial, un membre limité de Studio et un client ne lisent rien de Finance ; la numérotation est sans trou.
-- ============================================================================
begin;
set local search_path = public;
insert into auth.users (id, email) values
  ('fff00000-0000-4000-8000-000000000001','admin@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000002','compta@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000003','depenses@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000004','closer@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000005','studio@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000006','client@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000007','facturation@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000008','equipe@icon-flow.test'),
  ('fff00000-0000-4000-8000-000000000009','encaissements@icon-flow.test'),
  ('fff00000-0000-4000-8000-00000000000a','ventes@icon-flow.test'),
  ('fff00000-0000-4000-8000-00000000000b','exports@icon-flow.test');
update profiles set role='agency', permissions=null, display_name='Admin' where id='fff00000-0000-4000-8000-000000000001';
update profiles set role='finance', client_id=null, display_name='Comptable', permissions='["finance_accueil","finance_ventes","finance_factures","finance_encaissements","finance_depenses","finance_clients","finance_exports"]'::jsonb where id='fff00000-0000-4000-8000-000000000002';
update profiles set role='finance', client_id=null, display_name='Saisie dépenses', permissions='["finance_depenses","clients","factures","marketing_prospects"]'::jsonb where id='fff00000-0000-4000-8000-000000000003';
update profiles set role='finance', client_id=null, display_name='Saisie paiements', permissions='["finance_encaissements"]'::jsonb where id='fff00000-0000-4000-8000-000000000009';
update profiles set role='finance', client_id=null, display_name='Lecture ventes', permissions='["finance_ventes"]'::jsonb where id='fff00000-0000-4000-8000-00000000000a';
update profiles set role='finance', client_id=null, display_name='Lecture exports', permissions='["finance_exports"]'::jsonb where id='fff00000-0000-4000-8000-00000000000b';
update profiles set role='marketing', marketing_role='closer', client_id=null, display_name='Closer', permissions='["marketing_prospects","marketing_contacts","finance_factures"]'::jsonb where id='fff00000-0000-4000-8000-000000000004';
update profiles set role='agency', client_id=null, display_name='Monteur', permissions='["dashboard","parametres","briefs","finance_factures","finance_depenses"]'::jsonb where id='fff00000-0000-4000-8000-000000000005';
update profiles set role='agency', client_id=null, display_name='Facturation Studio', permissions='["dashboard","parametres","factures"]'::jsonb where id='fff00000-0000-4000-8000-000000000007';
update profiles set role='agency', client_id=null, display_name='Équipe Studio', permissions='["dashboard","parametres","equipe"]'::jsonb where id='fff00000-0000-4000-8000-000000000008';

do $$ declare cl uuid; ct uuid; pr uuid; pr2 uuid; f1 uuid; st uuid; begin
  insert into clients (name, slug, contact_email, retainer, monthly_budget) values ('Client Finance test','client-finance-test','facture@exemple.fr', 1500, 9000) returning id into cl;
  update profiles set role='client', client_id=cl where id='fff00000-0000-4000-8000-000000000006';
  begin update profiles set client_id = cl where id='fff00000-0000-4000-8000-000000000002'; raise exception 'FAIL un comptable a pu être rattaché à un client';
  exception when check_violation then null; end;
  insert into marketing_contacts (name, email, phone, company) values ('Signé', 'signe@exemple.fr', '0611111111', 'Marque signée') returning id into ct;
  select id into st from marketing_pipeline_stages where kind='gagne' order by position limit 1;
  insert into marketing_prospects (name, email, contact_id, closer_id, outcome, signed_amount, stage_id, stage_changed_at, notes)
    values ('Signé','signe@exemple.fr', ct, 'fff00000-0000-4000-8000-000000000004','signe', 4000, st, '2026-12-10 10:00+00', 'note privée') returning id into pr;
  insert into marketing_client_proposals (prospect_id, status, client_id) values (pr, 'cree', cl);
  insert into marketing_prospects (name, email) values ('Pas signé','pas-signe@exemple.fr') returning id into pr2;
  -- Signé puis perdu (anciennes fiches), et signé à une étape en cours : seule la seconde est une vente.
  insert into marketing_prospects (name, email, outcome, signed_amount, stage_id) values
    ('Signé puis perdu','perdu@exemple.fr','signe', 700, (select id from marketing_pipeline_stages where kind='perdu' order by position limit 1)),
    ('Signé sans étape gagnée','encours@exemple.fr','signe', 800, (select id from marketing_pipeline_stages where kind='ouvert' order by position limit 1)),
    ('Signé sans étape','sansetape@exemple.fr','signe', 900, null);
  -- Numérotation : provisoire tant que la pièce est un brouillon, définitive et sans trou à l'émission, par type et par an.
  insert into invoices (number, client_id, type, status, issue_date) values ('F-2026-0041', cl, 'facture', 'envoyee', '2026-03-01');
  insert into invoices (number, client_id, type, status, issue_date, prospect_id, lines) values (next_invoice_number('facture'), cl, 'facture', 'brouillon', '2026-12-10', pr, '[{"id":"a","label":"Sprint","qty":1,"unit_price":2000,"vat_pct":20}]') returning id into f1;
  if (select number from invoices where id=f1) not like 'Brouillon-%' then raise exception 'FAIL un brouillon a un numéro définitif'; end if;
  insert into invoices (number, client_id, type, status, issue_date) values (next_invoice_number('devis'), cl, 'devis', 'envoyee', '2026-12-10');
  if not exists (select 1 from invoices where number='D-2026-0001') then raise exception 'FAIL le premier devis n''est pas D-2026-0001'; end if;
  update invoices set status='envoyee' where id=f1;
  if (select number from invoices where id=f1) <> 'F-2026-0042' then raise exception 'FAIL numéro attendu F-2026-0042, obtenu %', (select number from invoices where id=f1); end if;
  update invoices set status='payee' where id=f1; update invoices set status='envoyee' where id=f1;
  if (select number from invoices where id=f1) <> 'F-2026-0042' then raise exception 'FAIL un numéro définitif a changé'; end if;
  -- Plusieurs pièces émises d'un coup, et une autre année.
  insert into invoices (number, client_id, type, status, issue_date) select next_invoice_number('facture'), cl, 'facture', 'brouillon', d::date from unnest(array['2026-12-11','2026-12-12','2027-01-02']) d;
  update invoices set status='envoyee' where status='brouillon' and client_id=cl;
  if (select string_agg(number, ',' order by number) from invoices where client_id=cl and type='facture') <> 'F-2026-0041,F-2026-0042,F-2026-0043,F-2026-0044,F-2027-0001' then raise exception 'FAIL numérotation groupée : %', (select string_agg(number, ',' order by number) from invoices where client_id=cl and type='facture'); end if;
  -- Départ choisi dans les réglages ; jamais en dessous du dernier numéro donné.
  insert into finance_settings (key, value) values ('numbering','{"facture":{"2026":10,"2027":58,"2030":10001}}');
  insert into invoices (number, client_id, type, status, issue_date) values ('', cl, 'facture', 'envoyee', '2027-01-03'), ('', cl, 'facture', 'envoyee', '2026-12-30');
  if not exists (select 1 from invoices where number='F-2027-0058') or not exists (select 1 from invoices where number='F-2026-0045') then raise exception 'FAIL départ de numérotation'; end if;
  -- Au-delà de 9999, le numéro n'est pas coupé.
  insert into invoices (number, client_id, type, status, issue_date) values ('', cl, 'facture', 'envoyee', '2030-01-03'), ('', cl, 'facture', 'envoyee', '2030-01-04'), ('F-2031-20251', cl, 'facture', 'envoyee', '2031-01-03'), ('', cl, 'facture', 'envoyee', '2031-01-04');
  if (select string_agg(number, ',' order by number) from invoices where number ~ '^F-203[01]-') <> 'F-2030-10001,F-2030-10002,F-2031-20251,F-2031-20252' then raise exception 'FAIL numéros à cinq chiffres : %', (select string_agg(number, ',' order by number) from invoices where number ~ '^F-203[01]-'); end if;
  -- Paiements : seulement sur une facture émise.
  insert into finance_payments (invoice_id, amount, paid_on) values (f1, 1000, '2026-12-12');
  begin insert into finance_payments (invoice_id, amount) select id, 10 from invoices where number='D-2026-0001'; raise exception 'FAIL paiement accepté sur un devis';
  exception when raise_exception then if sqlerrm <> 'payment_needs_issued_invoice' then raise; end if; end;
  begin insert into finance_payments (invoice_id, amount) values (f1, 0); raise exception 'FAIL paiement de zéro accepté'; exception when check_violation then null; end;
  -- Le statut suit les paiements : f1 = 2 400 € TTC, 1 000 € reçus.
  if invoice_ttc('[{"qty":3,"unit_price":33.33,"vat_pct":20},{"qty":1,"unit_price":10.01,"vat_pct":5.5}]') <> 130.55 then raise exception 'FAIL invoice_ttc : %', invoice_ttc('[{"qty":3,"unit_price":33.33,"vat_pct":20},{"qty":1,"unit_price":10.01,"vat_pct":5.5}]'); end if;
  if (select status from invoices where id=f1) <> 'envoyee' then raise exception 'FAIL un acompte a soldé la facture'; end if;
  insert into finance_payments (invoice_id, amount, paid_on) values (f1, 1400, '2026-12-14');
  if (select status || ' ' || (paid_at at time zone 'Europe/Paris')::date from invoices where id=f1) <> 'payee 2026-12-14' then raise exception 'FAIL facture soldée non passée en payée'; end if;
  delete from finance_payments where invoice_id=f1 and amount=1400;
  if exists (select 1 from invoices where id=f1 and (status <> 'envoyee' or paid_at is not null)) then raise exception 'FAIL paiement retiré : la facture reste payée'; end if;
  -- Un avoir de 1 400 € solde la facture ; l'annuler la rouvre. Un brouillon d'avoir ne change rien.
  insert into invoices (number, client_id, type, status, issue_date, origin_id, lines) values ('', cl, 'avoir', 'brouillon', '2026-12-15', f1, '[{"qty":1,"unit_price":1400,"vat_pct":0}]') returning id into st;
  if (select status from invoices where id=f1) <> 'envoyee' then raise exception 'FAIL un avoir en brouillon a soldé la facture'; end if;
  update invoices set status='envoyee' where id=st;
  if (select status from invoices where id=f1) <> 'payee' or (select number from invoices where id=st) <> 'A-2026-0001' then raise exception 'FAIL avoir émis'; end if;
  update invoices set status='annulee' where id=st;
  if (select status from invoices where id=f1) <> 'envoyee' then raise exception 'FAIL avoir annulé : la facture reste payée'; end if;
  -- Marquée payée à la main dans Studio, sans paiement : elle le reste, même si l'on précise une partie du paiement.
  select id into st from invoices where number='F-2026-0043';
  update invoices set status='payee', paid_at='2026-12-11 09:00+00', lines='[{"qty":1,"unit_price":100,"vat_pct":0}]' where id=st;
  insert into finance_payments (invoice_id, amount, paid_on) values (st, 40, '2026-12-11');
  if (select status from invoices where id=st) <> 'payee' then raise exception 'FAIL une facture marquée payée à la main a été rouverte'; end if;
  delete from finance_payments where invoice_id=st;
  if (select status || paid_from_payments::text from invoices where id=st) <> 'payeefalse' then raise exception 'FAIL une facture marquée payée à la main a été rouverte en retirant un paiement'; end if;
  -- Une fois le détail complet saisi, ce sont les paiements qui font foi.
  insert into finance_payments (invoice_id, amount, paid_on) values (st, 100, '2026-12-13');
  if (select paid_from_payments::text || (paid_at at time zone 'Europe/Paris')::date from invoices where id=st) <> 'true2026-12-13' then raise exception 'FAIL détail complet non pris en compte'; end if;
  delete from finance_payments where invoice_id=st;
  if (select status || paid_from_payments::text from invoices where id=st) <> 'envoyeefalse' then raise exception 'FAIL paiement complet retiré : la facture reste payée'; end if;
  -- Marquée payée à la main (1 200 €), avoir de 720 € fait ensuite : elle le reste jusqu'au détail complet des 1 200 € reçus.
  insert into invoices (number, client_id, type, status, issue_date, paid_at, lines) values ('', cl, 'facture', 'payee', '2031-02-01', '2031-02-10 09:00+00', '[{"qty":1,"unit_price":1000,"vat_pct":20}]') returning id into pr2;
  insert into invoices (number, client_id, type, status, issue_date, created_at, origin_id, lines) values ('', cl, 'avoir', 'envoyee', '2031-02-10', '2031-02-10 15:00+00', pr2, '[{"qty":1,"unit_price":600,"vat_pct":20}]');
  insert into finance_payments (invoice_id, amount, paid_on) values (pr2, 500, '2026-12-13');
  if (select status || paid_from_payments::text from invoices where id=pr2) <> 'payeefalse' then raise exception 'FAIL premier versement : la part marquée payée est perdue'; end if;
  insert into finance_payments (invoice_id, amount, paid_on) values (pr2, 700, '2026-12-14');
  if (select status || paid_from_payments::text from invoices where id=pr2) <> 'payeetrue' then raise exception 'FAIL versements détaillés en entier : non pris en compte'; end if;
  delete from finance_payments where invoice_id=pr2;
  -- Repassée en brouillon puis émise de nouveau : elle garde son numéro, même avec une autre date.
  update invoices set status='brouillon' where id=st;
  update invoices set status='envoyee', issue_date='2026-12-20' where id=st;
  if (select number from invoices where id=st) <> 'F-2026-0043' then raise exception 'FAIL une facture reprise a changé de numéro : %', (select number from invoices where id=st); end if;
  -- Le même envoi répété (même identifiant) ne crée pas une deuxième pièce ; en lot, tout passe ou rien.
  begin insert into invoices (id, number, client_id, type, status) values (gen_random_uuid(), '', cl, 'facture', 'brouillon'), (st, '', cl, 'facture', 'brouillon'); raise exception 'FAIL identifiant déjà pris accepté';
  exception when unique_violation then null; end;
  if exists (select 1 from invoices where client_id=cl and status='brouillon') then raise exception 'FAIL un lot refusé a laissé un brouillon'; end if;
  insert into invoices (number, client_id, type, status, prospect_id) select '', cl, 'facture', 'brouillon', pr from generate_series(1, 12);
  if (select count(distinct number) from invoices where client_id=cl and status='brouillon' and number like 'Brouillon-%') <> 12 then raise exception 'FAIL numéros provisoires des brouillons créés en lot'; end if;
  delete from invoices where client_id=cl and status='brouillon';
  insert into finance_expenses (supplier, category, amount_ht, vat_amount, paid_on) values ('Fournisseur test','logiciels', 100, 20, '2026-12-05');
  if (select amount_ttc from finance_expenses where supplier='Fournisseur test') <> 120 then raise exception 'FAIL TTC de la dépense'; end if;
  begin insert into finance_expenses (supplier, amount_ht, status) values ('Incohérent', 10, 'payee'); raise exception 'FAIL dépense payée sans date'; exception when check_violation then null; end;
  insert into finance_client_billing (client_id, legal_name, siren) values (cl, 'Client Finance SAS', '123456789');
  insert into storage.objects (bucket_id, name) values ('finance','receipts/test.pdf');
  insert into briefs (client_id, title, month, kind) values (cl, 'Brief secret', '2026-12-01', 'video');
  insert into tasks (title) values ('Tâche secrète');
exception when undefined_column then raise; end $$;

set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);

-- ── Comptable (sans la page Réglages) ──
select set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000002',true);
do $$ declare n int; f uuid; begin
  if my_role() <> 'finance' or not my_has_finance() then raise exception 'FAIL rôle comptable'; end if;
  if my_has_module('factures') or my_has_module('dashboard') or my_has_module('marketing_prospects') or my_has_module('finance_reglages') then raise exception 'FAIL comptable : module en trop'; end if;
  -- Rien de Studio ni de Marketing.
  if (select count(*) from clients) + (select count(*) from contacts) + (select count(*) from briefs) + (select count(*) from livrables) + (select count(*) from tasks) + (select count(*) from documents) + (select count(*) from messages) + (select count(*) from activity_log) + (select count(*) from agency_client_management) > 0 then raise exception 'FAIL comptable : lit Studio'; end if;
  if (select count(*) from marketing_prospects) + (select count(*) from marketing_contacts) + (select count(*) from marketing_tasks) + (select count(*) from marketing_client_proposals) + (select count(*) from marketing_kpi_entries) + (select count(*) from leads_inbox) > 0 then raise exception 'FAIL comptable : lit Marketing'; end if;
  if (select count(*) from profiles) <> 1 then raise exception 'FAIL comptable : voit % profils', (select count(*) from profiles); end if;
  -- Ce que Finance lui donne.
  if (select count(*) from finance_clients() where name='Client Finance test' and retainer=1500) <> 1 then raise exception 'FAIL finance_clients'; end if;
  if (select count(*) from finance_sales() where company='Marque signée' and amount_ht=4000 and client_name='Client Finance test' and signed_at='2026-12-10 10:00+00' and closer_name='Closer') <> 1 then raise exception 'FAIL finance_sales'; end if;
  if exists (select 1 from finance_sales() where contact_name='Pas signé') then raise exception 'FAIL finance_sales rend un prospect non signé'; end if;
  if exists (select 1 from finance_sales() where contact_name='Signé puis perdu') then raise exception 'FAIL finance_sales rend une affaire perdue'; end if;
  if (select count(*) from finance_sales() where contact_name in ('Signé sans étape gagnée','Signé sans étape')) <> 2 then raise exception 'FAIL finance_sales oublie une vente signée hors étape gagnée'; end if;
  if (select count(*) from invoices) < 5 or (select count(*) from finance_payments) <> 1 or (select count(*) from finance_expenses) <> 1 or (select count(*) from finance_client_billing) <> 1 then raise exception 'FAIL comptable : lecture de Finance'; end if;
  if not exists (select 1 from finance_members() where display_name='Admin') then raise exception 'FAIL finance_members'; end if;
  -- Il travaille.
  select id into f from invoices where number='F-2026-0042';
  insert into finance_payments (invoice_id, amount, created_by) values (f, 500, auth.uid());
  begin insert into finance_payments (invoice_id, amount, created_by) values (f, 5, 'fff00000-0000-4000-8000-000000000001'); raise exception 'FAIL paiement signé au nom d''un autre'; exception when insufficient_privilege then null; end;
  insert into finance_expenses (supplier, amount_ht, paid_on, created_by) values ('Autre', 10, current_date, auth.uid());
  update invoices set notes='ok' where id=f; get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL comptable : facture non modifiable'; end if;
  delete from invoices where id = f; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL comptable : supprime une facture émise'; end if;
  -- Une pièce émise est protégée, même d'un appel direct ; un numéro ne se choisit pas et ne laisse pas de trou.
  begin update invoices set lines='[]' where id=f; raise exception 'FAIL comptable : change les lignes d''une facture émise'; exception when raise_exception then if sqlerrm <> 'invoice_locked' then raise; end if; end;
  begin update invoices set number='F-2026-9999' where id=f; raise exception 'FAIL comptable : change un numéro'; exception when raise_exception then if sqlerrm <> 'invoice_locked' then raise; end if; end;
  begin update invoices set status='brouillon' where id=f; raise exception 'FAIL comptable : reprend une facture qui a un paiement'; exception when raise_exception then if sqlerrm <> 'invoice_has_payments' then raise; end if; end;
  begin update invoices set status='annulee' where id=f; raise exception 'FAIL comptable : annule une facture qui a un paiement'; exception when raise_exception then if sqlerrm <> 'invoice_has_payments' then raise; end if; end;
  insert into invoices (id, number, client_id, type, status, issue_date, created_by) select x::uuid, 'F-2029-0500', client_id, 'facture', 'brouillon', '2029-01-05', auth.uid() from invoices, unnest(array['fff00000-0000-4000-8000-0000000000f1','fff00000-0000-4000-8000-0000000000f2']) x where invoices.id=f;
  update invoices set status='envoyee' where id='fff00000-0000-4000-8000-0000000000f1'; update invoices set status='envoyee' where id='fff00000-0000-4000-8000-0000000000f2';
  if (select string_agg(number, ',' order by id) from invoices where number like 'F-2029-%') <> 'F-2029-0001,F-2029-0002' then raise exception 'FAIL comptable : a choisi un numéro'; end if;
  update invoices set status='brouillon' where number like 'F-2029-%';
  begin delete from invoices where number='F-2029-0001'; raise exception 'FAIL comptable : laisse un trou dans les numéros'; exception when raise_exception then if sqlerrm <> 'invoice_number_kept' then raise; end if; end;
  begin update invoices set status='envoyee', issue_date='2030-01-05' where number='F-2029-0001'; raise exception 'FAIL comptable : F-2029 datée de 2030'; exception when raise_exception then if sqlerrm <> 'invoice_year_locked' then raise; end if; end;
  delete from invoices where number='F-2029-0002'; get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL comptable : dernier brouillon numéroté non supprimable'; end if;
  begin update profiles set email='admin@icon-flow.test' where id=auth.uid(); raise exception 'FAIL comptable : change l''adresse de sa fiche'; exception when insufficient_privilege then null; end;
  update profiles set display_name='Comptable 2' where id=auth.uid(); get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL comptable : ne change plus son nom'; end if;
  update finance_client_billing set city='Paris'; get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL comptable : coordonnées non modifiables'; end if;
  if (select count(*) from storage.objects where bucket_id='finance') <> 1 or (select count(*) from storage.objects where bucket_id='studio') <> 0 then raise exception 'FAIL justificatifs'; end if;
  -- Il ne touche ni aux réglages (IBAN), ni à la version de la base, ni à ses propres droits, ni aux autres comptes.
  update finance_settings set value='{}'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL comptable : modifie les réglages sans la page'; end if;
  begin insert into finance_settings (key, value) values ('issuer','{"iban":"X"}'); raise exception 'FAIL comptable : crée un réglage'; exception when insufficient_privilege then null; end;
  begin update profiles set permissions='["finance_reglages"]'::jsonb where id=auth.uid(); raise exception 'FAIL comptable : change ses droits'; exception when insufficient_privilege then null; end;
  begin update profiles set role='agency', permissions=null where id=auth.uid(); raise exception 'FAIL comptable : devient administrateur'; exception when insufficient_privilege then null; end;
  begin insert into activity_log (kind, actor_id, summary) values ('note', auth.uid(), 'x'); raise exception 'FAIL comptable : écrit dans le journal de Studio'; exception when insufficient_privilege then null; end;
  raise notice 'PASS comptable : ses pages de Finance, rien de Studio ni de Marketing, pas de réglages ni de droits';
end $$;

-- ── Compte limité à « Dépenses » (avec des clés d'autres espaces glissées dans sa liste) ──
select set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000003',true);
do $$ begin
  if my_has_module('clients') or my_has_module('factures') or my_has_module('marketing_prospects') then raise exception 'FAIL une clé hors Finance ouvre un module à un comptable'; end if;
  if (select count(*) from invoices) + (select count(*) from finance_payments) + (select count(*) from finance_client_billing) + (select count(*) from finance_sales()) > 0 then raise exception 'FAIL dépenses seules : lit les factures, les paiements ou les ventes'; end if;
  if (select count(*) from finance_expenses) < 1 then raise exception 'FAIL dépenses seules : ne lit pas les dépenses'; end if;
  raise notice 'PASS page Dépenses seule : ni factures, ni paiements, ni ventes';
end $$;

-- ── Compte limité à « Encaissements » : il solde une facture sans avoir le droit de la modifier ──
select set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000009',true);
do $$ declare n int; f uuid; p uuid; begin
  if (select count(*) from finance_expenses) + (select count(*) from finance_client_billing) + (select count(*) from finance_sales()) + (select count(*) from storage.objects where bucket_id='finance') > 0 then raise exception 'FAIL encaissements seuls : lit dépenses, coordonnées, ventes ou justificatifs'; end if;
  select id into f from invoices where number='F-2026-0043';
  update invoices set status='payee' where id=f; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL encaissements seuls : modifie une facture'; end if;
  begin insert into invoices (number, client_id, type, status, created_by) select '', client_id, 'facture', 'brouillon', auth.uid() from invoices where id=f; raise exception 'FAIL encaissements seuls : crée une facture'; exception when insufficient_privilege then null; end;
  insert into finance_payments (invoice_id, amount, paid_on, created_by) values (f, 100, '2026-12-20', auth.uid()) returning id into p;
  if (select status || paid_from_payments::text from invoices where id=f) <> 'payeetrue' then raise exception 'FAIL encaissements seuls : la facture soldée n''est pas passée payée'; end if;
  update finance_payments set amount=60 where id=p;
  if (select status from invoices where id=f) <> 'envoyee' then raise exception 'FAIL encaissements seuls : paiement corrigé, la facture reste payée'; end if;
  delete from finance_payments where id=p; get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL encaissements seuls : ne retire pas un paiement'; end if;
  raise notice 'PASS page Encaissements seule : saisit les paiements, la base tient le statut, aucune facture modifiable';
end $$;

-- ── Comptes limités à « Ventes signées » ou à « TVA et exports » : ils lisent, ils n'écrivent rien ──
do $$ declare n int; u text; f uuid; c uuid; begin
  foreach u in array array['fff00000-0000-4000-8000-00000000000a','fff00000-0000-4000-8000-00000000000b'] loop
    perform set_config('request.jwt.claim.sub', u, true);
    select id, client_id into f, c from invoices where number='F-2026-0043';
    if f is null or (select count(*) from finance_payments) < 1 or (select count(*) from finance_client_billing) <> 1 then raise exception 'FAIL % : ne lit pas ses pages', u; end if;
    begin insert into invoices (number, client_id, type, status, created_by) values ('', c, 'facture', 'brouillon', auth.uid()); raise exception 'FAIL % : crée une facture', u; exception when insufficient_privilege then null; end;
    begin insert into finance_payments (invoice_id, amount, created_by) values (f, 1, auth.uid()); raise exception 'FAIL % : saisit un paiement', u; exception when insufficient_privilege then null; end;
    begin insert into finance_expenses (supplier, amount_ht, paid_on, created_by) values ('X', 1, current_date, auth.uid()); raise exception 'FAIL % : saisit une dépense', u; exception when insufficient_privilege then null; end;
    begin insert into storage.objects (bucket_id, name) values ('finance', 'receipts/x.pdf'); raise exception 'FAIL % : dépose un justificatif', u; exception when insufficient_privilege then null; end;
    update invoices set notes='x'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL % : modifie une facture', u; end if;
    delete from finance_payments; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL % : retire un paiement', u; end if;
    update finance_client_billing set note='x'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL % : modifie des coordonnées', u; end if;
    delete from finance_expenses; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL % : supprime une dépense', u; end if;
    begin delete from storage.objects where bucket_id='finance'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL % : supprime un justificatif', u; end if; exception when insufficient_privilege then null; end;
  end loop;
  -- Les exports lisent les dépenses et leurs justificatifs, pas les ventes ; les ventes, l'inverse.
  if (select count(*) from finance_expenses) < 1 or (select count(*) from storage.objects where bucket_id='finance') <> 1 or (select count(*) from finance_sales()) <> 0 then raise exception 'FAIL exports seuls'; end if;
  perform set_config('request.jwt.claim.sub', 'fff00000-0000-4000-8000-00000000000a', true);
  if (select count(*) from finance_expenses) + (select count(*) from storage.objects where bucket_id='finance') > 0 or (select count(*) from finance_sales()) <> 3 then raise exception 'FAIL ventes seules'; end if;
  raise notice 'PASS pages Ventes ou Exports seules : lecture de leur périmètre, aucune écriture';
end $$;

-- ── Closer, monteur (membre limité de Studio) : des clés finance_… dans leur liste n'ouvrent rien ──
do $$ declare u text; begin
  foreach u in array array['fff00000-0000-4000-8000-000000000004','fff00000-0000-4000-8000-000000000005'] loop
    perform set_config('request.jwt.claim.sub', u, true);
    if my_has_finance() or my_has_module('finance_factures') or my_has_module('finance_depenses') then raise exception 'FAIL % : Finance ouvert', u; end if;
    if (select count(*) from my_invoice_payments()) + (select count(*) from invoices) + (select count(*) from finance_payments) + (select count(*) from finance_expenses) + (select count(*) from finance_client_billing) + (select count(*) from finance_settings) + (select count(*) from finance_sales()) + (select count(*) from finance_clients()) + (select count(*) from finance_members()) + (select count(*) from storage.objects where bucket_id='finance') > 0 then raise exception 'FAIL % : lit Finance', u; end if;
  end loop;
  raise notice 'PASS closer et membre limité de Studio : aucun accès à Finance, même avec une clé finance_…';
end $$;

-- ── Studio › Facturation : lit les paiements (pour « payée en partie »), n'en saisit pas, ne voit ni dépenses ni réglages ──
select set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000007',true);
do $$ declare f uuid; begin
  if (select count(*) from invoices) < 5 or (select count(*) from finance_payments) < 1 then raise exception 'FAIL Studio Facturation : lecture'; end if;
  if (select count(*) from finance_expenses) + (select count(*) from finance_settings) + (select count(*) from finance_sales()) > 0 then raise exception 'FAIL Studio Facturation : voit dépenses, réglages ou ventes'; end if;
  select id into f from invoices where number='F-2026-0042';
  begin insert into finance_payments (invoice_id, amount, created_by) values (f, 1, auth.uid()); raise exception 'FAIL Studio Facturation : saisit un paiement'; exception when insufficient_privilege then null; end;
  begin delete from invoices where id=f; raise exception 'FAIL Studio Facturation : supprime une facture émise et ses paiements'; exception when raise_exception then if sqlerrm <> 'invoice_locked' then raise; end if; end;
  update invoices set notes='vu' where id=f; if not found then raise exception 'FAIL Studio Facturation : note d''une facture émise'; end if;
  raise notice 'PASS Studio Facturation : voit les paiements, rien d''autre de Finance';
end $$;

-- ── Membre « Équipe » limité : ne gère pas un compte Comptable ──
select set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000008',true);
do $$ declare n int; begin
  begin update profiles set disabled_at = now() where id='fff00000-0000-4000-8000-000000000002'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL un membre Équipe désactive le comptable'; end if;
  exception when insufficient_privilege then null; end;
  raise notice 'PASS le compte Comptable n''est géré que par l''administrateur';
end $$;

-- ── Client du portail : ses factures émises, jamais les paiements ni le reste ──
select set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000006',true);
do $$ begin
  if (select count(*) from invoices) < 1 or exists (select 1 from invoices where status='brouillon') then raise exception 'FAIL client : factures'; end if;
  if (select count(*) from finance_payments) + (select count(*) from finance_expenses) + (select count(*) from finance_client_billing) + (select count(*) from finance_settings) + (select count(*) from finance_sales()) + (select count(*) from finance_clients()) > 0 then raise exception 'FAIL client : lit Finance'; end if;
  if (select sum(amount) from my_invoice_payments()) <> 1500 then raise exception 'FAIL client : ne voit pas ce qu''il a payé (%)', (select sum(amount) from my_invoice_payments()); end if;
  raise notice 'PASS client du portail : ses factures seulement';
end $$;

-- ── Administrateur : tout ──
select set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000001',true);
do $$ declare n int; c uuid; v_next text; begin
  select string_agg(left(number, 7) || lpad((m + 1)::text, greatest(4, length((m + 1)::text)), '0'), ',' order by number) into v_next
    from (select distinct on (left(number, 6)) number, substring(number from 8)::int m from invoices where number ~ '^F-(2026|2031)-' order by left(number, 6), substring(number from 8)::int desc) x;
  if not my_has_finance() or not my_has_module('finance_reglages') then raise exception 'FAIL administrateur'; end if;
  insert into finance_settings (key, value, updated_by) values ('issuer','{"legal_name":"Test"}', auth.uid());
  begin update finance_settings set value='{"version":1}' where key='schema'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL version de la base modifiable'; end if; exception when insufficient_privilege then null; end;
  begin update finance_settings set value='{}' where key='last_numbers'; get diagnostics n = row_count; if n <> 0 then raise exception 'FAIL numéros retenus modifiables'; end if; exception when insufficient_privilege then null; end;
  begin insert into finance_settings (key, value) values ('last_numbers','{}'); raise exception 'FAIL numéros retenus modifiables'; exception when insufficient_privilege then null; end;
  -- L'émetteur (IBAN) n'est lu qu'avec les Réglages ou une page qui montre les factures.
  perform set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000003',true);
  if exists (select 1 from finance_settings where key='issuer') or not exists (select 1 from finance_settings where key='schema') then raise exception 'FAIL dépenses seules : lit l''IBAN, ou ne lit plus les réglages'; end if;
  perform set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000009',true);
  if not exists (select 1 from finance_settings where key='issuer') then raise exception 'FAIL encaissements : ne lit plus l''émetteur'; end if;
  perform set_config('request.jwt.claim.sub','fff00000-0000-4000-8000-000000000001',true);
  update profiles set permissions='["finance_accueil"]'::jsonb where id='fff00000-0000-4000-8000-000000000002'; get diagnostics n = row_count; if n <> 1 then raise exception 'FAIL l''administrateur ne gère pas le comptable'; end if;
  if not exists (select 1 from agency_delete_member('fff00000-0000-4000-8000-000000000002')) then raise exception 'FAIL suppression du compte comptable'; end if;
  if exists (select 1 from finance_payments where created_by='fff00000-0000-4000-8000-000000000002') or (select count(*) from finance_payments) < 2 then raise exception 'FAIL supprimer le comptable a touché aux paiements'; end if;
  -- Supprimer définitivement un client emporte ses factures et leurs paiements (règle existante), sans erreur.
  perform agency_delete_client((select id from clients where slug='client-finance-test'));
  if (select count(*) from finance_payments) <> 0 or (select count(*) from finance_client_billing) <> 0 then raise exception 'FAIL suppression du client'; end if;
  -- Ses numéros ont pu être envoyés : ils ne resservent pas.
  insert into clients (name, slug) values ('Autre client','autre-client-finance-test') returning id into c;
  insert into invoices (number, client_id, type, status, issue_date) select '', c, 'facture', 'envoyee', d::date from unnest(array['2026-12-30','2031-01-05']) d;
  if (select string_agg(number, ',' order by number) from invoices where client_id=c) <> v_next then raise exception 'FAIL numéro redonné après la suppression d''un client : %, attendu %', (select string_agg(number, ',' order by number) from invoices where client_id=c), v_next; end if;
  raise notice 'PASS administrateur : réglages, comptes, suppression d''un compte et d''un client';
end $$;
rollback;
