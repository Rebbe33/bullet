-- Couleur des objectifs — à lancer AVANT de déployer cette mise à jour
-- Supabase > SQL Editor > New query > Run
alter table bullet_items add column if not exists color text;
