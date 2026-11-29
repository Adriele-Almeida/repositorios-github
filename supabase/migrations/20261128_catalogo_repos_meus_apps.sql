-- Tabela NOVA: apps que a Adriele fixa na seção "Meus apps".
create table if not exists public.catalogo_repos_meus_apps (
  chave text primary key,
  posicao int not null default 0,
  created_at timestamptz not null default now(),
  constraint catalogo_repos_meus_apps_chave_chk check (chave ~ '^(repo|vercel):[A-Za-z0-9_-]{1,64}$')
);
alter table public.catalogo_repos_meus_apps enable row level security;
create policy catalogo_repos_meus_apps_leitura on public.catalogo_repos_meus_apps for select to anon using (true);
create policy catalogo_repos_meus_apps_insert on public.catalogo_repos_meus_apps for insert to anon with check (chave ~ '^(repo|vercel):[A-Za-z0-9_-]{1,64}$');
create policy catalogo_repos_meus_apps_delete on public.catalogo_repos_meus_apps for delete to anon using (true);
create policy catalogo_repos_meus_apps_update on public.catalogo_repos_meus_apps for update to anon using (true) with check (chave ~ '^(repo|vercel):[A-Za-z0-9_-]{1,64}$');
revoke all on public.catalogo_repos_meus_apps from anon, authenticated;
grant select, insert, delete, update on public.catalogo_repos_meus_apps to anon;
