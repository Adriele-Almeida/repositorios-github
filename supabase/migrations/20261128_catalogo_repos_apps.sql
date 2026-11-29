-- Tabela NOVA: link principal do app (já verificado) por item do catálogo.
create table if not exists public.catalogo_repos_apps (
  chave text primary key,
  app_url text,
  app_tipo text check (app_tipo in ('dominio','vercel','pages')),
  http_status int,
  checado_em timestamptz not null default now()
);
alter table public.catalogo_repos_apps enable row level security;
create policy catalogo_repos_apps_leitura on public.catalogo_repos_apps for select to anon using (true);
revoke all on public.catalogo_repos_apps from anon, authenticated;
grant select on public.catalogo_repos_apps to anon;
