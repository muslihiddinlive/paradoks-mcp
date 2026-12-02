// GitHub moduli: yadro (so'rov, xatolar, yordamchi funksiyalar, tool ro'yxatdoshi).
// Tokenlar har chaqiruvda beriladi, saqlanmaydi, javobdan maskalanadi.
// Read tool'larda token IXTIYORIY: public repolar tokensiz ishlaydi.

export const API = "https://api.github.com";
export const RAW = "https://raw.githubusercontent.com";
export const MAX_OUT = 30000;
export const BIG_OUT = 160000;
export const GH_TOKEN_RE = /^(ghp_|gho_|ghu_|ghs_|github_pat_)[A-Za-z0-9_]{20,}$/;

const NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const PATH_RE = /^\/[A-Za-z0-9_\-./%?=&:,+@~]*$/;

// ───────────── schema yordamchilari ─────────────
export const S = (description) => ({ type: "string", description });
export const N = (description) => ({ type: "integer", description });
export const B = (description) => ({ type: "boolean", description });
export const O = (description) => ({ type: "object", description });
export const A = (description, items = { type: "string" }) => ({ type: "array", description, items });

export const P = {
  owner: S("Repo egasi (username yoki tashkilot)"),
  repo: S("Repo nomi"),
  ref: S("Branch, tag yoki commit SHA (bo'sh = default branch)"),
  branch: S("Branch nomi (bo'sh = default branch)"),
  path: S("Fayl yoki papka yo'li, masalan src/index.js"),
  message: S("Commit xabari"),
  page: N("Sahifa raqami (1 dan boshlanadi)"),
  limit: N("Nechta natija kerak"),
  number: N("Issue yoki PR raqami"),
  include: A("Faqat shu glob namunalarga mos fayllar, masalan [\"src/**\", \"*.py\"]"),
  exclude: A("Shu glob namunalarga mos fayllarni tashlab ketish, masalan [\"tests/**\"]"),
};

// ───────────── javob turi: oddiy matn ─────────────
export class Txt {
  constructor(text, big = false) { this.text = text; this.big = big; }
}

// ───────────── kichik yordamchilar ─────────────
export const enc = (x) => encodeURIComponent(String(x)).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
export const c7 = (sha) => String(sha || "").slice(0, 7);
export const first = (msg) => String(msg || "").split("\n")[0];
export const d10 = (s) => (s ? String(s).slice(0, 10) : null);
export function trunc(s, n) {
  s = s == null ? "" : String(s);
  return s.length > n ? s.slice(0, n) + "…" : s;
}
export const lim = (a, d = 30, max = 300) => Math.min(Math.max(parseInt(a.limit) || d, 1), max);

export function nm(v, what) {
  const x = String(v ?? "");
  if (!NAME_RE.test(x) || /^\.+$/.test(x)) throw new Error(`${what} noto'g'ri: "${x.slice(0, 40)}"`);
  return x;
}
export function rp(a) {
  const o = nm(a.owner, "owner"), r = nm(a.repo, "repo");
  return { o, r, base: `/repos/${o}/${r}` };
}
export function cleanPath(p) {
  const segs = String(p || "").replace(/^\/+/, "").split("/").filter((x) => x !== "");
  if (!segs.length) throw new Error("Fayl yo'li bo'sh");
  if (segs.some((x) => x === ".." || x === ".")) throw new Error("Fayl yo'li noto'g'ri (.. mumkin emas)");
  return segs.join("/");
}
export function cp(path) {
  const segs = String(path || "").replace(/^\/+/, "").split("/").filter((x) => x !== "");
  if (segs.some((x) => x === ".." || x === ".")) throw new Error("Fayl yo'li noto'g'ri (.. mumkin emas)");
  return segs.map(enc).join("/");
}
export function ask(a, what) {
  if (a.confirm !== true) throw new Error(`TASDIQ KERAK: ${what}. Foydalanuvchidan aniq ruxsat so'rang, keyin confirm:true bilan qayta chaqiring.`);
}

// ───────────── base64 / matn ─────────────
export function b64bytes(b64) {
  const bin = atob(String(b64).replace(/\s/g, ""));
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
export function bytesB64(u8) {
  let bin = "";
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(bin);
}
export const utf8b64 = (str) => bytesB64(new TextEncoder().encode(str));
export function tryText(u8) {
  try {
    const t = new TextDecoder("utf-8", { fatal: true }).decode(u8);
    return t.includes("\u0000") ? null : t;
  } catch { return null; }
}

// ───────────── GitHub REST so'rovi ─────────────
// Xotiradagi (faqat shu instance) yengil himoya: GET keshi va upstream limit kuzatuvi.
// Maqsad: bir xil o'qishlarni takrorlamaslik va GitHub limitiga (yoki ikkilamchi limitga) urilmaslik.
const CACHE_TTL = 30000;
const CACHE_MAX = 300;
const cache = new Map();
const limitState = new Map(); // token -> { remaining, reset }
const tkey = (token) => token || "anon";

export function clearGhCache() { cache.clear(); limitState.clear(); }

export async function gh(token, method, path, body, opt = {}) {
  const bare = path.split("?")[0];
  if (!PATH_RE.test(path) || /(^|\/)\.\.(\/|$)/.test(bare) || /%2e/i.test(bare)) throw new Error("API yo'li noto'g'ri");
  const k = tkey(token);

  // limit deyarli tugagan bo'lsa, GitHub'ni bosmaymiz
  const st = limitState.get(k);
  if (st && st.remaining <= 2 && st.reset && Date.now() / 1000 < st.reset) {
    const err = new Error(`GitHub API limiti tugayapti (qoldi: ${st.remaining}). ${new Date(st.reset * 1000).toISOString()} dan keyin urinib ko'ring${token ? "" : ". Token bersangiz limit 5000/soat; tokensiz gh_clone, gh_get_tree, gh_grep, gh_get_file API limitiga tegmaydi"}`);
    err.status = 429;
    throw err;
  }

  const cacheKey = method === "GET" && !opt.nocache ? `${k}|${opt.accept || ""}|${opt.host || ""}|${path}` : null;
  if (cacheKey) {
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.t < CACHE_TTL) return hit.res;
  }

  const headers = {
    accept: opt.accept || "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
    "user-agent": "paradoks-mcp",
  };
  if (token) headers.authorization = "Bearer " + token;
  let payload;
  if (body instanceof Uint8Array) { payload = body; headers["content-type"] = opt.contentType || "application/octet-stream"; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers["content-type"] = "application/json"; }
  const res = await fetch((opt.host || API) + path, { method, headers, body: payload, redirect: opt.redirect || "follow" });
  const text = await res.text();
  let data = text;
  if (!opt.text) { try { data = text ? JSON.parse(text) : null; } catch { data = text; } }
  const rem = res.headers.get("x-ratelimit-remaining");
  const reset = res.headers.get("x-ratelimit-reset");
  if (rem !== null) limitState.set(k, { remaining: Number(rem), reset: Number(reset) || 0 });
  const out = {
    ok: res.ok, status: res.status, data,
    rl: { remaining: rem, reset, retryAfter: res.headers.get("retry-after") },
    scopes: res.headers.get("x-oauth-scopes"),
    loc: res.headers.get("location"),
  };
  if (cacheKey) {
    if (out.ok) {
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
      cache.set(cacheKey, { t: Date.now(), res: out });
    }
  } else if (method !== "GET" && out.ok) cache.clear(); // yozilgandan keyin eski ma'lumot qolmasin
  return out;
}

export function must(r, token) {
  if (r.ok) return r.data;
  const d = r.data;
  let m = d && typeof d === "object" ? (d.message || JSON.stringify(d)) : String(d || "").slice(0, 300);
  if (d && typeof d === "object" && Array.isArray(d.errors) && d.errors.length) m += " | " + JSON.stringify(d.errors).slice(0, 300);
  let hint = "";
  if ((r.status === 403 || r.status === 429) && r.rl && r.rl.retryAfter) hint = ` (ikkilamchi limit: ${r.rl.retryAfter} soniyadan keyin urinib ko'ring)`;
  else if (r.status === 401) hint = " (token yaroqsiz yoki muddati tugagan)";
  else if (r.status === 403 && r.rl && r.rl.remaining === "0") {
    hint = ` (rate limit tugadi${r.rl.reset ? `, ${new Date(r.rl.reset * 1000).toISOString()} da tiklanadi` : ""}${token ? "" : "; token bersangiz limit 5000/soat bo'ladi. Tokensiz gh_clone, gh_get_tree, gh_grep, gh_get_file API limitiga tegmaydi"})`;
  } else if (r.status === 404 && !token) hint = " (repo yo'q yoki private: private uchun token kerak)";
  else if (r.status === 404) hint = " (topilmadi yoki tokenda bu repoga ruxsat yo'q)";
  const err = new Error(`GitHub ${r.status}: ${m}${hint}`);
  err.status = r.status;
  throw err;
}

export const arrOf = (d, key) => (key ? d?.[key] || [] : Array.isArray(d) ? d : Object.values(d || {}).find(Array.isArray) || []);

// ro'yxatlarni sahifalab olish (limit gacha)
export async function pages(tk, path, { limit = 30, key = null, page = null } = {}) {
  const per = Math.min(Math.max(limit, 1), 100);
  const sep = path.includes("?") ? "&" : "?";
  const out = [];
  const start = page || 1;
  const last = page ? page : 30;
  for (let p = start; p <= last && out.length < limit; p++) {
    const d = must(await gh(tk, "GET", `${path}${sep}per_page=${per}&page=${p}`), tk);
    const arr = arrOf(d, key);
    out.push(...arr);
    if (arr.length < per) break;
  }
  return out.slice(0, limit);
}

export async function repoInfo(tk, o, r) {
  return must(await gh(tk, "GET", `/repos/${o}/${r}`), tk);
}
export async function resolveSha(tk, o, r, ref) {
  if (/^[0-9a-f]{40}$/i.test(ref)) return ref.toLowerCase();
  const x = await gh(tk, "GET", `/repos/${o}/${r}/commits/${enc(ref)}`, undefined, { accept: "application/vnd.github.sha", text: true });
  if (!x.ok) must(x, tk);
  return String(x.data).trim();
}

// public (yoki tokenli private) fayl baytlarini raw.githubusercontent.com dan olish (API limitiga tegmaydi)
export async function rawGet(tk, url) {
  const headers = { "user-agent": "paradoks-mcp" };
  if (tk) headers.authorization = "token " + tk;
  const res = await fetch(url, { headers });
  if (!res.ok) return { ok: false, status: res.status };
  return { ok: true, status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
}

// parallel ishlov (xatoda {error} qaytaradi)
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { error: String(e.message || e) }; }
    }
  }));
  return out;
}

// ───────────── glob filtr ─────────────
export function globToRe(g) {
  g = String(g).trim();
  if (g.endsWith("/")) g += "**";
  const anchored = g.includes("/");
  let re = "";
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === "*") {
      if (g[i + 1] === "*") {
        i++;
        if (g[i + 1] === "/") { re += "(?:.*/)?"; i++; } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(anchored ? "^" + re + "$" : "(^|/)" + re + "$");
}
const BIN_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|heic|avif|mp3|mp4|m4a|wav|ogg|flac|mov|avi|mkv|webm|zip|tar|gz|tgz|bz2|xz|7z|rar|pdf|exe|dll|so|dylib|bin|dat|db|sqlite3?|apk|aab|jar|class|pyc|woff2?|ttf|otf|eot|psd|ai|tgs|dmp|iso|img|o|a|lib|wasm|keystore|jks)$/i;
const DEF_DIR = /(^|\/)(node_modules|\.git|dist|build|\.next|\.nuxt|coverage|__pycache__|\.venv|venv|vendor|target|\.gradle|Pods|\.idea|\.dart_tool)\//;
const LOCK = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Cargo\.lock|composer\.lock|Gemfile\.lock|go\.sum)$|\.min\.(js|css)$|\.map$/;

// null = olinadi, aks holda tashlab ketish sababi
export function makeFilter({ include, exclude, skipDefaults = true } = {}) {
  const inc = (include || []).map(globToRe), exc = (exclude || []).map(globToRe);
  return (p) => {
    if (inc.length && !inc.some((r) => r.test(p))) return "nomatch";
    if (exc.some((r) => r.test(p))) return "excluded";
    if (BIN_EXT.test(p)) return "binary";
    if (skipDefaults && !inc.length && (DEF_DIR.test(p) || LOCK.test(p))) return "default";
    return null;
  };
}

// ───────────── tool ro'yxatdoshi ─────────────
export const TOOLS = [];
export const RUN = new Map();

// opt: { t: "opt"|"req" (token), ro: faqat o'qiydi, confirm: xavfli amal (confirm parametri qo'shiladi) }
export function def(name, description, props, required, opt, run) {
  const needTok = opt.t === "req";
  const properties = {
    token: S(needTok ? "GitHub token (majburiy)" : "GitHub token (public repo uchun ixtiyoriy)"),
    ...props,
  };
  if (opt.confirm) properties.confirm = B("FAQAT foydalanuvchi ruxsat bergach true");
  TOOLS.push({
    name, gh: true, description,
    inputSchema: { type: "object", properties, required: [...(needTok ? ["token"] : []), ...required] },
    annotations: { readOnlyHint: !!opt.ro, destructiveHint: !opt.ro && !!opt.confirm, openWorldHint: true },
  });
  RUN.set(name, { run, opt });
}

export const R = { t: "opt", ro: true };
export const RA = { t: "req", ro: true };
export const W = { t: "req", ro: false };
export const D = { t: "req", ro: false, confirm: true };
