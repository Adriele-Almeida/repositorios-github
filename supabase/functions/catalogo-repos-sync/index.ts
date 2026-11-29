import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { tituloPt } from "./titulo.ts";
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
const GH = "https://api.github.com";

function ghHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "catalogo-repos-sync",
  };
}

async function mapPool<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, () => worker()));
  return out;
}

async function ghRepos(token: string) {
  const out: Any[] = [];
  for (let page = 1; page <= 30; page++) {
    const r = await fetch(
      `${GH}/user/repos?affiliation=owner&per_page=100&page=${page}&sort=created&direction=asc`,
      { headers: ghHeaders(token) },
    );
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const batch = await r.json();
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out;
}

async function descodificadoMap(token: string) {
  const map = new Map<string, string>();
  try {
    const r = await fetch(`${GH}/repos/Adriele-Almeida/descodificado/contents/vercel.json`, {
      headers: { ...ghHeaders(token), Accept: "application/vnd.github.raw+json" },
    });
    if (!r.ok) return map;
    const cfg = await r.json();
    for (const rw of cfg.rewrites ?? []) {
      const m = /^\/([a-z0-9-]+)\/$/.exec(rw.source ?? "");
      const d = /^https:\/\/([^/]+)\/$/.exec(rw.destination ?? "");
      if (m && d) map.set(d[1].toLowerCase(), m[1]);
    }
  } catch {
    /* opcional */
  }
  return map;
}

function absUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = String(raw).trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  try {
    const u = new URL(s);
    u.hash = "";
    let out = u.toString();
    if (u.pathname !== "/" && !out.endsWith("/")) {
      /* keep as is */
    }
    return out.replace(/\/$/, u.pathname === "/" ? "" : out.endsWith("/") ? "/" : "");
  } catch {
    return null;
  }
}

function hostOf(u: string | null) {
  try {
    return u ? new URL(u).hostname.toLowerCase() : "";
  } catch {
    return "";
  }
}

function isPublicApp(u: string | null) {
  if (!u) return false;
  const h = hostOf(u);
  if (h.endsWith(".vercel.app")) return !h.includes("-git-");
  if (h === "descodificado.com.br" || h === "www.descodificado.com.br") return true;
  return false;
}

function isStableVercel(u: string | null) {
  const h = hostOf(u);
  if (!h.endsWith(".vercel.app") || h.includes("-git-")) return false;
  // descarta URL de deploy com hash: projeto-xxxxx-equipe.vercel.app
  const labels = h.replace(/\.vercel\.app$/, "").split("-");
  return !(/^[a-z0-9]{8,}$/i.test(labels[labels.length - 2] ?? "") && labels.length >= 3);
}

function betterUrl(current: string | null, candidate: string | null) {
  if (!isPublicApp(candidate)) return current;
  if (!isPublicApp(current)) return candidate;
  if (isStableVercel(candidate) && !isStableVercel(current)) return candidate;
  if (hostOf(candidate).endsWith("descodificado.com.br")) return current; // custom vai em outro campo
  return current;
}

async function vercelFromGithub(token: string, fullName: string) {
  const info: { production: string | null; deployedAt: string | null } = { production: null, deployedAt: null };
  try {
    const depR = await fetch(`${GH}/repos/${fullName}/deployments?per_page=10`, { headers: ghHeaders(token) });
    if (depR.ok) {
      const deps = await depR.json() as Any[];
      const vdep = (deps ?? []).find((d) =>
        (d.creator?.login === "vercel[bot]" || /prod/i.test(d.environment ?? "")) &&
        !/github-pages/i.test(d.environment ?? "")
      );
      if (vdep?.id) {
        const stR = await fetch(`${GH}/repos/${fullName}/deployments/${vdep.id}/statuses`, { headers: ghHeaders(token) });
        if (stR.ok) {
          const sts = await stR.json() as Any[];
          const ok = (sts ?? []).find((s) => s.state === "success") ?? sts?.[0];
          if (ok) {
            info.production = [ok.environment_url, ok.target_url].find((u) => isPublicApp(absUrl(u))) ?? null;
            info.production = absUrl(info.production);
            info.deployedAt = ok.created_at ?? ok.updated_at ?? vdep.created_at ?? null;
          }
        }
      }
    }
  } catch {
    /* segue para o status do commit */
  }
  try {
    const stR = await fetch(`${GH}/repos/${fullName}/commits/HEAD/status`, { headers: ghHeaders(token) });
    if (stR.ok) {
      const st = await stR.json();
      const v = (st.statuses ?? []).find((s: Any) => String(s.context ?? "") === "Vercel" && s.state === "success");
      if (v) {
        const u = absUrl(v.target_url);
        if (isPublicApp(u)) info.production = betterUrl(info.production, u);
        if (!info.deployedAt || (v.updated_at && v.updated_at > info.deployedAt)) info.deployedAt = v.updated_at;
      }
    }
  } catch {
    /* homepage ainda cobre o link */
  }
  return info;
}

function pagesUrl(fullName: string, hasPages: boolean) {
  if (!hasPages) return null;
  const [owner, name] = fullName.split("/");
  return name.toLowerCase() === `${owner.toLowerCase()}.github.io`
    ? `https://${owner.toLowerCase()}.github.io/`
    : `https://${owner.toLowerCase()}.github.io/${name}/`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: last } = await sb.from("catalogo_repos_sync_log").select("id,iniciado_em").order("id", { ascending: false }).limit(1);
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
    if (!ghToken) throw new Error("GITHUB_TOKEN ausente");

    const repos = await ghRepos(ghToken);
    const now = new Date().toISOString();
    const rows = repos.map((r) => ({
      github_id: r.id,
      name: r.name,
      full_name: r.full_name,
      html_url: r.html_url,
      private: !!r.private,
      description: r.description,
      has_pages: !!r.has_pages,
      pages_url: pagesUrl(r.full_name, !!r.has_pages),
      homepage: r.homepage || null,
      archived: !!r.archived,
      fork: !!r.fork,
      created_at: r.created_at,
      pushed_at: r.pushed_at,
      updated_at: r.updated_at,
      synced_at: now,
    }));
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await sb.from("catalogo_repos_repositorios").upsert(rows.slice(i, i + 100), { onConflict: "github_id" });
      if (error) throw new Error(`gravar repos: ${error.message}`);
    }
    const ids = new Set(rows.map((r) => r.github_id));
    const { data: stale } = await sb.from("catalogo_repos_repositorios").select("github_id");
    const toDrop = (stale ?? []).map((s: Any) => s.github_id).filter((id: number) => !ids.has(id));
    if (toDrop.length) await sb.from("catalogo_repos_repositorios").delete().in("github_id", toDrop);

    // Vercel via GitHub (deployments + status + homepage). Não apaga projetos só do Vercel.
    const desc = await descodificadoMap(ghToken);
    const { data: existingV } = await sb.from("catalogo_repos_vercel").select("*");
    const byRepo = new Map<number, Any>();
    const ghByRepo = new Map<number, Any>();
    const orphans: Any[] = [];
    for (const v of existingV ?? []) {
      const isGh = String(v.project_id).startsWith("gh:");
      if (v.repo_github_id != null && ids.has(Number(v.repo_github_id))) (isGh ? ghByRepo : byRepo).set(Number(v.repo_github_id), v);
      else if (!isGh) orphans.push(v);
    }
    const ghInfo = await mapPool(repos, 12, (r) => vercelFromGithub(ghToken, r.full_name));
    const upserts: Any[] = [];
    const adopted = new Set<string>();
    const syncedAt = new Date().toISOString();
    for (let i = 0; i < repos.length; i++) {
      const r = repos[i];
      const info = ghInfo[i];
      const home = absUrl(r.homepage);
      let production = info.production;
      let custom: string | null = null;
      if (isPublicApp(home)) {
        if (hostOf(home).endsWith("descodificado.com.br")) custom = home;
        else production = home;
      }
      const prodHost = hostOf(production);
      if (!custom && prodHost && desc.has(prodHost)) custom = `https://descodificado.com.br/${desc.get(prodHost)}/`;
      let cur = byRepo.get(r.id);
      if (!cur && prodHost) {
        // mesmo app já listado só como projeto Vercel: adota em vez de duplicar
        const twin = orphans.find((v) =>
          v.repo_github_id == null && !adopted.has(v.project_id) &&
          (hostOf(v.production_url) === prodHost || (v.domains ?? []).map((d: string) => String(d).toLowerCase()).includes(prodHost))
        );
        if (twin) {
          cur = twin;
          adopted.add(twin.project_id);
        }
      }
      if (!cur) cur = ghByRepo.get(r.id);
      const hasSignal = production || custom || info.deployedAt;
      if (!hasSignal && !cur) continue;
      const domains: string[] = [];
      for (const u of [production, custom, home]) {
        const h = hostOf(u);
        if (h && !domains.includes(h)) domains.push(h);
      }
      const lastDeploy = [info.deployedAt, cur?.last_deploy_at].filter(Boolean).sort().pop() ?? null;
      upserts.push({
        project_id: cur?.project_id ?? `gh:${r.id}`,
        name: cur?.name ?? r.name,
        dashboard_url: cur?.dashboard_url ?? `https://vercel.com/adriele-almeida/${r.name}`,
        repo_github_id: r.id,
        repo_full_name: r.full_name,
        production_url: (isPublicApp(home) && !hostOf(home).endsWith("descodificado.com.br") ? home : null) ?? cur?.production_url ?? production,
        custom_url: custom ?? cur?.custom_url ?? null,
        domains: [...new Set([...domains, ...((cur?.domains ?? []) as string[])])],
        last_deploy_at: lastDeploy,
        created_at: cur?.created_at ?? r.created_at,
        updated_at: r.pushed_at ?? cur?.updated_at ?? null,
        origem: cur?.origem ?? "github",
        synced_at: syncedAt,
      });
    }
    for (let i = 0; i < upserts.length; i += 100) {
      const { error } = await sb.from("catalogo_repos_vercel").upsert(upserts.slice(i, i + 100), { onConflict: "project_id" });
      if (error) throw new Error(`gravar vercel: ${error.message}`);
    }
    // remove linhas gh:* duplicadas (repo já tem linha adotada ou foi removido)
    const keepIds = new Set(upserts.map((u) => u.project_id));
    const { data: allV } = await sb.from("catalogo_repos_vercel").select("project_id,repo_github_id");
    const dupGh = (allV ?? []).filter((v: Any) => String(v.project_id).startsWith("gh:") && !keepIds.has(v.project_id)).map((v: Any) => v.project_id);
    if (dupGh.length) await sb.from("catalogo_repos_vercel").delete().in("project_id", dupGh);

    // Link principal do app, já verificado: domínio > Vercel > Pages
    const { data: vAll } = await sb.from("catalogo_repos_vercel").select("*");
    const vByRepo = new Map<number, Any[]>();
    const vOnly: Any[] = [];
    for (const v of vAll ?? []) {
      if (v.repo_github_id != null && ids.has(Number(v.repo_github_id))) {
        const k = Number(v.repo_github_id);
        vByRepo.set(k, [...(vByRepo.get(k) ?? []), v]);
      } else vOnly.push(v);
    }
    const dedupe = (a: (string | null | undefined)[]) => [...new Set(a.filter(Boolean) as string[])];
    const targets: { chave: string; cands: { url: string; tipo: string }[] }[] = [];
    for (const r of repos) {
      const vs = vByRepo.get(r.id) ?? [];
      const home = absUrl(r.homepage);
      const tiers = [
        ...dedupe(vs.map((v) => v.custom_url)).map((url) => ({ url, tipo: "dominio" })),
        ...dedupe([isPublicApp(home) && !hostOf(home).endsWith("descodificado.com.br") ? home : null, ...vs.map((v) => v.production_url)]).map((url) => ({ url, tipo: "vercel" })),
        ...(r.has_pages ? [{ url: pagesUrl(r.full_name, true)!, tipo: "pages" }] : []),
      ];
      targets.push({ chave: "repo:" + r.id, cands: tiers });
    }
    for (const v of vOnly) {
      targets.push({
        chave: "vercel:" + v.project_id,
        cands: [
          ...dedupe([v.custom_url]).map((url) => ({ url, tipo: "dominio" })),
          ...dedupe([v.production_url]).map((url) => ({ url, tipo: "vercel" })),
        ],
      });
    }
    const probe = async (url: string) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      try {
        const r = await fetch(url, { method: "GET", redirect: "follow", signal: ctl.signal, headers: { "User-Agent": "Mozilla/5.0 catalogo-repos-sync" } });
        r.body?.cancel();
        return r.status;
      } catch {
        return 0;
      } finally {
        clearTimeout(t);
      }
    };
    const cache = new Map<string, Promise<number>>();
    const status = (u: string) => cache.get(u) ?? (cache.set(u, probe(u)), cache.get(u)!);
    const appRows = await mapPool(targets, 16, async (t) => {
      let best: { url: string; tipo: string; st: number } | null = null;
      for (const c of t.cands) {
        const st = await status(c.url);
        if (st >= 200 && st < 400) { best = { ...c, st }; break; }
        if (!best && (st === 401 || st === 403)) best = { ...c, st };
      }
      return { chave: t.chave, app_url: best?.url ?? null, app_tipo: best?.tipo ?? null, http_status: best?.st ?? null, checado_em: new Date().toISOString() };
    });
    for (let i = 0; i < appRows.length; i += 100) {
      const { error } = await sb.from("catalogo_repos_apps").upsert(appRows.slice(i, i + 100), { onConflict: "chave" });
      if (error) throw new Error(`gravar apps: ${error.message}`);
    }
    // Títulos: sempre o nome do repositório (ou do projeto Vercel, sem repo) em português correto.
    const titulos = [
      ...repos.map((r) => ({ chave: "repo:" + r.id, titulo: tituloPt(r.name), origem: "formatado", updated_at: new Date().toISOString() })),
      ...vOnly.map((v) => ({ chave: "vercel:" + v.project_id, titulo: tituloPt(v.name), origem: "formatado", updated_at: new Date().toISOString() })),
    ];
    for (let i = 0; i < titulos.length; i += 100) {
      const { error } = await sb.from("catalogo_repos_titulos").upsert(titulos.slice(i, i + 100), { onConflict: "chave" });
      if (error) throw new Error(`gravar titulos: ${error.message}`);
    }
    const liveKeys = new Set(targets.map((t) => t.chave));
    const { data: oldApps } = await sb.from("catalogo_repos_apps").select("chave");
    const dropApps = (oldApps ?? []).map((a: Any) => a.chave).filter((k: string) => !liveKeys.has(k));
    if (dropApps.length) await sb.from("catalogo_repos_apps").delete().in("chave", dropApps);

    const { count: vercelCount } = await sb.from("catalogo_repos_vercel").select("project_id", { count: "exact", head: true });
    const summary = {
      finalizado_em: new Date().toISOString(),
      github_total: rows.length,
      github_privados: rows.filter((r) => r.private).length,
      vercel_total: vercelCount ?? upserts.length,
      vercel_status: "ok",
    };
    await log(summary);
    return json({ ok: true, ...summary });
  } catch (e) {
    await log({ finalizado_em: new Date().toISOString(), erro: (e as Error).message });
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});
