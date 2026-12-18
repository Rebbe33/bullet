-- Bullet V10 : plan d'apprentissage (ordre de priorité + objectifs par jour)
-- À lancer dans le SQL Editor du projet B (celui de Bullet), AVANT de déployer.
create table if not exists bullet_learn_plan (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  domain_id  text not null,
  domain_name text,
  role       text not null default 'fond' check (role in ('fond', 'decouverte')),
  daily_goal smallint not null default 1 check (daily_goal between 1 and 10),
  position   double precision not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, domain_id)
);
alter table bullet_learn_plan enable row level security;
drop policy if exists bullet_learn_plan_own on bullet_learn_plan;
create policy bullet_learn_plan_own on bullet_learn_plan for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
