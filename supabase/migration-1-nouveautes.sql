-- ÉTAPE 1 / 3 — à lancer AVANT de déployer la nouvelle version (ne casse rien : ajoute seulement)
-- Supabase > SQL Editor > New query > Run

-- Répétition
alter table bullet_items add column if not exists repeat_unit text check (repeat_unit in ('day', 'week', 'month'));
alter table bullet_items add column if not exists repeat_every smallint not null default 1 check (repeat_every between 1 and 365);

-- Propriétaire des lignes
alter table bullet_items     add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;
alter table bullet_birthdays add column if not exists user_id uuid default auth.uid() references auth.users(id) on delete cascade;

-- Appareils qui reçoivent les rappels
create table if not exists bullet_push_subs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table bullet_push_subs enable row level security;
drop policy if exists "bullet_push_subs_own" on bullet_push_subs;
create policy "bullet_push_subs_own" on bullet_push_subs
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Rappels déjà envoyés (serveur uniquement : RLS activée, aucune policy)
create table if not exists bullet_reminders_sent (
  key     text primary key,
  sent_at timestamptz not null default now()
);
alter table bullet_reminders_sent enable row level security;
