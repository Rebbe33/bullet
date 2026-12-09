-- ÉTAPE 2 / 3 — à lancer APRÈS avoir déployé la nouvelle version ET t'être connectée une fois.
-- Remplace TON_EMAIL (2 occurrences ci-dessous) par l'email de ton compte Supabase.
-- Ça rattache toutes tes données à ton compte et ferme l'accès public.

update bullet_items     set user_id = (select id from auth.users where email = 'TON_EMAIL') where user_id is null;
update bullet_birthdays set user_id = (select id from auth.users where email = 'TON_EMAIL') where user_id is null;

-- Garde-fou : si l'email est faux, ces lignes échouent et RIEN n'est cassé (tout est annulé)
alter table bullet_items     alter column user_id set not null;
alter table bullet_birthdays alter column user_id set not null;

-- On ferme les anciennes portes ouvertes…
drop policy if exists "bullet_items_open" on bullet_items;
drop policy if exists "bullet_birthdays_open" on bullet_birthdays;

-- … et on ne laisse entrer que le propriétaire connecté
drop policy if exists "bullet_items_own" on bullet_items;
drop policy if exists "bullet_birthdays_own" on bullet_birthdays;
create policy "bullet_items_own" on bullet_items
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "bullet_birthdays_own" on bullet_birthdays
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
