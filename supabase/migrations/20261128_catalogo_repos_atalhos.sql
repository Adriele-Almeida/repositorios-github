-- Tabela NOVA: atalhos da seção "Meus apps" (nome + link), com acesso público como os favoritos.
create table if not exists public.catalogo_repos_atalhos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(btrim(nome)) between 1 and 60),
  url text not null check (char_length(url) <= 2000 and url ~* '^https?://[^[:space:]]+$'),
  posicao int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.catalogo_repos_atalhos enable row level security;
create policy catalogo_repos_atalhos_select on public.catalogo_repos_atalhos for select to anon using (true);
create policy catalogo_repos_atalhos_insert on public.catalogo_repos_atalhos for insert to anon with check (true);
create policy catalogo_repos_atalhos_update on public.catalogo_repos_atalhos for update to anon using (true) with check (true);
create policy catalogo_repos_atalhos_delete on public.catalogo_repos_atalhos for delete to anon using (true);
revoke all on public.catalogo_repos_atalhos from anon, authenticated;
grant select, insert, update, delete on public.catalogo_repos_atalhos to anon;
