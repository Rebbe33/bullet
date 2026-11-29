-- Collections : choix de la mise en page + note libre
alter table bullet_collections
  add column if not exists format  text not null default 'checklist'
    check (format in ('checklist', 'bullets', 'numbered', 'note')),
  add column if not exists content text;
