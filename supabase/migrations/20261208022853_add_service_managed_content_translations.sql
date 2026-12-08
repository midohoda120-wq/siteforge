create table if not exists public.content_translations (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null check (entity_type in (
    'site_settings','season','episode','cast_member','poll',
    'poll_option','message','site_link','sponsor','sponsor_placement'
  )),
  entity_id text not null check (char_length(entity_id) between 1 and 80),
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  locale text not null check (locale in ('ar','en')),
  translated_value text not null check (char_length(translated_value) <= 10000),
  updated_by text not null default 'admin',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_type, entity_id, field_key, locale)
);

create index if not exists content_translations_entity_lookup_idx
  on public.content_translations(entity_type, entity_id);

alter table public.content_translations enable row level security;
revoke all on table public.content_translations from public, anon, authenticated;
grant all on table public.content_translations to service_role;

comment on table public.content_translations is
  'Admin-managed Arabic and English translations for public Back to X content. Only the service-role Edge Function can read or write translations.';
