import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.117.1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
type Any = any;

async function ghRepos(token: string) {
  const out: Any[] = [];
  for (let page = 1; page <= 30; page++) {
    const r = await fetch(
      `https://api.github.com/user/repos?affiliation=owner&per_page=100&page=${page}&sort=created&direction=asc`,
      { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "catalogo-repos-sync" } },
    );
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const batch = await r.json();
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

async function vercelProjects(token: string, teamId: string | null) {
  const out: Any[] = [];
  let until: number | null = null;
  for (let i = 0; i < 20; i++) {
    const q = new URLSearchParams({ limit: "100" });
    if (teamId) q.set("teamId", teamId);
    if (until) q.set("until", String(until));
    const r = await fetch(`https://api.vercel.com/v9/projects?${q}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`Vercel ${r.status}`);
    const j = await r.json();
    out.push(...(j.projects ?? []));
    until = j.pagination?.next ?? null;
    if (!until) break;
  }
  return out;
}


// Mapa do domínio principal: /<app>/ -> host *.vercel.app (vem do vercel.json do repositório "descodificado")
async function descodificadoMap(ghToken: string) {
  const map = new Map<string, string>();
  try {
    const r = await fetch("https://api.github.com/repos/Adriele-Almeida/descodificado/contents/vercel.json", {
      headers: { Authorization: `Bearer ${ghToken}`, Accept: "application/vnd.github.raw+json", "User-Agent": "catalogo-repos-sync" },
    });
    if (!r.ok) return map;
    const cfg = await r.json();
    for (const rw of cfg.rewrites ?? []) {
      const m = /^\/([a-z0-9-]+)\/$/.exec(rw.source ?? "");
      const d = /^https:\/\/([^/]+)\/$/.exec(rw.destination ?? "");
      if (m && d) map.set(d[1].toLowerCase(), m[1]);
    }
  } catch (_) { /* opcional */ }
  return map;
}

function mapVercel(p: Any, teamSlug: string | null, desc: Map<string, string>) {
  const prod = p.targets?.production;
  const aliases: string[] = [...new Set<string>([...(prod?.alias ?? []), ...(p.alias ?? []).map((a: Any) => a.domain ?? a)])];
  const descPath = aliases.map((d) => desc.get(d.toLowerCase())).find(Boolean);
  const custom = descPath ? `descodificado.com.br/${descPath}/` : aliases.find((d) => !d.endsWith(".vercel.app"));
  const vercelApp = aliases.find((d) => d.endsWith(".vercel.app") && !d.includes("-git-")) ?? aliases.find((d) => d.endsWith(".vercel.app"));
  const lastDeploy = Math.max(prod?.createdAt ?? 0, ...(p.latestDeployments ?? []).map((d: Any) => d.createdAt ?? 0));
  const link = p.link;
  return {
    project_id: p.id,
    name: p.name,
    dashboard_url: teamSlug ? `https://vercel.com/${teamSlug}/${p.name}` : null,
    repo_github_id: link?.type === "github" && link.repoId ? Number(link.repoId) : null,
    repo_full_name: link?.org && link?.repo ? `${link.org}/${link.repo}` : null,
    production_url: vercelApp ? `https://${vercelApp}` : null,
    custom_url: custom ? `https://${custom}` : null,
    domains: aliases,
    last_deploy_at: lastDeploy ? new Date(lastDeploy).toISOString() : null,
    created_at: p.createdAt ? new Date(p.createdAt).toISOString() : null,
    updated_at: p.updatedAt ? new Date(p.updatedAt).toISOString() : null,
    origem: "api",
    synced_at: new Date().toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Evita rajadas: no máximo uma sincronização a cada 15 s
  const { data: last } = await sb.from("catalogo_repos_sync_log").select("id,iniciado_em,finalizado_em").order("id", { ascending: false }).limit(1);
  if (last?.[0] && Date.now() - Date.parse(last[0].iniciado_em) < 15000) {
    return json({ ok: true, skipped: "recente" });
  }
  const { data: logRow } = await sb.from("catalogo_repos_sync_log").insert({}).select("id").single();
  const logId = logRow?.id;
  const log = (patch: Record<string, unknown>) => logId ? sb.from("catalogo_repos_sync_log").update(patch).eq("id", logId) : Promise.resolve();

  try {
    const { data: cfgRows } = await sb.from("catalogo_repos_config").select("id,valor");
    const cfg = Object.fromEntries((cfgRows ?? []).map((r: Any) => [r.id, r.valor]));
    const ghToken = cfg.github_token ?? Deno.env.get("GITHUB_TOKEN");
    const vToken = cfg.vercel_token ?? Deno.env.get("VERCEL_TOKEN");
    const teamId = cfg.vercel_team_id ?? null;
    if (!ghToken) throw new Error("GITHUB_TOKEN ausente");

    // GitHub
    const repos = await ghRepos(ghToken);
    const now = new Date().toISOString();
    const rows = repos.map((r) => ({
      github_id: r.id, name: r.name, full_name: r.full_name, html_url: r.html_url, private: !!r.private,
      description: r.description, has_pages: !!r.has_pages, pages_url: null as string | null,
      homepage: r.homepage || null, archived: !!r.archived, fork: !!r.fork,
      created_at: r.created_at, pushed_at: r.pushed_at, updated_at: r.updated_at, synced_at: now,
    }));
    // URL do Pages: padrão <user>.github.io/<repo> (user pages: <user>.github.io)
    for (const row of rows) {
      if (!row.has_pages) continue;
      const [owner, name] = row.full_name.split("/");
      row.pages_url = name.toLowerCase() === `${owner.toLowerCase()}.github.io`
        ? `https://${owner.toLowerCase()}.github.io/` : `https://${owner.toLowerCase()}.github.io/${name}/`;
    }
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await sb.from("catalogo_repos_repositorios").upsert(rows.slice(i, i + 100), { onConflict: "github_id" });
      if (error) throw new Error(`gravar repos: ${error.message}`);
    }
    const ids = rows.map((r) => r.github_id);
    const { data: stale } = await sb.from("catalogo_repos_repositorios").select("github_id");
    const toDrop = (stale ?? []).map((s: Any) => s.github_id).filter((id: number) => !ids.includes(id));
    if (toDrop.length) await sb.from("catalogo_repos_repositorios").delete().in("github_id", toDrop);

    // Vercel
    let vercelStatus = "sem_token";
    let vercelTotal: number | null = null;
    if (vToken) {
      try {
        let slug: string | null = null;
        if (teamId) {
          const t = await fetch(`https://api.vercel.com/v2/teams/${teamId}`, { headers: { Authorization: `Bearer ${vToken}` } });
          if (t.ok) slug = (await t.json()).slug ?? null;
        }
        const projects = await vercelProjects(vToken, teamId);
        const desc = await descodificadoMap(ghToken);
        const vrows = projects.map((p) => mapVercel(p, slug, desc));
        for (let i = 0; i < vrows.length; i += 100) {
          const { error } = await sb.from("catalogo_repos_vercel").upsert(vrows.slice(i, i + 100), { onConflict: "project_id" });
          if (error) throw new Error(`gravar vercel: ${error.message}`);
        }
        const keep = new Set(vrows.map((v) => v.project_id));
        const { data: old } = await sb.from("catalogo_repos_vercel").select("project_id");
        const drop = (old ?? []).map((o: Any) => o.project_id).filter((id: string) => !keep.has(id));
        if (drop.length) await sb.from("catalogo_repos_vercel").delete().in("project_id", drop);
        vercelTotal = vrows.length;
        vercelStatus = "ok";
      } catch (e) {
        vercelStatus = `erro: ${(e as Error).message}`;
      }
    }
    if (vercelTotal === null) {
      const { count } = await sb.from("catalogo_repos_vercel").select("project_id", { count: "exact", head: true });
      vercelTotal = count ?? 0;
    }

    const summary = {
      finalizado_em: new Date().toISOString(), github_total: rows.length,
      github_privados: rows.filter((r) => r.private).length, vercel_total: vercelTotal, vercel_status: vercelStatus,
    };
    await log(summary);
    return json({ ok: true, ...summary });
  } catch (e) {
    await log({ finalizado_em: new Date().toISOString(), erro: (e as Error).message });
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
