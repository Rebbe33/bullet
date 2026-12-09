-- Heure de fin et lieu des rendez-vous — à lancer AVANT de déployer cette mise à jour
-- Supabase > SQL Editor > New query > Run
alter table bullet_items add column if not exists end_time time;
alter table bullet_items add column if not exists location text;
