-- ÉTAPE 3 / 3 — planificateur des rappels (toutes les 5 minutes)
-- À lancer quand l'appli est déployée avec ses variables d'environnement (voir MISE-A-JOUR-V2.md).
-- Remplace les 2 valeurs en MAJUSCULES : l'adresse de ton appli Vercel et ton CRON_SECRET.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('bullet-rappels') where exists (select 1 from cron.job where jobname = 'bullet-rappels');

select cron.schedule(
  'bullet-rappels',
  '*/5 * * * *',
  $$
  select net.http_get(
    url := 'https://TON-APPLI.vercel.app/api/reminders',
    headers := jsonb_build_object('Authorization', 'Bearer TON_CRON_SECRET')
  );
  $$
);
