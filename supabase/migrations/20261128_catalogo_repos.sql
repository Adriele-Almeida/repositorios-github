-- Tabelas NOVAS do catálogo (prefixo catalogo_repos_). Nada existente é alterado.
create table if not exists public.catalogo_repos_repositorios (
  github_id bigint primary key,
  name text not null,
  full_name text not null,
  html_url text not null,
  private boolean not null default false,
  description text,
  has_pages boolean not null default false,
  pages_url text,
  homepage text,
  archived boolean not null default false,
  fork boolean not null default false,
  created_at timestamptz,
  pushed_at timestamptz,
  updated_at timestamptz,
  synced_at timestamptz not null default now()
);
create table if not exists public.catalogo_repos_vercel (
  project_id text primary key,
  name text not null,
  dashboard_url text,
  repo_github_id bigint,
  repo_full_name text,
  production_url text,
  custom_url text,
  domains jsonb not null default '[]'::jsonb,
  last_deploy_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz,
  origem text not null default 'api',
  synced_at timestamptz not null default now()
);
create table if not exists public.catalogo_repos_favoritos (
  chave text primary key,
  created_at timestamptz not null default now()
);
create table if not exists public.catalogo_repos_sync_log (
  id bigint generated always as identity primary key,
  iniciado_em timestamptz not null default now(),
  finalizado_em timestamptz,
  github_total int,
  github_privados int,
  vercel_total int,
  vercel_status text,
  erro text
);
create table if not exists public.catalogo_repos_config (
  id text primary key,
  valor text not null,
  created_at timestamptz not null default now()
);

alter table public.catalogo_repos_repositorios enable row level security;
alter table public.catalogo_repos_vercel enable row level security;
alter table public.catalogo_repos_favoritos enable row level security;
alter table public.catalogo_repos_sync_log enable row level security;
alter table public.catalogo_repos_config enable row level security;

create policy catalogo_repos_leitura on public.catalogo_repos_repositorios for select to anon using (true);
create policy catalogo_repos_leitura on public.catalogo_repos_vercel for select to anon using (true);
create policy catalogo_repos_leitura on public.catalogo_repos_sync_log for select to anon using (true);
create policy catalogo_repos_fav_leitura on public.catalogo_repos_favoritos for select to anon using (true);
create policy catalogo_repos_fav_insert on public.catalogo_repos_favoritos for insert to anon with check (chave ~ '^(repo|vercel):[A-Za-z0-9_-]{1,64}$');
create policy catalogo_repos_fav_delete on public.catalogo_repos_favoritos for delete to anon using (true);

revoke all on public.catalogo_repos_config from anon, authenticated;
revoke all on public.catalogo_repos_repositorios, public.catalogo_repos_vercel, public.catalogo_repos_sync_log from anon, authenticated;
grant select on public.catalogo_repos_repositorios, public.catalogo_repos_vercel, public.catalogo_repos_sync_log to anon;
revoke all on public.catalogo_repos_favoritos from anon, authenticated;
grant select, insert, delete on public.catalogo_repos_favoritos to anon;

insert into public.catalogo_repos_config(id, valor) values ('vercel_team_id','team_8PQcTomDjDp3vFiDnrE0m1d0') on conflict do nothing;

-- Favoritos já existentes (cópia, só leitura da tabela antiga)
insert into public.catalogo_repos_favoritos(chave)
select 'repo:'||github_id from public."repositorios-github" where favorite and github_id is not null
on conflict do nothing;
