-- Palette d'humeurs élargie : les valeurs 1 à 5 restent celles d'origine, les nouvelles vont jusqu'à 99
alter table bullet_days drop constraint if exists bullet_days_mood_check;
alter table bullet_days add constraint bullet_days_mood_check check (mood between 1 and 99);
