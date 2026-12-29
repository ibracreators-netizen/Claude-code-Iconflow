-- Retour arrière de 0031_cockpit.sql. ATTENTION : efface tout ce qui a été saisi ou reçu dans le cockpit (mesures, comptes,
-- soldes, objectifs, connexions). Les données de Studio, Marketing et Finance ne sont pas touchées. Rejouable.
drop table if exists public.cockpit_balances, public.cockpit_accounts, public.cockpit_measures, public.cockpit_reads, public.cockpit_settings, public.cockpit_connections, public.cockpit_viewers cascade;
drop function if exists public.my_cockpit();
