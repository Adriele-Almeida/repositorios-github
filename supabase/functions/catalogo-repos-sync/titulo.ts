import { PALAVRAS_ACENTUADAS } from "./acentos.ts";

// Mesma lista de ligação do formatador de título do app Diagramador (+ "pra").
const LIGACAO = new Set([
  "a", "as", "o", "os", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas",
  "por", "pelo", "pela", "pelos", "pelas", "para", "pra", "com", "sem", "sob", "sobre", "ante", "até", "após",
  "e", "ou", "mas", "que", "se", "como", "nem", "pois", "ao", "aos", "à", "às",
]);
const SIGLAS = new Set([
  "pwa", "api", "ia", "ai", "og", "pdf", "gpt", "bh", "mg", "sp", "rj", "crm", "lp", "jm", "ux", "ui", "seo", "url", "html", "css",
  "js", "ts", "sql", "qr", "cnpj", "cpf", "rh", "ti", "ceo", "mvp", "saas", "sdk", "cli", "ide", "ocr", "csv", "json", "mcp", "llm", "tdah", "nf",
]);
const MARCAS: Record<string, string> = {
  github: "GitHub", vercel: "Vercel", chatgpt: "ChatGPT", instagram: "Instagram", iphone: "iPhone", shopee: "Shopee", supabase: "Supabase",
  whatsapp: "WhatsApp", youtube: "YouTube", tiktok: "TikTok", linkedin: "LinkedIn", facebook: "Facebook", clickup: "ClickUp", manychat: "ManyChat",
  pypi: "PyPI", powershell: "PowerShell", openai: "OpenAI", gpts: "GPTs", convoflow: "ConvoFlow", canva: "Canva", notion: "Notion",
  netlify: "Netlify", metricool: "Metricool", excalidraw: "Excalidraw", grok: "Grok", claude: "Claude", codex: "Codex",
};
// Pedaços que o GitHub deixa quando remove letras acentuadas do nome (ex.: "Intelig-ncia" = "Inteligência").
const FRAGMENTOS: [RegExp, string][] = [
  [/intelig-ncia/gi, "inteligência"],
  [/imers-o/gi, "imersão"],
  [/grava-o/gi, "gravação"],
  [/(^|[^a-z])c-digo/gi, "$1código"],
  [/([a-z]+)-ncia\b/gi, "$1ência"],
];

// Palavras coladas ou ambíguas que o dicionário não resolve sozinho.
const FIXAS: Record<string, string> = { appimagemfacil: "App Imagem Fácil", lojaclimabet: "Loja Clima Bet", media: "Media" };

let mapa: Map<string, string> | null = null;
const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function dicionario() {
  if (mapa) return mapa;
  mapa = new Map();
  for (const w of PALAVRAS_ACENTUADAS.split(" ")) if (w) mapa.set(semAcento(w), w);
  return mapa;
}

function restaurarAcento(p: string): string {
  const m = dicionario();
  const hit = m.get(p);
  if (hit) return hit;
  if (/^[a-z]+$/.test(p)) {
    // regras de sufixo para palavras fora do dicionário
    if (/[a-z]cao$/.test(p)) return p.replace(/cao$/, "ção");
    if (/[a-z]coes$/.test(p)) return p.replace(/coes$/, "ções");
    if (/[a-z]encia$/.test(p)) return p.replace(/encia$/, "ência");
    if (/[a-z]ancia$/.test(p)) return p.replace(/ancia$/, "ância");
    if (/[a-z]ario$/.test(p)) return p.replace(/ario$/, "ário");
    if (/[a-z]orio$/.test(p)) return p.replace(/orio$/, "ório");
  }
  return p;
}

const cap = (s: string) => s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1);

export function tituloPt(nome: string): string {
  let s = String(nome ?? "").trim().replace(/\.github\.io$/i, "");
  for (const [re, rep] of FRAGMENTOS) s = s.replace(re, rep);
  s = s.replace(/-{3,}/g, " – ").replace(/[-_.]+/g, " ").replace(/([a-zà-ú]{2,})(\d)/gi, "$1 $2").replace(/\s+/g, " ").trim();
  const out: string[] = [];
  s.split(" ").forEach((raw, i) => {
    if (raw === "–") return out.push(raw);
    const l = raw.toLowerCase();
    if (FIXAS[l]) return out.push(FIXAS[l]);
    if (MARCAS[l]) return out.push(MARCAS[l]);
    if (SIGLAS.has(l)) return out.push(l.toUpperCase());
    // nome já escrito com maiúsculas internas (ex.: ConvoFlow) é marca: mantém
    if (/^[A-Z][a-z0-9]+[A-Z]/.test(raw) || /^[a-z]+[A-Z]/.test(raw)) return out.push(raw);
    if (/^v\d+$/.test(l)) return out.push(l.toUpperCase());
    const prev = out[out.length - 1];
    const inicio = i === 0 || prev === "–";
    const acentuada = restaurarAcento(l);
    if (!inicio && (LIGACAO.has(l) || LIGACAO.has(acentuada))) return out.push(LIGACAO.has(l) ? l : acentuada);
    out.push(cap(acentuada));
  });
  return out.join(" ");
}
