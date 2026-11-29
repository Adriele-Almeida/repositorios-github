# repositorios-github

Catálogo de todos os repositórios do GitHub e projetos do Vercel de Adriele Almeida.

- Front estático: `index.html` (GitHub Pages e Vercel; `descodificado.com.br/repositorios-github/`).
- Dados no Supabase "Automações Estratégicas", tabelas `catalogo_repos_*` (ver `supabase/migrations`).
- Sincronização: Edge Function `catalogo-repos-sync` (`supabase/functions/catalogo-repos-sync`), agendada a cada hora por pg_cron + pg_net, e botão "Sincronizar agora".
- Tokens (GitHub e Vercel) ficam na tabela `catalogo_repos_config` (sem acesso público), nunca no repositório.
- `legado/` guarda a versão anterior da página; `painel-ecossistema-adriele/` segue como estava.
