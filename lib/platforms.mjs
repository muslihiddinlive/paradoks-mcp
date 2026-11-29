import { MAX_OUT, s, n, o } from "./common.mjs";

const _enc = new TextEncoder();
// ───────────── Cloudflare / Netlify / Render ─────────────
const PTOKEN_RE = /^[A-Za-z0-9_\-.]{20,300}$/;
const CF = "https://api.cloudflare.com/client/v4";
const NL = "https://api.netlify.com/api/v1";
const RD = "https://api.render.com/v1";
const confirmP = { type: "boolean", description: "Xavfli/pullik amallar uchun: FAQAT foydalanuvchi aniq ruxsat bergandan keyin true" };
export function needConfirm(a, what) {
  if (a.confirm !== true) throw new Error(`TASDIQ KERAK: ${what}. Foydalanuvchidan aniq ruxsat so'rang, keyin confirm:true bilan qayta chaqiring.`);
}

function ptool(name, tokenDesc, description, props = {}, required = []) {
  return {
    name, plat: true, description,
    inputSchema: { type: "object", properties: { token: s(tokenDesc), ...props }, required: ["token", ...required] },
  };
}
const cfT = "Cloudflare API Token (My Profile > API Tokens)";
const nlT = "Netlify Personal access token";
const rdT = "Render API key (Account Settings > API Keys)";
const anyBody = o("JSON tana (ixtiyoriy)");
const methodP = s("GET, POST, PUT, PATCH yoki DELETE");
const cfAcc = s("Cloudflare account ID (cf_list_accounts bilan toping)");
const cfName = s("Worker nomi");
const siteId = s("Netlify site ID (nl_list_sites bilan toping)");
const rdSvc = s("Render service ID (srv-...)");
const YT = "https://www.googleapis.com/youtube/v3";
const DRV = "https://www.googleapis.com/drive/v3";
const DRV_UP = "https://www.googleapis.com/upload/drive/v3";
const SH = "https://sheets.googleapis.com/v4";
const ggT = "Google OAuth access token (kerakli scope: youtube, youtube.force-ssl, drive, spreadsheets)";
const ytKeyT = "YouTube Data API key (oddiy, Google Cloud Console'dan — OAuth shart emas). Faqat ochiq ma'lumot: qidiruv, video/kanal ma'lumoti";
const ytVideoId = s("Video ID (masalan dQw4w9WgXcQ)");
const ytPlaylistId = s("Playlist ID");
const fileId = s("Google Drive fayl ID");
const spreadsheetId = s("Spreadsheet ID (URL dagi /d/ID/ qismi)");
const a1Range = s("A1 range, masalan Sheet1!A1:C10");

export const P_TOOLS = [
  // Cloudflare
  ptool("cf_verify", cfT, "Cloudflare tokenni tekshirish"),
  ptool("cf_list_accounts", cfT, "Token ko'ra oladigan Cloudflare akkauntlar (account ID olish uchun)"),
  ptool("cf_list_workers", cfT, "Akkauntdagi Worker'lar ro'yxati", { account_id: cfAcc }, ["account_id"]),
  ptool("cf_get_worker_code", cfT, "Worker kodini o'qish", { account_id: cfAcc, name: cfName }, ["account_id", "name"]),
  ptool("cf_deploy_worker", cfT, "Yangi Worker yaratish yoki mavjudini yangilash (ES module kod). workers.dev manzilini ham yoqadi", {
    account_id: cfAcc, name: cfName, code: s("Worker kodi (export default { fetch } ko'rinishida)"),
    compatibility_date: s("Masalan 2025-09-01"),
    compatibility_flags: { type: "array", items: { type: "string" }, description: "Masalan nodejs_compat" },
    bindings: { type: "array", items: { type: "object" }, description: "Binding'lar (KV, D1, plain_text...)" },
    keep_secrets: { type: "boolean", description: "Mavjud secret'larni saqlash (default true)" },
  }, ["account_id", "name", "code"]),
  ptool("cf_set_secret", cfT, "Worker'ga secret qo'shish", { account_id: cfAcc, name: cfName, secret_name: s("Secret nomi"), secret_value: s("Qiymati") }, ["account_id", "name", "secret_name", "secret_value"]),
  ptool("cf_delete_worker", cfT, "Worker'ni o'chirish (XAVFLI, tasdiq kerak)", { account_id: cfAcc, name: cfName, confirm: confirmP }, ["account_id", "name"]),
  ptool("cf_api", cfT, "Istalgan Cloudflare API so'rovi (KV, R2, D1, DNS...). Yo'l /client/v4 dan keyin: /accounts/ID/...", { method: methodP, path: s("Masalan /accounts/ID/d1/database"), body: anyBody, confirm: confirmP }, ["method", "path"]),

  // Netlify
  ptool("nl_whoami", nlT, "Netlify tokenni tekshirish va akkaunt (account_slug) ma'lumoti"),
  ptool("nl_list_sites", nlT, "Saytlar ro'yxati", { per_page: n("1-100") }),
  ptool("nl_create_site", nlT, "Yangi bo'sh sayt yaratish", { name: s("Sayt nomi (nomi.netlify.app)"), account_slug: s("Jamoa slug (ixtiyoriy)") }),
  ptool("nl_deploy_files", nlT, "Statik fayllarni saytga deploy qilish (HTML/CSS/JS, matn). Netlify Functions uchun GitHub repo orqali deploy ishlating", {
    site_id: siteId,
    files: { type: "array", description: "Fayllar", items: { type: "object", properties: { path: s("Masalan index.html"), content: s("Matn (UTF-8)") }, required: ["path", "content"] } },
  }, ["site_id", "files"]),
  ptool("nl_list_deploys", nlT, "Sayt deploy'lari tarixi", { site_id: siteId, per_page: n("1-100") }, ["site_id"]),
  ptool("nl_get_deploy", nlT, "Bitta deploy holati va xato xabari", { deploy_id: s("Deploy ID") }, ["deploy_id"]),
  ptool("nl_rollback", nlT, "Saytni oldingi deploy'ga qaytarish", { site_id: siteId, deploy_id: s("Qaytariladigan deploy ID") }, ["site_id", "deploy_id"]),
  ptool("nl_trigger_build", nlT, "Git'ga ulangan saytda yangi build ishga tushirish", { site_id: siteId }, ["site_id"]),
  ptool("nl_list_env", nlT, "Env o'zgaruvchilar ro'yxati", { account_slug: s("Akkaunt slug (nl_whoami)"), site_id: siteId }, ["account_slug", "site_id"]),
  ptool("nl_set_env", nlT, "Env o'zgaruvchi qo'shish", { account_slug: s("Akkaunt slug"), site_id: siteId, key: s("Nomi"), value: s("Qiymati") }, ["account_slug", "site_id", "key", "value"]),
  ptool("nl_delete_site", nlT, "Saytni butunlay o'chirish (XAVFLI, tasdiq kerak)", { site_id: siteId, confirm: confirmP }, ["site_id"]),
  ptool("nl_api", nlT, "Istalgan Netlify API so'rovi. Yo'l /api/v1 dan keyin: /sites/ID/...", { method: methodP, path: s("Masalan /sites"), body: anyBody, confirm: confirmP }, ["method", "path"]),

  // Render
  ptool("rd_whoami", rdT, "Render tokenni tekshirish va owner ID olish"),
  ptool("rd_list_services", rdT, "Servislar ro'yxati", { limit: n("1-100") }),
  ptool("rd_create_service", rdT, "GitHub repo'dan yangi servis yaratish. Free bo'lmagan reja tasdiq talab qiladi", {
    name: s("Servis nomi"), owner_id: s("Owner ID (rd_whoami)"), repo_url: s("https://github.com/user/repo"),
    branch: s("Default main"), type: s("web_service, static_site, background_worker (default web_service)"),
    runtime: s("node, python, docker... (default node)"), plan: s("free, starter... (default free)"), region: s("oregon, frankfurt... (default oregon)"),
    build_command: s("Masalan npm install"), start_command: s("Masalan node index.js"),
    env_vars: { type: "array", items: { type: "object" }, description: "[{key,value}]" },
    extra: o("Qo'shimcha maydonlar (to'g'ridan-to'g'ri Render tanasiga qo'shiladi)"), confirm: confirmP,
  }, ["name", "owner_id", "repo_url"]),
  ptool("rd_deploy", rdT, "Servisni qayta deploy qilish", { service_id: rdSvc, clear_cache: { type: "boolean", description: "Cache'ni tozalash" } }, ["service_id"]),
  ptool("rd_list_deploys", rdT, "Servis deploy'lari tarixi", { service_id: rdSvc, limit: n("1-100") }, ["service_id"]),
  ptool("rd_restart", rdT, "Servisni restart qilish", { service_id: rdSvc }, ["service_id"]),
  ptool("rd_suspend", rdT, "Servisni to'xtatish (suspend)", { service_id: rdSvc }, ["service_id"]),
  ptool("rd_resume", rdT, "To'xtatilgan servisni qayta yoqish", { service_id: rdSvc }, ["service_id"]),
  ptool("rd_list_env", rdT, "Servis env o'zgaruvchilari", { service_id: rdSvc }, ["service_id"]),
  ptool("rd_set_env", rdT, "Env o'zgaruvchi qo'shish/yangilash", { service_id: rdSvc, key: s("Nomi"), value: s("Qiymati") }, ["service_id", "key", "value"]),
  ptool("rd_logs", rdT, "Servis log'lari", { owner_id: s("Owner ID"), service_id: rdSvc, limit: n("1-100") }, ["owner_id", "service_id"]),
  ptool("rd_delete_service", rdT, "Servisni o'chirish (XAVFLI, tasdiq kerak)", { service_id: rdSvc, confirm: confirmP }, ["service_id"]),
  ptool("rd_api", rdT, "Istalgan Render API so'rovi. Yo'l /v1 dan keyin: /services/ID/...", { method: methodP, path: s("Masalan /services"), body: anyBody, confirm: confirmP }, ["method", "path"]),

  // YouTube — ochiq qidiruv/ko'rish (faqat API key, OAuth shart emas)
  ptool("yt_search", ytKeyT, "Video/kanal/playlist qidirish, mavzu bo'yicha ham", {
    query: s("Qidiruv so'zi yoki mavzu"), type: s("video, channel yoki playlist (default video)"),
    channel_id: s("Faqat shu kanaldan qidirish: UC... ID (ixtiyoriy)"),
    order: s("date, rating, relevance, title, viewCount (default relevance)"),
    video_duration: s("short (<4daq, shorts shu yerda), medium (4-20daq), long (>20daq) — ixtiyoriy"),
    max_results: n("1-50, default 10"),
  }, ["query"]),
  ptool("yt_get_video", ytKeyT, "Video(lar) haqida to'liq ma'lumot (statistika, tavsif, davomiylik)", { video_ids: s("Video ID(lar), vergul bilan") }, ["video_ids"]),
  ptool("yt_get_channel", ytKeyT, "Kanal haqida ma'lumot (obunachilar, videolar soni)", { channel_id: s("Kanal ID (UC...) yoki @handle") }, ["channel_id"]),
  ptool("yt_channel_latest", ytKeyT, "Falon kanalning eng so'nggi videolari (sana bo'yicha)", { channel_id: s("Kanal ID (UC...) yoki @handle"), max_results: n("1-50, default 10") }, ["channel_id"]),
  ptool("yt_list_playlist_items", ytKeyT, "Playlist'dagi videolar ro'yxati", { playlist_id: ytPlaylistId, max_results: n("1-50, default 25") }, ["playlist_id"]),
  ptool("yt_list_comments", ytKeyT, "Video sharhlari (top-level)", { video_id: ytVideoId, max_results: n("1-100, default 20") }, ["video_id"]),
  ptool("yt_add_comment", ggT, "Videoga sharh qoldirish (o'zingiz nomidan)", { video_id: ytVideoId, text: s("Sharh matni") }, ["video_id", "text"]),
  ptool("yt_reply_comment", ggT, "Sharhga javob yozish", { parent_id: s("Javob beriladigan comment ID"), text: s("Javob matni") }, ["parent_id", "text"]),
  ptool("yt_delete_comment", ggT, "Sharhni o'chirish (XAVFLI, tasdiq kerak)", { comment_id: s("Comment ID"), confirm: confirmP }, ["comment_id"]),
  ptool("yt_update_video", ggT, "O'z videongizning sarlavha/tavsif/teglarini yangilash", {
    video_id: ytVideoId, title: s("Yangi sarlavha (ixtiyoriy)"), description: s("Yangi tavsif (ixtiyoriy)"),
    tags: { type: "array", items: { type: "string" }, description: "Teglar (ixtiyoriy)" },
    category_id: s("Kategoriya ID (ixtiyoriy)"),
  }, ["video_id"]),
  ptool("yt_create_playlist", ggT, "Yangi playlist yaratish", { title: s("Nomi"), description: s("Tavsif (ixtiyoriy)"), privacy: s("public, unlisted, private (default private)") }, ["title"]),
  ptool("yt_add_to_playlist", ggT, "Playlist'ga video qo'shish", { playlist_id: ytPlaylistId, video_id: ytVideoId, position: n("O'rin (ixtiyoriy)") }, ["playlist_id", "video_id"]),
  ptool("yt_subscriptions", ggT, "O'zingiz obuna bo'lgan kanallar ro'yxati", { max_results: n("1-50, default 25") }),
  ptool("yt_api", ggT, "Istalgan YouTube Data API v3 so'rovi. Yo'l /youtube/v3 dan keyin", { method: methodP, path: s("Masalan /videos?part=snippet&id=..."), body: anyBody, confirm: confirmP }, ["method", "path"]),

  // Google Drive
  ptool("drv_list_files", ggT, "Fayllar ro'yxati/qidirish", { query: s("Drive query, masalan name contains 'hisobot' (ixtiyoriy)"), max_results: n("1-100, default 20") }),
  ptool("drv_get_file", ggT, "Fayl haqida ma'lumot (nomi, turi, havola)", { file_id: fileId }, ["file_id"]),
  ptool("drv_read_text", ggT, "Matnli fayl mazmunini o'qish (Google Docs avtomatik eksport qilinadi)", { file_id: fileId }, ["file_id"]),
  ptool("drv_create_text_file", ggT, "Yangi matnli fayl yaratish", { name: s("Fayl nomi"), content: s("Matn (UTF-8)"), folder_id: s("Papka ID (ixtiyoriy)"), mime_type: s("Default text/plain") }, ["name", "content"]),
  ptool("drv_update_text_file", ggT, "Mavjud matnli faylni yangilash", { file_id: fileId, content: s("Yangi matn") }, ["file_id", "content"]),
  ptool("drv_create_folder", ggT, "Yangi papka yaratish", { name: s("Papka nomi"), parent_id: s("Ota-papka ID (ixtiyoriy)") }, ["name"]),
  ptool("drv_delete_file", ggT, "Faylni o'chirish (XAVFLI, tasdiq kerak)", { file_id: fileId, confirm: confirmP }, ["file_id"]),
  ptool("drv_api", ggT, "Istalgan Drive API v3 so'rovi. Yo'l /drive/v3 dan keyin", { method: methodP, path: s("Masalan /files?q=..."), body: anyBody, confirm: confirmP }, ["method", "path"]),

  // Google Sheets
  ptool("sh_get_values", ggT, "Jadvaldan qiymatlarni o'qish", { spreadsheet_id: spreadsheetId, range: a1Range }, ["spreadsheet_id", "range"]),
  ptool("sh_update_values", ggT, "Jadvaldagi qiymatlarni yangilash", { spreadsheet_id: spreadsheetId, range: a1Range, values: { type: "array", items: { type: "array" }, description: "Qatorlar, har biri massiv, masalan [[1,2],[3,4]]" } }, ["spreadsheet_id", "range", "values"]),
  ptool("sh_append_values", ggT, "Jadvalga qator qo'shish (oxiriga)", { spreadsheet_id: spreadsheetId, range: a1Range, values: { type: "array", items: { type: "array" }, description: "Qo'shiladigan qatorlar" } }, ["spreadsheet_id", "range", "values"]),
  ptool("sh_clear_values", ggT, "Diapazondagi qiymatlarni tozalash", { spreadsheet_id: spreadsheetId, range: a1Range }, ["spreadsheet_id", "range"]),
  ptool("sh_create_spreadsheet", ggT, "Yangi jadval (spreadsheet) yaratish", { title: s("Jadval nomi"), sheet_titles: { type: "array", items: { type: "string" }, description: "Varaqlar nomi (ixtiyoriy)" } }, ["title"]),
  ptool("sh_get_metadata", ggT, "Jadval haqida ma'lumot (varaqlar ro'yxati)", { spreadsheet_id: spreadsheetId }, ["spreadsheet_id"]),
  ptool("sh_api", ggT, "Istalgan Sheets API v4 so'rovi. Yo'l /v4 dan keyin: /spreadsheets/ID/...", { method: methodP, path: s("Masalan /spreadsheets/ID/values/A1:B2"), body: anyBody, confirm: confirmP }, ["method", "path"]),
];

export async function http(base, token, method, path, body, extra = {}) {
  if (!/^\/[A-Za-z0-9_\-./%?=&:,+@~]*$/.test(path)) throw new Error("API yo'li noto'g'ri");
  const headers = { authorization: "Bearer " + token, accept: "application/json", "user-agent": "paradoks-mcp", ...extra };
  let payload;
  if (body === undefined || body === null) payload = undefined;
  else if (body instanceof Uint8Array) { payload = body; headers["content-type"] = "application/octet-stream"; }
  else if (typeof FormData !== "undefined" && body instanceof FormData) payload = body;
  else { payload = JSON.stringify(body); headers["content-type"] = "application/json"; }
  const res = await fetch(base + path, { method, headers, body: payload });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}
export function pmust(r, who) {
  const d = r.data;
  const cfFail = d && typeof d === "object" && d.success === false;
  if (!r.ok || cfFail) {
    let m = "";
    if (d && typeof d === "object") m = (d.errors && d.errors.map((e) => e.message || JSON.stringify(e)).join("; ")) || d.message || (d.error && (d.error.message || d.error)) || JSON.stringify(d);
    else m = String(d || "");
    throw new Error(`${who} ${r.status}: ${m}`);
  }
  return d;
}
async function sha1hex(bytes) {
  const c = globalThis.crypto || (await import("node:crypto")).webcrypto;
  const h = new Uint8Array(await c.subtle.digest("SHA-1", bytes));
  return Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
}
const ep = encodeURIComponent;
const APIKEY_RE = /^[A-Za-z0-9_\-]{20,100}$/;
async function httpKey(base, apiKey, method, path) {
  if (!apiKey || !APIKEY_RE.test(apiKey)) throw new Error("API key noto'g'ri formatda");
  if (!/^\/[A-Za-z0-9_\-./%?=&:,+@~]*$/.test(path)) throw new Error("API yo'li noto'g'ri");
  const sep = path.includes("?") ? "&" : "?";
  const res = await fetch(base + path + sep + "key=" + ep(apiKey), { method, headers: { accept: "application/json", "user-agent": "paradoks-mcp" } });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}

export async function runPlatform(name, a) {
  const token = a.token;
  if (!token || !PTOKEN_RE.test(token)) throw new Error("Token noto'g'ri formatda");
  let result;

  switch (name) {
    // ── Cloudflare
    case "cf_verify": result = pmust(await http(CF, token, "GET", "/user/tokens/verify"), "Cloudflare").result; break;
    case "cf_list_accounts": result = pmust(await http(CF, token, "GET", "/accounts"), "Cloudflare").result.map((x) => ({ id: x.id, name: x.name })); break;
    case "cf_list_workers": {
      const d = pmust(await http(CF, token, "GET", `/accounts/${ep(a.account_id)}/workers/scripts`), "Cloudflare");
      result = d.result.map((x) => ({ name: x.id, modified_on: x.modified_on, created_on: x.created_on }));
      break;
    }
    case "cf_get_worker_code": {
      const r = await http(CF, token, "GET", `/accounts/${ep(a.account_id)}/workers/scripts/${ep(a.name)}`);
      if (!r.ok) pmust(r, "Cloudflare");
      result = { name: a.name, code: typeof r.data === "string" ? r.data : JSON.stringify(r.data) };
      break;
    }
    case "cf_deploy_worker": {
      const meta = {
        main_module: "index.js",
        compatibility_date: a.compatibility_date || "2025-09-01",
        bindings: a.bindings || [],
      };
      if (a.compatibility_flags) meta.compatibility_flags = a.compatibility_flags;
      if (a.keep_secrets !== false) meta.keep_bindings = ["secret_text", "secret_key"];
      const fd = new FormData();
      fd.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }), "metadata.json");
      fd.append("index.js", new Blob([a.code], { type: "application/javascript+module" }), "index.js");
      const d = pmust(await http(CF, token, "PUT", `/accounts/${ep(a.account_id)}/workers/scripts/${ep(a.name)}`, fd), "Cloudflare");
      result = { name: a.name, deployed: true, modified_on: d.result?.modified_on };
      try {
        await http(CF, token, "POST", `/accounts/${ep(a.account_id)}/workers/scripts/${ep(a.name)}/subdomain`, { enabled: true, previews_enabled: false });
        const sd = await http(CF, token, "GET", `/accounts/${ep(a.account_id)}/workers/subdomain`);
        const sub = sd.data?.result?.subdomain;
        if (sub) result.url = `https://${a.name}.${sub}.workers.dev`;
        else result.note = "workers.dev subdomain hali yo'q. Dashboard > Workers'da bir marta tanlang.";
      } catch { result.note = "Deploy bo'ldi, lekin workers.dev manzilini aniqlay olmadim."; }
      break;
    }
    case "cf_set_secret": {
      pmust(await http(CF, token, "PUT", `/accounts/${ep(a.account_id)}/workers/scripts/${ep(a.name)}/secrets`, { name: a.secret_name, text: a.secret_value, type: "secret_text" }), "Cloudflare");
      result = { ok: true, worker: a.name, secret: a.secret_name };
      break;
    }
    case "cf_delete_worker": {
      needConfirm(a, `"${a.name}" Worker'i butunlay o'chiriladi`);
      pmust(await http(CF, token, "DELETE", `/accounts/${ep(a.account_id)}/workers/scripts/${ep(a.name)}`), "Cloudflare");
      result = { deleted: a.name };
      break;
    }
    case "cf_api": case "nl_api": case "rd_api": case "yt_api": case "drv_api": case "sh_api": {
      const m = String(a.method || "").toUpperCase();
      if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(m)) throw new Error("Method noto'g'ri");
      if (m === "DELETE") needConfirm(a, "DELETE so'rovi ma'lumotni o'chiradi");
      const base = { cf_api: CF, nl_api: NL, rd_api: RD, yt_api: YT, drv_api: DRV, sh_api: SH }[name];
      const x = await http(base, token, m, String(a.path || ""), a.body);
      result = { status: x.status, data: x.data };
      if (!x.ok) return finishP(result, token, true);
      break;
    }

    // ── Netlify
    case "nl_whoami": {
      const u = pmust(await http(NL, token, "GET", "/user"), "Netlify");
      const acc = await http(NL, token, "GET", "/accounts");
      result = { email: u.email, full_name: u.full_name, accounts: Array.isArray(acc.data) ? acc.data.map((x) => ({ slug: x.slug, name: x.name })) : [] };
      break;
    }
    case "nl_list_sites": {
      const pp = Math.min(Math.max(a.per_page || 30, 1), 100);
      const d = pmust(await http(NL, token, "GET", `/sites?per_page=${pp}`), "Netlify");
      result = d.map((x) => ({ id: x.id, name: x.name, url: x.ssl_url || x.url, repo: x.build_settings?.repo_url, updated_at: x.updated_at }));
      break;
    }
    case "nl_create_site": {
      const p = a.account_slug ? `/${ep(a.account_slug)}/sites` : "/sites";
      const d = pmust(await http(NL, token, "POST", p, a.name ? { name: a.name } : {}), "Netlify");
      result = { id: d.id, name: d.name, url: d.ssl_url || d.url };
      break;
    }
    case "nl_deploy_files": {
      const files = Array.isArray(a.files) ? a.files : [];
      if (!files.length) throw new Error("files bo'sh");
      const items = [];
      for (const f of files) {
        const bytes = _enc.encode(String(f.content));
        items.push({ path: "/" + String(f.path).replace(/^\/+/, ""), bytes, sha: await sha1hex(bytes) });
      }
      const digest = Object.fromEntries(items.map((i) => [i.path, i.sha]));
      const dep = pmust(await http(NL, token, "POST", `/sites/${ep(a.site_id)}/deploys`, { files: digest }), "Netlify");
      const need = new Set(dep.required || []);
      for (const i of items) {
        if (!need.has(i.sha)) continue;
        const up = await http(NL, token, "PUT", `/deploys/${ep(dep.id)}/files${i.path.split("/").map(ep).join("/")}`, i.bytes);
        if (!up.ok) pmust(up, "Netlify");
      }
      const fin = await http(NL, token, "GET", `/deploys/${ep(dep.id)}`);
      result = { deploy_id: dep.id, state: fin.data?.state, url: fin.data?.ssl_url || fin.data?.deploy_ssl_url, uploaded: items.filter((i) => need.has(i.sha)).length, total: items.length };
      break;
    }
    case "nl_list_deploys": {
      const pp = Math.min(Math.max(a.per_page || 10, 1), 100);
      const d = pmust(await http(NL, token, "GET", `/sites/${ep(a.site_id)}/deploys?per_page=${pp}`), "Netlify");
      result = d.map((x) => ({ id: x.id, state: x.state, created_at: x.created_at, branch: x.branch, commit: x.commit_ref, title: x.title, error: x.error_message }));
      break;
    }
    case "nl_get_deploy": {
      const x = pmust(await http(NL, token, "GET", `/deploys/${ep(a.deploy_id)}`), "Netlify");
      result = { id: x.id, state: x.state, error: x.error_message, url: x.ssl_url, deploy_url: x.deploy_ssl_url, created_at: x.created_at };
      break;
    }
    case "nl_rollback": {
      const x = pmust(await http(NL, token, "POST", `/sites/${ep(a.site_id)}/deploys/${ep(a.deploy_id)}/restore`, {}), "Netlify");
      result = { restored: x.id, state: x.state };
      break;
    }
    case "nl_trigger_build": {
      const x = pmust(await http(NL, token, "POST", `/sites/${ep(a.site_id)}/builds`, {}), "Netlify");
      result = { build_id: x.id, deploy_id: x.deploy_id };
      break;
    }
    case "nl_list_env": {
      const d = pmust(await http(NL, token, "GET", `/accounts/${ep(a.account_slug)}/env?site_id=${ep(a.site_id)}`), "Netlify");
      result = d.map((x) => ({ key: x.key, scopes: x.scopes, is_secret: x.is_secret }));
      break;
    }
    case "nl_set_env": {
      const body = [{ key: a.key, scopes: ["builds", "functions", "runtime"], values: [{ value: a.value, context: "all" }] }];
      const d = pmust(await http(NL, token, "POST", `/accounts/${ep(a.account_slug)}/env?site_id=${ep(a.site_id)}`, body), "Netlify");
      result = { ok: true, key: a.key, response: d };
      break;
    }
    case "nl_delete_site": {
      needConfirm(a, `${a.site_id} saytini butunlay o'chirish`);
      pmust(await http(NL, token, "DELETE", `/sites/${ep(a.site_id)}`), "Netlify");
      result = { deleted: a.site_id };
      break;
    }

    // ── Render
    case "rd_whoami": {
      const d = pmust(await http(RD, token, "GET", "/owners?limit=20"), "Render");
      result = d.map((x) => ({ owner_id: x.owner?.id, name: x.owner?.name, email: x.owner?.email, type: x.owner?.type }));
      break;
    }
    case "rd_list_services": {
      const lim = Math.min(Math.max(a.limit || 30, 1), 100);
      const d = pmust(await http(RD, token, "GET", `/services?limit=${lim}`), "Render");
      result = d.map((x) => ({ id: x.service?.id, name: x.service?.name, type: x.service?.type, suspended: x.service?.suspended, url: x.service?.serviceDetails?.url, repo: x.service?.repo, updated_at: x.service?.updatedAt }));
      break;
    }
    case "rd_create_service": {
      const plan = a.plan || "free";
      if (plan !== "free") needConfirm(a, `"${plan}" reja pullik bo'lishi mumkin`);
      const body = {
        type: a.type || "web_service", name: a.name, ownerId: a.owner_id, repo: a.repo_url,
        branch: a.branch || "main", autoDeploy: "yes",
        serviceDetails: {
          runtime: a.runtime || "node", plan, region: a.region || "oregon",
          envSpecificDetails: { buildCommand: a.build_command, startCommand: a.start_command },
        },
        ...(a.env_vars ? { envVars: a.env_vars } : {}),
        ...(a.extra || {}),
      };
      const d = pmust(await http(RD, token, "POST", "/services", body), "Render");
      result = { id: d.service?.id, name: d.service?.name, url: d.service?.serviceDetails?.url, deploy_id: d.deployId };
      break;
    }
    case "rd_deploy": {
      const d = pmust(await http(RD, token, "POST", `/services/${ep(a.service_id)}/deploys`, { clearCache: a.clear_cache ? "clear" : "do_not_clear" }), "Render");
      result = { deploy_id: d.id, status: d.status };
      break;
    }
    case "rd_list_deploys": {
      const lim = Math.min(Math.max(a.limit || 10, 1), 100);
      const d = pmust(await http(RD, token, "GET", `/services/${ep(a.service_id)}/deploys?limit=${lim}`), "Render");
      result = d.map((x) => ({ id: x.deploy?.id, status: x.deploy?.status, created_at: x.deploy?.createdAt, commit: x.deploy?.commit?.message }));
      break;
    }
    case "rd_restart": pmust(await http(RD, token, "POST", `/services/${ep(a.service_id)}/restart`, {}), "Render"); result = { restarting: a.service_id }; break;
    case "rd_suspend": pmust(await http(RD, token, "POST", `/services/${ep(a.service_id)}/suspend`, {}), "Render"); result = { suspended: a.service_id }; break;
    case "rd_resume": pmust(await http(RD, token, "POST", `/services/${ep(a.service_id)}/resume`, {}), "Render"); result = { resumed: a.service_id }; break;
    case "rd_list_env": {
      const d = pmust(await http(RD, token, "GET", `/services/${ep(a.service_id)}/env-vars`), "Render");
      result = d.map((x) => ({ key: x.envVar?.key, value: x.envVar?.value ? "(bor)" : "(bo'sh)" }));
      break;
    }
    case "rd_set_env": {
      pmust(await http(RD, token, "PUT", `/services/${ep(a.service_id)}/env-vars/${ep(a.key)}`, { value: a.value }), "Render");
      result = { ok: true, key: a.key };
      break;
    }
    case "rd_logs": {
      const lim = Math.min(Math.max(a.limit || 50, 1), 100);
      const d = pmust(await http(RD, token, "GET", `/logs?ownerId=${ep(a.owner_id)}&resource=${ep(a.service_id)}&limit=${lim}`), "Render");
      result = (d.logs || []).map((l) => `${l.timestamp} ${l.message}`);
      break;
    }
    case "rd_delete_service": {
      needConfirm(a, `${a.service_id} servisini o'chirish`);
      pmust(await http(RD, token, "DELETE", `/services/${ep(a.service_id)}`), "Render");
      result = { deleted: a.service_id };
      break;
    }

    // ── YouTube (ochiq qism — API key)
    case "yt_search": {
      const max = Math.min(Math.max(a.max_results || 10, 1), 50);
      let p = `/search?part=snippet&q=${ep(a.query)}&type=${ep(a.type || "video")}&maxResults=${max}&order=${ep(a.order || "relevance")}`;
      if (a.channel_id) p += `&channelId=${ep(a.channel_id)}`;
      if (a.video_duration) p += `&videoDuration=${ep(a.video_duration)}`;
      const d = pmust(await httpKey(YT, token, "GET", p), "YouTube");
      result = (d.items || []).map((x) => ({ id: x.id.videoId || x.id.channelId || x.id.playlistId, title: x.snippet?.title, channel: x.snippet?.channelTitle, published: x.snippet?.publishedAt }));
      break;
    }
    case "yt_get_video": {
      const d = pmust(await httpKey(YT, token, "GET", `/videos?part=snippet,statistics,contentDetails&id=${ep(a.video_ids)}`), "YouTube");
      result = (d.items || []).map((x) => ({ id: x.id, title: x.snippet?.title, channel: x.snippet?.channelTitle, description: x.snippet?.description, views: x.statistics?.viewCount, likes: x.statistics?.likeCount, comments: x.statistics?.commentCount, duration: x.contentDetails?.duration }));
      break;
    }
    case "yt_get_channel": {
      const cp = String(a.channel_id || "").startsWith("@") ? `forHandle=${ep(a.channel_id)}` : `id=${ep(a.channel_id)}`;
      const d = pmust(await httpKey(YT, token, "GET", `/channels?part=snippet,statistics,contentDetails&${cp}`), "YouTube");
      result = (d.items || []).map((x) => ({ id: x.id, title: x.snippet?.title, subscribers: x.statistics?.subscriberCount, views: x.statistics?.viewCount, videos: x.statistics?.videoCount, uploads_playlist: x.contentDetails?.relatedPlaylists?.uploads }));
      break;
    }
    case "yt_channel_latest": {
      const max = Math.min(Math.max(a.max_results || 10, 1), 50);
      const cp = String(a.channel_id || "").startsWith("@") ? `forHandle=${ep(a.channel_id)}` : `id=${ep(a.channel_id)}`;
      const ch = pmust(await httpKey(YT, token, "GET", `/channels?part=contentDetails&${cp}`), "YouTube");
      const uploads = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (!uploads) throw new Error("Kanal topilmadi");
      const d = pmust(await httpKey(YT, token, "GET", `/playlistItems?part=snippet,contentDetails&playlistId=${ep(uploads)}&maxResults=${max}`), "YouTube");
      result = (d.items || []).map((x) => ({ video_id: x.contentDetails?.videoId, title: x.snippet?.title, published: x.contentDetails?.videoPublishedAt }));
      break;
    }
    case "yt_list_playlist_items": {
      const max = Math.min(Math.max(a.max_results || 25, 1), 50);
      const d = pmust(await httpKey(YT, token, "GET", `/playlistItems?part=snippet,contentDetails&playlistId=${ep(a.playlist_id)}&maxResults=${max}`), "YouTube");
      result = (d.items || []).map((x) => ({ video_id: x.contentDetails?.videoId, title: x.snippet?.title, position: x.snippet?.position }));
      break;
    }
    case "yt_list_comments": {
      const max = Math.min(Math.max(a.max_results || 20, 1), 100);
      const d = pmust(await httpKey(YT, token, "GET", `/commentThreads?part=snippet&videoId=${ep(a.video_id)}&maxResults=${max}`), "YouTube");
      result = (d.items || []).map((x) => { const c = x.snippet?.topLevelComment?.snippet; return { id: x.id, author: c?.authorDisplayName, text: c?.textDisplay, likes: c?.likeCount, published: c?.publishedAt }; });
      break;
    }
    case "yt_add_comment": {
      const d = pmust(await http(YT, token, "POST", `/commentThreads?part=snippet`, { snippet: { videoId: a.video_id, topLevelComment: { snippet: { textOriginal: a.text } } } }), "YouTube");
      result = { id: d.id, posted: true };
      break;
    }
    case "yt_reply_comment": {
      const d = pmust(await http(YT, token, "POST", `/comments?part=snippet`, { snippet: { parentId: a.parent_id, textOriginal: a.text } }), "YouTube");
      result = { id: d.id, posted: true };
      break;
    }
    case "yt_delete_comment": {
      needConfirm(a, `"${a.comment_id}" sharhi o'chiriladi`);
      pmust(await http(YT, token, "DELETE", `/comments?id=${ep(a.comment_id)}`), "YouTube");
      result = { deleted: a.comment_id };
      break;
    }
    case "yt_update_video": {
      const cur = pmust(await http(YT, token, "GET", `/videos?part=snippet&id=${ep(a.video_id)}`), "YouTube");
      const old = cur.items?.[0]?.snippet;
      if (!old) throw new Error("Video topilmadi");
      const snippet = { ...old };
      if (a.title) snippet.title = a.title;
      if (a.description !== undefined) snippet.description = a.description;
      if (a.tags) snippet.tags = a.tags;
      if (a.category_id) snippet.categoryId = a.category_id;
      const d = pmust(await http(YT, token, "PUT", `/videos?part=snippet`, { id: a.video_id, snippet }), "YouTube");
      result = { id: d.id, updated: true, title: d.snippet?.title };
      break;
    }
    case "yt_create_playlist": {
      const d = pmust(await http(YT, token, "POST", `/playlists?part=snippet,status`, { snippet: { title: a.title, description: a.description || "" }, status: { privacyStatus: a.privacy || "private" } }), "YouTube");
      result = { id: d.id, title: d.snippet?.title };
      break;
    }
    case "yt_add_to_playlist": {
      const body = { snippet: { playlistId: a.playlist_id, resourceId: { kind: "youtube#video", videoId: a.video_id } } };
      if (a.position != null) body.snippet.position = a.position;
      const d = pmust(await http(YT, token, "POST", `/playlistItems?part=snippet`, body), "YouTube");
      result = { id: d.id, added: a.video_id };
      break;
    }
    case "yt_subscriptions": {
      const max = Math.min(Math.max(a.max_results || 25, 1), 50);
      const d = pmust(await http(YT, token, "GET", `/subscriptions?part=snippet&mine=true&maxResults=${max}`), "YouTube");
      result = (d.items || []).map((x) => ({ channel_id: x.snippet?.resourceId?.channelId, title: x.snippet?.title }));
      break;
    }

    // ── Google Drive
    case "drv_list_files": {
      const max = Math.min(Math.max(a.max_results || 20, 1), 100);
      let p = `/files?pageSize=${max}&fields=${ep("files(id,name,mimeType,modifiedTime,webViewLink)")}`;
      if (a.query) p += `&q=${ep(a.query)}`;
      const d = pmust(await http(DRV, token, "GET", p), "Drive");
      result = d.files || [];
      break;
    }
    case "drv_get_file": {
      const d = pmust(await http(DRV, token, "GET", `/files/${ep(a.file_id)}?fields=${ep("id,name,mimeType,size,modifiedTime,webViewLink,parents")}`), "Drive");
      result = d;
      break;
    }
    case "drv_read_text": {
      const meta = pmust(await http(DRV, token, "GET", `/files/${ep(a.file_id)}?fields=mimeType,name`), "Drive");
      let r;
      if (String(meta.mimeType || "").startsWith("application/vnd.google-apps")) {
        const exp = "text/plain";
        r = await http(DRV, token, "GET", `/files/${ep(a.file_id)}/export?mimeType=${ep(exp)}`);
      } else {
        r = await http(DRV, token, "GET", `/files/${ep(a.file_id)}?alt=media`);
      }
      if (!r.ok) pmust(r, "Drive");
      result = { name: meta.name, content: typeof r.data === "string" ? r.data : JSON.stringify(r.data) };
      break;
    }
    case "drv_create_text_file": {
      const meta = { name: a.name, mimeType: a.mime_type || "text/plain" };
      if (a.folder_id) meta.parents = [a.folder_id];
      const fd = new FormData();
      fd.append("metadata", new Blob([JSON.stringify(meta)], { type: "application/json" }));
      fd.append("file", new Blob([a.content], { type: meta.mimeType }));
      const d = pmust(await http(DRV_UP, token, "POST", `/files?uploadType=multipart&fields=${ep("id,name,webViewLink")}`, fd), "Drive");
      result = d;
      break;
    }
    case "drv_update_text_file": {
      const fd = new FormData();
      fd.append("file", new Blob([a.content], { type: "text/plain" }));
      const d = pmust(await http(DRV_UP, token, "PATCH", `/files/${ep(a.file_id)}?uploadType=media&fields=${ep("id,name,modifiedTime")}`, fd), "Drive");
      result = d;
      break;
    }
    case "drv_create_folder": {
      const body = { name: a.name, mimeType: "application/vnd.google-apps.folder" };
      if (a.parent_id) body.parents = [a.parent_id];
      const d = pmust(await http(DRV, token, "POST", "/files?fields=id,name", body), "Drive");
      result = d;
      break;
    }
    case "drv_delete_file": {
      needConfirm(a, `"${a.file_id}" fayli butunlay o'chiriladi`);
      pmust(await http(DRV, token, "DELETE", `/files/${ep(a.file_id)}`), "Drive");
      result = { deleted: a.file_id };
      break;
    }

    // ── Google Sheets
    case "sh_get_values": {
      const d = pmust(await http(SH, token, "GET", `/spreadsheets/${ep(a.spreadsheet_id)}/values/${ep(a.range)}`), "Sheets");
      result = { range: d.range, values: d.values || [] };
      break;
    }
    case "sh_update_values": {
      const d = pmust(await http(SH, token, "PUT", `/spreadsheets/${ep(a.spreadsheet_id)}/values/${ep(a.range)}?valueInputOption=USER_ENTERED`, { values: a.values }), "Sheets");
      result = { updated_range: d.updatedRange, updated_cells: d.updatedCells };
      break;
    }
    case "sh_append_values": {
      const d = pmust(await http(SH, token, "POST", `/spreadsheets/${ep(a.spreadsheet_id)}/values/${ep(a.range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, { values: a.values }), "Sheets");
      result = { updated_range: d.updates?.updatedRange, updated_cells: d.updates?.updatedCells };
      break;
    }
    case "sh_clear_values": {
      pmust(await http(SH, token, "POST", `/spreadsheets/${ep(a.spreadsheet_id)}/values/${ep(a.range)}:clear`, {}), "Sheets");
      result = { cleared: a.range };
      break;
    }
    case "sh_create_spreadsheet": {
      const body = { properties: { title: a.title } };
      if (Array.isArray(a.sheet_titles) && a.sheet_titles.length) body.sheets = a.sheet_titles.map((t) => ({ properties: { title: t } }));
      const d = pmust(await http(SH, token, "POST", "/spreadsheets", body), "Sheets");
      result = { spreadsheet_id: d.spreadsheetId, url: d.spreadsheetUrl };
      break;
    }
    case "sh_get_metadata": {
      const d = pmust(await http(SH, token, "GET", `/spreadsheets/${ep(a.spreadsheet_id)}?fields=${ep("properties,sheets.properties")}`), "Sheets");
      result = { title: d.properties?.title, sheets: (d.sheets || []).map((sp) => ({ id: sp.properties?.sheetId, title: sp.properties?.title, rows: sp.properties?.gridProperties?.rowCount, cols: sp.properties?.gridProperties?.columnCount })) };
      break;
    }

    default:
      throw new Error("Noma'lum tool: " + name);
  }
  return finishP(result, token, false);
}
function finishP(result, token, isError) {
  let out = typeof result === "string" ? result : JSON.stringify(result, null, 1);
  out = out.split(token).join("***");
  if (out.length > MAX_OUT) out = out.slice(0, MAX_OUT) + "\n...(qirqildi)";
  return { content: [{ type: "text", text: out }], ...(isError ? { isError: true } : {}) };
}
