-- Tabela NOVA para títulos de exibição. Tabelas antigas não são alteradas.
create table if not exists public.catalogo_repos_titulos (
  chave text primary key,
  titulo text not null,
  origem text not null check (origem in ('tabela_antiga','title_html','formatado')),
  updated_at timestamptz not null default now()
);
alter table public.catalogo_repos_titulos enable row level security;
create policy catalogo_repos_titulos_leitura on public.catalogo_repos_titulos for select to anon using (true);
revoke all on public.catalogo_repos_titulos from anon, authenticated;
grant select on public.catalogo_repos_titulos to anon;

insert into public.catalogo_repos_titulos (chave, titulo, origem)
select 'repo:' || github_id, name, 'tabela_antiga'
from public."repositorios-github"
where github_id is not null and name is not null and btrim(name) <> ''
on conflict (chave) do nothing;
